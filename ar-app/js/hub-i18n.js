/**
 * hub-i18n.js — bilingual (EN/EL) support for the teacher Hub.
 *
 * hub.html shipped fully in English with no i18n wiring at all. The module
 * brings the same proven applier the student surfaces use (login-i18n.js):
 * it walks `[data-i18n]` (and the -aria-label / -title / -placeholder
 * variants), swaps in the active-language string, and exposes a toggle.
 *
 * The hub's language comes from the teacher layer, js/i18n-core.js
 * (window.MarsI18n), which hub.html loads just before this file: the choice
 * stored under `marsvet_language` (the key the whole app shares), else the
 * browser's first language. The «ΕΛ | EN» switch in the header calls
 * HubI18n.choose(). This file adds the hub's table to the layer.
 *
 * The table covers the whole Hub: the global chrome (header, nav, logout)
 * and every tab — My Classes, Students, Content Library, Analytics, Help,
 * Admin — via `data-i18n*` attributes in hub.html, plus the JS-generated
 * hub UI (grading feedback, paper-condition copy, admin PIN dialog, …)
 * resolved through `hubT` / `window.i18nT`. New static copy gets a key
 * here and a `data-i18n` attribute inline; new script-built copy goes
 * through hubT(key, 'English').
 *
 * Greek for teachers is on since 2 Dec 2026 (the owner's decision: the hub
 * in Greek too, and one layer for the later MARS-PET and MARS-SET). The
 * Greek speaks to the teacher in the polite plural (εσείς: «Επιλέξτε»),
 * as the teacher sign-in page does, with the terms of the glossary in
 * docs/architecture/10-i18n-content.md. Keys shared with the student table
 * (grading.*, progress.*, leaderboard.*) keep the student's Greek byte for
 * byte (tests/unit/i18n-key-coverage.test.mjs), because the same module
 * shows them to students. The Greek was written by Claude and waits for a
 * Greek speaker's review (marsvet-usertest/GREEK-TEACHER-REVIEW.md).
 *
 * Headings/buttons that carry an icon `<span class="micon">` keep the icon
 * and wrap only their text in a `<span data-i18n>` so the applier's
 * textContent swap doesn't wipe the icon.
 */
(function () {
    'use strict';

    const STORAGE_KEY = 'marsvet_language';
    const DEFAULT_LANG = 'en';

    const i18n = {
        // ── Writing-report grading feedback ────────────────────────────
        // Mirrors the 'grading.*' keys in login-i18n.js so any hub-served
        // surface that resolves keys through window.i18nT (teacher preview
        // of student feedback) shows the same honest tier copy.
        'grading.header-strong':      { en: 'Report check: most answers match',
                                        el: 'Έλεγχος αναφοράς: οι περισσότερες απαντήσεις ταιριάζουν' },
        'grading.sub-strong':         { en: "Most checked answers match the scene evidence, and the report uses the team's shared information.",
                                        el: 'Οι περισσότερες ελεγμένες απαντήσεις ταιριάζουν με τα στοιχεία της σκηνής και η αναφορά αξιοποιεί τις κοινές πληροφορίες της ομάδας.' },
        'grading.header-mixed':       { en: 'Report check: some answers match',
                                        el: 'Έλεγχος αναφοράς: μερικές απαντήσεις ταιριάζουν' },
        'grading.sub-mixed':          { en: 'Some answers match the scene evidence; several others could not be confirmed.',
                                        el: 'Ορισμένες απαντήσεις ταιριάζουν με τα στοιχεία της σκηνής· αρκετές άλλες δεν επιβεβαιώθηκαν.' },
        'grading.header-allmatch':    { en: 'Report check: all checked answers match',
                                        el: 'Έλεγχος αναφοράς: όλες οι ελεγμένες απαντήσεις ταιριάζουν' },
        'grading.sub-allmatch':       { en: "Every checked answer matches the scene evidence — the report just uses little of your teammates' information.",
                                        el: 'Κάθε ελεγμένη απάντηση ταιριάζει με τα στοιχεία της σκηνής — η αναφορά όμως αξιοποιεί λίγες από τις πληροφορίες των συμπαικτών σας.' },
        'grading.header-low':         { en: 'Report check: few answers match',
                                        el: 'Έλεγχος αναφοράς: λίγες απαντήσεις ταιριάζουν' },
        'grading.sub-low':            { en: 'Few answers could be confirmed against the scene evidence.',
                                        el: 'Λίγες απαντήσεις επιβεβαιώθηκαν από τα στοιχεία της σκηνής.' },
        'grading.header-unvalidated': { en: 'Report sent: not checked automatically',
                                        el: 'Η αναφορά στάλθηκε: δεν ελέγχθηκε αυτόματα' },
        'grading.sub-unvalidated':    { en: 'The response could not be checked automatically. Your teacher will review it.',
                                        el: 'Αυτή η απάντηση δεν ήταν δυνατό να ελεγχθεί αυτόματα. Ο εκπαιδευτικός σας θα την αξιολογήσει.' },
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

        // ── Document + global chrome ───────────────────────────────────
        'hub.docTitle':            { en: 'MARS-VET · Teacher hub',                                  el: 'MARS-VET · Χώρος εκπαιδευτικού' },
        'hub.subtitle':            { en: 'Mobile Augmented Reality for Storytelling in Vocational Education and Training',
                                     el: 'Φορητή Επαυξημένη Πραγματικότητα για Αφήγηση στην Επαγγελματική Εκπαίδευση και Κατάρτιση' },
        'hub.logout':              { en: 'Logout',                                                                   el: 'Αποσύνδεση' },
        // The teacher's school, on their own profile (header, hubEditSchool).
        'hub.profile.schoolIs':    { en: 'School: {name}',                                                           el: 'Σχολείο: {name}' },
        'hub.profile.schoolSet':   { en: 'Set your school',                                                          el: 'Ορίστε το σχολείο σας' },
        'hub.profile.schoolTitle': { en: 'Your school, on your own profile. Research exports carry only a code for it (SCH1, SCH2…), never the name.',
                                     el: 'Το σχολείο σας, στο προφίλ σας. Οι ερευνητικές εξαγωγές περιέχουν μόνο έναν κωδικό του (SCH1, SCH2…), ποτέ το όνομα.' },
        'hub.profile.schoolDialogTitle': { en: 'Your school',                                                        el: 'Το σχολείο σας' },
        'hub.profile.schoolPrompt': { en: 'The name of the school you teach at. Research exports carry only a code for it (SCH1, SCH2…), never the name. Leave it empty to remove it.',
                                      el: 'Το όνομα του σχολείου όπου διδάσκετε. Οι ερευνητικές εξαγωγές περιέχουν μόνο έναν κωδικό του (SCH1, SCH2…), ποτέ το όνομα. Αφήστε το κενό για να το αφαιρέσετε.' },
        'hub.profile.schoolSaved': { en: 'School saved. Research exports carry it as {code}, never by name.',
                                     el: 'Το σχολείο αποθηκεύτηκε. Οι ερευνητικές εξαγωγές το περιέχουν ως {code}, ποτέ με το όνομά του.' },
        'hub.profile.schoolSavedNoCode': { en: 'School saved. Its research code could not be reserved just now; the hub tries again at your next sign-in.',
                                           el: 'Το σχολείο αποθηκεύτηκε. Ο ερευνητικός κωδικός του δεν δεσμεύτηκε αυτή τη στιγμή· θα γίνει νέα προσπάθεια στην επόμενη σύνδεσή σας.' },
        'hub.profile.schoolCleared': { en: 'Your school was removed from your profile.',                             el: 'Το σχολείο αφαιρέθηκε από το προφίλ σας.' },
        'hub.profile.schoolFail':  { en: 'Your school was not saved. Check your connection and try again.',          el: 'Το σχολείο δεν αποθηκεύτηκε. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.' },

        // ── Tab navigation ─────────────────────────────────────────────
        'hub.nav.overview':        { en: 'Overview',                                                                 el: 'Επισκόπηση' },
        'hub.nav.myClasses':       { en: 'My Classes',                                                               el: 'Οι τάξεις μου' },
        'hub.nav.students':        { en: 'Students',                                                                 el: 'Μαθητές' },
        'hub.nav.contentLibrary':  { en: 'Content Library',                                                          el: 'Βιβλιοθήκη περιεχομένου' },
        'hub.nav.analytics':       { en: 'Analytics',                                                                el: 'Αναλυτικά στοιχεία' },
        'hub.nav.help':            { en: 'Help',                                                                     el: 'Βοήθεια' },
        'hub.nav.admin':           { en: 'Admin',                                                                    el: 'Διαχείριση' },
        // The same tabs on a phone, where all of them share one row.
        'hub.nav.short.myClasses':      { en: 'Classes',                                                          el: 'Τάξεις' },
        'hub.nav.short.contentLibrary': { en: 'Library',                                                          el: 'Βιβλιοθήκη' },
        'hub.nav.short.analytics':      { en: 'Analytics',                                                        el: 'Αναλυτικά' },

        // ── Overview tab: Quick Access ─────────────────────────────────
        'hub.overview.quickAccess':        { en: 'Quick Access',                                                     el: 'Γρήγορη πρόσβαση' },
        'hub.overview.studentApp':         { en: 'Student App',                                                      el: 'Εφαρμογή μαθητών' },
        'hub.overview.studentApp.desc':    { en: 'Main learning application for students.',                          el: 'Κύρια εφαρμογή μάθησης για μαθητές.' },
        'hub.overview.studentApp.btn':     { en: 'Open App',                                                         el: 'Άνοιγμα εφαρμογής' },
        'hub.overview.myClasses':          { en: 'My Classes',                                                       el: 'Οι τάξεις μου' },
        'hub.overview.myClasses.desc':     { en: 'Manage teams, sessions, grading, and settings for each class.',   el: 'Διαχείριση ομάδων, μαθημάτων, βαθμολόγησης και ρυθμίσεων για κάθε τάξη.' },
        'hub.overview.myClasses.btn':      { en: 'Open My Classes',                                                  el: 'Άνοιγμα των τάξεών μου' },
        'hub.overview.print':              { en: 'Print Materials',                                                  el: 'Υλικό εκτύπωσης' },
        'hub.overview.print.desc':         { en: 'Generate classroom QR codes and role cards.',                     el: 'Δημιουργία κωδικών QR για την τάξη και καρτών ρόλων.' },
        'hub.overview.print.btn':          { en: 'Open Print Materials',                                             el: 'Άνοιγμα υλικού εκτύπωσης' },
        // Both print buttons open a popup window. When a blocker stops
        // it, window.open returns null; the buttons used to dereference that
        // and die silently, so the teacher pressed Print and nothing happened.
        'hub.print.popupBlocked':          { en: 'Your browser blocked the print window. Allow pop-ups for the hub, then press Print again.',
                                             el: 'Το πρόγραμμα περιήγησης εμπόδισε το παράθυρο εκτύπωσης. Επιτρέψτε τα αναδυόμενα παράθυρα για αυτή τη σελίδα και πατήστε ξανά «Εκτύπωση».' },
        'hub.overview.scenarios':          { en: 'Scenarios',                                                        el: 'Σενάρια' },
        'hub.overview.scenarios.desc':     { en: 'Author and browse AR learning scenarios.',                        el: 'Δημιουργία και περιήγηση σεναρίων μάθησης AR.' },
        'hub.overview.scenarios.btn':      { en: 'Open Scenarios',                                                   el: 'Άνοιγμα σεναρίων' },

        // ── Overview tab: System Statistics ────────────────────────────
        'hub.overview.systemStats':        { en: 'System Statistics',                                               el: 'Στατιστικά συστήματος' },
        'hub.overview.stat.scenarios':     { en: 'Weekly Scenarios',                                                el: 'Εβδομαδιαία σενάρια' },
        'hub.overview.stat.specializations': { en: 'Specializations',                                               el: 'Ειδικότητες' },
        'hub.overview.stat.weeks':         { en: 'Weeks Duration',                                                  el: 'Διάρκεια (εβδομάδες)' },
        'hub.overview.stat.locations':     { en: 'AR Scenes',                                                       el: 'Σκηνές AR' },

        // ── My Classes tab ─────────────────────────────────────────────
        'hub.mc.title':            { en: 'My Classes',                                                              el: 'Οι τάξεις μου' },
        'hub.mc.intro':            { en: 'Select a class to manage its teams, sessions, grading, and settings.',
                                     el: 'Επιλέξτε μια τάξη για να διαχειριστείτε τις ομάδες, τα μαθήματα, τη βαθμολόγηση και τις ρυθμίσεις της.' },
        'hub.mc.sidebar.title':    { en: 'My Classes',                                                              el: 'Οι τάξεις μου' },
        'hub.mc.loading':          { en: 'Loading…',                                                               el: 'Φόρτωση…' },
        'hub.mc.newClass':         { en: '+ New class',                                                            el: '+ Νέα τάξη' },
        'hub.mc.detailPlaceholder':{ en: 'Select a class to begin',                                                el: 'Επιλέξτε μια τάξη για να ξεκινήσετε' },
        // Create Class modal
        'hub.mc.modal.title':      { en: 'New class',                                                              el: 'Νέα τάξη' },
        'hub.mc.modal.close':      { en: 'Close',                                                                  el: 'Κλείσιμο' },
        'hub.mc.modal.name':       { en: 'Class name',                                                             el: 'Όνομα τάξης' },
        'hub.mc.modal.name.ph':    { en: 'e.g. HVAC Spring 2026',                                                  el: 'π.χ. HVAC Άνοιξη 2026' },
        'hub.mc.modal.track':      { en: 'Subject',                                                        el: 'Ειδικότητα' },
        'hub.mc.modal.track.hvac': { en: '· climate, refrigeration, service calls',                               el: '· κλιματισμός, ψύξη, επισκευές' },
        'hub.mc.modal.track.tourism': { en: '· hospitality, guiding, front-desk',                                 el: '· φιλοξενία, ξενάγηση, υποδοχή' },
        'hub.mc.modal.condition':  { en: 'Research condition',                                                     el: 'Ερευνητική συνθήκη' },
        'hub.mc.modal.cond.asym':  { en: '· role-differentiated content',                                          el: '· κάθε ρόλος βλέπει άλλο περιεχόμενο' },
        'hub.mc.modal.cond.sym':   { en: '· identical content',                                                    el: '· όλοι βλέπουν το ίδιο περιεχόμενο' },
        'hub.mc.modal.cond.paperAsym': { en: '· printed cards, role-differentiated',                              el: '· έντυπες κάρτες, κάθε ρόλος βλέπει άλλο περιεχόμενο' },
        'hub.mc.modal.cond.paperSym':  { en: '· printed cards, identical content',                                el: '· έντυπες κάρτες, όλοι βλέπουν το ίδιο περιεχόμενο' },
        'hub.mc.modal.cond.none':  { en: 'Not assigned',                                                           el: 'Δεν έχει οριστεί' },
        'hub.mc.modal.cond.none.desc': { en: '· choose later',                                                     el: '· επιλογή αργότερα' },
        'hub.mc.modal.week':       { en: 'Starting week',                                                          el: 'Εβδομάδα έναρξης' },
        'hub.mc.modal.week.0':     { en: 'Training',                                                      el: 'Εκπαίδευση' },
        'hub.mc.modal.week.1':     { en: 'Week 1',                                                                 el: 'Εβδομάδα 1' },
        'hub.mc.modal.week.2':     { en: 'Week 2',                                                                 el: 'Εβδομάδα 2' },
        'hub.mc.modal.week.3':     { en: 'Week 3',                                                                 el: 'Εβδομάδα 3' },
        'hub.mc.modal.week.4':     { en: 'Week 4',                                                                 el: 'Εβδομάδα 4' },
        'hub.mc.modal.week.5':     { en: 'Week 5',                                                                 el: 'Εβδομάδα 5' },
        'hub.mc.modal.week.6':     { en: 'Week 6',                                                                 el: 'Εβδομάδα 6' },
        // ⚠ THE GREEK IS AI-DRAFTED AND AWAITS A NATIVE SPEAKER'S REVIEW (shown
        // to teachers since 2 Dec 2026, when the owner turned Greek on).
        'hub.mc.modal.delib':      { en: 'Discussion time before a team decision',                               el: 'Χρόνος συζήτησης πριν από την απόφαση της ομάδας' },
        'hub.mc.modal.info':       { en: 'Information',                                                            el: 'Τι βλέπει κάθε μαθητής' },
        'hub.mc.modal.weights':    { en: 'Leaderboard scoring',                                                    el: 'Τι μετράει ο πίνακας κατάταξης' },
        'hub.mc.modal.cefr':       { en: 'English level (CEFR)',                                                             el: 'Επίπεδο αγγλικών (CEFR)' },
        'hub.mc.modal.lockedNote': { en: 'With a research condition chosen, the condition decides Information, discussion time and leaderboard scoring.',
                                     el: 'Όταν έχει επιλεγεί ερευνητική συνθήκη, η συνθήκη ορίζει τι βλέπει κάθε μαθητής, τον χρόνο συζήτησης και τι μετράει ο πίνακας κατάταξης.' },
        'hub.mc.modal.cancel':     { en: 'Cancel',                                                                 el: 'Ακύρωση' },
        'hub.mc.modal.create':     { en: 'Create class',                                                           el: 'Δημιουργία τάξης' },

        // ── My Classes — Class screen (JS-generated: mcV2RenderClassScreen) ──
        'hub.mc.cls.noClass':       { en: 'No class selected',                                                       el: 'Δεν έχει επιλεγεί τάξη' },
        'hub.mc.cls.noClassDesc':   { en: 'Weeks, sessions, teams, and grading for a class are all managed here once you select one.',
                                      el: 'Οι εβδομάδες, τα μαθήματα, οι ομάδες και η βαθμολόγηση μιας τάξης βρίσκονται όλα εδώ, μόλις επιλέξετε μία.' },
        'hub.mc.cls.renderError':   { en: 'Could not render the Class screen.',                                      el: 'Δεν ήταν δυνατή η εμφάνιση της οθόνης τάξης.' },
        'hub.mc.cls.renderErrorHint': { en: 'Try reloading the page. If it keeps happening, report it to your administrator.', el: 'Ανανεώστε τη σελίδα. Αν συμβεί ξανά, ενημερώστε τον διαχειριστή.' },
        'hub.mc.cls.track':         { en: 'Track:',                                                                  el: 'Ειδικότητα:' },
        'hub.mc.cls.trackNotSet':   { en: 'Track not set',                                                           el: 'Δεν έχει οριστεί ειδικότητα' },
        'hub.mc.cls.trackBoth':     { en: 'Both (testing class)',                                                    el: 'Και τα δύο (δοκιμαστική τάξη)' },
        'hub.mc.cls.condNotSet':    { en: 'Condition not set',                                                       el: 'Δεν έχει οριστεί συνθήκη' },
        'hub.mc.cls.condSandbox':   { en: 'Testing sandbox · not assigned',                                          el: 'Δοκιμαστική τάξη · χωρίς συνθήκη' },
        'hub.mc.cls.resetSandbox':  { en: 'Reset sandbox',                                                           el: 'Επαναφορά δοκιμαστικής τάξης' },
        'hub.mc.cls.resetSandboxTip': { en: 'Wipe testing-sandbox sessions, responses, and analytics so the next demo starts clean.',
                                      el: 'Σβήνει τις συνεδρίες, τις απαντήσεις και τα αναλυτικά στοιχεία της δοκιμαστικής τάξης, ώστε η επόμενη δοκιμή να ξεκινά από την αρχή.' },
        'hub.mc.cls.classSettings': { en: 'Class settings',                                                          el: 'Ρυθμίσεις τάξης' },
        // Class-view tab strip (Overview · Teams · Session · Grading · Settings).
        'hub.mc.tab.overview':      { en: 'Overview',                                                                el: 'Επισκόπηση' },
        'hub.mc.tab.teams':         { en: 'Teams',                                                                   el: 'Ομάδες' },
        'hub.mc.tab.session':       { en: 'Session',                                                                 el: 'Μάθημα' },
        'hub.mc.tab.grading':       { en: 'Grading',                                                                 el: 'Βαθμολόγηση' },
        'hub.mc.tab.settings':      { en: 'Settings',                                                                el: 'Ρυθμίσεις' },
        'hub.mc.cls.testingTitle':  { en: 'Testing sandbox',                                                         el: 'Δοκιμαστική τάξη' },
        'hub.mc.cls.testingDesc':   { en: 'Behaves like a real class. Students sign in, you place them in teams — no codes.',
                                      el: 'Λειτουργεί σαν κανονική τάξη. Οι μαθητές συνδέονται και εσείς τους βάζετε σε ομάδες — χωρίς κωδικούς.' },
        'hub.mc.cls.runTitle':      { en: 'Run a session',                                                         el: 'Διεξαγωγή μαθήματος' },
        'hub.mc.cls.runIntro':      { en: 'The sandbox works like a real class — no codes for students. Four steps:',      el: 'Η δοκιμαστική τάξη λειτουργεί σαν κανονική — χωρίς κωδικούς για τους μαθητές. Τέσσερα βήματα:' },
        'hub.mc.cls.runStep1':      { en: 'Students <strong>sign in</strong> on the student login page.',           el: 'Οι μαθητές <strong>συνδέονται</strong> στη σελίδα σύνδεσης μαθητή.' },
        'hub.mc.cls.runStep2':      { en: 'Open the <strong>Teams</strong> tab → create teams, then drop each signed-in student into a team.', el: 'Ανοίξτε την καρτέλα <strong>Ομάδες</strong> → δημιουργήστε ομάδες και βάλτε κάθε συνδεδεμένο μαθητή σε μια ομάδα.' },
        'hub.mc.cls.runStep3':      { en: 'Pick a <strong>Research Condition</strong> below.',                       el: 'Επιλέξτε <strong>ερευνητική συνθήκη</strong> παρακάτω.' },
        'hub.mc.cls.runStep4':      { en: '<strong>Start a live session</strong> — students join their team automatically.', el: '<strong>Ξεκινήστε ένα ζωντανό μάθημα</strong> — οι μαθητές μπαίνουν αυτόματα στην ομάδα τους.' },
        'hub.mc.cls.testCode':      { en: 'Test code',                                                              el: 'Δοκιμαστικός κωδικός' },
        'hub.mc.cls.studentAccess': { en: 'Student app access',                                                      el: 'Πρόσβαση στην εφαρμογή μαθητών' },
        'hub.mc.cls.onWeek':        { en: 'The class is on',                                                      el: 'Η τάξη είναι στην' },
        'hub.mc.cls.weekN':         { en: 'Week {n}',                                                               el: 'Εβδομάδα {n}' },
        'hub.mc.cls.week0':         { en: 'Training',                                                      el: 'Εκπαίδευση' },
        'hub.mc.cls.unlockWeekN':   { en: 'Unlock Week {n}',                                                        el: 'Ξεκλείδωμα εβδομάδας {n}' },
        'hub.mc.cls.allWeeksUnlocked': { en: 'All {n} weeks unlocked',                                              el: 'Όλες οι {n} εβδομάδες είναι ανοιχτές' },
        'hub.mc.cls.teamOne':       { en: 'team',                                                                   el: 'ομάδα' },
        'hub.mc.cls.teamMany':      { en: 'teams',                                                                  el: 'ομάδες' },
        'hub.mc.cls.inClass':       { en: 'in the class',                                                        el: 'στην τάξη' },
        'hub.mc.cls.liveSession':   { en: 'Live session',                                                          el: 'Ζωντανό μάθημα' },
        'hub.mc.cls.started':       { en: 'started',                                                               el: 'ξεκίνησε' },
        'hub.mc.cls.noLiveSession': { en: 'No team is in a live session right now.',                               el: 'Καμία ομάδα δεν είναι σε ζωντανό μάθημα αυτή τη στιγμή.' },
        'hub.mc.cls.openLiveDash':  { en: 'Open live dashboard',                                                   el: 'Παρακολούθηση μαθήματος' },
        'hub.mc.cls.startLive':     { en: 'Start a live session',                                                  el: 'Έναρξη ζωντανού μαθήματος' },
        'hub.mc.cls.teamsHdr':      { en: 'Teams',                                                                 el: 'Ομάδες' },
        'hub.mc.cls.manageTeams':   { en: 'Manage teams',                                                          el: 'Διαχείριση ομάδων' },
        'hub.mc.cls.noTeamsYet':    { en: 'No teams. Open Manage teams to create one.',                        el: 'Δεν υπάρχουν ομάδες. Ανοίξτε τη «Διαχείριση ομάδων» για να δημιουργήσετε μία.' },
        'hub.mc.cls.teamFull':      { en: 'full',                                                                  el: 'πλήρης' },
        'hub.mc.cls.teamFallback':  { en: 'Team',                                                                  el: 'Ομάδα' },
        'hub.mc.cls.moreN':         { en: '+ {n} more',                                                            el: '+ {n} ακόμη' },
        'hub.mc.cls.gradingQueue':  { en: 'Grading queue',                                                         el: 'Αναφορές για βαθμολόγηση' },
        'hub.mc.cls.openGrading':   { en: 'Open grading',                                                          el: 'Άνοιγμα βαθμολόγησης' },
        'hub.mc.cls.cloudUnavail':  { en: 'Cloud storage unavailable',                                             el: 'Η αποθήκευση στο διαδίκτυο δεν είναι διαθέσιμη' },
        'hub.mc.cls.noSessionsGrade': { en: 'No sessions — nothing to grade.',                                 el: 'Κανένα μάθημα ακόμη — τίποτα για βαθμολόγηση.' },
        'hub.mc.cls.noPending':     { en: 'No pending submissions.',                                               el: 'Καμία αναφορά δεν περιμένει βαθμολόγηση.' },
        'hub.mc.cls.subOne':        { en: 'submission',                                                            el: 'αναφορά' },
        'hub.mc.cls.subMany':       { en: 'submissions',                                                           el: 'αναφορές' },
        'hub.mc.cls.waitingGrade':  { en: 'waiting to be graded.',                                                 el: 'σε αναμονή βαθμολόγησης.' },
        'hub.mc.cls.gradingLoadErr': { en: 'Could not load grading queue.',                                        el: 'Δεν ήταν δυνατή η φόρτωση της ουράς βαθμολόγησης.' },

        // ── My Classes — Session control sub-tab (JS-generated) ────────
        'hub.mc.session.pickClass': { en: 'Pick a class on the left to start a session.',                          el: 'Επιλέξτε μια τάξη στα αριστερά για να ξεκινήσετε μάθημα.' },
        'hub.mc.session.title':     { en: 'Session Control',                                                       el: 'Χειρισμός μαθήματος' },
        'hub.mc.session.subtitle':  { en: 'Start, monitor, lock, and end the session for the class',           el: 'Ξεκινήστε, παρακολουθήστε, κλειδώστε και ολοκληρώστε το μάθημα της τάξης' },
        'hub.mc.session.controlsFor': { en: 'Session controls for:',                                              el: 'Το μάθημα της τάξης:' },
        'hub.mc.session.none':      { en: 'No active session. Start a session below.',                            el: 'Δεν γίνεται μάθημα τώρα. Ξεκινήστε ένα μάθημα παρακάτω.' },
        'hub.mc.session.staleLocked': { en: 'The last session ended locked — start a new one below.',             el: 'Το τελευταίο μάθημα έληξε κλειδωμένο — ξεκινήστε νέο παρακάτω.' },
        'hub.mc.session.step1':     { en: '1. Select Scenario',                                                   el: '1. Επιλέξτε σενάριο' },
        'hub.mc.session.selectScenario': { en: 'Select Scenario',                                                 el: 'Επιλέξτε σενάριο' },
        'hub.mc.session.step2':     { en: '2. Set Timer',                                                         el: '2. Ορίστε τη διάρκεια' },
        'hub.mc.session.default45': { en: '45 min (default)',                                                     el: '45 λεπτά (προεπιλογή)' },
        'hub.mc.session.min':       { en: 'min',                                                                  el: 'λεπτά' },
        'hub.mc.session.start':     { en: 'Start Session',                                                        el: 'Έναρξη μαθήματος' },
        'hub.mc.session.started':   { en: 'Session started — students join automatically.',                      el: 'Το μάθημα ξεκίνησε — οι μαθητές μπαίνουν αυτόματα.' },
        // Starting a session for one class ENDS another class's live
        // session. It used to happen as a silent side effect; the teacher is
        // asked now, and a Greek-first teacher has to be able to read the
        // question before they answer it.
        // Calm and plain since the user test of 2 Dec 2026: the old "END …
        // locked out straight away" alarmed every tester. Same facts.
        'hub.mc.session.supersedeTitle':     { en: 'One live lesson at a time', el: 'Μόνο ένα ζωντανό μάθημα κάθε φορά' },
        'hub.mc.session.supersedeMsg':       { en: '{prior} is running a lesson now. Starting {new} ends that lesson: its students can no longer send work, and the work they have already sent is kept.',
                                               el: 'Η τάξη {prior} κάνει μάθημα τώρα. Αν ξεκινήσετε μάθημα για την τάξη {new}, το μάθημα εκείνο τελειώνει: οι μαθητές του δεν μπορούν πια να στείλουν εργασία, και ό,τι έχουν ήδη στείλει κρατιέται.' },
        // The Session tab of any other class says so before any click, and
        // opens the class that is running (hub.html mcOneLiveNoteHtml).
        'hub.mc.session.oneLive':            { en: 'One live lesson at a time. {prior} is running a lesson now; starting one here ends it.',
                                               el: 'Μόνο ένα ζωντανό μάθημα κάθε φορά. Η τάξη {prior} κάνει μάθημα τώρα· αν ξεκινήσετε μάθημα εδώ, εκείνο τελειώνει.' },
        'hub.mc.session.openLive':           { en: 'Open {prior}', el: 'Άνοιγμα: {prior}' },
        'hub.mc.session.supersedeOk':        { en: 'End it and start', el: 'Τερματισμός και έναρξη' },
        'hub.mc.session.supersedeCancelled': { en: 'Kept the live session running. Nothing was started.',
                                               el: 'Το ζωντανό μάθημα συνεχίζεται. Δεν ξεκίνησε τίποτα.' },
        // A session started on a class with NO teams admits nobody — students
        // are roster-placed, so with no team to land in they wait out the whole
        // lesson. The teacher is warned (not blocked: adding teams while the
        // session runs is a legitimate workflow), so the warning has to read in Greek.
        'hub.mc.session.noTeamsTitle':       { en: 'The class has no teams', el: 'Η τάξη δεν έχει ομάδες' },
        'hub.mc.session.noTeamsMsg':         { en: '{name} has no teams yet, so there is nothing for students to join — they will sit on the waiting screen. You can still add teams from the Teams tab once the session is running.',
                                               el: 'Η τάξη {name} δεν έχει ακόμη ομάδες, οπότε οι μαθητές δεν έχουν πού να μπουν — θα μείνουν στην οθόνη αναμονής. Μπορείτε να προσθέσετε ομάδες από την καρτέλα Ομάδες αφού ξεκινήσει το μάθημα.' },
        'hub.mc.session.noTeamsOk':          { en: 'Start anyway', el: 'Έναρξη παρ’ όλα αυτά' },
        'hub.mc.session.noTeamsCancelled':   { en: 'Nothing was started. Make the teams in the Teams tab first.',
                                               el: 'Δεν ξεκίνησε τίποτα. Φτιάξτε πρώτα τις ομάδες στην καρτέλα Ομάδες.' },
        'hub.mc.session.lockNow':   { en: 'Lock Session Now',                                                     el: 'Κλείδωμα μαθήματος τώρα' },
        'hub.mc.session.unlock':    { en: 'Unlock Session',                                                       el: 'Ξεκλείδωμα μαθήματος' },
        'hub.mc.session.end':       { en: 'End Session',                                                          el: 'Τέλος μαθήματος' },
        'hub.mc.session.openDashboard':       { en: 'Open live lesson',                                       el: 'Παρακολούθηση μαθήματος' },
        'hub.mc.session.openDashboard.title': { en: 'Opens the live lesson in a new tab',                     el: 'Ανοίγει την παρακολούθηση του μαθήματος σε νέα καρτέλα' },
        'hub.mc.session.weekN':     { en: 'Week {n}',                                                             el: 'Εβδομάδα {n}' },
        'hub.mc.session.libraryGroup': { en: 'Library — outside the six-week sequence',                           el: 'Βιβλιοθήκη — εκτός της σειράς των έξι εβδομάδων' },
        'hub.mc.session.errPickClass': { en: 'Please pick a class first',                                         el: 'Επιλέξτε πρώτα μια τάξη' },
        'hub.mc.session.endedPriorMsg': { en: 'Ended the previous live session for {name}.',                      el: 'Το προηγούμενο ζωντανό μάθημα της τάξης {name} τελείωσε.' },
        // The supersede update timed out or was rejected: the prior
        // class's doc may still be ACTIVE, so do not claim it was ended.
        'hub.mc.session.endedPriorUnconfirmed': { en: 'Could not confirm the previous live session for {name} was ended — its students may still be able to join and submit. Check your connection.',
                                                  el: 'Δεν επιβεβαιώθηκε ότι τελείωσε το προηγούμενο ζωντανό μάθημα της τάξης {name} — οι μαθητές της ίσως μπορούν ακόμη να μπουν και να στείλουν εργασία. Ελέγξτε τη σύνδεσή σας.' },
        'hub.mc.session.timeUpMsg':    { en: 'Session time is up — students are locked out.',                    el: 'Ο χρόνος του μαθήματος τελείωσε — το μάθημα κλείδωσε για τους μαθητές.' },
        'hub.mc.session.lockConfirmTitle': { en: 'Lock the session now?',                                        el: 'Κλείδωμα του μαθήματος τώρα;' },
        'hub.mc.session.lockConfirmMsg': { en: 'Students will not be able to submit their reports until you unlock again. Locking is what you want when class time is up — cancel if you fat-fingered the button.',
                                           el: 'Οι μαθητές δεν θα μπορούν να στείλουν τις αναφορές τους μέχρι να ξεκλειδώσετε ξανά. Το κλείδωμα χρειάζεται όταν τελειώνει η ώρα — πατήστε «Ακύρωση» αν πατήσατε το κουμπί κατά λάθος.' },
        'hub.mc.session.lockConfirmOk': { en: 'Lock',                                                            el: 'Κλείδωμα' },
        'hub.mc.session.lockedMsg':    { en: 'Session locked! Students can no longer submit.',                   el: 'Το μάθημα κλείδωσε! Οι μαθητές δεν μπορούν πια να στείλουν εργασία.' },
        'hub.mc.session.unlockedMsg':  { en: 'Session unlocked! Students can submit again.',                     el: 'Το μάθημα ξεκλείδωσε! Οι μαθητές μπορούν να στείλουν ξανά.' },
        'hub.mc.session.endConfirmTitle': { en: 'End the session?',                                           el: 'Να τελειώσει το μάθημα;' },
        'hub.mc.session.endConfirmMsg': { en: 'Ending the session will prevent any further submissions.',                    el: 'Όταν τελειώσει το μάθημα, οι μαθητές δεν θα μπορούν να στείλουν άλλη εργασία.' },
        'hub.mc.session.endConfirmOk': { en: 'End session',                                                      el: 'Τέλος μαθήματος' },
        'hub.mc.session.errSelectScenario': { en: 'Please select a scenario',                                     el: 'Επιλέξτε ένα σενάριο' },
        'hub.mc.session.locked':    { en: 'LOCKED',                                                               el: 'ΚΛΕΙΔΩΜΕΝΟ' },
        'hub.mc.session.active':    { en: 'ACTIVE',                                                               el: 'ΕΝΕΡΓΟ' },
        'hub.mc.session.autolockIn': { en: 'Auto-lock in',                                                        el: 'Αυτόματο κλείδωμα σε' },
        'hub.mc.session.lblScenario': { en: 'Scenario:',                                                          el: 'Σενάριο:' },
        'hub.mc.session.lblStarted': { en: 'Started:',                                                            el: 'Έναρξη:' },
        'hub.mc.session.lblDuration': { en: 'Duration:',                                                          el: 'Διάρκεια:' },

        // ── My Classes — Settings sub-tab (JS-generated) ───────────────
        'hub.mc.settings.pickClass': { en: 'Pick a class on the left to edit its settings.',                      el: 'Επιλέξτε μια τάξη στα αριστερά για να αλλάξετε τις ρυθμίσεις της.' },
        'hub.mc.settings.weekHdr':  { en: 'Curriculum week',                                                      el: 'Εβδομάδα προγράμματος' },
        'hub.mc.settings.weekHelp': { en: 'Which curriculum week students can access right now.',               el: 'Σε ποια εβδομάδα του προγράμματος έχουν πρόσβαση οι μαθητές αυτή τη στιγμή.' },
        'hub.mc.settings.weekHelpSandbox': { en: 'Sets which week a one-click live session opens with — sandbox students can access weeks up to the selected one, exactly like a real class.', el: 'Ορίζει με ποια εβδομάδα ξεκινά ένα μάθημα με ένα κλικ — οι μαθητές της δοκιμαστικής τάξης έχουν πρόσβαση μέχρι αυτή την εβδομάδα, ακριβώς όπως σε κανονική τάξη.' },
        'hub.mc.settings.guideHint': { en: 'How testing works',                                                  el: 'Πώς λειτουργεί η δοκιμή' },
        'hub.mc.settings.weekQPre': { en: 'Which curriculum week is',                                             el: 'Σε ποια εβδομάδα του προγράμματος βρίσκεται η τάξη' },
        'hub.mc.settings.weekQPost': { en: 'on right now?',                                                       el: 'αυτή τη στιγμή;' },
        'hub.mc.settings.sandboxNote': { en: 'Testing sandbox: behaves like a real class — students only see the selected week. The week also sets which scenario a one-click live session opens with.',
                                      el: 'Δοκιμαστική τάξη: λειτουργεί σαν κανονική τάξη — οι μαθητές βλέπουν μόνο την επιλεγμένη εβδομάδα. Η εβδομάδα ορίζει επίσης με ποιο σενάριο ξεκινά ένα μάθημα με ένα κλικ.' },
        'hub.mc.settings.condHdr':  { en: 'Research condition',                                                   el: 'Ερευνητική συνθήκη' },
        'hub.mc.settings.condHelp': { en: 'All teams in the class share the same condition.',                       el: 'Όλες οι ομάδες της τάξης έχουν την ίδια συνθήκη.' },
        'hub.mc.settings.condHelpSandbox': { en: 'All teams in the testing class share the same condition.',        el: 'Όλες οι ομάδες της δοκιμαστικής τάξης έχουν την ίδια συνθήκη.' },
        'hub.mc.settings.condDesc': { en: 'Assign the class to a MARS-VET research condition, or leave it unassigned.',
                                      el: 'Ορίστε για την τάξη μια ερευνητική συνθήκη του MARS-VET ή αφήστε την χωρίς συνθήκη.' },
        'hub.mc.settings.cond.arAsym':     { en: 'AR + Asymmetric',                                               el: 'AR + Ασύμμετρη' },
        'hub.mc.settings.cond.arAsymDesc': { en: 'Role-differentiated content',                                   el: 'Κάθε ρόλος βλέπει άλλο περιεχόμενο' },
        'hub.mc.settings.cond.arSym':      { en: 'AR + Symmetric',                                                el: 'AR + Συμμετρική' },
        'hub.mc.settings.cond.arSymDesc':  { en: 'Identical content',                                             el: 'Όλοι βλέπουν το ίδιο περιεχόμενο' },
        'hub.mc.settings.cond.paperAsym':  { en: 'Paper + Asymmetric',                                            el: 'Χαρτί + Ασύμμετρη' },
        'hub.mc.settings.cond.paperAsymDesc': { en: 'Printed cards, role-differentiated',                         el: 'Έντυπες κάρτες, κάθε ρόλος βλέπει άλλο περιεχόμενο' },
        'hub.mc.settings.cond.paperSym':   { en: 'Paper + Symmetric',                                             el: 'Χαρτί + Συμμετρική' },
        'hub.mc.settings.cond.paperSymDesc': { en: 'Printed cards, identical content',                            el: 'Έντυπες κάρτες, όλοι βλέπουν το ίδιο περιεχόμενο' },
        'hub.mc.settings.cond.notAssigned': { en: 'Not assigned',                                                 el: 'Δεν έχει οριστεί' },
        'hub.mc.settings.renameHdr': { en: 'Class name',                                                          el: 'Όνομα τάξης' },
        'hub.mc.settings.renameHelp': { en: 'Rename the class. Its research ID and condition are preserved.',    el: 'Αλλάξτε το όνομα της τάξης. Ο ερευνητικός κωδικός και η συνθήκη της μένουν ίδια.' },
        'hub.mc.settings.renameDesc': { en: 'Change how {name} is displayed. Condition assignment and pseudonymised research ID are preserved.',
                                      el: 'Αλλάξτε πώς εμφανίζεται η τάξη {name}. Η συνθήκη και ο ψευδωνυμοποιημένος ερευνητικός κωδικός μένουν ίδια.' },
        'hub.mc.settings.save':     { en: 'Save',                                                                 el: 'Αποθήκευση' },
        'hub.mc.settings.resetHdr': { en: 'Reset sandbox',                                                        el: 'Επαναφορά δοκιμαστικής τάξης' },
        'hub.mc.settings.resetHelp': { en: "Wipe the testing class's sessions, responses & analytics for a clean demo. Teams are kept.", el: 'Σβήνει τις συνεδρίες, τις απαντήσεις και τα αναλυτικά στοιχεία της δοκιμαστικής τάξης, για μια δοκιμή από την αρχή. Οι ομάδες μένουν.' },
        'hub.mc.settings.deleteHelp': { en: 'Remove the class from your list. Research data already collected is not affected.', el: 'Αφαιρεί την τάξη από τη λίστα σας. Τα ερευνητικά δεδομένα που έχουν ήδη συλλεχθεί δεν επηρεάζονται.' },
        'hub.mc.settings.resetDesc': { en: 'The Default Class is the built-in testing sandbox and cannot be deleted. Resetting wipes its test sessions, responses, and locally captured analytics so the next demo starts clean.',
                                      el: 'Η προεπιλεγμένη τάξη είναι η ενσωματωμένη δοκιμαστική τάξη και δεν διαγράφεται. Η επαναφορά σβήνει τις δοκιμαστικές συνεδρίες, τις απαντήσεις και τα αναλυτικά στοιχεία που κρατήθηκαν στη συσκευή, ώστε η επόμενη δοκιμή να ξεκινά από την αρχή.' },
        'hub.mc.settings.deleteHdr': { en: 'Delete Class',                                                        el: 'Διαγραφή τάξης' },
        'hub.mc.settings.deleteDesc': { en: 'Remove {name} from your class list. Historical research data already collected is not affected.',
                                      el: 'Αφαιρεί την τάξη {name} από τη λίστα τάξεών σας. Τα ερευνητικά δεδομένα που έχουν ήδη συλλεχθεί δεν επηρεάζονται.' },
        'hub.mc.settings.deleteBtn': { en: 'Delete the class',                                                 el: 'Διαγραφή της τάξης' },
        'hub.mc.settings.invalidWeek': { en: 'Invalid week',                                                      el: 'Μη έγκυρη εβδομάδα' },
        'hub.mc.settings.classNotFound': { en: 'Class not found',                                                 el: 'Η τάξη δεν βρέθηκε' },
        'hub.mc.settings.setToWeekN': { en: 'Set to Week {n}',                                                    el: 'Ορίστηκε η εβδομάδα {n}' },
        'hub.mc.settings.assignedTo': { en: 'Assigned to {cond}',                                                 el: 'Ορίστηκε η συνθήκη {cond}' },
        'hub.mc.settings.condCleared': { en: 'Condition cleared',                                                 el: 'Η συνθήκη αφαιρέθηκε' },
        // Clearing the class pin leaves existing teams (and their
        // students) in the arm they were stamped with. Say so, in both
        // languages: the old bare "cleared" read as "the class has left the
        // study", which it has not.
        'hub.mc.settings.condClearTitle': { en: 'Clear the class condition?',                                     el: 'Να αφαιρεθεί η συνθήκη της τάξης;' },
        'hub.mc.settings.condClearOk':    { en: 'Clear it',                                                       el: 'Αφαίρεση' },
        'hub.mc.settings.condKept':       { en: 'Condition unchanged.',                                           el: 'Η συνθήκη δεν άλλαξε.' },
        // Deliberation time (classes[i].deliberationSeconds).
        // ⚠ THE GREEK IS AI-DRAFTED AND AWAITS A NATIVE SPEAKER'S REVIEW (shown
        // to teachers since 2 Dec 2026, when the owner turned Greek on).
        'hub.mc.settings.delibHdr':       { en: 'Discussion time before a team decision',                       el: 'Χρόνος συζήτησης πριν από την απόφαση της ομάδας' },
        'hub.mc.settings.delibHelp':      { en: 'How long a team discusses before it can submit a group decision. It ends early once every teammate has suggested an answer.',
                                            el: 'Πόσο συζητά η ομάδα πριν μπορέσει να στείλει την απόφασή της. Τελειώνει νωρίτερα μόλις κάθε μέλος προτείνει μια απάντηση.' },
        'hub.mc.settings.delibHelpLocked': { en: "Set by the research condition above: while it is assigned, students use the study's 30 seconds, because the discussion window is part of the study design. Clear the research condition to change it here.",
                                            el: 'Τον ορίζει η ερευνητική συνθήκη παραπάνω: όσο ισχύει, οι μαθητές έχουν τα 30 δευτερόλεπτα της μελέτης, γιατί ο χρόνος συζήτησης είναι μέρος του σχεδιασμού της. Αφαιρέστε την ερευνητική συνθήκη για να τον αλλάξετε εδώ.' },
        'hub.mc.settings.delibTeamsArmed': { en: "Some teams in the class already carry a research arm, so their students keep the study's 30 seconds.",
                                            el: 'Ορισμένες ομάδες της τάξης έχουν ήδη ερευνητική συνθήκη, οπότε οι μαθητές τους έχουν τα 30 δευτερόλεπτα της μελέτης.' },
        'hub.mc.settings.delibOpt':       { en: '{n} seconds',                                                    el: '{n} δευτερόλεπτα' },
        'hub.mc.settings.delibOptDefault': { en: '{n} seconds (default)',                                         el: '{n} δευτερόλεπτα (προεπιλογή)' },
        'hub.mc.settings.delibInvalid':   { en: 'Invalid discussion time',                                      el: 'Μη έγκυρος χρόνος συζήτησης' },
        'hub.mc.settings.delibSet':       { en: 'Set to {n} seconds',                                             el: 'Ορίστηκαν {n} δευτερόλεπτα' },
        // Leaderboard scoring (classes[i].leaderboardWeights). A class
        // setting, not a research condition. The *Detail lines carry the
        // weights of LeaderboardSystem.WEIGHT_PRESETS in points of 100.
        // ⚠ THE GREEK IS AI-DRAFTED AND AWAITS A NATIVE SPEAKER'S REVIEW (shown
        // to teachers since 2 Dec 2026, when the owner turned Greek on).
        'hub.mc.settings.weightsHdr':     { en: 'Leaderboard scoring',                                            el: 'Τι μετράει ο πίνακας κατάταξης' },
        'hub.mc.settings.weightsHelp':    { en: 'How the team leaderboard weighs its three scored metrics, in points out of 100:',
                                            el: 'Πώς μοιράζει ο πίνακας κατάταξης των ομάδων τους 100 πόντους στα τρία πράγματα που μετράει:' },
        'hub.mc.settings.weightsHelpBonus': { en: 'Every option adds the same +15 for consensus. Students see the weights on their Performance Breakdown.',
                                            el: 'Κάθε επιλογή δίνει τους ίδιους +15 πόντους όταν η ομάδα συμφωνεί. Οι μαθητές βλέπουν πόσο μετράει το καθένα στην «Ανάλυση απόδοσης».' },
        'hub.mc.settings.weightsHelpLocked': { en: "Set by the research condition above: while it is assigned, teams are scored with the study's standard weights, because the leaderboard is part of the study design. Clear the research condition to change it here.",
                                            el: 'Ορίζεται από την ερευνητική συνθήκη παραπάνω: όσο ισχύει, οι ομάδες βαθμολογούνται με τα τυπικά βάρη της μελέτης, γιατί ο πίνακας κατάταξης είναι μέρος του σχεδιασμού της. Αφαιρέστε την ερευνητική συνθήκη για να το αλλάξετε εδώ.' },
        'hub.mc.settings.weightsTeamsArmed': { en: 'Some teams in the class already carry a research arm, so they are scored with the standard weights.',
                                            el: 'Ορισμένες ομάδες της τάξης έχουν ήδη ερευνητική συνθήκη, οπότε βαθμολογούνται με τα τυπικά βάρη.' },
        'hub.mc.settings.weights.default': { en: 'Standard (default)',                                            el: 'Τυπική (προεπιλογή)' },
        'hub.mc.settings.weights.writing': { en: 'Writing first',                                                 el: 'Πρώτα το γράψιμο' },
        'hub.mc.settings.weights.collaboration': { en: 'Collaboration first',                                     el: 'Πρώτα η συνεργασία' },
        'hub.mc.settings.weights.defaultDetail': { en: 'Standard: word count 35, turn balance 25, info sharing 25',
                                            el: 'Τυπική: αριθμός λέξεων 35, ισότιμη συμμετοχή 25, μοίρασμα πληροφοριών 25' },
        'hub.mc.settings.weights.writingDetail': { en: 'Writing first: word count 45, turn balance 20, info sharing 20',
                                            el: 'Πρώτα το γράψιμο: αριθμός λέξεων 45, ισότιμη συμμετοχή 20, μοίρασμα πληροφοριών 20' },
        'hub.mc.settings.weights.collaborationDetail': { en: 'Collaboration first: word count 25, turn balance 30, info sharing 30',
                                            el: 'Πρώτα η συνεργασία: αριθμός λέξεων 25, ισότιμη συμμετοχή 30, μοίρασμα πληροφοριών 30' },
        'hub.mc.settings.weightsInvalid': { en: 'Invalid leaderboard scoring',                                    el: 'Μη έγκυρη επιλογή για τον πίνακα κατάταξης' },
        'hub.mc.settings.weightsSetDefault': { en: 'Set to Standard',                                             el: 'Ορίστηκε: Τυπική' },
        'hub.mc.settings.weightsSetWriting': { en: 'Set to Writing first',                                        el: 'Ορίστηκε: Πρώτα το γράψιμο' },
        'hub.mc.settings.weightsSetCollaboration': { en: 'Set to Collaboration first',                            el: 'Ορίστηκε: Πρώτα η συνεργασία' },
        // CEFR level (classes[i].cefrLevel). A class setting, applied the
        // same way under every research condition, so never locked.
        // ⚠ THE GREEK IS AI-DRAFTED AND AWAITS A NATIVE SPEAKER'S REVIEW (shown
        // to teachers since 2 Dec 2026, when the owner turned Greek on).
        'hub.mc.settings.cefrHdr':        { en: 'English level (CEFR)',                                                     el: 'Επίπεδο αγγλικών (CEFR)' },
        'hub.mc.settings.cefrHelp':       { en: "The class's level of English. It decides which words the writing word bank offers and which writing supports open first: A1 and A2 start with the most help, B2 with the least. Students can still turn each support on or off. The level works the same way under every research condition, and every session records it.",
                                            el: 'Το επίπεδο αγγλικών της τάξης. Ορίζει ποιες λέξεις δίνονται για το γράψιμο και πόση βοήθεια στο γράψιμο είναι ανοιχτή από την αρχή: στα A1 και A2 η περισσότερη, στο B2 η λιγότερη. Οι μαθητές μπορούν πάντα να ανοίγουν ή να κλείνουν κάθε βοήθεια. Το επίπεδο λειτουργεί με τον ίδιο τρόπο σε κάθε ερευνητική συνθήκη και καταγράφεται σε κάθε συνεδρία.' },
        // The ordinary view's variants (item 2): no research condition named.
        'hub.mc.settings.cefrHelpPlain':  { en: "The class's level of English. It decides which words the writing word bank offers and which writing supports open first: A1 and A2 start with the most help, B2 with the least. Students can still turn each support on or off. Every session records it.",
                                            el: 'Το επίπεδο αγγλικών της τάξης. Ορίζει ποιες λέξεις δίνονται για το γράψιμο και πόση βοήθεια στο γράψιμο είναι ανοιχτή από την αρχή: στα A1 και A2 η περισσότερη, στο B2 η λιγότερη. Οι μαθητές μπορούν πάντα να ανοίγουν ή να κλείνουν κάθε βοήθεια. Καταγράφεται σε κάθε μάθημα.' },
        'hub.mc.settings.infoLockedPlain': { en: 'Fixed because the class is part of a research study.', el: 'Ορίζεται σταθερά επειδή η τάξη συμμετέχει σε ερευνητική μελέτη.' },
        'hub.mc.settings.cefr.A1':        { en: 'A1 (beginner)',                                                  el: 'A1 (στοιχειώδης γνώση)' },
        'hub.mc.settings.cefr.A2':        { en: 'A2 (elementary)',                                                el: 'A2 (βασική γνώση)' },
        'hub.mc.settings.cefr.B1':        { en: 'B1 (intermediate, default)',                                     el: 'B1 (μέτρια γνώση, προεπιλογή)' },
        'hub.mc.settings.cefr.B2':        { en: 'B2 (upper intermediate)',                                        el: 'B2 (καλή γνώση)' },
        'hub.mc.settings.cefrInvalid':    { en: 'Invalid English level',                                             el: 'Μη έγκυρο επίπεδο αγγλικών' },
        'hub.mc.settings.cefrSet':        { en: 'Set to {level}',                                                 el: 'Ορίστηκε: {level}' },
        // Information (classes[i].infoMode). A class setting, not a research
        // condition.
        // ⚠ THE GREEK IS AI-DRAFTED AND AWAITS A NATIVE SPEAKER'S REVIEW (shown
        // to teachers since 2 Dec 2026, when the owner turned Greek on).
        'hub.mc.settings.infoHdr':        { en: 'Information',                                                    el: 'Τι βλέπει κάθε μαθητής' },
        'hub.mc.settings.infoHelp':       { en: 'Role-divided: each role sees its own briefing and scene hotspots. Shared: every student sees the whole scenario.',
                                            el: 'Ανά ρόλο: κάθε ρόλος βλέπει τη δική του ενημέρωση και τα δικά του σημεία στη σκηνή. Τα ίδια για όλους: κάθε μαθητής βλέπει ολόκληρο το σενάριο.' },
        'hub.mc.settings.infoHelpLocked': { en: 'Set by the research condition above. Clear the research condition to change it here.',
                                            el: 'Ορίζεται από την ερευνητική συνθήκη παραπάνω. Αφαιρέστε την ερευνητική συνθήκη για να το αλλάξετε εδώ.' },
        'hub.mc.settings.infoTeamsArmed': { en: 'Some teams in the class already carry a research arm, and it decides what their students see.',
                                            el: 'Ορισμένες ομάδες της τάξης έχουν ήδη ερευνητική συνθήκη, και αυτή ορίζει τι βλέπουν οι μαθητές τους.' },
        'hub.mc.settings.info.role':      { en: 'Role-divided information',                                       el: 'Ανά ρόλο' },
        'hub.mc.settings.info.shared':    { en: 'Shared information',                                             el: 'Τα ίδια για όλους' },
        'hub.mc.settings.infoInvalid':    { en: 'Invalid information setting',                                    el: 'Μη έγκυρη ρύθμιση για το τι βλέπει κάθε μαθητής' },
        'hub.mc.settings.infoLocked':     { en: 'Set by the research condition.',                                 el: 'Ορίζεται από την ερευνητική συνθήκη.' },
        'hub.mc.settings.infoSetShared':  { en: 'Set to Shared information',                                      el: 'Ορίστηκε: τα ίδια για όλους' },
        'hub.mc.settings.infoSetRole':    { en: 'Set to Role-divided information',                                el: 'Ορίστηκε: ανά ρόλο' },
        'hub.mc.settings.condClearConfirm': {
            en: 'The class has {n} team(s) already in {cond}. Clearing only removes the class setting — those teams and their students STAY in that arm, and new teams will no longer inherit a class condition. Clear it anyway?',
            el: 'Η τάξη έχει ήδη {n} ομάδα(-ες) στη συνθήκη {cond}. Η αφαίρεση αλλάζει μόνο τη ρύθμιση της τάξης — αυτές οι ομάδες και οι μαθητές τους ΜΕΝΟΥΝ σε εκείνη τη συνθήκη, και οι νέες ομάδες δεν θα παίρνουν πια συνθήκη από την τάξη. Να αφαιρεθεί παρ’ όλα αυτά;'
        },
        // The ASSIGN side of the same control, which had no confirmation
        // at all even though it is the one that actually moves students
        // between cells of the 2x2.
        'hub.mc.settings.condChangeTitle': { en: 'Change the class’s research arm?',                           el: 'Αλλαγή της ερευνητικής συνθήκης της τάξης;' },
        'hub.mc.settings.condChangeOk':    { en: 'Change the arm',                                                el: 'Αλλαγή συνθήκης' },
        'hub.mc.settings.condChangeConfirm': {
            en: 'The class will move to {to}. {n} team(s) already in another arm will be restamped, and their students switch as soon as their device syncs.',
            el: 'Η τάξη θα περάσει στη συνθήκη {to}. {n} ομάδα(-ες) που είναι ήδη σε άλλη συνθήκη θα αλλάξουν, και οι μαθητές τους θα περάσουν σε αυτήν μόλις συγχρονιστεί η συσκευή τους.'
        },
        'hub.mc.settings.condChangeLive': {
            en: 'A session is LIVE on the class right now.',
            el: 'Η τάξη έχει ΖΩΝΤΑΝΟ μάθημα αυτή τη στιγμή.'
        },
        'hub.mc.settings.condClearedTeamsKeep': {
            en: 'Class condition cleared. {n} existing team(s) keep their arm — their students stay in it until you assign a new condition.',
            el: 'Η συνθήκη της τάξης αφαιρέθηκε. {n} ομάδα(-ες) κρατούν τη συνθήκη τους — οι μαθητές τους μένουν σε αυτήν μέχρι να ορίσετε νέα συνθήκη.'
        },
        'hub.mc.settings.enterName': { en: 'Please enter a name',                                                 el: 'Γράψτε ένα όνομα' },
        'hub.mc.settings.nameUnchanged': { en: 'Name is unchanged',                                               el: 'Το όνομα δεν άλλαξε' },
        'hub.mc.settings.nameExists': { en: 'A class with the same name already exists',                            el: 'Υπάρχει ήδη τάξη με αυτό το όνομα' },
        'hub.mc.settings.nameReserved': { en: '"Default Class" is reserved for the testing sandbox',             el: 'Το «Default Class» είναι δεσμευμένο για τη δοκιμαστική τάξη' },

        // ── My Classes: create-class modal validation ───────────────────
        'hub.mc.create.errNameRequired': { en: 'Class name is required.',                                         el: 'Το όνομα τάξης είναι υποχρεωτικό.' },
        'hub.mc.create.errNameExists':   { en: 'A class with the same name already exists.',                        el: 'Υπάρχει ήδη τάξη με αυτό το όνομα.' },
        'hub.mc.create.errNameReserved': { en: '"Default Class" is reserved for the built-in testing sandbox — pick another name.',
                                           el: 'Το «Default Class» είναι δεσμευμένο για την ενσωματωμένη δοκιμαστική τάξη — διαλέξτε άλλο όνομα.' },
        'hub.mc.create.errWeekRange':    { en: 'Starting week must be between 0 (training) and 6.',               el: 'Η εβδομάδα έναρξης πρέπει να είναι από 0 (εκπαίδευση) έως 6.' },
        // ⚠ THE GREEK IS AI-DRAFTED AND AWAITS A NATIVE SPEAKER'S REVIEW
        // (never rendered).
        'hub.mc.create.errDelibRange':   { en: 'Discussion time must be between 10 and 60 seconds.',            el: 'Ο χρόνος συζήτησης πρέπει να είναι από 10 έως 60 δευτερόλεπτα.' },
        'hub.mc.settings.renamedTo': { en: 'Renamed to "{name}"',                                                 el: 'Μετονομάστηκε σε «{name}»' },
        'hub.mc.settings.confirmDelete': { en: 'Delete "{name}"? The class cannot be restored. Submitted student work and analytics are kept for research.',
                                      el: 'Διαγραφή της τάξης «{name}»; Η τάξη δεν μπορεί να επανέλθει. Οι εργασίες που έστειλαν οι μαθητές και τα αναλυτικά στοιχεία κρατιούνται για την έρευνα.' },
        'hub.mc.settings.confirmDeletePlain': { en: 'Delete "{name}"? The class cannot be restored.', el: 'Διαγραφή της τάξης «{name}»; Η τάξη δεν μπορεί να επανέλθει.' },
        'hub.mc.settings.confirmDeleteLivePlain': { en: 'Delete "{name}"? A session is LIVE for the class — deleting ends it now and locks its students out, in the middle of whatever they are doing. The class cannot be restored.', el: 'Διαγραφή της τάξης «{name}»; Η τάξη έχει ΖΩΝΤΑΝΟ μάθημα — η διαγραφή το τελειώνει τώρα και οι μαθητές της χάνουν την πρόσβαση στη μέση της δουλειάς τους. Η τάξη δεν μπορεί να επανέλθει.' },
        'hub.mc.settings.confirmDeleteKept': { en: 'Your students’ saved work is kept. Its teams keep their students; to place them in another class, open that class’s Teams tab and press "Take all off", or "Take off the team" for one student.', el: 'Η αποθηκευμένη εργασία των μαθητών σας κρατιέται. Οι ομάδες της κρατούν τους μαθητές τους· για να τους βάλετε σε άλλη τάξη, ανοίξτε την καρτέλα «Ομάδες» εκείνης της τάξης και πατήστε «Αφαίρεση όλων», ή «Αφαίρεση από την ομάδα» για έναν μαθητή.' },
        'hub.mc.settings.cannotDeleteSandbox': { en: 'The Default Class is the built-in testing sandbox — use Reset sandbox instead.',
                                      el: 'Η προεπιλεγμένη τάξη είναι η ενσωματωμένη δοκιμαστική τάξη — χρησιμοποιήστε την «Επαναφορά δοκιμαστικής τάξης».' },
        // The delete-class confirm was English-only (title and button hard-coded
        // in hub.html); it now has keys, because it is the prompt that ends a
        // live lesson and a Greek-first teacher has to read it before answering.
        'hub.mc.settings.confirmDeleteTitle': { en: 'Delete class?', el: 'Διαγραφή τάξης;' },
        'hub.mc.settings.deleteOk':           { en: 'Delete',        el: 'Διαγραφή' },
        // Deleting a class with a LIVE session ends that session — the students
        // are locked out at once. Said up front, not reported afterwards.
        'hub.mc.settings.confirmDeleteLiveTitle': { en: 'End the live session and delete the class?',
                                      el: 'Να τελειώσει το ζωντανό μάθημα και να διαγραφεί η τάξη;' },
        'hub.mc.settings.confirmDeleteLive': { en: 'Delete "{name}"? A session is LIVE for the class — deleting ends it now and locks its students out, in the middle of whatever they are doing. The class cannot be restored. Submitted student work and analytics are kept for research.',
                                      el: 'Διαγραφή της τάξης «{name}»; Η τάξη έχει ΖΩΝΤΑΝΟ μάθημα — η διαγραφή το τελειώνει τώρα και οι μαθητές της χάνουν την πρόσβαση στη μέση της δουλειάς τους. Η τάξη δεν μπορεί να επανέλθει. Οι εργασίες που έστειλαν οι μαθητές και τα αναλυτικά στοιχεία κρατιούνται για την έρευνα.' },
        'hub.mc.settings.confirmDeleteLiveOk': { en: 'End it and delete', el: 'Τέλος μαθήματος και διαγραφή' },
        'hub.mc.settings.deleteSessionEndFailed': { en: 'The live session could NOT be ended, so the class was NOT deleted — deleting it now would leave the session running with no way to stop it. Check your connection and try again.',
                                      el: 'Το ζωντανό μάθημα ΔΕΝ τελείωσε, οπότε η τάξη ΔΕΝ διαγράφηκε — αν διαγραφόταν τώρα, το μάθημα θα έμενε ανοιχτό χωρίς τρόπο να σταματήσει. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.' },

        // ── My Classes — Grading sub-tab (JS-generated) ────────────────
        'hub.mc.grading.pickClass': { en: 'Pick a class on the left to grade its submissions.',                   el: 'Επιλέξτε μια τάξη στα αριστερά για να βαθμολογήσετε τις αναφορές της.' },
        'hub.mc.grading.titleFor':  { en: 'Grading for {name}',                                                   el: 'Βαθμολόγηση για {name}' },
        'hub.mc.grading.refresh':   { en: 'Refresh',                                                              el: 'Ανανέωση' },
        'hub.mc.grading.pending':   { en: 'Pending',                                                              el: 'Περιμένουν βαθμό' },
        'hub.mc.grading.graded':    { en: 'Graded',                                                               el: 'Βαθμολογημένες' },
        'hub.mc.grading.pickFirst': { en: 'Pick a class first.',                                                  el: 'Επιλέξτε πρώτα μια τάξη.' },
        'hub.mc.grading.cloudUnavail': { en: 'Submissions are unavailable — cloud storage is not configured.',    el: 'Οι αναφορές δεν είναι διαθέσιμες — δεν έχει ρυθμιστεί η αποθήκευση στο διαδίκτυο.' },
        'hub.mc.grading.noSessions': { en: 'No sessions found for the class.',                             el: 'Δεν βρέθηκαν μαθήματα για αυτή την τάξη.' },
        'hub.mc.grading.noSubs':    { en: 'No writing submissions.',                                          el: 'Καμία γραπτή αναφορά ακόμη.' },
        'hub.mc.grading.noPending': { en: 'No pending submissions to grade.',                                     el: 'Καμία αναφορά δεν περιμένει βαθμό.' },
        'hub.mc.grading.noGraded':  { en: 'No graded submissions.',                                           el: 'Καμία βαθμολογημένη αναφορά ακόμη.' },
        // The graded list was capped at ten with nothing saying so. The
        // cap stays (each entry carries a full report) but is now visible and
        // reversible, so a teacher can always tell how much they are looking
        // at and reach the rest.
        'hub.mc.grading.showingCount': { en: '{n} graded reports.',                                           el: '{n} βαθμολογημένες αναφορές.' },
        'hub.mc.grading.showingCountOne': { en: '1 graded report.',                                           el: '1 βαθμολογημένη αναφορά.' },
        'hub.mc.grading.showingSome':  { en: 'Showing the {shown} most recent of {n} graded reports.',        el: 'Εμφανίζονται οι {shown} πιο πρόσφατες από {n} βαθμολογημένες αναφορές.' },
        'hub.mc.grading.showingAll':   { en: 'Showing all {n} graded reports.',                               el: 'Εμφανίζονται και οι {n} βαθμολογημένες αναφορές.' },
        'hub.mc.grading.showAll':      { en: 'Show all',                                                      el: 'Εμφάνιση όλων' },
        'hub.mc.grading.showFewer':    { en: 'Show fewer',                                                    el: 'Εμφάνιση λιγότερων' },
        'hub.mc.grading.lblScenario': { en: 'Scenario:',                                                          el: 'Σενάριο:' },
        'hub.mc.grading.lblLocation': { en: 'Station:',                                                          el: 'Σταθμός:' },
        'hub.mc.grading.words':     { en: 'words',                                                                el: 'λέξεις' },
        'hub.mc.grading.unknownTime': { en: 'Unknown time',                                                       el: 'Άγνωστη ώρα' },
        'hub.mc.grading.unknown':   { en: 'Unknown',                                                              el: 'Άγνωστο' },
        'hub.mc.grading.noText':    { en: 'No text submitted',                                                    el: 'Δεν στάλθηκε κείμενο' },
        'hub.mc.grading.gradeBtn':  { en: 'Grade',                                                                el: 'Βαθμολόγηση' },
        'hub.mc.grading.gradedBadge': { en: 'Graded',                                                             el: 'Βαθμολογήθηκε' },
        // Expandable graded entries — review the submission + recorded
        // grade/feedback after the fact.
        'hub.mc.grading.review':    { en: 'Review',                                                               el: 'Προβολή' },
        'hub.mc.grading.lblSubmitted': { en: 'Submitted:',                                                        el: 'Υποβλήθηκε:' },
        'hub.mc.grading.lblFeedback': { en: 'Feedback:',                                                          el: 'Ανατροφοδότηση:' },
        'hub.mc.grading.noFeedback': { en: 'No feedback was recorded.',                                           el: 'Δεν καταγράφηκε ανατροφοδότηση.' },
        'hub.mc.grading.lblGradedAt': { en: 'Graded:',                                                            el: 'Βαθμολογήθηκε:' },
        'hub.mc.grading.loadError': { en: 'Submissions could not be loaded. Please refresh and try again.',       el: 'Δεν ήταν δυνατή η φόρτωση των αναφορών. Ανανεώστε τη σελίδα και δοκιμάστε ξανά.' },
        // ── The grading mirror ────────────────────────────────────────────
        // The card showed a report and a suggested percentage and nothing
        // else. Checking that suggestion meant remembering, unaided, the right
        // answer to every one of twelve-to-twenty-five blanks, for twelve
        // locations, in two specialisations. The strings below label the authored
        // answer key now shown beside the report.
        'hub.mc.grading.mirrorTitle':   { en: 'Report and answer key',
                                          el: 'Αναφορά και σωστές απαντήσεις' },
        'hub.mc.grading.mirrorReport':  { en: "Team's report",
                                          el: 'Η αναφορά της ομάδας' },
        'hub.mc.grading.mirrorKey':     { en: 'Answer key',
                                          el: 'Σωστές απαντήσεις' },
        'hub.mc.grading.mirrorField':   { en: 'Field',
                                          el: 'Πεδίο' },
        'hub.mc.grading.mirrorTeamWrote': { en: 'Team wrote',
                                            el: 'Η ομάδα έγραψε' },
        'hub.mc.grading.mirrorExpected': { en: 'Expected',
                                           el: 'Αναμενόμενο' },
        // Marks, spelled out for the screen reader as well as drawn. A
        // red/green pair is the one distinction a colour-blind teacher cannot
        // make, and in the grading mirror the distinction decides marks.
        'hub.mc.grading.mirrorCorrect': { en: 'Correct',
                                          el: 'Σωστό' },
        'hub.mc.grading.mirrorWrong':   { en: 'Does not match',
                                          el: 'Δεν ταιριάζει' },
        'hub.mc.grading.mirrorBlank':   { en: 'Left blank',
                                          el: 'Έμεινε κενό' },
        'hub.mc.grading.mirrorOpen':    { en: 'Open — no single correct answer',
                                          el: 'Ανοιχτό — δεν υπάρχει μία σωστή απάντηση' },
        'hub.mc.grading.mirrorUnknown': { en: 'Not checked',
                                          el: 'Δεν ελέγχθηκε' },
        'hub.mc.grading.mirrorTally':   { en: '{correct} correct · {wrong} do not match · {blank} left blank, of {total} checked answers',
                                          el: '{correct} σωστές · {wrong} δεν ταιριάζουν · {blank} κενές, από {total} ελεγμένες απαντήσεις' },
        // Shown when the report predates a template edit: the answers are
        // still worth showing, but they cannot be lined up blank by blank, and
        // a key sitting next to no values must say why rather than look broken.
        'hub.mc.grading.mirrorUnaligned': { en: 'The report does not match the current template, so the team’s answers could not be lined up blank by blank. The expected answers are shown below.',
                                            el: 'Η αναφορά δεν ταιριάζει με το τρέχον πρότυπο, οπότε οι απαντήσεις της ομάδας δεν μπόρεσαν να αντιστοιχιστούν κενό προς κενό. Οι σωστές απαντήσεις φαίνονται παρακάτω.' },
        'hub.mc.grading.mirrorNoKey':   { en: 'The scenario has no authored answer key, so there is nothing to check the report against.',
                                          el: 'Αυτό το σενάριο δεν έχει καταχωρημένες σωστές απαντήσεις, οπότε δεν υπάρχει κάτι για να ελεγχθεί η αναφορά.' },
        // Weeks 4-6 are free prose by design. The HIGH answer key used to
        // be rendered against them anyway, every row "?", above a note blaming
        // a template mismatch; nothing said the students were never shown a
        // template. Say what is actually true of the week.
        'hub.mc.grading.mirrorLowScaffold': { en: 'The week runs with light writing help: the team wrote free prose, with no template and no blanks to fill. No answer key applies, so grade the report on its own terms.',
                                          el: 'Η εβδομάδα έχει λίγη βοήθεια στο γράψιμο: η ομάδα έγραψε ελεύθερο κείμενο, χωρίς πρότυπο και χωρίς κενά. Δεν υπάρχουν σωστές απαντήσεις για σύγκριση, οπότε βαθμολογήστε την αναφορά όπως είναι.' },
        // The four session controls when the write did not reach the
        // server. Each names the state the CLASS is actually in, because that
        // is the thing the teacher has to act on: whether students can join,
        // submit, or are locked out right now.
        'hub.mc.session.startUnconfirmed': { en: 'The session was not published, so students cannot join yet. Check your connection and press Start again — the code stays the same.',
                                             el: 'Το μάθημα δεν δημοσιεύτηκε, οπότε οι μαθητές δεν μπορούν ακόμη να μπουν. Ελέγξτε τη σύνδεσή σας και πατήστε ξανά «Έναρξη» — ο κωδικός μένει ο ίδιος.' },
        'hub.mc.session.lockFailed':   { en: 'The session was NOT locked — students can still submit. Check your connection and try again.',
                                         el: 'Το μάθημα ΔΕΝ κλείδωσε — οι μαθητές μπορούν ακόμη να στείλουν εργασία. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.' },
        'hub.mc.session.unlockFailed': { en: 'The session was NOT unlocked — students still cannot submit. Check your connection and try again.',
                                         el: 'Το μάθημα ΔΕΝ ξεκλείδωσε — οι μαθητές ακόμη δεν μπορούν να στείλουν εργασία. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.' },
        'hub.mc.session.endFailed':    { en: 'The session was NOT ended — students can still join and submit. Check your connection and press End again.',
                                         el: 'Το μάθημα ΔΕΝ τελείωσε — οι μαθητές μπορούν ακόμη να μπουν και να στείλουν εργασία. Ελέγξτε τη σύνδεσή σας και πατήστε ξανά «Τέλος μαθήματος».' },
        'hub.mc.session.endedMsg':     { en: 'Session ended. Final submissions recorded.',
                                         el: 'Το μάθημα τελείωσε. Οι τελικές αναφορές καταγράφηκαν.' },
        'hub.mc.session.noClassId':    { en: 'The class has no research ID on the current device, so students could not join the session. Open Settings for the class and re-save it (or start the session from the device where the class was created), then press Start again.',
                                         el: 'Η τάξη δεν έχει ερευνητικό κωδικό σε αυτή τη συσκευή, οπότε οι μαθητές δεν μπόρεσαν να μπουν στο μάθημα. Ανοίξτε τις Ρυθμίσεις της τάξης και αποθηκεύστε την ξανά (ή ξεκινήστε το μάθημα από τη συσκευή όπου δημιουργήθηκε η τάξη) και πατήστε ξανά «Έναρξη».' },
        'hub.admin.revokeSweepFail':   { en: 'Access was revoked for the visible account, but the same email has other sign-ins that could not be revoked. Revoke again once your connection recovers.',
                                         el: 'Η πρόσβαση ανακλήθηκε για τον λογαριασμό που φαίνεται, αλλά το ίδιο e-mail έχει κι άλλες συνδέσεις που δεν ανακλήθηκαν. Ανακαλέστε ξανά μόλις επανέλθει η σύνδεση.' },

        // The two ways saving a team grade can end badly. Both were
        // reachable before and neither had a Greek string; the timeout case
        // had no string at all, because the code could not detect it.
        'hub.mc.grading.saveFail':  { en: 'The grade could not be saved. Please try again.',
                                      el: 'Δεν ήταν δυνατή η αποθήκευση του βαθμού. Δοκιμάστε ξανά.' },
        'hub.mc.grading.saveTimeoutTitle': { en: 'Grade not confirmed',
                                             el: 'Ο βαθμός δεν επιβεβαιώθηκε' },
        'hub.mc.grading.saveTimeout': { en: 'The grade for {team} has not been saved yet — the connection is not responding. Keep the tab open and it will finish saving on its own once you are back online. If you close the tab now the grade is lost and you will have to enter it again.',
                                        el: 'Ο βαθμός της ομάδας {team} δεν έχει αποθηκευτεί ακόμη — η σύνδεση δεν αποκρίνεται. Κρατήστε την καρτέλα ανοιχτή και η αποθήκευση θα ολοκληρωθεί μόνη της μόλις επανέλθει η σύνδεση. Αν κλείσετε την καρτέλα τώρα, ο βαθμός χάνεται και θα πρέπει να τον γράψετε ξανά.' },

        // ── My Classes — Teams sub-tab (JS-generated empty states) ─────
        'hub.mc.teams.pickClass':   { en: 'Pick a class on the left to manage its teams.',                        el: 'Επιλέξτε μια τάξη στα αριστερά για να διαχειριστείτε τις ομάδες της.' },
        'hub.mc.teams.notLoaded':   { en: 'Team manager not loaded.',                                             el: 'Η διαχείριση ομάδων δεν φορτώθηκε.' },
        // There is deliberately NO manual role-reassign control: the four
        // roles rotate on their own each week (js/role-rotation.js), so the
        // hint tells teachers that up front instead of letting them hunt the
        // Teams pane for a button that does not exist.
        'hub.mc.teams.roleRotationHint': { en: 'Students pick their role in the app each week — roles already played are greyed out, so everyone takes every role across the cycle without anything to reassign by hand.',
                                           el: 'Οι μαθητές διαλέγουν τον ρόλο τους στην εφαρμογή κάθε εβδομάδα — οι ρόλοι που έχουν ήδη παίξει εμφανίζονται γκρι, ώστε όλοι να περάσουν από όλους τους ρόλους χωρίς να τους αναθέσετε εσείς.' },

        // ── Content Library tab (frame) ────────────────────────────────
        'hub.cl.title':            { en: 'Content Library',                                                        el: 'Βιβλιοθήκη περιεχομένου' },
        'hub.cl.intro':            { en: 'Author scenarios and generate printable classroom materials.',           el: 'Δημιουργήστε σενάρια και έντυπο υλικό για την τάξη.' },
        'hub.cl.subtab.scenarios': { en: 'Scenario editor',                                                              el: 'Επεξεργαστής σεναρίων' },
        'hub.cl.subtab.subjects':  { en: 'Subjects',                                                               el: 'Ειδικότητες' },
        'hub.cl.subtab.print':     { en: 'Print Materials',                                                        el: 'Υλικό εκτύπωσης' },
        'hub.cl.library':          { en: 'Library',                                                                el: 'Βιβλιοθήκη' },

        // ── Subjects manager (registry of specializations) ─────────────
        'hub.subj.title':          { en: 'Subjects',                                                               el: 'Ειδικότητες' },
        'hub.subj.intro':          { en: "Subjects are the specializations students pick on the app's first screen. Create one here, then author its scenarios in the Scenarios tab — no code needed.",
                                     el: 'Οι ειδικότητες είναι αυτό που διαλέγουν οι μαθητές στην πρώτη οθόνη της εφαρμογής (εκεί λέγεται «μάθημα»). Δημιουργήστε μία εδώ και μετά γράψτε τα σενάριά της στην καρτέλα Σενάρια — χωρίς κώδικα.' },
        'hub.subj.intro2':         { en: 'The two built-in subjects are part of the research curriculum and cannot be edited. Subjects you create are visible to every teacher and appear in the student app as soon as they have a published scenario.',
                                     el: 'Οι δύο ενσωματωμένες ειδικότητες ανήκουν στο ερευνητικό πρόγραμμα και δεν αλλάζουν. Οι ειδικότητες που δημιουργείτε φαίνονται σε όλους τους εκπαιδευτικούς και εμφανίζονται στην εφαρμογή των μαθητών μόλις αποκτήσουν δημοσιευμένο σενάριο.' },
        'hub.subj.newBtn':         { en: '+ New subject',                                                          el: '+ Νέα ειδικότητα' },
        'hub.subj.editor.createTitle': { en: 'New subject',                                                        el: 'Νέα ειδικότητα' },
        'hub.subj.editor.editTitle':   { en: 'Edit subject',                                                       el: 'Επεξεργασία ειδικότητας' },
        'hub.subj.f.nameEn':       { en: 'Name (English)',                                                         el: 'Όνομα (αγγλικά)' },
        'hub.subj.f.nameEl':       { en: 'Name (Greek)',                                                           el: 'Όνομα (ελληνικά)' },
        'hub.subj.ph.nameEn':      { en: 'e.g. Automotive Service',                                                el: 'π.χ. Automotive Service' },
        'hub.subj.ph.nameEl':      { en: 'e.g. Συντήρηση Αυτοκινήτων',                                             el: 'π.χ. Συντήρηση Αυτοκινήτων' },
        'hub.subj.f.shortCode':    { en: 'Short code (tag on scenario cards)',                                     el: 'Σύντομος κωδικός (ετικέτα στις κάρτες σεναρίων)' },
        'hub.subj.f.trackColor':   { en: 'Subject color',                                                            el: 'Χρώμα ειδικότητας' },
        'hub.subj.f.active':       { en: "Visible in the student app's subject picker",                            el: 'Φαίνεται στην επιλογή μαθήματος της εφαρμογής μαθητών' },
        'hub.subj.btn.cancel':     { en: 'Cancel',                                                                 el: 'Ακύρωση' },
        'hub.subj.btn.save':       { en: 'Save subject',                                                           el: 'Αποθήκευση ειδικότητας' },
        'hub.subj.btn.edit':       { en: 'Edit',                                                                   el: 'Επεξεργασία' },
        'hub.subj.btn.delete':     { en: 'Delete',                                                                 el: 'Διαγραφή' },
        'hub.subj.tag.builtin':    { en: 'Built-in',                                                               el: 'Ενσωματωμένη' },
        'hub.subj.trainingChip':   { en: 'Training',                                                                  el: 'Εκπαίδευση' },
        'hub.subj.tag.hidden':     { en: 'Hidden from students',                                                   el: 'Κρυφή από τους μαθητές' },
        'hub.subj.err.nameEn':     { en: 'English name is required.',                                              el: 'Το αγγλικό όνομα είναι υποχρεωτικό.' },
        'hub.subj.err.nameEl':     { en: 'Greek name is required — students see both languages.',                  el: 'Το ελληνικό όνομα είναι υποχρεωτικό — οι μαθητές βλέπουν και τις δύο γλώσσες.' },
        'hub.subj.err.shortCode':  { en: 'Short code needs 2–6 letters/numbers.',                                  el: 'Ο σύντομος κωδικός χρειάζεται 2–6 γράμματα/ψηφία.' },
        'hub.subj.err.trackColor': { en: 'Pick a track color.',                                                    el: 'Διαλέξτε χρώμα ειδικότητας.' },
        // The English name field builds the subject id, and slugifyId is
        // Latin-only. A Greek name there yields no id, and the case used to be
        // reported as a clash with a built-in subject, which it never was.
        'hub.subj.err.nameEnLatin': { en: 'The English name needs Latin letters — it is what builds the subject id. Keep the Greek name in the Greek field.',
                                    el: 'Το αγγλικό όνομα χρειάζεται λατινικούς χαρακτήρες — από αυτό φτιάχνεται ο κωδικός της ειδικότητας. Το ελληνικό όνομα μπαίνει στο ελληνικό πεδίο.' },
        'hub.subj.err.reserved':   { en: 'That name clashes with a built-in subject. Choose another.',             el: 'Το όνομα συμπίπτει με ενσωματωμένη ειδικότητα. Διαλέξτε άλλο.' },
        'hub.subj.err.exists':     { en: 'A subject with the same name already exists.',                             el: 'Υπάρχει ήδη ειδικότητα με αυτό το όνομα.' },
        'hub.subj.err.save':       { en: 'Could not save: ',                                                       el: 'Αποτυχία αποθήκευσης: ' },
        'hub.subj.err.saveTimeout': { en: 'Not saved yet — the connection is not responding. Keep the tab open and it will finish saving once you are back online; if you close the tab now the subject may be lost.',
                                      el: 'Δεν αποθηκεύτηκε ακόμη — η σύνδεση δεν αποκρίνεται. Κρατήστε την καρτέλα ανοιχτή και η αποθήκευση θα ολοκληρωθεί μόλις επανέλθει η σύνδεση· αν κλείσετε την καρτέλα τώρα, η ειδικότητα μπορεί να χαθεί.' },
        'hub.subj.err.delete':     { en: 'Could not delete: ',                                                     el: 'Αποτυχία διαγραφής: ' },
        'hub.subj.err.deleteTimeout': { en: 'Not deleted yet — the connection is not responding. Keep the tab open and the delete will finish once you are back online; if you close the tab now the subject stays.',
                                        el: 'Δεν διαγράφηκε ακόμη — η σύνδεση δεν αποκρίνεται. Κρατήστε την καρτέλα ανοιχτή και η διαγραφή θα ολοκληρωθεί μόλις επανέλθει η σύνδεση· αν κλείσετε την καρτέλα τώρα, η ειδικότητα μένει.' },
        'hub.subj.saved':          { en: 'Subject saved. It appears in the student app once a scenario is published for it.',
                                     el: 'Η ειδικότητα αποθηκεύτηκε. Εμφανίζεται στην εφαρμογή μαθητών μόλις δημοσιευτεί σενάριο γι’ αυτήν.' },
        'hub.subj.savedLocal':     { en: 'Subject saved locally (cloud not configured).',                          el: 'Η ειδικότητα αποθηκεύτηκε μόνο σε αυτή τη συσκευή (δεν έχει ρυθμιστεί η αποθήκευση στο διαδίκτυο).' },
        'hub.subj.deleted':        { en: 'Subject deleted.',                                                       el: 'Η ειδικότητα διαγράφηκε.' },
        'hub.subj.confirmDelete':  { en: 'Delete the subject?',                                                 el: 'Διαγραφή της ειδικότητας;' },
        'hub.subj.deleteTitle':    { en: 'Delete subject?',                                                        el: 'Διαγραφή ειδικότητας;' },
        'hub.subj.deleteOk':       { en: 'Delete',                                                                 el: 'Διαγραφή' },
        'hub.subj.confirmDeleteWithScenarios': {
            en: 'The subject has published scenarios — students will lose access to them. Consider unticking "Visible in the student app" instead. Delete anyway?',
            el: 'Η ειδικότητα έχει δημοσιευμένα σενάρια — οι μαθητές θα χάσουν την πρόσβαση σε αυτά. Μπορείτε αντί γι’ αυτό να βγάλετε το σημάδι από το «Φαίνεται στην επιλογή μαθήματος». Διαγραφή παρ’ όλα αυτά;' },

        // ── Scene Builder (low-code AR observation scenes) ─────────────
        'hub.cl.subtab.sceneBuilder': { en: 'Scene Builder',                                       el: 'Δημιουργός σκηνών' },
        'hub.sb.title':            { en: 'Scene Builder',                                          el: 'Δημιουργός σκηνών' },
        'hub.sb.intro':            { en: 'Turn a workplace photo or diagram into an interactive AR observation scene: upload the image, click to place numbered hotspots, and decide which roles see each one. Students tap the hotspots to log observations — exactly like the built-in scenes.',
                                     el: 'Μετατρέψτε μια φωτογραφία ή ένα διάγραμμα χώρου εργασίας σε διαδραστική σκηνή παρατήρησης AR: ανεβάστε την εικόνα, κάντε κλικ για να τοποθετήσετε αριθμημένα σημεία και ορίστε ποιοι ρόλοι βλέπουν το καθένα. Οι μαθητές αγγίζουν τα σημεία για να καταγράψουν παρατηρήσεις — ακριβώς όπως στις ενσωματωμένες σκηνές.' },
        'hub.sb.f.scenario':       { en: 'Scenario',                                               el: 'Σενάριο' },
        'hub.sb.f.location':       { en: 'Location (station)',                                     el: 'Σταθμός' },
        'hub.sb.gdpr':             { en: 'Photos must not show identifiable people (faces, name tags) or personal data (licence plates, customer documents). The image is stored inside the scene record and is visible to every student; deleting the scene permanently deletes the image.',
                                     el: 'Οι φωτογραφίες δεν πρέπει να δείχνουν ανθρώπους που αναγνωρίζονται (πρόσωπα, καρτελάκια με ονόματα) ή προσωπικά δεδομένα (πινακίδες αυτοκινήτων, έγγραφα πελατών). Η εικόνα αποθηκεύεται μέσα στη σκηνή και τη βλέπουν όλοι οι μαθητές· η διαγραφή της σκηνής διαγράφει οριστικά και την εικόνα.' },
        'hub.sb.btn.upload':       { en: 'Upload photo / diagram',                                 el: 'Ανέβασμα φωτογραφίας / διαγράμματος' },
        // Scene library: whole drawn scenes picked in place of a photo
        'hub.sb.btn.library':      { en: 'Choose from scene library',                              el: 'Επιλογή από τη βιβλιοθήκη σκηνών' },
        'hub.sb.libraryMeta':      { en: 'scene library',                                          el: 'βιβλιοθήκη σκηνών' },
        'hub.sb.lib.title':        { en: 'Scene library',                                          el: 'Βιβλιοθήκη σκηνών' },
        'hub.sb.lib.hint':         { en: 'Pick a scene. You place the hotspots yourself, as on a photo.',
                                     el: 'Διαλέξτε μια σκηνή. Τα σημεία τα τοποθετείτε εσείς, όπως σε μια φωτογραφία.' },
        'hub.sb.lib.version':      { en: 'Version',                                                el: 'Εκδοχή' },
        'hub.sb.lib.normal':       { en: 'Normal',                                                 el: 'Κανονική' },
        'hub.sb.lib.fault':        { en: 'With a fault',                                           el: 'Με βλάβη' },
        'hub.sb.lib.close':        { en: 'Close',                                                  el: 'Κλείσιμο' },
        'hub.sb.lib.loading':      { en: 'Loading scenes…',                                        el: 'Φόρτωση σκηνών…' },
        'hub.sb.lib.error':        { en: 'The scene library could not be loaded. Check the connection and try again.',
                                     el: 'Δεν ήταν δυνατή η φόρτωση της βιβλιοθήκης σκηνών. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.' },
        'hub.sb.err.pickTargetLib': { en: 'Select a scenario and a location first, then choose a scene.',
                                     el: 'Επιλέξτε πρώτα σενάριο και σταθμό και μετά διαλέξτε σκηνή.' },
        // Objects on the picture (the object pool, js/object-pool.js).
        'hub.sb.mode.label':       { en: 'What you edit on the picture',                           el: 'Τι αλλάζετε στην εικόνα' },
        'hub.sb.mode.hotspots':    { en: 'Hotspots',                                               el: 'Σημεία' },
        'hub.sb.mode.objects':     { en: 'Objects',                                                el: 'Αντικείμενα' },
        'hub.sb.obj.hint':         { en: 'Drag an object onto the picture, or click it to put it in the middle. Drag a placed object to move it and pull its blue corner to resize it.',
                                     el: 'Σύρετε ένα αντικείμενο πάνω στην εικόνα ή κάντε κλικ για να μπει στη μέση. Σύρετε ένα αντικείμενο της εικόνας για να το μετακινήσετε και τραβήξτε τη μπλε γωνία του για να αλλάξετε το μέγεθός του.' },
        'hub.sb.obj.poolLabel':    { en: 'Objects you can add',                                    el: 'Αντικείμενα που μπορείτε να προσθέσετε' },
        'hub.sb.obj.groups':       { en: 'Subjects',                                               el: 'Θεματικές ενότητες' },
        'hub.sb.obj.groupAll':     { en: 'All',                                                    el: 'Όλα' },
        'hub.sb.obj.search':       { en: 'Find an object',                                         el: 'Αναζήτηση αντικειμένου' },
        'hub.sb.obj.searchPh':     { en: 'Type a name in English or Greek',                        el: 'Γράψτε ένα όνομα στα αγγλικά ή στα ελληνικά' },
        'hub.sb.obj.searchNone':   { en: 'No object matches “{q}”. Try another word.',             el: 'Κανένα αντικείμενο δεν ταιριάζει με «{q}». Δοκιμάστε άλλη λέξη.' },
        'hub.sb.obj.searchNoneGroup': { en: 'No object in the chosen subject matches “{q}”. Choose All to search every subject.',
                                     el: 'Κανένα αντικείμενο της ενότητας που διαλέξατε δεν ταιριάζει με «{q}». Διαλέξτε «Όλα» για να ψάξετε σε όλες τις ενότητες.' },
        'hub.sb.obj.loading':     { en: 'Loading objects…',                                       el: 'Φόρτωση αντικειμένων…' },
        'hub.sb.obj.error':        { en: 'The objects could not be loaded. Check the connection and try again.',
                                     el: 'Δεν ήταν δυνατή η φόρτωση των αντικειμένων. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.' },
        'hub.sb.obj.pick':         { en: 'Click an object on the picture to change its motion or size.',
                                     el: 'Κάντε κλικ σε ένα αντικείμενο της εικόνας για να αλλάξετε την κίνηση ή το μέγεθός του.' },
        'hub.sb.obj.note':         { en: 'The motion is part of the picture, so every class sees it. Devices set to reduce motion, and printouts, show it still.',
                                     el: 'Η κίνηση είναι μέρος της εικόνας, οπότε τη βλέπει κάθε τάξη. Οι συσκευές με μειωμένη κίνηση και οι εκτυπώσεις τη δείχνουν ακίνητη.' },
        'hub.sb.obj.motion':       { en: 'Motion',                                                 el: 'Κίνηση' },
        'hub.sb.obj.m.none':       { en: 'No motion',                                              el: 'Χωρίς κίνηση' },
        'hub.sb.obj.m.blink':      { en: 'Blink',                                                  el: 'Αναβόσβημα' },
        'hub.sb.obj.m.pulse':      { en: 'Pulse',                                                  el: 'Παλμός' },
        'hub.sb.obj.m.spin':       { en: 'Spin',                                                   el: 'Περιστροφή' },
        'hub.sb.obj.m.sway':       { en: 'Sway',                                                   el: 'Ταλάντευση' },
        'hub.sb.obj.m.drip':       { en: 'Drip',                                                   el: 'Στάξιμο' },
        'hub.sb.obj.m.steam':      { en: 'Steam',                                                  el: 'Ατμός' },
        'hub.sb.obj.m.bubbles':    { en: 'Bubbles',                                                el: 'Φυσαλίδες' },
        'hub.sb.obj.size':         { en: 'Size',                                                   el: 'Μέγεθος' },
        'hub.sb.obj.remove':       { en: 'Remove object',                                          el: 'Αφαίρεση αντικειμένου' },
        'hub.sb.obj.aria':         { en: '{name}: drag to move it, arrow keys move it, + and − resize it, Delete removes it',
                                     el: '{name}: σύρετε για να το μετακινήσετε· τα βέλη το μετακινούν, τα + και − αλλάζουν το μέγεθος, το Delete το αφαιρεί' },
        'hub.sb.err.maxObjects':   { en: 'A scene can hold at most 12 objects.',                   el: 'Μια σκηνή χωράει έως 12 αντικείμενα.' },
        'hub.sb.err.objTooBig':    { en: 'The picture is too large to save with its objects. Remove an object or use a smaller photo.',
                                     el: 'Η εικόνα με τα αντικείμενά της είναι πολύ μεγάλη για αποθήκευση. Αφαιρέστε ένα αντικείμενο ή χρησιμοποιήστε μικρότερη φωτογραφία.' },
        'hub.sb.err.objCompose':   { en: 'The objects could not be added to the picture. Check the connection and try again.',
                                     el: 'Δεν ήταν δυνατή η προσθήκη των αντικειμένων στην εικόνα. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.' },
        'hub.sb.err.objBase':      { en: 'Objects can be added to library scenes and to photos uploaded here.',
                                     el: 'Αντικείμενα μπαίνουν σε σκηνές της βιβλιοθήκης και σε φωτογραφίες που ανεβαίνουν εδώ.' },
        'hub.sb.canvasHint':       { en: 'Click the image to place a numbered hotspot. Drag a hotspot to adjust its position. Click one to edit its details below.',
                                     el: 'Κάντε κλικ στην εικόνα για να τοποθετήσετε αριθμημένο σημείο. Σύρετε ένα σημείο για να διορθώσετε τη θέση του. Κάντε κλικ σε ένα για να αλλάξετε τα στοιχεία του παρακάτω.' },
        'hub.sb.preview.title':    { en: 'Student preview',                                        el: 'Όπως το βλέπει ο μαθητής' },
        'hub.sb.preview.hint':     { en: 'Rendered with the same component students see. Hotspots limited to one role are hidden from the other roles in the asymmetric condition.',
                                     el: 'Εμφανίζεται ακριβώς όπως στην οθόνη των μαθητών. Τα σημεία που ανήκουν σε έναν μόνο ρόλο κρύβονται από τους άλλους ρόλους στην ασύμμετρη συνθήκη.' },
        'hub.sb.preview.lang':     { en: 'Language',                                               el: 'Γλώσσα' },
        'hub.sb.preview.role':     { en: 'Role',                                                   el: 'Ρόλος' },
        'hub.sb.preview.allRoles': { en: 'All roles (symmetric)',                                  el: 'Όλοι οι ρόλοι (τα ίδια για όλους)' },
        'hub.sb.btn.save':         { en: 'Save & publish scene',                                   el: 'Αποθήκευση και δημοσίευση σκηνής' },
        'hub.sb.btn.delete':       { en: 'Delete scene',                                           el: 'Διαγραφή σκηνής' },
        'hub.sb.btn.remove':       { en: 'Remove',                                                 el: 'Αφαίρεση' },
        'hub.sb.opt.selectScenario': { en: '-- Select scenario --',                                el: '-- Επιλέξτε σενάριο --' },
        'hub.sb.opt.allRoles':     { en: 'All roles',                                              el: 'Όλοι οι ρόλοι' },
        'hub.sb.opt.onlyRole':     { en: 'Only {role}',                                            el: 'Μόνο {role}' },
        'hub.sb.opt.noRole':       { en: '—',                                                      el: '—' },
        'hub.sb.f.visibleTo':      { en: 'Visible to',                                             el: 'Ποιος το βλέπει' },
        'hub.sb.f.titleEn':        { en: 'Title (English)',                                        el: 'Τίτλος (αγγλικά)' },
        'hub.sb.f.titleEl':        { en: 'Title (Greek)',                                          el: 'Τίτλος (ελληνικά)' },
        'hub.sb.f.obsEn':          { en: 'Observation prompt (English)',                           el: 'Οδηγία παρατήρησης (αγγλικά)' },
        'hub.sb.f.obsEl':          { en: 'Observation prompt (Greek)',                             el: 'Οδηγία παρατήρησης (ελληνικά)' },
        'hub.sb.f.advanced':       { en: 'Role-exclusive key detail & vocabulary (optional)',      el: 'Λεπτομέρεια μόνο για έναν ρόλο και λεξιλόγιο (προαιρετικά)' },
        'hub.sb.f.kdEn':           { en: 'Key detail (English)',                                   el: 'Βασική λεπτομέρεια (αγγλικά)' },
        'hub.sb.f.kdEl':           { en: 'Key detail (Greek)',                                     el: 'Βασική λεπτομέρεια (ελληνικά)' },
        'hub.sb.f.kdRole':         { en: 'Key detail goes to role',                                el: 'Ποιος ρόλος παίρνει τη λεπτομέρεια' },
        'hub.sb.f.vocab':          { en: 'Vocabulary term (links the dictionary)',                 el: 'Λέξη λεξιλογίου (συνδέεται με το λεξικό)' },
        'hub.sb.aria.hotspot':     { en: 'Hotspot {n} — drag to move, click to edit',              el: 'Σημείο {n} — σύρετε για μετακίνηση, κλικ για αλλαγές' },
        'hub.sb.noHotspots':       { en: 'No hotspots — click the image above to place the first one.',
                                     el: 'Δεν υπάρχουν σημεία ακόμη — κάντε κλικ στην εικόνα παραπάνω για να τοποθετήσετε το πρώτο.' },
        'hub.sb.processing':       { en: 'Processing image…',                                      el: 'Επεξεργασία εικόνας…' },
        'hub.sb.saving':           { en: 'Saving scene…',                                          el: 'Αποθήκευση σκηνής…' },
        'hub.sb.saved':            { en: 'Scene published. Students see it at the location after a reload; the print kit picks it up on the next generation.',
                                     el: 'Η σκηνή δημοσιεύτηκε. Οι μαθητές τη βλέπουν σε αυτόν τον σταθμό μετά από ανανέωση· το έντυπο υλικό την περιλαμβάνει την επόμενη φορά που θα το δημιουργήσετε.' },
        'hub.sb.deleted':          { en: 'Scene and its image deleted.',                           el: 'Η σκηνή και η εικόνα της διαγράφηκαν.' },
        'hub.sb.confirmDelete':    { en: 'Delete the scene? The image is deleted with it (permanently). Students keep the text content of the location.',
                                     el: 'Διαγραφή της σκηνής; Η εικόνα διαγράφεται μαζί της (οριστικά). Οι μαθητές κρατούν το κείμενο του σταθμού.' },
        'hub.sb.err.pickTarget':   { en: 'Select a scenario and a location first, then upload the image.',
                                     el: 'Επιλέξτε πρώτα σενάριο και σταθμό και μετά ανεβάστε την εικόνα.' },
        'hub.sb.err.image':        { en: 'Could not process the image. Use a JPEG/PNG photo or diagram (very detailed images may not compress small enough).',
                                     el: 'Δεν ήταν δυνατή η επεξεργασία της εικόνας. Χρησιμοποιήστε φωτογραφία ή διάγραμμα JPEG/PNG (πολύ λεπτομερείς εικόνες ίσως δεν συμπιέζονται αρκετά).' },
        'hub.sb.err.maxHotspots':  { en: 'A scene can hold at most 8 hotspots — built-in scenes use 4–6.',
                                     el: 'Μια σκηνή χωράει το πολύ 8 σημεία — οι ενσωματωμένες σκηνές χρησιμοποιούν 4–6.' },
        'hub.sb.err.noImage':      { en: 'Upload an image or choose a library scene first.',      el: 'Ανεβάστε πρώτα μια εικόνα ή διαλέξτε μια σκηνή από τη βιβλιοθήκη.' },
        'hub.sb.err.noHotspots':   { en: 'Place at least one hotspot.',                            el: 'Τοποθετήστε τουλάχιστον ένα σημείο.' },
        'hub.sb.err.bilingual':    { en: 'Hotspot #{n} needs its title and observation prompt in BOTH languages.',
                                     el: 'Το σημείο #{n} χρειάζεται τίτλο και οδηγία παρατήρησης ΚΑΙ στις δύο γλώσσες.' },
        'hub.sb.err.kdBilingual':  { en: 'Hotspot #{n}: the key detail needs both languages.',     el: 'Σημείο #{n}: η βασική λεπτομέρεια χρειάζεται και τις δύο γλώσσες.' },
        'hub.sb.err.kdRole':       { en: 'Hotspot #{n}: pick which role receives the key detail.', el: 'Σημείο #{n}: ορίστε ποιος ρόλος παίρνει τη βασική λεπτομέρεια.' },
        'hub.sb.err.noCloud':      { en: 'Cloud not configured — scenes cannot be published from the hub.',
                                     el: 'Δεν έχει ρυθμιστεί η αποθήκευση στο διαδίκτυο — οι σκηνές δεν μπορούν να δημοσιευτούν από εδώ.' },
        // The scene doc id carries the author's uid, so a publish with no
        // resolved owner is refused rather than written under the old global id.
        'hub.sb.err.signedOut':    { en: 'You must be signed in to publish a scene.',
                                     el: 'Πρέπει να έχετε συνδεθεί για να δημοσιεύσετε σκηνή.' },
        'hub.sb.err.save':         { en: 'Could not save: ',                                       el: 'Αποτυχία αποθήκευσης: ' },
        'hub.sb.err.saveTimeout':  { en: 'Not published yet — the connection is not responding. Keep the tab open and press Publish again once you are back online; if you close the tab now the scene is lost.',
                                     el: 'Δεν δημοσιεύτηκε ακόμη — η σύνδεση δεν αποκρίνεται. Κρατήστε την καρτέλα ανοιχτή και πατήστε ξανά «Δημοσίευση» μόλις επανέλθει η σύνδεση· αν κλείσετε την καρτέλα τώρα, η σκηνή θα χαθεί.' },
        'hub.sb.err.delete':       { en: 'Could not delete: ',                                     el: 'Αποτυχία διαγραφής: ' },
        'hub.sb.err.deleteTimeout': { en: 'Not deleted yet — the connection is not responding. Keep the tab open and press Delete again once you are back online; if you close the tab now the scene stays.',
                                      el: 'Δεν διαγράφηκε ακόμη — η σύνδεση δεν αποκρίνεται. Κρατήστε την καρτέλα ανοιχτή και πατήστε ξανά «Διαγραφή» μόλις επανέλθει η σύνδεση· αν κλείσετε την καρτέλα τώρα, η σκηνή μένει.' },

        // ── Content Editor: chrome + wizard frame ──────────────────────
        'hub.ce.title':            { en: 'Scenario editor',                                                 el: 'Επεξεργαστής σεναρίων' },
        'hub.ce.intro':            { en: 'Create immersive AR storytelling experiences that support collaborative language learning in VET contexts.',
                                     el: 'Δημιουργήστε σενάρια αφήγησης με AR που στηρίζουν τη συνεργατική εκμάθηση γλώσσας στην επαγγελματική εκπαίδευση.' },
        'hub.ce.mode.create':      { en: 'Create New Story',                                                       el: 'Νέα ιστορία' },
        'hub.ce.mode.edit':        { en: 'Edit Existing',                                                          el: 'Επεξεργασία υπάρχουσας' },
        'hub.ce.mode.templates':   { en: 'Story Templates',                                                        el: 'Πρότυπα ιστοριών' },
        // Wizard step strip
        'hub.ce.step.basics':      { en: 'Story Basics',                                                           el: 'Βασικά στοιχεία' },
        'hub.ce.step.characters':  { en: 'Characters',                                                             el: 'Χαρακτήρες' },
        'hub.ce.step.scenes':      { en: 'Scenes',                                                                 el: 'Σκηνές' },
        'hub.ce.step.collaboration':{ en: 'Collaboration',                                                         el: 'Συνεργασία' },
        'hub.ce.step.challenges':  { en: 'Challenges',                                                             el: 'Προκλήσεις' },
        'hub.ce.step.media':       { en: 'Media & Vocab',                                                          el: 'Πολυμέσα και λεξιλόγιο' },
        // Step section headings
        'hub.ce.h.characters':     { en: 'Characters & Stakeholders',                                              el: 'Χαρακτήρες και εμπλεκόμενοι' },
        'hub.ce.h.scenes':         { en: 'Scenes & Locations',                                                     el: 'Σκηνές και σταθμοί' },
        'hub.ce.h.collaboration':  { en: 'Collaboration & Decisions',                                              el: 'Συνεργασία και αποφάσεις' },
        'hub.ce.h.writingTask':    { en: 'Writing Task',                                                           el: 'Εργασία γραφής' },
        'hub.ce.h.media':          { en: 'Media & Vocabulary',                                                     el: 'Πολυμέσα και λεξιλόγιο' },
        'hub.ce.h.storyComplete':  { en: 'Story Complete!',                                                        el: 'Η ιστορία ολοκληρώθηκε!' },
        // Step intros
        'hub.ce.i.characters':     { en: 'Define the characters (NPCs) students will interact with during the scenario.',
                                     el: 'Ορίστε τους χαρακτήρες (τα πρόσωπα της ιστορίας) με τους οποίους θα μιλούν οι μαθητές στο σενάριο.' },
        'hub.ce.i.scenes':         { en: 'Define the 2 physical locations students will visit. Assign characters from Step 2 to each location.',
                                     el: 'Ορίστε τους 2 σταθμούς που θα επισκεφθούν οι μαθητές. Βάλτε σε κάθε σταθμό χαρακτήρες από το Βήμα 2.' },
        'hub.ce.i.collaboration':  { en: 'Define role-exclusive information and decision points for the team.',
                                     el: 'Ορίστε τις πληροφορίες που παίρνει μόνο κάθε ρόλος και τα σημεία όπου αποφασίζει η ομάδα.' },
        'hub.ce.i.writingTask':    { en: 'Define the writing task and its writing help.',
                                     el: 'Ορίστε την εργασία γραφής και τη βοήθεια στο γράψιμο.' },
        'hub.ce.i.media':          { en: 'Add visual content for AR overlays and define target vocabulary for language learning.',
                                     el: 'Προσθέστε εικόνες για την προβολή AR και ορίστε το λεξιλόγιο που θα μάθουν οι μαθητές.' },
        'hub.ce.i.storyComplete':  { en: 'Review your story and export it for use in the MARS-VET system.',
                                     el: 'Ελέγξτε την ιστορία σας και εξαγάγετέ την για χρήση στο MARS-VET.' },
        // Final actions + nav
        'hub.ce.btn.preview':      { en: 'Preview Story',                                                          el: 'Προεπισκόπηση ιστορίας' },
        'hub.ce.btn.saveDraft':    { en: 'Save Draft',                                                            el: 'Αποθήκευση προχείρου' },
        'hub.ce.btn.exportJson':   { en: 'Export as JSON',                                                         el: 'Εξαγωγή ως JSON' },
        'hub.ce.btn.publish':      { en: 'Publish to App',                                                         el: 'Δημοσίευση στην εφαρμογή' },
        'hub.ce.opt.createSubject':{ en: '+ Create new subject…',                                                  el: '+ Δημιουργία νέας ειδικότητας…' },
        'hub.ce.pub.needTitle':    { en: 'Please enter a story title before publishing.',                          el: 'Γράψτε τίτλο ιστορίας πριν από τη δημοσίευση.' },
        'hub.ce.draftSaved':       { en: 'Draft saved! You can continue editing later.',                           el: 'Το πρόχειρο αποθηκεύτηκε! Μπορείτε να συνεχίσετε την επεξεργασία αργότερα.' },
        'hub.ce.tpl.notFound':     { en: 'Template not found',                                                     el: 'Το πρότυπο δεν βρέθηκε' },
        'hub.ce.tpl.week':         { en: 'Week',                                                                   el: 'Εβδομάδα' },
        'hub.ce.tpl.flow':         { en: 'Narrative Flow',                                                         el: 'Πορεία της ιστορίας' },
        'hub.ce.tpl.scenes':       { en: 'Scenes',                                                                 el: 'Σκηνές' },
        'hub.ce.tpl.scaffolding':  { en: 'Writing help',                                                            el: 'Βοήθεια στο γράψιμο' },
        'hub.ce.tpl.useTitle':     { en: 'Use template: ',                                                         el: 'Χρήση προτύπου: ' },
        'hub.ce.tpl.useOk':        { en: 'Use template',                                                           el: 'Χρήση προτύπου' },
        'hub.tbe.text':            { en: '📝 Text',                                                                el: '📝 Κείμενο' },
        'hub.tbe.blocks':          { en: '🧱 Blocks',                                                              el: '🧱 Μπλοκ' },
        'hub.tbe.hint':            { en: 'Drag ⠿ or use ↑↓ to reorder. A Field shows students a blank to fill; a Sentence can contain ___ where they write.',
                                     el: 'Σύρετε το ⠿ ή χρησιμοποιήστε ↑↓ για να αλλάξετε τη σειρά. Το «Πεδίο» δείχνει στους μαθητές ένα κενό για συμπλήρωση· η «Πρόταση» μπορεί να έχει ___ όπου γράφουν.' },
        'hub.tbe.tag.heading':     { en: 'Heading',                                                                el: 'Επικεφαλίδα' },
        'hub.tbe.tag.field':       { en: 'Field',                                                                  el: 'Πεδίο' },
        'hub.tbe.tag.sentence':    { en: 'Sentence',                                                               el: 'Πρόταση' },
        'hub.tbe.tag.checkbox':    { en: 'Checkbox',                                                               el: 'Πλαίσιο επιλογής' },
        'hub.tbe.tag.spacer':      { en: 'Blank',                                                                  el: 'Κενό' },
        'hub.tbe.add.heading':     { en: '+ Heading',                                                              el: '+ Επικεφαλίδα' },
        'hub.tbe.add.field':       { en: '+ Field',                                                                el: '+ Πεδίο' },
        'hub.tbe.add.sentence':    { en: '+ Sentence',                                                             el: '+ Πρόταση' },
        'hub.tbe.add.checkbox':    { en: '+ Checkbox',                                                             el: '+ Πλαίσιο επιλογής' },
        'hub.tbe.add.spacer':      { en: '+ Blank line',                                                           el: '+ Κενή γραμμή' },
        'hub.ce.pub.needScene':    { en: 'Add at least one scene (Step 3) before publishing.',                     el: 'Προσθέστε τουλάχιστον μία σκηνή (Βήμα 3) πριν από τη δημοσίευση.' },
        'hub.ce.pub.needSubject':  { en: 'Pick a subject from the list (or use "+ Create new subject…" to register yours) before publishing.',
                                     el: 'Διαλέξτε ειδικότητα από τη λίστα (ή χρησιμοποιήστε το «+ Δημιουργία νέας ειδικότητας…») πριν από τη δημοσίευση.' },
        'hub.ce.pub.done':         { en: 'Story published! Students will see it in the app under its subject after a reload.',
                                     el: 'Η ιστορία δημοσιεύτηκε! Οι μαθητές θα τη δουν στην εφαρμογή, στην ειδικότητά της, μετά από ανανέωση.' },
        'hub.ce.pub.doneLocal':    { en: 'Story saved locally (cloud not configured) — it will not reach student devices.',
                                     el: 'Η ιστορία αποθηκεύτηκε μόνο σε αυτή τη συσκευή (δεν έχει ρυθμιστεί η αποθήκευση στο διαδίκτυο) — δεν θα φτάσει στις συσκευές των μαθητών.' },
        'hub.ce.pub.fail':         { en: 'Publishing failed: ',                                                    el: 'Η δημοσίευση απέτυχε: ' },
        'hub.ce.btn.prev':         { en: 'Previous',                                                             el: 'Προηγούμενο' },
        'hub.ce.step.finish':      { en: 'Finish',                                                                 el: 'Ολοκλήρωση' },
        'hub.ce.btn.nextFmt':      { en: 'Next: {x} →',                                                            el: 'Επόμενο: {x} →' },
        'hub.ce.btn.remove':       { en: 'Remove',                                                                 el: 'Αφαίρεση' },
        // Step 1 — Story Basics fields
        'hub.ce.f.specialization': { en: 'Subject',                                                         el: 'Ειδικότητα' },
        'hub.ce.ph.specOther':     { en: 'Enter custom specialization...',                                         el: 'Γράψτε άλλη ειδικότητα...' },
        'hub.ce.f.weekDiff':       { en: 'Week / Difficulty',                                                      el: 'Εβδομάδα / Δυσκολία' },
        'hub.ce.f.scenarioTitle':  { en: 'Scenario Title',                                                         el: 'Τίτλος σεναρίου' },
        'hub.ce.ph.scenarioTitle': { en: 'e.g., Restaurant Walk-in Cooler Emergency',                             el: 'π.χ. Έκτακτη ανάγκη στον ψυκτικό θάλαμο εστιατορίου' },
        // Step 2 — Characters fields
        'hub.ce.s2.char1':         { en: 'Character 1',                                                            el: 'Χαρακτήρας 1' },
        'hub.ce.f.name':           { en: 'Name',                                                                  el: 'Όνομα' },
        'hub.ce.ph.charName':      { en: 'e.g., Maria Papadopoulos',                                               el: 'π.χ. Μαρία Παπαδοπούλου' },
        'hub.ce.f.role':           { en: 'Role',                                                                  el: 'Ρόλος' },
        'hub.ce.ph.charRole':      { en: 'e.g., Supervisor',                                                       el: 'π.χ. Προϊστάμενος' },
        'hub.ce.f.charDesc':       { en: 'Description (optional)',                                                 el: 'Περιγραφή (προαιρετικό)' },
        'hub.ce.ph.charDesc':      { en: 'e.g., Experienced HVAC technician, thorough but under pressure',         el: 'π.χ. Έμπειρος τεχνικός HVAC, σχολαστικός αλλά υπό πίεση' },
        'hub.ce.s2.assignHint':    { en: 'Assign characters to locations in Step 3.',                              el: 'Ορίστε σε ποιους σταθμούς εμφανίζεται κάθε χαρακτήρας στο Βήμα 3.' },
        'hub.ce.btn.addCharacter': { en: '+ Add Another Character',                                               el: '+ Προσθήκη χαρακτήρα' },
        // Step 3 — Scenes fields
        'hub.ce.s3.loc1':          { en: 'Location 1',                                                            el: 'Σταθμός 1' },
        'hub.ce.s3.loc2':          { en: 'Location 2',                                                            el: 'Σταθμός 2' },
        'hub.ce.f.locationName':   { en: 'Location Name',                                                          el: 'Όνομα σταθμού' },
        'hub.ce.ph.locName1':      { en: 'e.g., Walk-in Cooler',                                                   el: 'π.χ. Ψυκτικός θάλαμος' },
        // The Create-Story wizard's four scaffolding placeholders were
        // hardcoded English medical copy on an HVAC/Tourism platform. Rewritten
        // to the domain the sibling placeholders above already use, and given
        // keys so a Greek-first teacher sees them in Greek like every other
        // field in the wizard.
        'hub.ce.ph.scaffHigh':     { en: 'REFRIGERATION SERVICE REPORT\n\nCustomer: ___\nDate of visit: ___\nReported fault: The customer reports ___\n\nMEASUREMENTS:\n- Evaporator temperature: ___ °C\n- Suction pressure: ___ bar\n- Other observations: ___\n\nDIAGNOSIS:\nBased on the readings, I believe the fault is ___\n\nRECOMMENDATION:\nI recommend that the customer ___',
                                     el: 'ΔΕΛΤΙΟ ΤΕΧΝΙΚΗΣ ΕΠΙΣΚΕΨΗΣ (ΨΥΞΗ)\n\nΠελάτης: ___\nΗμερομηνία επίσκεψης: ___\nΑναφερόμενη βλάβη: Ο/Η πελάτης αναφέρει ___\n\nΜΕΤΡΗΣΕΙΣ:\n- Θερμοκρασία εξατμιστή: ___ °C\n- Πίεση αναρρόφησης: ___ bar\n- Άλλες παρατηρήσεις: ___\n\nΔΙΑΓΝΩΣΗ:\nΜε βάση τις μετρήσεις, θεωρώ ότι η βλάβη είναι ___\n\nΣΥΣΤΑΣΗ:\nΣυνιστώ στον/στην πελάτη να ___' },
        'hub.ce.ph.scaffHighHints':{ en: 'e.g., Check the temperature reading, Review the service history, Use correct technical terms',
                                     el: 'π.χ. Έλεγξε τη μέτρηση θερμοκρασίας, Δες το ιστορικό συντήρησης, Χρησιμοποίησε σωστούς τεχνικούς όρους' },
        'hub.ce.ph.scaffLow':      { en: 'Write a complete service report. Include all relevant information from your observations and team discussion.\n\nRemember to:\n- Use correct technical terminology\n- Be specific and accurate\n- Follow the standard report format',
                                     el: 'Γράψε ένα πλήρες δελτίο τεχνικής επίσκεψης. Συμπερίλαβε όλες τις σχετικές πληροφορίες από τις παρατηρήσεις σου και τη συζήτηση της ομάδας.\n\nΘυμήσου να:\n- Χρησιμοποιείς σωστή τεχνική ορολογία\n- Είσαι συγκεκριμένος και ακριβής\n- Ακολουθείς τη συνηθισμένη μορφή δελτίου' },
        'hub.ce.ph.scaffLowHints': { en: 'e.g., What would a professional include? Check completeness before submitting',
                                     el: 'π.χ. Τι θα περιλάμβανε ένας επαγγελματίας; Έλεγξε την πληρότητα πριν την υποβολή' },
        'hub.ce.ph.locName2':      { en: 'e.g., Condenser Unit',                                                   el: 'π.χ. Μονάδα συμπυκνωτή' },
        'hub.ce.f.charAtLocation': { en: 'Character at the Location',                                           el: 'Χαρακτήρας σε αυτόν τον σταθμό' },
        'hub.ce.opt.selectCharacter': { en: '-- Select character --',                                             el: '-- Επιλέξτε χαρακτήρα --' },
        'hub.ce.f.introArrival':   { en: 'Introduction (what students see on arrival)',                           el: 'Εισαγωγή (τι βλέπουν οι μαθητές όταν φτάνουν)' },
        'hub.ce.ph.sceneDesc1':    { en: 'Describe what students see and experience when they arrive...',         el: 'Περιγράψτε τι βλέπουν και ζουν οι μαθητές όταν φτάνουν...' },
        'hub.ce.f.scenarioHere':   { en: 'Scenario (what happens here)',                                          el: 'Σενάριο (τι συμβαίνει εδώ)' },
        'hub.ce.ph.sceneNarr1':    { en: 'What story event unfolds? What do students observe or do?',             el: 'Τι συμβαίνει στην ιστορία; Τι παρατηρούν ή κάνουν οι μαθητές;' },
        'hub.ce.f.introShort':     { en: 'Introduction',                                                          el: 'Εισαγωγή' },
        'hub.ce.ph.sceneDesc2':    { en: 'What students see when they arrive...',                                 el: 'Τι βλέπουν οι μαθητές όταν φτάνουν...' },
        'hub.ce.f.scenarioShort':  { en: 'Scenario',                                                              el: 'Σενάριο' },
        'hub.ce.ph.sceneNarr2':    { en: 'What happens at the location?',                                      el: 'Τι συμβαίνει σε αυτόν τον σταθμό;' },
        // Step 4 — Collaboration & Decisions
        'hub.ce.s4.roleExclusive': { en: 'Role-Exclusive Information',                                            el: 'Πληροφορίες μόνο για έναν ρόλο' },
        'hub.ce.s4.roleExclusive.p': { en: 'Each role sees unique information they must share verbally with the team.',
                                     el: 'Κάθε ρόλος βλέπει δικές του πληροφορίες, που πρέπει να τις πει προφορικά στην ομάδα.' },
        'hub.ce.s4.navSees':       { en: 'Navigator sees only:',                                                  el: 'Ο Πλοηγός βλέπει μόνο:' },
        'hub.ce.s4.narSees':       { en: 'Narrator sees only:',                                                   el: 'Ο Αφηγητής βλέπει μόνο:' },
        'hub.ce.s4.recSees':       { en: 'Recorder sees only:',                                                   el: 'Ο Καταγραφέας βλέπει μόνο:' },
        'hub.ce.s4.criSees':       { en: 'Critic sees only:',                                                     el: 'Ο Κριτικός βλέπει μόνο:' },
        'hub.ce.ph.navInfo':       { en: 'e.g., Equipment layout map, inspection sequence, time constraints',     el: 'π.χ. Χάρτης διάταξης εξοπλισμού, σειρά επιθεώρησης, χρονικοί περιορισμοί' },
        'hub.ce.ph.narInfo':       { en: 'e.g., Customer complaints, professional terminology, communication guidelines',
                                     el: 'π.χ. Παράπονα πελατών, επαγγελματική ορολογία, οδηγίες επικοινωνίας' },
        'hub.ce.ph.recInfo':       { en: 'e.g., Documentation requirements, form fields, previous service records',
                                     el: 'π.χ. Τι πρέπει να καταγραφεί, πεδία φόρμας, προηγούμενα δελτία επισκευών' },
        'hub.ce.ph.criInfo':       { en: 'e.g., Safety checklist, common errors, quality standards',              el: 'π.χ. Λίστα ελέγχου ασφάλειας, συνήθη λάθη, πρότυπα ποιότητας' },
        'hub.ce.s4.decisionPoints':{ en: 'Decision Points (Quizzes)',                                             el: 'Σημεία απόφασης (κουίζ)' },
        'hub.ce.s4.decisionPoints.p': { en: 'Define quiz questions for each location. Teams answer the questions using the DECIDE button.',
                                     el: 'Ορίστε ερωτήσεις κουίζ για κάθε σταθμό. Οι ομάδες απαντούν με το κουμπί της απόφασης (DECIDE).' },
        'hub.ce.opt.loc1':         { en: 'Loc 1',                                                                 el: 'Σταθμός 1' },
        'hub.ce.opt.loc2':         { en: 'Loc 2',                                                                 el: 'Σταθμός 2' },
        'hub.ce.ph.decisionQuestion': { en: "Question: e.g., 'What should you check first?'",                     el: 'Ερώτηση: π.χ. «Τι πρέπει να ελέγξεις πρώτα;»' },
        'hub.ce.ph.decisionOptions':{ en: "Options (comma-separated): e.g., 'Check temperature, Check door seal'", el: 'Επιλογές (χωρισμένες με κόμμα): π.χ. «Έλεγχος θερμοκρασίας, Έλεγχος λάστιχου πόρτας»' },
        'hub.ce.aria.removeDecision':{ en: 'Remove decision point',                                               el: 'Αφαίρεση σημείου απόφασης' },
        // Names for controls that had none (axe select-name, 2 Dec 2026).
        'hub.a11y.dpLocation':     { en: 'Location of the decision point',                                        el: 'Τοποθεσία του σημείου απόφασης' },
        'hub.a11y.mediaType':      { en: 'Media type',                                                            el: 'Τύπος πολυμέσου' },
        'hub.ce.btn.addDecision':  { en: '+ Add Decision Point',                                                  el: '+ Προσθήκη Σημείου Απόφασης' },
        // Step 5 — Writing Task
        'hub.ce.f.documentType':   { en: 'Document Type',                                                         el: 'Τύπος εγγράφου' },
        'hub.ce.opt.diagnostic':   { en: 'Diagnostic Report',                                                     el: 'Διαγνωστική αναφορά' },
        'hub.ce.opt.service':      { en: 'Service Report',                                                        el: 'Δελτίο επισκευής' },
        'hub.ce.opt.incident':     { en: 'Incident Report',                                                       el: 'Αναφορά συμβάντος' },
        'hub.ce.opt.customerEmail':{ en: 'Customer Email/Letter',                                                 el: 'E-mail/επιστολή σε πελάτη' },
        'hub.ce.opt.workOrder':    { en: 'Work Order',                                                            el: 'Εντολή εργασίας' },
        'hub.ce.opt.safetyChecklist':{ en: 'Safety Checklist',                                                    el: 'Λίστα ελέγχου ασφάλειας' },
        'hub.ce.opt.handover':     { en: 'Handover Notes',                                                        el: 'Σημειώσεις παράδοσης βάρδιας' },
        'hub.ce.opt.otherCustom':  { en: 'Other (Custom)',                                                        el: 'Άλλο (δικό σας)' },
        'hub.ce.f.instructions':   { en: 'Instructions',                                                          el: 'Οδηγίες' },
        'hub.ce.ph.instructions':  { en: "e.g., 'Complete the service report documenting your findings and recommendations.'",
                                     el: 'π.χ. «Συμπλήρωσε το δελτίο επισκευής με τα ευρήματα και τις συστάσεις σου.»' },
        // ── Edit-mode › Writing Task & Challenges (TAB 5; create-mode keys reused where options overlap) ──
        'hub.ce.opt.patientNotes':    { en: 'Patient/Client Notes',                                              el: 'Σημειώσεις για ασθενή/πελάτη' },
        'hub.ce.opt.diagnosticNotes': { en: 'Diagnostic Notes',                                                  el: 'Διαγνωστικές σημειώσεις' },
        'hub.ce.opt.customerComm':    { en: 'Customer Communication',                                            el: 'Επικοινωνία με πελάτη' },
        'hub.ce.opt.other':           { en: 'Other',                                                             el: 'Άλλο' },
        'hub.ce.f.register':          { en: 'Language Register',                                                 el: 'Ύφος γλώσσας' },
        'hub.ce.opt.regFormal':       { en: 'Formal Professional',                                               el: 'Επίσημο επαγγελματικό' },
        'hub.ce.opt.regSemiformal':   { en: 'Semi-formal (Client-friendly)',                                     el: 'Λιγότερο επίσημο (φιλικό προς τον πελάτη)' },
        'hub.ce.opt.regTechnical':    { en: 'Technical/Specialist',                                              el: 'Τεχνικό/εξειδικευμένο' },
        'hub.ce.edit.writingInstr':   { en: 'Writing Instructions',                                              el: 'Οδηγίες γραφής' },
        'hub.ce.edit.ph.writingInstr':{ en: 'Clear instructions for the writing task…',                          el: 'Σαφείς οδηγίες για την εργασία γραφής…' },
        'hub.ce.edit.scaffHigh':      { en: 'Full writing help (fill in the blanks)',                                  el: 'Πλήρης βοήθεια στο γράψιμο (συμπλήρωση κενών)' },
        'hub.ce.edit.ph.scaffHigh':   { en: 'Template with ___ blanks…',                                         el: 'Πρότυπο με κενά ___…' },
        'hub.ce.edit.scaffLow':       { en: 'Light writing help (minimal)',                                         el: 'Λίγη βοήθεια στο γράψιμο (ελάχιστη)' },
        'hub.ce.edit.ph.scaffLow':    { en: 'Hints and reminders only…',                                         el: 'Μόνο υποδείξεις και υπενθυμίσεις…' },
        'hub.ce.s5.scaffolding':   { en: 'Writing help templates',                                                 el: 'Πρότυπα βοήθειας στο γράψιμο' },
        'hub.ce.s5.scaffolding.p': { en: 'Create templates for each support level. Use <code>___</code> for fill-in-the-blank sections.',
                                     el: 'Δημιουργήστε πρότυπα για κάθε επίπεδο βοήθειας. Χρησιμοποιήστε <code>___</code> για τα κενά που συμπληρώνουν οι μαθητές.' },
        'hub.ce.s5.high':          { en: 'Full writing help',                                                      el: 'Πλήρης βοήθεια στο γράψιμο' },
        'hub.ce.s5.high.p':        { en: 'Maximum support: Fill-in-the-blank template with sentence starters',    el: 'Η περισσότερη βοήθεια: πρότυπο με κενά και αρχές προτάσεων' },
        'hub.ce.s5.low':           { en: 'Light writing help',                                                       el: 'Λίγη βοήθεια στο γράψιμο' },
        'hub.ce.s5.low.p':         { en: 'Minimal support: Only hints and reminders, no template',               el: 'Η λιγότερη βοήθεια: μόνο υποδείξεις και υπενθυμίσεις, χωρίς πρότυπο' },
        'hub.ce.f.hintsHigh':      { en: 'Hints with full writing help:',                                           el: 'Υποδείξεις με πλήρη βοήθεια στο γράψιμο:' },
        'hub.ce.f.hintsLow':       { en: 'Hints with light writing help:',                                            el: 'Υποδείξεις με λίγη βοήθεια στο γράψιμο:' },
        // Step 6 — Media & Vocabulary
        'hub.ce.s6.arVisual':      { en: 'AR Visual Content',                                                     el: 'Εικόνες για την προβολή AR' },
        // The AR view is a 2D scene, not a camera view. Greek AI-drafted;
        // awaits a native speaker's review (the teacher tier renders English).
        'hub.ce.s6.arVisual.p':    { en: 'Add images, diagrams, and videos that appear in the AR view at each scene.',
                                     el: 'Προσθέστε εικόνες, διαγράμματα και βίντεο που εμφανίζονται στην προβολή AR σε κάθε σκηνή.' },
        'hub.ce.s6.scene1Media':   { en: 'Scene 1 Media',                                                         el: 'Πολυμέσα σκηνής 1' },
        'hub.ce.s6.scene2Media':   { en: 'Scene 2 Media',                                                         el: 'Πολυμέσα σκηνής 2' },
        'hub.ce.opt.image':        { en: 'Image',                                                                 el: 'Εικόνα' },
        'hub.ce.opt.video':        { en: 'Video',                                                                 el: 'Βίντεο' },
        'hub.ce.opt.diagram':      { en: 'Diagram',                                                               el: 'Διάγραμμα' },
        'hub.ce.opt.document':     { en: 'Document',                                                              el: 'Έγγραφο' },
        'hub.ce.ph.mediaUrl':      { en: 'URL or filename',                                                       el: 'Διεύθυνση (URL) ή όνομα αρχείου' },
        'hub.ce.ph.mediaCaption':  { en: 'Caption',                                                              el: 'Λεζάντα' },
        'hub.ce.aria.removeMedia': { en: 'Remove media item',                                                     el: 'Αφαίρεση στοιχείου πολυμέσων' },
        'hub.ce.btn.addMedia':     { en: '+ Add Media',                                                           el: '+ Προσθήκη πολυμέσων' },
        'hub.ce.s6.vocab':         { en: 'Target Vocabulary',                                                     el: 'Λεξιλόγιο για τους μαθητές' },
        'hub.ce.s6.vocab.p':       { en: 'Define key professional terminology students should learn. Include definitions and example usage.',
                                     el: 'Ορίστε τους βασικούς επαγγελματικούς όρους που πρέπει να μάθουν οι μαθητές, με ορισμούς και παραδείγματα χρήσης.' },
        'hub.ce.ph.vocabTerm':     { en: 'Term',                                                                 el: 'Όρος' },
        'hub.ce.ph.vocabDef':      { en: 'Definition',                                                           el: 'Ορισμός' },
        'hub.ce.ph.vocabExample':  { en: 'Example in context',                                                    el: 'Παράδειγμα μέσα σε πρόταση' },
        'hub.ce.aria.removeVocab': { en: 'Remove vocabulary term',                                                el: 'Αφαίρεση όρου λεξιλογίου' },
        'hub.ce.btn.addVocab':     { en: '+ Add Vocabulary Term',                                                 el: '+ Προσθήκη όρου' },
        // Edit-existing mode
        'hub.ce.step.basicsShort': { en: 'Basics',                                                               el: 'Βασικά' },
        'hub.ce.edit.selectLabel': { en: 'Select Scenario to Edit:',                                             el: 'Επιλέξτε σενάριο για επεξεργασία:' },
        'hub.ce.edit.chooseOption':{ en: '-- Choose a scenario --',                                              el: '-- Επιλέξτε σενάριο --' },
        'hub.ce.edit.basicInfo':   { en: 'Basic Information',                                                     el: 'Βασικά στοιχεία' },
        'hub.ce.edit.nameEn':      { en: 'Scenario Name (English)',                                              el: 'Όνομα σεναρίου (αγγλικά)' },
        'hub.ce.edit.descEn':      { en: 'Description (English)',                                                 el: 'Περιγραφή (αγγλικά)' },
        'hub.ce.edit.week':        { en: 'Week',                                                                 el: 'Εβδομάδα' },
        'hub.ce.edit.charactersIntro': { en: 'Define the characters students will interact with in the scenario.',
                                     el: 'Ορίστε τους χαρακτήρες με τους οποίους θα μιλούν οι μαθητές στο σενάριο.' },
        'hub.ce.edit.addCharacter':{ en: '+ Add Character',                                                      el: '+ Προσθήκη χαρακτήρα' },
        'hub.ce.edit.scenesIntro': { en: 'Edit the scene details for each location in the scenario.',            el: 'Αλλάξτε τα στοιχεία της σκηνής σε κάθε σταθμό του σεναρίου.' },
        'hub.ce.edit.collabSettings': { en: 'Collaboration Settings',                                            el: 'Ρυθμίσεις συνεργασίας' },
        'hub.ce.edit.collabIntro': { en: 'Configure role-specific information and decision points.',             el: 'Ορίστε τις πληροφορίες κάθε ρόλου και τα σημεία απόφασης.' },
        'hub.ce.edit.roleSpecific':{ en: 'Role-Specific Information',                                          el: 'Πληροφορίες ανά ρόλο' },
        'hub.ce.edit.locationLabel':{ en: 'Location:',                                                           el: 'Σταθμός:' },
        'hub.ce.edit.roleTip':     { en: '<span class="micon micon-lightbulb" aria-hidden="true"></span> Each role sees <strong>unique secret information</strong> they must share with the team. Edit per location above.',
                                     el: '<span class="micon micon-lightbulb" aria-hidden="true"></span> Κάθε ρόλος βλέπει <strong>δικές του, μυστικές πληροφορίες</strong> που πρέπει να μοιραστεί με την ομάδα. Αλλάξτε τις ανά σταθμό παραπάνω.' },
        'hub.ce.edit.navInfo':     { en: "Navigator's Exclusive Info",                                           el: 'Πληροφορίες μόνο για τον Πλοηγό' },
        'hub.ce.edit.narInfo':     { en: "Narrator's Exclusive Info",                                            el: 'Πληροφορίες μόνο για τον Αφηγητή' },
        'hub.ce.edit.recInfo':     { en: "Recorder's Exclusive Info",                                            el: 'Πληροφορίες μόνο για τον Καταγραφέα' },
        'hub.ce.edit.criInfo':     { en: "Critic's Exclusive Info",                                              el: 'Πληροφορίες μόνο για τον Κριτικό' },
        'hub.ce.edit.ph.nav':      { en: 'e.g., Inspection sequence: 1) Check X, 2) Check Y...',                 el: 'π.χ. Σειρά επιθεώρησης: 1) Έλεγξε X, 2) Έλεγξε Y...' },
        'hub.ce.edit.ph.nar':      { en: 'e.g., Customer quote to share with team...',                           el: 'π.χ. Τα λόγια του πελάτη, για να τα πει στην ομάδα...' },
        'hub.ce.edit.ph.rec':      { en: 'e.g., Required documentation fields to complete...',                   el: 'π.χ. Τα πεδία που πρέπει να συμπληρωθούν...' },
        'hub.ce.edit.ph.cri':      { en: 'e.g., Quality checklist items to verify...',                           el: 'π.χ. Σημεία ποιότητας που πρέπει να ελεγχθούν...' },
        'hub.ce.edit.decisionPoints': { en: 'Decision Points',                                                   el: 'Σημεία απόφασης' },
        'hub.ce.edit.decisionTip': { en: '<span class="micon micon-lightbulb" aria-hidden="true"></span> <strong>Tip:</strong> Add 2 decision points per location. Decision points appear when students press the DECIDE button.',
                                     el: '<span class="micon micon-lightbulb" aria-hidden="true"></span> <strong>Συμβουλή:</strong> Προσθέστε 2 σημεία απόφασης ανά σταθμό. Εμφανίζονται όταν οι μαθητές πατούν το κουμπί της απόφασης (DECIDE).' },
        'hub.ce.edit.addDecisionPoint': { en: '+ Add Decision Point',                                            el: '+ Προσθήκη σημείου απόφασης' },
        'hub.ce.edit.writingChallenges': { en: 'Writing Task & Challenges',                                      el: 'Εργασία γραφής και προκλήσεις' },
        'hub.ce.edit.writingIntro':{ en: 'Configure the main writing challenge and its writing help.',        el: 'Ορίστε την κύρια εργασία γραφής και τη βοήθεια στο γράψιμο.' },
        'hub.ce.edit.arContent':   { en: 'AR Content (Images & Media)',                                          el: 'Περιεχόμενο AR (εικόνες και πολυμέσα)' },
        'hub.ce.edit.arContentIntro': { en: 'Add images and media that appear at each location. Select location above to edit.',
                                     el: 'Προσθέστε εικόνες και πολυμέσα που εμφανίζονται σε κάθε σταθμό. Επιλέξτε σταθμό παραπάνω για να τον αλλάξετε.' },
        'hub.ce.edit.addImage':    { en: '+ Add Image',                                                          el: '+ Προσθήκη εικόνας' },
        'hub.ce.edit.addVideo':    { en: '+ Add Video',                                                          el: '+ Προσθήκη βίντεο' },
        'hub.ce.edit.vocab':       { en: 'Vocabulary',                                                           el: 'Λεξιλόγιο' },
        'hub.ce.edit.saveChanges': { en: 'Save Changes',                                                         el: 'Αποθήκευση αλλαγών' },
        // Templates mode (header only; the template-card gallery is a follow-up)
        'hub.ce.tpl.title':        { en: 'Instructional Design Templates',                                        el: 'Πρότυπα διδακτικού σχεδιασμού' },
        'hub.ce.tpl.intro':        { en: 'Choose a narrative framework for your AR learning scenario. Each template offers a unique approach to storytelling, collaboration, and language practice.',
                                     el: 'Επιλέξτε ένα πλαίσιο αφήγησης για το σενάριο μάθησης AR. Κάθε πρότυπο προσεγγίζει με τον δικό του τρόπο την αφήγηση, τη συνεργασία και την εξάσκηση της γλώσσας.' },

        // ── Analytics tab ──────────────────────────────────────────────
        'hub.an.title':            { en: 'Analytics',                                                              el: 'Αναλυτικά στοιχεία' },
        'hub.an.intro':            { en: 'Real-time learning analytics dashboards and team leaderboards.',
                                     el: 'Η μάθηση των μαθητών σε πραγματικό χρόνο και ο πίνακας κατάταξης των ομάδων.' },
        'hub.an.subtab.dashboard': { en: 'Learning analytics',                                                          el: 'Αναλυτικά στοιχεία μάθησης' },
        'hub.an.subtab.leaderboard':{ en: 'Leaderboard',                                                          el: 'Πίνακας κατάταξης' },
        'hub.an.subtab.data':      { en: 'Data Collection',                                                       el: 'Συλλογή δεδομένων' },
        // LA Dashboard
        'hub.an.dash.title':       { en: 'Learning Analytics Dashboard',                                          el: 'Αναλυτικά στοιχεία μάθησης' },
        'hub.an.dash.intro':       { en: 'Real-time view of student learning activity.',
                                     el: 'Η δραστηριότητα των μαθητών σε πραγματικό χρόνο.' },
        'hub.an.dash.refresh':     { en: 'Refresh',                                                               el: 'Ανανέωση' },
        // Leaderboard
        'hub.an.lb.title':         { en: 'Team Leaderboard',                                                      el: 'Πίνακας κατάταξης ομάδων' },
        'hub.an.loading':          { en: 'Loading...',                                                            el: 'Φόρτωση...' },
        // Data Collection
        'hub.an.data.title':       { en: 'Learning Analytics',                                                     el: 'Αναλυτικά στοιχεία μάθησης' },
        // leaderboard-ui.js is loaded by hub.html as well as by the
        // student pages, and its _t() prefers the hub's i18nT when it exists.
        // The same two suffix keys therefore have to live in BOTH tables, or
        // the teacher's Greek hub renders the English fallback. The
        // i18n-key-coverage test is what catches the omission.
        'duration.secondsSuffix': { en: 's', el: '\u00a0δ.' },
        'duration.minutesSuffix': { en: 'm', el: '\u00a0λ.' },
        'leaderboard.stat.avgScore': { en: 'Avg Score', el: 'Μέσος Βαθμός' },
        'leaderboard.stat.topScore': { en: 'Top Score', el: 'Κορυφαίος Βαθμός' },
        'leaderboard.stat.healthy':  { en: 'Healthy',   el: 'Υγιείς' },
        'leaderboard.stat.warning':  { en: 'Warning',   el: 'Προσοχή' },
        'leaderboard.stat.critical': { en: 'Critical',  el: 'Κρίσιμα' },
        // Leaderboard internals (shared with student app — mirror the keys in login-i18n.js)
        'leaderboard.empty.joinTeam':   { en: 'Join a team to see your dashboard', el: 'Μπες σε μια ομάδα για να δεις τον πίνακά σου' },
        'leaderboard.empty.noData':     { en: 'No team data available', el: 'Δεν υπάρχουν διαθέσιμα δεδομένα ομάδας' },
        'leaderboard.empty.noDataYet':  { en: 'No team data available', el: 'Δεν υπάρχουν ακόμη διαθέσιμα δεδομένα ομάδας' },
        'leaderboard.empty.teacher':    { en: 'No session data', el: 'Δεν υπάρχουν δεδομένα συνεδρίας' },
        'leaderboard.error.dashboard':  { en: 'Failed to load dashboard', el: 'Αποτυχία φόρτωσης πίνακα' },
        'leaderboard.error.leaderboard':{ en: 'Failed to load leaderboard', el: 'Αποτυχία φόρτωσης κατάταξης' },
        'leaderboard.loading':          { en: 'Loading...', el: 'Φόρτωση...' },
        'leaderboard.demo.note':        { en: 'Demo Mode: Showing sample data.', el: 'Λειτουργία επίδειξης: Εμφάνιση δοκιμαστικών δεδομένων.' },
        'leaderboard.demo.modeLabel':   { en: 'Demo Mode', el: 'Λειτουργία επίδειξης' },
        'leaderboard.demo.refresh':     { en: 'Refresh', el: 'Ανανέωση' },
        'leaderboard.demo.exit':        { en: 'Exit Demo', el: 'Έξοδος' },
        'leaderboard.demo.teamsCount':  { en: '{n} teams', el: '{n} ομάδες' },
        'leaderboard.demo.noData':      { en: 'No data to show', el: 'Δεν υπάρχουν δεδομένα ακόμη' },
        'leaderboard.demo.enable':      { en: 'Demo', el: 'Επίδειξη' },
        'leaderboard.demo.exportCsv':   { en: 'Export CSV', el: 'Εξαγωγή CSV' },
        'leaderboard.demo.exitConfirm': { en: 'Exit demo mode? The mock data will be cleared.', el: 'Έξοδος από τη λειτουργία επίδειξης; Θα διαγραφούν τα δοκιμαστικά δεδομένα.' },
        'leaderboard.demo.exitTitle':   { en: 'Exit demo mode', el: 'Έξοδος από επίδειξη' },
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
        // ⚠ THE GREEK IS AI-DRAFTED AND AWAITS A NATIVE SPEAKER'S REVIEW.
        'leaderboard.scoring.line':     { en: 'Scoring: {preset} (word count {w} · turn balance {t} · info sharing {s} · consensus +{b})',
                                          el: 'Βαθμολόγηση: {preset} (αριθμός λέξεων {w} · ισορροπία σειράς {t} · μοίρασμα πληροφοριών {s} · συναίνεση +{b})' },
        // The leaderboard's sample teams (Demo Mode) come scored with the standard weights.
        'leaderboard.scoring.demoNote': { en: '— the sample teams always use the weights shown; your class’s choice applies to its real teams.', el: '— οι ομάδες-δείγματα βαθμολογούνται πάντα έτσι· η επιλογή της τάξης σου ισχύει για τις πραγματικές της ομάδες.' },
        'leaderboard.scoring.default':  { en: 'Standard', el: 'Τυπική' },
        'leaderboard.scoring.writing':  { en: 'Writing first', el: 'Πρώτα η γραφή' },
        'leaderboard.scoring.collaboration': { en: 'Collaboration first', el: 'Πρώτα η συνεργασία' },
        'leaderboard.scoring.mixed':    { en: "Teams with a research arm always score with Standard; Export CSV lists each team's weights.",
                                          el: 'Οι ομάδες με ερευνητικό σκέλος βαθμολογούνται πάντα με την Τυπική· η Εξαγωγή CSV δείχνει τα βάρη κάθε ομάδας.' },
        'leaderboard.scoring.published': { en: 'Standings last published with {published}; the next publish uses {preset}.',
                                          el: 'Η κατάταξη δημοσιεύτηκε τελευταία με τη ρύθμιση «{published}»· η επόμενη δημοσίευση θα χρησιμοποιήσει τη ρύθμιση «{preset}».' },
        // Above the teacher's table while runs are still loading on the local
        // device (the read bound in analytics/firebase-service.js).
        // The Greek has been checked by a native speaker (24 Oct 2026).
        'leaderboard.loading.runs':     { en: 'Still loading {n} earlier team sessions on your device: they are not in the scores or the Done column yet, and load a few lessons at a time each time the hub is opened.',
                                          el: 'Φορτώνονται ακόμη {n} παλαιότερες συνεδρίες ομάδων σε αυτή τη συσκευή: δεν περιλαμβάνονται ακόμη σε αυτούς τους βαθμούς ούτε στη στήλη «Ολοκλ.», και φορτώνονται σταδιακά, λίγα μαθήματα σε κάθε άνοιγμα του κόμβου.' },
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
        'leaderboard.alert.turnBalance.critical': { en: 'Critical: Very low turn balance', el: 'Κρίσιμο: Πολύ χαμηλή ισορροπία συμμετοχής' },
        'leaderboard.alert.turnBalance.warning':  { en: 'Low turn balance', el: 'Χαμηλή ισορροπία συμμετοχής' },
        'leaderboard.alert.infoSharing.critical': { en: 'Critical: Almost no information sharing', el: 'Κρίσιμο: Σχεδόν καθόλου ανταλλαγή πληροφοριών' },
        'leaderboard.alert.infoSharing.warning':  { en: 'Low information sharing', el: 'Χαμηλή ανταλλαγή πληροφοριών' },
        'leaderboard.alert.decline.critical':     { en: 'Critical: Significant performance decline', el: 'Κρίσιμο: Σημαντική πτώση επίδοσης' },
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
        'leaderboard.health.okRec':     { en: 'The team is performing well. No action needed.', el: 'Αυτή η ομάδα τα πάει καλά. Δεν χρειάζεται ενέργεια.' },
        'leaderboard.trend.fromLast':   { en: 'from last session', el: 'από την προηγούμενη συνεδρία' },
        'leaderboard.enc.up':           { en: 'Great improvement! Keep it up!', el: 'Μεγάλη βελτίωση! Συνεχίστε έτσι!' },
        'leaderboard.enc.down':         { en: 'Every team has challenges. Focus on collaboration!', el: 'Κάθε ομάδα έχει προκλήσεις. Εστιάστε στη συνεργασία!' },
        'leaderboard.enc.flat':         { en: 'Consistent performance! Push even higher!', el: 'Σταθερή απόδοση! Ανεβάστε τον πήχη ακόμη πιο ψηλά!' },
        'leaderboard.done.title':       { en: 'Inspection experiences your team has completed', el: 'Εμπειρίες επιθεώρησης που ολοκλήρωσε η ομάδα σου' },
        'leaderboard.done.one':         { en: '✓ {n} experience completed', el: '✓ {n} εμπειρία ολοκληρώθηκε' },
        'leaderboard.done.other':       { en: '✓ {n} experiences completed', el: '✓ {n} εμπειρίες ολοκληρώθηκαν' },
        'leaderboard.rankings.hide':    { en: 'Hide Rankings', el: 'Απόκρυψη κατάταξης' },
        'leaderboard.rankings.show':    { en: 'Show Rankings', el: 'Εμφάνιση κατάταξης' },
        'leaderboard.table.aria':       { en: 'Team rankings', el: 'Κατάταξη ομάδων' },
        'leaderboard.breakdown.title':  { en: 'Performance Breakdown', el: 'Ανάλυση απόδοσης' },
        'leaderboard.metric.wordCount': { en: 'Word Count', el: 'Αριθμός λέξεων' },
        'leaderboard.metric.turnBalance':{ en: 'Turn Balance', el: 'Ισορροπία σειράς' },
        'leaderboard.metric.infoSharing':{ en: 'Info Sharing', el: 'Μοίρασμα πληροφοριών' },
        'leaderboard.metric.consensus': { en: 'Consensus', el: 'Συναίνεση' },
        'leaderboard.extra.heading':    { en: 'Additional signals (not scored)', el: 'Πρόσθετα σήματα (χωρίς βαθμολογία)' },
        'leaderboard.extra.ttfi':       { en: 'Time to first input', el: 'Χρόνος μέχρι την πρώτη συμμετοχή' },
        'leaderboard.extra.ttfiNote':   { en: 'Faster = ready to engage sooner', el: 'Πιο γρήγορα = έτοιμοι να συμμετάσχουν νωρίτερα' },
        'leaderboard.extra.hints':      { en: 'Hints used', el: 'Υποδείξεις που χρησιμοποιήθηκαν' },
        'leaderboard.extra.hintsNote':  { en: 'Using hints is a learning behaviour, not a penalty', el: 'Η χρήση υποδείξεων είναι μαθησιακή συμπεριφορά, όχι ποινή' },
        'leaderboard.standing.title':   { en: 'Your Standing', el: 'Η θέση σου' },
        'leaderboard.standing.range':   { en: '(Teams {start}-{end} of {total})', el: '(Ομάδες {start}-{end} από {total})' },
        'leaderboard.you':              { en: ' (You)', el: ' (Εσύ)' },
        'leaderboard.achievements.title':{ en: 'Team Achievements', el: 'Επιτεύγματα ομάδας' },
        'leaderboard.snapshot.note':    { en: 'Class leaderboard · weekly snapshot, last updated {date}', el: 'Κατάταξη τάξης · εβδομαδιαίο στιγμιότυπο, τελευταία ενημέρωση {date}' },
        'leaderboard.cmp.noData':       { en: 'Could not load team data.', el: 'Δεν ήταν δυνατή η φόρτωση δεδομένων ομάδας.' },
        'leaderboard.cmp.overall':      { en: 'Overall', el: 'Συνολικά' },
        'leaderboard.summary.title':    { en: 'Session Complete!', el: 'Η συνεδρία ολοκληρώθηκε!' },
        'leaderboard.summary.teamScore':{ en: 'Team Score', el: 'Βαθμός ομάδας' },
        'leaderboard.summary.breakdown':{ en: 'Score Breakdown', el: 'Ανάλυση βαθμού' },
        'leaderboard.summary.yes':      { en: 'Yes', el: 'Ναι' },
        'leaderboard.summary.no':       { en: 'No', el: 'Όχι' },
        'leaderboard.summary.newAchievements':{ en: 'New Achievements!', el: 'Νέα επιτεύγματα!' },
        'leaderboard.summary.highlights':{ en: 'Team Highlights', el: 'Σημεία ομάδας' },
        'leaderboard.summary.continue': { en: 'Continue', el: 'Συνέχεια' },
        'leaderboard.hl.teamwork':      { en: 'Excellent teamwork - everyone contributed equally!', el: 'Εξαιρετική ομαδικότητα - όλοι συνέβαλαν εξίσου!' },
        'leaderboard.hl.sharing':       { en: 'Great information sharing between team members!', el: 'Εξαιρετικό μοίρασμα πληροφοριών μεταξύ των μελών!' },
        'leaderboard.hl.decision':      { en: 'Strong decision-making as a team!', el: 'Δυνατή λήψη αποφάσεων ως ομάδα!' },
        'leaderboard.hl.tipRoles':      { en: 'Tip: Try rotating roles next time for more balanced participation.', el: 'Συμβουλή: Δοκιμάστε να εναλλάσσετε ρόλους την επόμενη φορά για πιο ισορροπημένη συμμετοχή.' },
        'leaderboard.hl.tipShare':      { en: 'Tip: Remember to share your unique information with teammates!', el: 'Συμβουλή: Θυμηθείτε να μοιραστείτε τις μοναδικές σας πληροφορίες με τους συμπαίκτες!' },
        'leaderboard.hl.default':       { en: 'Good session! Keep practicing together.', el: 'Καλή συνεδρία! Συνεχίστε να εξασκείστε μαζί.' },
        'hub.students.err.permission': { en: "You don't have permission to list students.", el: 'Δεν έχετε δικαίωμα να δείτε τη λίστα μαθητών.' },
        'hub.students.err.network':    { en: "Couldn't load students (network). Try Refresh.", el: 'Οι μαθητές δεν φόρτωσαν (πρόβλημα δικτύου). Πατήστε «Ανανέωση».' },
        'hub.students.loading':        { en: 'Loading students…', el: 'Φόρτωση μαθητών…' },
        'hub.students.empty':          { en: 'No students have logged in.', el: 'Κανένας μαθητής δεν έχει συνδεθεί ακόμη.' },
        'hub.students.noMatch':        { en: 'No match.', el: 'Κανένα αποτέλεσμα.' },
        'hub.students.count.one':      { en: '{n} student', el: '{n} μαθητής' },
        'hub.students.count.other':    { en: '{n} students', el: '{n} μαθητές' },
        'hub.students.search':         { en: 'Search name or email', el: 'Αναζήτηση ονόματος ή e-mail' },
        'hub.students.refresh':        { en: 'Refresh', el: 'Ανανέωση' },
        'hub.students.badge.in':       { en: 'In {team} · {cls}', el: 'Ομάδα: {team} · {cls}' },
        'hub.students.badge.assigned': { en: 'Assigned · {team}', el: 'Σε ομάδα: {team}' },
        'hub.students.badge.unassigned': { en: 'Unassigned', el: 'Χωρίς ομάδα' },
        'hub.students.noName':         { en: '(no name)', el: '(χωρίς όνομα)' },
        'hub.students.remove':         { en: 'Remove', el: 'Αφαίρεση' },
        'hub.students.removeConfirm':  { en: 'Remove the student? Removal blocks the account from signing in, deletes their record, and unassigns them from any team. You can restore the account from the "Removed" tab.', el: 'Αφαίρεση του μαθητή; Ο λογαριασμός δεν θα μπορεί να συνδεθεί, η εγγραφή του διαγράφεται και βγαίνει από κάθε ομάδα. Μπορείτε να τον επαναφέρετε από την καρτέλα «Αφαιρεμένοι».' },
        'hub.students.removeFail':     { en: 'Could not remove the student record: ', el: 'Δεν ήταν δυνατή η αφαίρεση της εγγραφής: ' },
        'hub.students.removed.hint':   { en: 'Removed accounts are blocked from signing in. Restore an account to let the student back in.', el: 'Οι λογαριασμοί που αφαιρέθηκαν δεν μπορούν να συνδεθούν. Πατήστε «Επαναφορά» για να μπορεί ο μαθητής να συνδεθεί ξανά.' },
        'hub.students.badge.removed':  { en: 'Sign-in blocked', el: 'Χωρίς πρόσβαση' },
        'hub.students.restore':        { en: 'Restore', el: 'Επαναφορά' },
        'hub.students.restoreConfirm': { en: 'Restore the student? They will be able to sign in again, and will reappear in the list above the next time they log in.', el: 'Επαναφορά του μαθητή; Θα μπορεί να συνδεθεί ξανά και θα εμφανιστεί στη λίστα παραπάνω την επόμενη φορά που θα συνδεθεί.' },
        'hub.students.restoreFail':    { en: 'Could not restore the student: ', el: 'Δεν ήταν δυνατή η επαναφορά του μαθητή: ' },
        'hub.students.tab.active':     { en: 'Active', el: 'Ενεργοί' },

        // ── Admin teacher-management + live-session status ──
        // The four admin dialogs did `mvAlert('Error: ' + err.message,
        // { title: 'Error' })` — a raw backend message under a hardcoded
        // English title. The raw reason still goes to console.error for
        // whoever debugs it; the teacher gets something they can act on.
        'hub.admin.errTitle':          { en: 'Something went wrong',
                                         el: 'Κάτι πήγε στραβά' },
        'hub.admin.revokeFail':        { en: 'Could not revoke that teacher’s access.',
                                         el: 'Δεν ήταν δυνατή η ανάκληση της πρόσβασης του εκπαιδευτικού.' },
        'hub.admin.adminFail':         { en: 'Could not change that teacher’s admin status.',
                                         el: 'Δεν ήταν δυνατή η αλλαγή των δικαιωμάτων διαχειριστή.' },
        'hub.admin.approveFail':       { en: 'Could not approve that teacher.',
                                         el: 'Δεν ήταν δυνατή η έγκριση του εκπαιδευτικού.' },
        'hub.admin.dismissFail':       { en: 'Could not dismiss that request.',
                                         el: 'Δεν ήταν δυνατή η απόρριψη του αιτήματος.' },
        'hub.mc.live.starting':        { en: 'Starting session…',
                                         el: 'Έναρξη μαθήματος…' },
        'hub.mc.live.started':         { en: 'Session started. Opening live dashboard in a new tab…',
                                         el: 'Το μάθημα ξεκίνησε. Ανοίγει η παρακολούθηση μαθήματος σε νέα καρτέλα…' },
        'hub.mc.live.startFail':       { en: 'Could not start the session. Check your connection and try again.',
                                         el: 'Δεν ήταν δυνατή η έναρξη του μαθήματος. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.' },

        // ── The teacher's "Logged-in students" assignment card ──
        // MCStudentRoster.paint/_row/_errorHtml rendered the entire card in
        // hardcoded English, so a Greek teacher met one English panel at the
        // top of the Teams tab — the panel they use to place every student.
        'hub.roster.title':            { en: 'Logged-in students',
                                         el: 'Συνδεδεμένοι μαθητές' },
        'hub.roster.subtitle':         { en: 'assign to a team — they join automatically, no code',
                                         el: 'βάλτε τους σε ομάδα — μπαίνουν αυτόματα, χωρίς κωδικό' },
        'hub.roster.loading':          { en: 'Loading students…',
                                         el: 'Φόρτωση μαθητών…' },
        'hub.roster.none':             { en: 'No students.',
                                         el: 'Δεν υπάρχουν μαθητές.' },
        // Named slots, not three fragments joined by "·": Greek does not
        // order or punctuate the summary the same way, and a concatenation would
        // leave a translator no way to change either.
        'hub.roster.summary':          { en: '{n} students · {assigned} in teams · {toPlace} waiting',
                                         el: '{n} μαθητές · {assigned} σε ομάδες · {toPlace} περιμένουν' },
        'hub.roster.noTeams':          { en: 'No teams in the class yet — tick the students and press <strong>Form teams</strong>, or create teams below and pick a team for each student here.',
                                         el: 'Η τάξη δεν έχει ακόμη ομάδες — σημειώστε τους μαθητές και πατήστε <strong>Σχηματισμός ομάδων</strong>, ή δημιουργήστε ομάδες πιο κάτω και διαλέξτε ομάδα για κάθε μαθητή εδώ.' },
        'hub.roster.search':           { en: 'Search name or email',
                                         el: 'Αναζήτηση ονόματος ή e-mail' },
        'hub.roster.refresh':          { en: 'Refresh',
                                         el: 'Ανανέωση' },
        'hub.roster.refresh.title':    { en: 'Reload the student list',
                                         el: 'Φόρτωση της λίστας μαθητών ξανά' },
        'hub.roster.noName':           { en: '(no name)',
                                         el: '(χωρίς όνομα)' },
        'hub.roster.unassigned':       { en: '— Unassigned —',
                                         el: '— Χωρίς ομάδα —' },
        // The accessible name for each row's team select. It had none,
        // so a screen-reader teacher met a column of unlabelled combo boxes.
        // One interpolated string rather than concatenated fragments, so the
        // Greek can order the parts naturally.
        'hub.roster.assignAria':       { en: 'Team for {name} ({email})',
                                         el: 'Ομάδα για {name} ({email})' },
        // (The read-only 'hub.roster.joined' pill was replaced by
        // hub.roster.joinedBadge + a move-capable select — see below.)
        // Both error branches. The strings name a Firestore collection because the
        // remedy is a rules change the teacher must ask for by name.
        'hub.roster.err.permission':   { en: 'Couldn’t read the student list — your account isn’t allowed to see it. Ask your administrator to give teachers access to the student list, then tap Refresh.',
                                         el: 'Δεν ήταν δυνατή η ανάγνωση της λίστας μαθητών — ο λογαριασμός σας δεν έχει δικαίωμα να τη δει. Ζητήστε από τον διαχειριστή να δώσει πρόσβαση στους εκπαιδευτικούς και πατήστε «Ανανέωση».' },
        'hub.roster.err.network':      { en: 'Couldn’t load the student list (network). Tap Refresh to retry.',
                                         el: 'Δεν ήταν δυνατή η φόρτωση της λίστας μαθητών (πρόβλημα δικτύου). Πατήστε «Ανανέωση» για νέα προσπάθεια.' },
        'hub.students.tab.removed':    { en: 'Removed', el: 'Αφαιρεμένοι' },
        'hub.students.removed.none':   { en: 'No removed students.', el: 'Δεν υπάρχουν αφαιρεμένοι μαθητές.' },
        'hub.students.purge':          { en: 'Delete forever', el: 'Οριστική διαγραφή' },
        'hub.students.purgeConfirm':   { en: 'Permanently delete the student from the list? Sign-in stays blocked and the account cannot be restored from here. The deletion cannot be undone.', el: 'Οριστική διαγραφή του μαθητή από τη λίστα; Η σύνδεση μένει αποκλεισμένη και ο λογαριασμός δεν μπορεί να επανέλθει από εδώ. Η διαγραφή δεν αναιρείται.' },
        'hub.students.purgeFail':      { en: 'Could not delete the student permanently: ', el: 'Δεν ήταν δυνατή η οριστική διαγραφή του μαθητή: ' },
        // Shared "Cancel" for app-native mvConfirm dialogs (ui-dialogs.js
        // falls back to the English literal when cancelText is omitted, which
        // left the new Remove/Restore dialogs half-translated under EL).
        'hub.common.cancel':           { en: 'Cancel', el: 'Ακύρωση' },
        'team.empty.noClass':      { en: 'No class selected', el: 'Δεν έχει επιλεγεί τάξη' },
        'team.empty.noClass.sub':  { en: 'Pick a class on the left to manage its teams.', el: 'Επιλέξτε μια τάξη αριστερά για να διαχειριστείτε τις ομάδες της.' },
        'team.empty.noTeams':      { en: 'No teams', el: 'Καμία ομάδα ακόμη' },
        'team.empty.noTeams.sub':  { en: 'Create teams, then assign your logged-in students to them above — no codes needed.', el: 'Δημιουργήστε ομάδες και μετά βάλτε σε αυτές τους συνδεδεμένους μαθητές παραπάνω — χωρίς κωδικούς.' },
        'team.label.teams':        { en: 'Teams', el: 'Ομάδες' },
        'team.label.condition':    { en: 'Condition', el: 'Συνθήκη' },
        'team.btn.create':         { en: 'Create Teams', el: 'Δημιουργία ομάδων' },
        'team.btn.addTeams':       { en: '+ Add Teams', el: '+ Προσθήκη ομάδων' },
        'team.stat.teams':         { en: 'Teams', el: 'Ομάδες' },
        'team.stat.ready':         { en: 'Ready', el: 'Έτοιμες' },
        // Counts students who joined on their own device, not the roster:
        // "Students 0" sat beside a roster of eleven placed students.
        'team.stat.joined':        { en: 'Joined', el: 'Συνδέθηκαν' },
        'team.stat.readyTitle':    { en: 'Teams whose seats are all taken by students who joined on their own device', el: 'Ομάδες όπου όλες οι θέσεις έχουν πιαστεί από μαθητές που μπήκαν από τη δική τους συσκευή' },
        'team.stat.progressTitle': { en: 'The share of teams that are ready', el: 'Το ποσοστό των ομάδων που είναι έτοιμες' },
        'team.card.badgeTitle':    { en: 'Joined on their own device: {n} of {max}', el: 'Μπήκαν από τη δική τους συσκευή: {n} από {max}' },
        'team.stat.joinedTitle':   { en: 'Students who have joined their team on their own device', el: 'Μαθητές που μπήκαν στην ομάδα τους από τη δική τους συσκευή' },
        'team.stat.progress':      { en: 'Progress', el: 'Πρόοδος' },
        'team.count.title':        { en: 'Number of teams', el: 'Αριθμός ομάδων' },
        'team.btn.printCodes':     { en: 'Print Codes', el: 'Εκτύπωση κωδικών' },
        'team.btn.export':         { en: 'Export', el: 'Εξαγωγή' },
        'team.btn.deleteAll':      { en: 'Delete All', el: 'Διαγραφή όλων' },
        'team.status.waiting':     { en: 'Waiting', el: 'Αναμονή' },
        'team.copy':               { en: 'Copy', el: 'Αντιγραφή' },
        'team.roster.heading':     { en: 'Roster', el: 'Μέλη' },
        'team.roster.remove':      { en: 'Remove', el: 'Αφαίρεση' },
        // The × buttons were named only "×". A screen-reader teacher
        // heard a row of identical "times" buttons with no way to tell which
        // student each one removed. The glyph is aria-hidden now and the labels
        // carry the name; `title` still supplies the sighted hover tooltip.
        'team.roster.removeNamed': { en: 'Remove {email} from roster', el: 'Αφαίρεση του {email} από την ομάδα' },
        'team.roster.syncFailed':  { en: 'Could not save that team assignment online — the student will not see it. Check your connection and try again.', el: 'Δεν ήταν δυνατή η αποθήκευση της ομάδας στο διαδίκτυο — ο μαθητής δεν θα τη δει. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.' },
        'team.btn.delete':         { en: 'Delete', el: 'Διαγραφή' },
        'team.btn.cancel':         { en: 'Cancel', el: 'Ακύρωση' },
        'team.cond.none':          { en: 'No Condition', el: 'Καμία συνθήκη' },
        // Shown while the hub is still hydrating the teacher's class→arm
        // pins. Before the loading state, an early paint offered the unlocked
        // picker and a team could be created into the wrong study arm.
        'team.cond.loading':       { en: 'Loading condition…', el: 'Φόρτωση συνθήκης…' },
        'team.cond.loadingTitle':  { en: 'Loading the class\u2019s research condition…',
                                     el: 'Φόρτωση της ερευνητικής συνθήκης της τάξης…' },
        'team.cond.asym':          { en: 'Asymmetric', el: 'Ασύμμετρη' },
        'team.cond.sym':           { en: 'Symmetric', el: 'Συμμετρική' },
        'team.cond.classSuffix':   { en: 'class condition', el: 'συνθήκη τάξης' },
        'team.cond.lockedTitle':   { en: 'Locked to the class research condition (change it in class Settings)', el: 'Κλειδωμένη στην ερευνητική συνθήκη της τάξης (αλλάξτε την στις Ρυθμίσεις της τάξης)' },
        'team.cond.badge.arAsym':  { en: 'AR · Asymmetric', el: 'AR · Ασύμμετρη' },
        'team.cond.badge.arSym':   { en: 'AR · Symmetric', el: 'AR · Συμμετρική' },
        'team.cond.badge.paperAsym': { en: 'Paper · Asymmetric', el: 'Χαρτί · Ασύμμετρη' },
        'team.cond.badge.paperSym':  { en: 'Paper · Symmetric', el: 'Χαρτί · Συμμετρική' },
        'team.paper.title':          { en: 'Paper class — no app teams', el: 'Τάξη με έντυπο υλικό — χωρίς ομάδες στην εφαρμογή' },
        'team.paper.body':           { en: 'The class is in the {arm} condition: students work entirely from the printed station kits and never open the app. Print the kits from Content Library → Print Materials, and collect the per-station survey with the paper survey page linked there.',
                                       el: 'Η τάξη είναι στη συνθήκη {arm}: οι μαθητές δουλεύουν μόνο με τα έντυπα σετ σταθμών και δεν ανοίγουν την εφαρμογή. Τυπώστε τα σετ από τη Βιβλιοθήκη περιεχομένου → Υλικό εκτύπωσης και μαζέψτε το ερωτηματολόγιο κάθε σταθμού με τη σελίδα του έντυπου ερωτηματολογίου που υπάρχει εκεί.' },
        'team.confirm.deleteTitle':   { en: 'Delete Team?', el: 'Διαγραφή ομάδας;' },
        'team.confirm.deleteMsg':     { en: 'Are you sure you want to delete <strong>{name}</strong>? All team members will be removed.', el: 'Θέλετε σίγουρα να διαγράψετε την ομάδα <strong>{name}</strong>; Όλα τα μέλη της θα αφαιρεθούν.' },
        'team.confirm.deleteAllTitle': { en: 'Delete All Teams?', el: 'Διαγραφή όλων των ομάδων;' },
        // The {n} substitution happens caller-side with no singular/plural
        // branch, so the strings are written to read correctly for ANY n
        // ("Delete all (1)" — not "Delete All 1 Teams").
        'team.confirm.deleteAllMsg':   { en: 'You are about to permanently delete <strong>every team ({n} total)</strong> and remove all members.', el: 'Θα διαγραφούν οριστικά <strong>όλες οι ομάδες ({n} συνολικά)</strong> και θα αφαιρεθούν όλα τα μέλη.' },
        'team.confirm.deleteAllBtn':   { en: 'Delete all ({n})', el: 'Διαγραφή όλων ({n})' },
        // Joining story: roster auto-assign is the PRIMARY path (see
        // team.roster.heading / team.empty.noTeams.sub); the printed team
        // code is only the manual fallback. The old string ("Share the
        // codes with your students") contradicted that — and broke on n=1.
        'team.created':            { en: 'Created {n} teams. Place students in them from the list above; they join automatically, no code.', el: 'Δημιουργήθηκαν {n} ομάδες. Βάλτε μαθητές σε αυτές από τη λίστα πιο πάνω· μπαίνουν αυτόματα, χωρίς κωδικό.' },
        // Fewer teams than requested. Keeps both counts, because "some
        // of them" is the one thing the teacher needs to know before they
        // hand out codes.
        'team.createdPartial':     { en: 'Created {n} of {requested} teams. The team ID range is full — delete unused teams, then try again.', el: 'Δημιουργήθηκαν {n} από {requested} ομάδες. Το εύρος αναγνωριστικών ομάδας είναι πλήρες — διάγραψε ομάδες που δεν χρησιμοποιούνται και δοκίμασε ξανά.' },
        'team.notSignedIn':        { en: 'Your sign-in has not finished loading. Wait a moment, then try again.', el: 'Η σύνδεσή σας δεν έχει ολοκληρωθεί ακόμη. Περιμένετε λίγο και δοκιμάστε ξανά.' },
        'team.rosterRemoveUnsynced': { en: "Couldn't update the cloud roster — the student may still be auto-placed onto the team. Check your connection and remove them again.", el: 'Δεν ήταν δυνατή η ενημέρωση της ομάδας στο διαδίκτυο — ο μαθητής μπορεί να μπει ξανά αυτόματα σε αυτή την ομάδα. Ελέγξτε τη σύνδεση και αφαιρέστε τον ξανά.' },
        // A joined member is movable/removable from BOTH teacher panels.
        'team.member.remove':        { en: 'Remove from team', el: 'Αφαίρεση από την ομάδα' },
        'team.member.removeNamed':   { en: 'Remove {name} from team', el: 'Αφαίρεση του/της {name} από την ομάδα' },
        'team.confirm.removeMemberTitle': { en: 'Remove from team?', el: 'Αφαίρεση από την ομάδα;' },
        'team.confirm.removeMemberMsg': { en: 'Remove <strong>{name}</strong> from the team? Their device returns to Team Setup, and you can re-assign them from “Logged-in students”.',
                                          el: 'Να αφαιρεθεί ο/η <strong>{name}</strong> από την ομάδα; Η συσκευή του/της επιστρέφει στη «Ρύθμιση Ομάδας» και μπορείτε να τον/την βάλετε ξανά σε ομάδα από τους «Συνδεδεμένους μαθητές».' },
        'team.memberRemoveUnsynced': { en: "Couldn't update the team online — the student is still on it for their device. Check your connection and remove them again.",
                                       el: 'Δεν ήταν δυνατή η ενημέρωση της ομάδας στο διαδίκτυο — ο μαθητής μένει σε αυτήν στη συσκευή του. Ελέγξτε τη σύνδεση και αφαιρέστε τον ξανά.' },
        'team.roleReleaseFailed':    { en: "Removed from the team, but their weekly role couldn't be freed online — a replacement may see that role as taken. Check your connection, re-add the student to the team and remove them again to retry.",
                                       el: 'Αφαιρέθηκε από την ομάδα, αλλά ο ρόλος της εβδομάδας δεν ελευθερώθηκε στο διαδίκτυο — ένας αντικαταστάτης μπορεί να δει τον ρόλο πιασμένο. Ελέγξτε τη σύνδεση, προσθέστε ξανά τον μαθητή στην ομάδα και αφαιρέστε τον ξανά για νέα προσπάθεια.' },
        'team.deleteUnsynced':       { en: "Couldn't delete the team online — it still exists for its students. Check your connection and delete it again.",
                                       el: 'Δεν ήταν δυνατή η διαγραφή της ομάδας στο διαδίκτυο — υπάρχει ακόμη για τους μαθητές της. Ελέγξτε τη σύνδεση και διαγράψτε την ξανά.' },
        'team.deleteAllUnsynced':    { en: "Couldn't delete {n} team(s) online — they still exist for their students. Check your connection and try again.",
                                       el: 'Δεν ήταν δυνατή η διαγραφή {n} ομάδας/ομάδων στο διαδίκτυο — υπάρχουν ακόμη για τους μαθητές τους. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.' },
        'hub.roster.joinedBadge':    { en: 'joined', el: 'συνδέθηκε' },
        'hub.roster.moveTitle':      { en: 'Change the student\'s team?', el: 'Αλλαγή ομάδας του μαθητή;' },
        'hub.roster.moveOk':         { en: 'Move', el: 'Μετακίνηση' },
        'hub.roster.moveConfirm':    { en: '{email} has already joined {from}. Move them to {to}? Their device leaves the team immediately and re-joins the new one.',
                                       el: 'Ο/Η {email} έχει ήδη μπει στην ομάδα {from}. Να μετακινηθεί στην ομάδα {to}; Η συσκευή του/της φεύγει αμέσως από την ομάδα και μπαίνει στη νέα.' },
        'hub.roster.unassignConfirm': { en: '{email} has already joined {from}. Remove them from it? Their device returns to Team Setup.',
                                        el: 'Ο/Η {email} έχει ήδη μπει στην ομάδα {from}. Να αφαιρεθεί από αυτήν; Η συσκευή του/της επιστρέφει στη «Ρύθμιση Ομάδας».' },
        'hub.students.stripFailed':  { en: 'The account was removed, but their team seat could not be freed online. Use the team card\'s × to remove them from the team once your connection recovers.',
                                       el: 'Ο λογαριασμός αφαιρέθηκε, αλλά η θέση του στην ομάδα δεν ελευθερώθηκε στο διαδίκτυο. Πατήστε το × στην κάρτα της ομάδας για να τον αφαιρέσετε μόλις επανέλθει η σύνδεση.' },
        // A mid-lesson curriculum-week change is a decision, not a side
        // effect of prepping next week early.
        'hub.mc.settings.weekLiveTitle':   { en: 'Change week during a live session?', el: 'Αλλαγή εβδομάδας ενώ γίνεται ζωντανό μάθημα;' },
        'hub.mc.settings.weekLiveConfirm': { en: 'The class has a LIVE session running. Changing the curriculum week now changes what students see as soon as their current run ends. Change it anyway?',
                                             el: 'Η τάξη έχει ΖΩΝΤΑΝΟ μάθημα σε εξέλιξη. Αν αλλάξετε τώρα την εβδομάδα του προγράμματος, αλλάζει ό,τι βλέπουν οι μαθητές μόλις τελειώσει αυτό που κάνουν τώρα. Να αλλάξει παρ’ όλα αυτά;' },
        'hub.mc.settings.weekLiveOk':      { en: 'Change week', el: 'Αλλαγή εβδομάδας' },
        'hub.mc.settings.weekKept':        { en: 'Week unchanged.', el: 'Η εβδομάδα δεν άλλαξε.' },
        'team.none.print':         { en: 'No teams to print.', el: 'Καμία ομάδα για εκτύπωση.' },
        'team.none.export':        { en: 'No teams to export.', el: 'Καμία ομάδα για εξαγωγή.' },
        'team.none.delete':        { en: 'No teams to delete.', el: 'Καμία ομάδα για διαγραφή.' },
        'hub.an.data.tab.session': { en: 'Session',                                                              el: 'Συνεδρία' },
        'hub.an.data.tab.collaboration': { en: 'Collaboration',                                                  el: 'Συνεργασία' },
        'hub.an.data.tab.storytelling':  { en: 'Storytelling',                                                   el: 'Αφήγηση' },
        'hub.an.data.tab.language':{ en: 'Language',                                                             el: 'Γλώσσα' },
        'hub.an.data.tab.writing': { en: 'Writing',                                                             el: 'Γραφή' },
        'hub.an.data.tab.navigation': { en: 'Navigation',                                                       el: 'Πλοήγηση' },
        'hub.an.data.session.h':   { en: 'Session & Context Data',                                               el: 'Δεδομένα συνεδρίας και πλαισίου' },
        'hub.an.data.session.p':   { en: 'Basic session information and team configuration',                     el: 'Βασικές πληροφορίες συνεδρίας και διαμόρφωση ομάδας' },
        'hub.an.data.collab.h':    { en: 'Collaborative Learning Metrics',                                       el: 'Δείκτες συνεργατικής μάθησης' },
        'hub.an.data.collab.p':    { en: 'Indicators of collaborative language learning behaviors',              el: 'Δείκτες συμπεριφορών συνεργατικής εκμάθησης γλώσσας' },
        'hub.an.data.story.h':     { en: 'Storytelling Engagement',                                              el: 'Εμπλοκή στην αφήγηση' },
        'hub.an.data.story.p':     { en: 'How students engage with narrative elements',                          el: 'Πώς οι μαθητές εμπλέκονται με τα αφηγηματικά στοιχεία' },
        'hub.an.data.lang.h':      { en: 'Language Learning Indicators',                                         el: 'Δείκτες εκμάθησης γλώσσας' },
        'hub.an.data.lang.p':      { en: 'Vocabulary and language function progress',                            el: 'Πρόοδος λεξιλογίου και γλωσσικών λειτουργιών' },
        'hub.an.data.writing.h':   { en: 'Writing Production Analytics',                                          el: 'Αναλυτικά στοιχεία γραφής' },
        'hub.an.data.writing.p':   { en: 'Writing process and output metrics',                                   el: 'Μετρικές διαδικασίας και αποτελέσματος γραφής' },
        'hub.an.data.nav.h':       { en: 'Navigation & AR Interaction',                                          el: 'Πλοήγηση και χρήση του AR' },
        'hub.an.data.nav.p':       { en: 'Physical movement and AR engagement',                                  el: 'Κίνηση στον χώρο και χρήση του AR' },

        // ── Shared role names ──────────────────────────────────────────
        'hub.role.navigator':      { en: 'Navigator',                                                             el: 'Πλοηγός' },
        'hub.role.narrator':       { en: 'Narrator',                                                              el: 'Αφηγητής' },
        'hub.role.recorder':       { en: 'Recorder',                                                              el: 'Καταγραφέας' },
        'hub.role.critic':         { en: 'Critic',                                                                el: 'Κριτικός' },

        // ── Help tab ───────────────────────────────────────────────────
        'hub.help.title':          { en: 'Help',                                                                  el: 'Βοήθεια' },
        'hub.help.intro':          { en: 'Teacher documentation — how the MARS-VET system works in practice.',
                                     el: 'Οδηγός για τον εκπαιδευτικό — πώς λειτουργεί το MARS-VET στην πράξη.' },
        // Research conditions
        'hub.help.rc.title':       { en: 'Research Conditions',                                                   el: 'Ερευνητικές συνθήκες' },
        'hub.help.rc.intro':       { en: 'When you create a class you assign one research condition. The condition controls what students see during the writing task and what comparison the data supports.',
                                     el: 'Όταν δημιουργείτε μια τάξη, ορίζετε μία ερευνητική συνθήκη. Η συνθήκη ορίζει τι βλέπουν οι μαθητές στην εργασία γραφής και ποια σύγκριση στηρίζουν τα δεδομένα.' },
        'hub.help.rc.asym.title':  { en: 'AR + Asymmetric',                                                       el: 'AR + Ασύμμετρη' },
        'hub.help.rc.asym.p1':     { en: '<strong>Each role sees different information.</strong> The Navigator, Narrator, Recorder, and Critic each see only their own slice of the scenario. To complete the writing task they have to share what they saw with their teammates.',
                                     el: '<strong>Κάθε ρόλος βλέπει διαφορετικές πληροφορίες.</strong> Ο Πλοηγός, ο Αφηγητής, ο Καταγραφέας και ο Κριτικός βλέπουν μόνο το δικό τους κομμάτι του σεναρίου. Για να ολοκληρώσουν την εργασία γραφής πρέπει να μοιραστούν όσα είδαν με τους συμπαίκτες τους.' },
        'hub.help.rc.sym.title':   { en: 'AR + Symmetric',                                                        el: 'AR + Συμμετρική' },
        'hub.help.rc.sym.p1':      { en: '<strong>Everyone sees the same information.</strong> All four roles see the full scenario; nothing is role-exclusive. Students can still divide labour, but no one is forced to share information just to be able to write.',
                                     el: '<strong>Όλοι βλέπουν τις ίδιες πληροφορίες.</strong> Και οι τέσσερις ρόλοι βλέπουν ολόκληρο το σενάριο· τίποτα δεν είναι αποκλειστικό ανά ρόλο. Οι μαθητές μπορούν να μοιράσουν την εργασία, αλλά κανείς δεν υποχρεώνεται να μοιραστεί πληροφορίες απλώς για να μπορέσει να γράψει.' },
        'hub.help.rc.pasym.title': { en: 'Paper + Asymmetric',                                                    el: 'Χαρτί + Ασύμμετρη' },
        'hub.help.rc.pasym.p1':    { en: '<strong>Each role sees different information — no app.</strong> Each role gets a different printed evidence slip from the station kit and must share what their slip shows to complete the written report. Students never open the AR app; they only sign in to fill the research questionnaire.',
                                     el: '<strong>Κάθε ρόλος βλέπει διαφορετικές πληροφορίες — χωρίς εφαρμογή.</strong> Κάθε ρόλος παίρνει διαφορετικό έντυπο φύλλο στοιχείων από το σετ του σταθμού και πρέπει να πει στους άλλους τι δείχνει το φύλλο του, για να ολοκληρωθεί η γραπτή αναφορά. Οι μαθητές δεν ανοίγουν ποτέ την εφαρμογή AR· συνδέονται μόνο για να συμπληρώσουν το ερευνητικό ερωτηματολόγιο.' },
        'hub.help.rc.psym.title':  { en: 'Paper + Symmetric',                                                     el: 'Χαρτί + Συμμετρική' },
        'hub.help.rc.psym.p1':     { en: '<strong>Everyone gets the same printed materials — no app.</strong> All four students see the full printed station kit; nothing is role-exclusive. Collaboration without forced information-sharing, on paper. <strong>Set Mechanism to “Symmetric” in Print Materials before you generate the kit</strong> — the generator defaults to Asymmetric, and the two kits differ.',
                                     el: '<strong>Όλοι παίρνουν το ίδιο έντυπο υλικό — χωρίς εφαρμογή.</strong> Και οι τέσσερις μαθητές βλέπουν ολόκληρο το έντυπο σετ του σταθμού· τίποτα δεν ανήκει σε έναν μόνο ρόλο. Συνεργασία στο χαρτί, χωρίς υποχρεωτικό μοίρασμα πληροφοριών. <strong>Στο Υλικό εκτύπωσης, ορίστε «Τα ίδια για όλους» πριν δημιουργήσετε το σετ</strong> — η προεπιλογή είναι «Ανά ρόλο», και τα δύο σετ διαφέρουν.' },
        'hub.help.rc.scaffold':    { en: '<strong><span class="micon micon-calendar" aria-hidden="true"></span> Scaffolding</strong> is set automatically by week, not by condition: weeks 1–3 use HIGH scaffolding (full templates, sentence frames, word bank, six guided decision points); weeks 4–6 use LOW scaffolding (minimal checklist, hints on demand only). HIGH/LOW is the same in both Asymmetric and Symmetric conditions.',
                                     el: '<strong><span class="micon micon-calendar" aria-hidden="true"></span> Η βοήθεια στο γράψιμο</strong> ορίζεται αυτόματα ανά εβδομάδα, όχι ανά συνθήκη: οι εβδομάδες 1–3 έχουν πλήρη βοήθεια (πλήρη πρότυπα, αρχές προτάσεων, λέξεις για το γράψιμο, έξι σημεία απόφασης με καθοδήγηση)· οι εβδομάδες 4–6 έχουν λίγη βοήθεια (σύντομη λίστα ελέγχου, υποδείξεις μόνο όταν ζητηθούν). Η πλήρης και η λίγη βοήθεια είναι ίδιες και στις δύο συνθήκες, Ασύμμετρη και Συμμετρική.' },
        // How the system works
        'hub.help.sys.title':      { en: 'How the System Works in Practice',                                      el: 'Πώς λειτουργεί το σύστημα στην πράξη' },
        'hub.help.sys.workflow':   { en: 'Student Workflow',                                                      el: 'Τα βήματα των μαθητών' },
        'hub.help.wf.open.t':      { en: '1. Open',                                                               el: '1. Άνοιγμα' },
        'hub.help.wf.open.d':      { en: 'Each student opens the app on their own device',                            el: 'Κάθε μαθητής ανοίγει την εφαρμογή στη δική του συσκευή' },
        'hub.help.wf.explore.t':   { en: '2. Explore',                                                            el: '2. Εξερεύνηση' },
        'hub.help.wf.explore.d':   { en: 'Read scenario, view info overlays',                                     el: 'Διαβάζουν το σενάριο και βλέπουν τις πληροφορίες πάνω στη σκηνή' },
        'hub.help.wf.discuss.t':   { en: '3. Discuss',                                                            el: '3. Συζήτηση' },
        'hub.help.wf.discuss.d':   { en: 'Team discusses using roles',                                            el: 'Η ομάδα συζητά αξιοποιώντας τους ρόλους' },
        'hub.help.wf.write.t':     { en: '4. Write',                                                              el: '4. Γράψιμο' },
        'hub.help.wf.write.d':     { en: 'Recorder types team response',                                          el: 'Ο Καταγραφέας πληκτρολογεί την απάντηση της ομάδας' },
        'hub.help.wf.review.t':    { en: '5. Review',                                                             el: '5. Έλεγχος' },
        'hub.help.wf.review.d':    { en: 'Critic reviews, team submits',                                          el: 'Ο Κριτικός ελέγχει, η ομάδα υποβάλλει' },
        // Where writing happens
        'hub.help.sys.writing':    { en: 'Where Writing Happens',                                                 el: 'Πού γίνεται το γράψιμο' },
        'hub.help.writing.lead':   { en: 'Writing takes place IN THE APP — every student is signed in on their OWN device, in their own role.', el: 'Το γράψιμο γίνεται ΜΕΣΑ ΣΤΗΝ ΕΦΑΡΜΟΓΗ — κάθε μαθητής είναι συνδεδεμένος στη ΔΙΚΗ ΤΟΥ συσκευή, με τον δικό του ρόλο.' },
        'hub.help.writing.li1':    { en: '<strong>One device per student</strong> — all four teammates use the app simultaneously; the Recorder types the team response on their own device',
                                     el: '<strong>Μία συσκευή ανά μαθητή</strong> — και τα τέσσερα μέλη χρησιμοποιούν την εφαρμογή ταυτόχρονα· ο Καταγραφέας πληκτρολογεί την απάντηση της ομάδας στη δική του συσκευή' },
        'hub.help.writing.li2':    { en: '<strong>Writing help</strong> (templates, sentence starters, a word bank) appears in the Writing Task screen',
                                     el: '<strong>Η βοήθεια στο γράψιμο</strong> (πρότυπα, αρχές προτάσεων, λέξεις για το γράψιμο) εμφανίζεται στην οθόνη της εργασίας γραφής' },
        'hub.help.writing.li3':    { en: '<strong>All team members contribute</strong> — the Recorder types while teammates see the draft appear live on their own screens',
                                     el: '<strong>Όλα τα μέλη συνεισφέρουν</strong> — ο Καταγραφέας πληκτρολογεί, ενώ τα υπόλοιπα μέλη βλέπουν το πρόχειρο ζωντανά στη δική τους οθόνη' },
        'hub.help.writing.li4':    { en: '<strong>Drafts auto-save</strong> and can be exported at the end',
                                     el: '<strong>Τα πρόχειρα αποθηκεύονται αυτόματα</strong> και μπορούν να εξαχθούν στο τέλος' },
        'hub.help.writing.li5':    { en: '<strong>Optional:</strong> the Recorder can use a laptop for easier typing',
                                     el: '<strong>Προαιρετικά:</strong> ο Καταγραφέας μπορεί να χρησιμοποιήσει φορητό υπολογιστή για ευκολότερη πληκτρολόγηση' },
        // Role responsibilities table
        'hub.help.sys.roles':      { en: 'Role Responsibilities During Writing',                                  el: 'Τι κάνει κάθε ρόλος στο γράψιμο' },
        'hub.help.roletbl.role':   { en: 'Role',                                                                  el: 'Ρόλος' },
        'hub.help.roletbl.during': { en: 'During Writing Task',                                                   el: 'Στην εργασία γραφής' },
        'hub.help.role.navigator.d':{ en: 'Ensures all parts of the template are addressed, manages time',        el: 'Διασφαλίζει ότι καλύπτονται όλα τα μέρη του προτύπου, διαχειρίζεται τον χρόνο' },
        // The role as the app defines it (js/team-composition.js ROLES and
        // the student's role picker, onboard.role.narrator).
        'hub.help.role.narrator.d':{ en: 'Reads content aloud to the team',                                     el: 'Διαβάζει το περιεχόμενο φωναχτά στην ομάδα' },
        'hub.help.role.recorder.d':{ en: 'Types the response, using the writing help',                        el: 'Πληκτρολογεί την απάντηση με τη βοήθεια στο γράψιμο' },
        'hub.help.role.critic.d':  { en: 'Reviews for completeness and accuracy before submission',              el: 'Ελέγχει αν η απάντηση είναι πλήρης και σωστή πριν σταλεί' },
        'hub.help.urls.questionnaire':{ en: 'Research Questionnaire',                                             el: 'Ερευνητικό ερωτηματολόγιο' },
        'hub.help.urls.questionnaire.d':{ en: 'The T1/T2/T3 psychometric questionnaire (anxiety, willingness to communicate, cognitive load) — for BOTH the AR and paper classes. Signed-in students are recognised automatically. Share the direct link for the wave you are running:',
                                          el: 'Το ψυχομετρικό ερωτηματολόγιο T1/T2/T3 (άγχος, προθυμία για επικοινωνία, γνωστικό φορτίο) — και για τις τάξεις AR και για τις τάξεις με χαρτί. Οι συνδεδεμένοι μαθητές αναγνωρίζονται αυτόματα. Δώστε τον σύνδεσμο για τη μέτρηση που κάνετε τώρα:' },
        // Paper progress log (PAPER classes' Grading pane)
        'hub.pp.title':            { en: 'Paper progress log — {name}',                                           el: 'Πρόοδος τάξης με χαρτί — {name}' },
        'hub.pp.intro':            { en: 'Record each paper student’s work by hand after the lesson. Names are visible only to teachers; research exports use codes.',
                                     el: 'Καταγράψτε τη δουλειά κάθε μαθητή της τάξης με χαρτί μετά το μάθημα. Τα ονόματα τα βλέπουν μόνο οι εκπαιδευτικοί· οι ερευνητικές εξαγωγές χρησιμοποιούν κωδικούς.' },
        'hub.pp.week':             { en: 'Week',                                                                  el: 'Εβδομάδα' },
        'hub.pp.week0':            { en: 'Training',                                                     el: 'Εκπαίδευση' },
        'hub.pp.addPh':            { en: 'Student name or number',                                                el: 'Όνομα ή αριθμός μαθητή' },
        'hub.pp.add':              { en: 'Add student',                                                           el: 'Προσθήκη μαθητή' },
        'hub.pp.empty':            { en: 'No students — add the class list above (once).',                    el: 'Δεν υπάρχουν μαθητές ακόμη — προσθέστε τη λίστα της τάξης πιο πάνω (μία φορά).' },
        'hub.pp.student':          { en: 'Student',                                                               el: 'Μαθητής' },
        'hub.pp.attended':         { en: 'Attended',                                                              el: 'Παρών/ούσα' },
        'hub.pp.s1':               { en: 'Station 1',                                                             el: 'Σταθμός 1' },
        'hub.pp.s2':               { en: 'Station 2',                                                             el: 'Σταθμός 2' },
        'hub.pp.note':             { en: 'Note (e.g. quality, help needed)',                                      el: 'Σημείωση (π.χ. ποιότητα, χρειάζεται βοήθεια)' },
        'hub.pp.remove':           { en: 'Remove student',                                                        el: 'Αφαίρεση μαθητή' },
        'hub.pp.removeConfirm':    { en: 'Remove {name} and their recorded weeks from the log?',               el: 'Να αφαιρεθεί ο/η {name} μαζί με τις εβδομάδες που έχουν καταγραφεί;' },
        'hub.pp.save':             { en: 'Save',                                                                  el: 'Αποθήκευση' },
        'hub.pp.saved':            { en: 'Saved.',                                                                el: 'Αποθηκεύτηκε.' },
        'hub.pp.saveFail':         { en: 'Save failed — check your connection.',                                  el: 'Η αποθήκευση απέτυχε — ελέγξτε τη σύνδεση.' },
        'hub.pp.saving':           { en: 'Saving…',                                                               el: 'Αποθήκευση…' },
        'hub.pp.saveTimeout':      { en: 'Not saved yet — the connection is not responding. Keep the tab open and it will finish saving once you are back online; if you close the tab now the grades are lost.',
                                     el: 'Δεν αποθηκεύτηκε ακόμη — η σύνδεση δεν αποκρίνεται. Κρατήστε την καρτέλα ανοιχτή και η αποθήκευση θα ολοκληρωθεί μόλις επανέλθει η σύνδεση· αν κλείσετε την καρτέλα τώρα, οι βαθμοί θα χαθούν.' },
        // Observer coding, in the same Grading pane (hub.html mcPpo*).
        'hub.ppo.title':           { en: 'Observer coding',                                                       el: 'Κωδικοποίηση παρατήρησης' },
        'hub.ppo.intro':           { en: 'Type in the observer coding sheet from the print kit: one record per team and station, for the week selected above. Leave a box empty if it was not observed — empty means “not coded”, not zero. The research export carries the codes as OBSERVER_CODED beside the app’s own measures.',
                                     el: 'Περάστε το φύλλο κωδικοποίησης παρατήρησης από το έντυπο υλικό: μία εγγραφή ανά ομάδα και σταθμό, για την εβδομάδα που επιλέξατε παραπάνω. Αφήστε ένα κουτί κενό αν δεν παρατηρήθηκε — κενό σημαίνει «δεν κωδικοποιήθηκε», όχι μηδέν. Η ερευνητική εξαγωγή τα περιέχει ως OBSERVER_CODED δίπλα στις μετρήσεις της εφαρμογής.' },
        'hub.ppo.team':            { en: 'Team',                                                                  el: 'Ομάδα' },
        'hub.ppo.station':         { en: 'Station',                                                               el: 'Σταθμός' },
        'hub.ppo.stationN':        { en: 'Station {n}',                                                           el: 'Σταθμός {n}' },
        'hub.ppo.coder':           { en: 'Coded by',                                                              el: 'Κωδικοποίηση από' },
        'hub.ppo.coder.teacher':   { en: 'Teacher',                                                               el: 'Εκπαιδευτικό' },
        'hub.ppo.coder.observer':  { en: 'Observer',                                                              el: 'Παρατηρητή' },
        'hub.ppo.counterpart':     { en: 'app counterpart',                                                       el: 'αντίστοιχο στην εφαρμογή' },
        'hub.ppo.yes':             { en: 'Yes',                                                                   el: 'Ναι' },
        'hub.ppo.no':              { en: 'No',                                                                    el: 'Όχι' },
        'hub.ppo.save':            { en: 'Save observer codes',                                                   el: 'Αποθήκευση κωδικοποίησης' },
        'hub.ppo.saved':           { en: 'Observer codes saved.',                                                 el: 'Η κωδικοποίηση αποθηκεύτηκε.' },
        'hub.ppo.saveFail':        { en: 'The observer codes were not saved — check your connection.',            el: 'Η κωδικοποίηση δεν αποθηκεύτηκε — ελέγξτε τη σύνδεση.' },
        'hub.ppo.saveTimeout':     { en: 'Not saved yet — the connection is not responding. Keep the tab open and it will finish saving once you are back online.',
                                     el: 'Δεν αποθηκεύτηκε ακόμη — η σύνδεση δεν αποκρίνεται. Κρατήστε την καρτέλα ανοιχτή και η αποθήκευση θα ολοκληρωθεί μόλις επανέλθει η σύνδεση.' },
        'hub.ppo.loaded':          { en: 'Saved codes loaded.',                                                   el: 'Φορτώθηκε η αποθηκευμένη κωδικοποίηση.' },
        'hub.ppo.none':            { en: 'Not coded yet.',                                                        el: 'Δεν έχει κωδικοποιηθεί ακόμη.' },
        'hub.ppo.loadFail':        { en: 'The saved codes could not be read — check your connection.',            el: 'Η αποθηκευμένη κωδικοποίηση δεν διαβάστηκε — ελέγξτε τη σύνδεση.' },
        'hub.ppo.pickTeam':        { en: 'Pick a team first.',                                                    el: 'Επιλέξτε πρώτα ομάδα.' },
        'hub.ppo.noTeams':         { en: 'No teams in the class yet',                                             el: 'Δεν υπάρχουν ακόμη ομάδες στην τάξη' },
        'hub.ppo.badNumber':       { en: 'Each count must be a whole number within its box’s range.',             el: 'Κάθε μέτρηση πρέπει να είναι ακέραιος αριθμός μέσα στα όρια του κουτιού της.' },
        'hub.ppo.discard':         { en: 'The observer codes on screen are not saved. Switch anyway and lose them?', el: 'Η κωδικοποίηση στην οθόνη δεν έχει αποθηκευτεί. Να γίνει η αλλαγή και να χαθεί;' },
        'hub.ppo.stillShowing':    { en: 'Still showing week {w}, station {s} — not saved yet.',                  el: 'Εμφανίζεται ακόμη η εβδομάδα {w}, σταθμός {s} — δεν έχει αποθηκευτεί.' },
        'hub.ppo.missing':         { en: 'The observer coding scheme did not load. Reload the page.',             el: 'Το σχήμα κωδικοποίησης παρατήρησης δεν φορτώθηκε. Φορτώστε ξανά τη σελίδα.' },
        'hub.help.urls.q1':        { en: 'T1 — before the programme',                                             el: 'T1 — πριν από το πρόγραμμα' },
        'hub.help.urls.q2':        { en: 'T2 — after the programme',                                              el: 'T2 — μετά το πρόγραμμα' },
        'hub.help.urls.q3':        { en: 'T3 — follow-up',                                                        el: 'T3 — επαναμέτρηση' },
        'hub.help.urls.paperSurvey':{ en: 'Paper Station Survey',                                                 el: 'Ερωτηματολόγιο σταθμού (τάξεις με χαρτί)' },
        'hub.help.urls.paperSurvey.d':{ en: 'The per-station micro-survey for PAPER classes — pass one device around the team after each station.',
                                        el: 'Το σύντομο ερωτηματολόγιο κάθε σταθμού για τις τάξεις με ΧΑΡΤΙ — δώστε μία συσκευή από μαθητή σε μαθητή μετά από κάθε σταθμό.' },

        // ── Admin tab ──────────────────────────────────────────────────
        'hub.admin.title':         { en: 'Teacher Account Management',                                            el: 'Διαχείριση λογαριασμών εκπαιδευτικών' },
        'hub.admin.intro':         { en: 'View and manage activated teacher accounts.',                           el: 'Προβολή και διαχείριση ενεργοποιημένων λογαριασμών εκπαιδευτικών.' },
        'hub.admin.pin.title':     { en: 'Teacher PIN',                                                           el: 'PIN εκπαιδευτικών' },
        // Keyed as the markup actually asks (data-i18n="hub.admin.pin.hint",
        // data-i18n-placeholder="hub.admin.pin.ph") — the old orphan key
        // 'hub.admin.pin.p' matched nothing, so neither node could ever
        // translate once the hub's Greek mode is re-enabled.
        'hub.admin.pin.hint':      { en: 'Set the PIN new teachers type to request an account. Share it only with teachers you invite, then approve each request below. Changing it takes effect immediately; existing teachers are unaffected.',
                                     el: 'Ορίστε το PIN που πληκτρολογούν οι νέοι εκπαιδευτικοί για να ζητήσουν λογαριασμό. Μοιραστείτε το μόνο με εκπαιδευτικούς που προσκαλείτε και εγκρίνετε κάθε αίτημα πιο κάτω. Η αλλαγή ισχύει αμέσως· οι υπάρχοντες εκπαιδευτικοί δεν επηρεάζονται.' },
        'hub.admin.pin.ph':        { en: '8–12 digits',                                                            el: '8–12 ψηφία' },
        'hub.admin.pending':       { en: 'Pending approval',                                                      el: 'Εκκρεμεί έγκριση' },
        'hub.admin.pendingHint':   { en: 'The teachers below entered the PIN and are waiting for you to approve them. Approve only people you recognise.',
                                     el: 'Οι παρακάτω εκπαιδευτικοί έγραψαν το PIN και περιμένουν την έγκρισή σας. Εγκρίνετε μόνο άτομα που γνωρίζετε.' },
        'hub.admin.approve':       { en: 'Approve',                                                              el: 'Έγκριση' },
        // A pending request: the name is whatever the requester typed; the
        // e-mail is their verified sign-in address (firestore.rules).
        'hub.admin.nameAsTyped':   { en: 'name as typed by the requester',                                       el: 'όνομα όπως το έγραψε ο ίδιος ο αιτών' },
        'hub.admin.signInEmail':   { en: 'Verified sign-in e-mail:',                                             el: 'Επιβεβαιωμένο e-mail σύνδεσης:' },
        'hub.admin.approveConfirm':{ en: 'Approve the teacher? They will be able to sign in to the hub.',     el: 'Έγκριση του εκπαιδευτικού; Θα μπορεί να συνδεθεί στον χώρο εκπαιδευτικού.' },
        'hub.admin.approved':      { en: 'Teacher approved.',                                                    el: 'Ο εκπαιδευτικός εγκρίθηκε.' },
        'hub.admin.dismiss':       { en: 'Dismiss',                                                             el: 'Απόρριψη' },
        'hub.admin.dismissConfirm':{ en: 'Dismiss the request? The teacher stays inactive and would need to enter the PIN again to re-request.', el: 'Απόρριψη του αιτήματος; Ο εκπαιδευτικός μένει ανενεργός και θα πρέπει να γράψει ξανά το PIN για να ζητήσει ξανά λογαριασμό.' },
        'hub.admin.dismissed':     { en: 'Request dismissed.',                                                   el: 'Το αίτημα απορρίφθηκε.' },
        'hub.admin.activated':     { en: 'Activated Teachers',                                                    el: 'Ενεργοί εκπαιδευτικοί' },
        'hub.admin.loadingTeachers':{ en: 'Loading teachers...',                                                  el: 'Φόρτωση εκπαιδευτικών…' },
        'hub.admin.refreshList':   { en: 'Refresh List',                                                          el: 'Ανανέωση λίστας' },
        'hub.admin.export.title':  { en: 'Data Export',                                                           el: 'Εξαγωγή δεδομένων' },
        'hub.admin.export.intro':  { en: 'Export student learning data for analysis.',                            el: 'Εξαγωγή δεδομένων μάθησης μαθητών για ανάλυση.' },
        'hub.admin.export.csv':    { en: 'Export CSV',                                                            el: 'Εξαγωγή CSV' },
        'hub.admin.export.json':   { en: 'Export JSON',                                                           el: 'Εξαγωγή JSON' },
        // The "Export xAPI" BUTTON is gone (it downloaded nothing). Its
        // guidance survives as a note beside the working exports.
        'hub.admin.export.xapiNote':{ en: 'For xAPI, use the JSON export and convert it with your LRS tools.',
                                     el: 'Για xAPI, χρησιμοποιήστε την εξαγωγή JSON και μετατρέψτε την με τα εργαλεία του LRS σας.' },
        'hub.admin.export.anonymize':{ en: 'Student data is always pseudonymised in exports — names never leave the device.', el: 'Τα δεδομένα των μαθητών ψευδωνυμοποιούνται πάντα στις εξαγωγές — τα ονόματα δεν φεύγουν ποτέ από τη συσκευή.' },
        'hub.admin.accessRequired':{ en: 'Admin access required',                                                 el: 'Απαιτείται πρόσβαση διαχειριστή' },

        // ── Admin › Erasure requests (js/erasure-requests.js) ──────────
        // Admins only. The English is each call site's fallback, byte for
        // byte (tests/unit/erasure-requests-panel.test.mjs). The Greek is
        // AI-drafted and awaits a native speaker; like the rest of the table
        // it is not rendered on the Hub.
        'hub.er.title': { en: 'Erasure requests',
            el: 'Αιτήματα διαγραφής' },
        'hub.er.intro': { en: 'A learner who withdraws consent and asks for their data to be deleted files a request. The daily erasure run approves it by itself when the request came from the learner\'s own account: the account holds the pseudonym. A request it cannot confirm (one learner filing under another\'s pseudonym looks just like that) waits here for your decision; approve it only if that learner told you they withdrew. After approval the run marks the data, and once the {days}-day grace window has passed the next run erases it for good; until then the request can be cancelled. Learners appear by pseudonym only, never by name or e-mail address.',
            el: 'Ο μαθητής που ανακαλεί τη συγκατάθεσή του και ζητά να διαγραφούν τα δεδομένα του κάνει αίτημα. Η καθημερινή διαδικασία διαγραφής το εγκρίνει μόνη της όταν το αίτημα ήρθε από τον δικό του λογαριασμό: ο λογαριασμός έχει το ψευδώνυμο. Ένα αίτημα που δεν μπορεί να επιβεβαιώσει (έτσι ακριβώς φαίνεται ένας μαθητής που κάνει αίτημα με το ψευδώνυμο άλλου) περιμένει εδώ την απόφασή σας· εγκρίνετέ το μόνο αν ο μαθητής σάς είπε ότι ανακάλεσε. Μετά την έγκριση, η διαδικασία σημαδεύει τα δεδομένα και, μόλις περάσει η περίοδος χάριτος των {days} ημερών, η επόμενη διαδικασία τα διαγράφει οριστικά· ως τότε το αίτημα μπορεί να ακυρωθεί. Οι μαθητές εμφανίζονται μόνο με ψευδώνυμο, ποτέ με όνομα ή διεύθυνση e-mail.' },
        'hub.er.download': { en: 'Download the erasure record',
            el: 'Λήψη του αρχείου διαγραφών' },
        'hub.er.refresh': { en: 'Refresh',
            el: 'Ανανέωση' },
        'hub.er.loading': { en: 'Loading the erasure requests…',
            el: 'Φόρτωση των αιτημάτων διαγραφής…' },
        'hub.er.denied': { en: 'Only an admin account can read the erasure requests.',
            el: 'Μόνο λογαριασμός διαχειριστή μπορεί να διαβάσει τα αιτήματα διαγραφής.' },
        'hub.er.loadFail': { en: 'The erasure requests could not be loaded. Check your connection, then choose Refresh.',
            el: 'Δεν ήταν δυνατή η φόρτωση των αιτημάτων διαγραφής. Ελέγξτε τη σύνδεσή σας και πατήστε «Ανανέωση».' },
        'hub.er.open': { en: 'Open requests',
            el: 'Ανοιχτά αιτήματα' },
        'hub.er.openNone': { en: 'No request is waiting or in its grace window.',
            el: 'Κανένα αίτημα δεν αναμένει ούτε βρίσκεται σε περίοδο χάριτος.' },
        'hub.er.closed': { en: 'Completed',
            el: 'Ολοκληρωμένα' },
        'hub.er.closedNone': { en: 'No request has been completed yet.',
            el: 'Κανένα αίτημα δεν έχει ολοκληρωθεί ακόμη.' },
        'hub.er.col.request': { en: 'Request',
            el: 'Αίτημα' },
        'hub.er.col.pseudonym': { en: 'Pseudonym',
            el: 'Ψευδώνυμο' },
        'hub.er.col.filed': { en: 'Filed',
            el: 'Υποβλήθηκε' },
        'hub.er.col.state': { en: 'State',
            el: 'Κατάσταση' },
        'hub.er.col.final': { en: 'Becomes final',
            el: 'Οριστικό από' },
        'hub.er.col.action': { en: 'Action',
            el: 'Ενέργεια' },
        'hub.er.col.outcome': { en: 'Outcome',
            el: 'Αποτέλεσμα' },
        'hub.er.col.date': { en: 'Date',
            el: 'Ημερομηνία' },
        'hub.er.col.records': { en: 'Records marked',
            el: 'Εγγραφές που σημαδεύτηκαν' },
        'hub.er.state.waiting': { en: 'Waiting for the daily run',
            el: 'Περιμένει την καθημερινή διαδικασία' },
        'hub.er.state.retrying': { en: 'Marking failed; retried at the next daily run',
            el: 'Η σήμανση απέτυχε· νέα προσπάθεια στην επόμενη καθημερινή διαδικασία' },
        'hub.er.state.grace': { en: 'In the grace window',
            el: 'Σε περίοδο χάριτος' },
        'hub.er.state.failed': { en: 'Stopped with an error; needs attention',
            el: 'Σταμάτησε με σφάλμα· χρειάζεται προσοχή' },
        'hub.er.state.erased': { en: 'Erased',
            el: 'Διαγράφηκε' },
        'hub.er.state.cancelled': { en: 'Cancelled',
            el: 'Ακυρώθηκε' },
        'hub.er.state.unknown': { en: 'State not recorded',
            el: 'Η κατάσταση δεν έχει καταγραφεί' },
        'hub.er.state.review': { en: 'Needs your decision',
            el: 'Χρειάζεται την απόφασή σας' },
        'hub.er.state.checking': { en: 'Checked automatically at the next daily run',
            el: 'Ελέγχεται αυτόματα στην επόμενη καθημερινή διαδικασία' },
        'hub.er.autoApproved': { en: '(approved automatically: filed from the learner\'s own account)',
            el: '(εγκρίθηκε αυτόματα: υποβλήθηκε από τον λογαριασμό του ίδιου του μαθητή)' },
        'hub.er.nothingToDo': { en: 'Nothing to do',
            el: 'Δεν χρειάζεται ενέργεια' },
        'hub.er.state.rejected': { en: 'Rejected',
            el: 'Απορρίφθηκε' },
        'hub.er.reviewOverdue': { en: 'Waiting over two weeks: GDPR allows one month from the request.',
            el: 'Περιμένει πάνω από δύο εβδομάδες: ο GDPR δίνει έναν μήνα από το αίτημα.' },
        'hub.er.stale': { en: 'Approved over two days ago and not marked yet: check the erasure workflow.',
            el: 'Εγκρίθηκε πριν από πάνω από δύο ημέρες και δεν έχει σημαδευτεί ακόμη: ελέγξτε τη ροή διαγραφής.' },
        'hub.er.withheld': { en: 'Withheld: not a pseudonym',
            el: 'Αποκρύπτεται: δεν είναι ψευδώνυμο' },
        'hub.er.none': { en: 'None on the request',
            el: 'Κανένα στο αίτημα' },
        'hub.er.finalNone': { en: 'Not scheduled',
            el: 'Δεν έχει προγραμματιστεί' },
        'hub.er.finalEstimate': { en: 'About {date}',
            el: 'Περίπου {date}' },
        'hub.er.cancel': { en: 'Cancel',
            el: 'Ακύρωση' },
        'hub.er.cancelHowBy': { en: 'Cancelling runs on the erasure processor, which un-marks the data and closes the request; the hub has no write access to either. Before {date}, run the command below from the repository, with the service-account key:',
            el: 'Η ακύρωση γίνεται από τον επεξεργαστή διαγραφών, που αφαιρεί τη σήμανση από τα δεδομένα και κλείνει το αίτημα· ο χώρος εκπαιδευτικού δεν μπορεί να γράψει σε κανένα από τα δύο. Πριν από τις {date}, εκτελέστε την παρακάτω εντολή από το αποθετήριο, με το κλειδί του λογαριασμού υπηρεσίας:' },
        'hub.er.cancelHow': { en: 'Cancelling runs on the erasure processor, which un-marks the data and closes the request; the hub has no write access to either. Before the grace window ends, run the command below from the repository, with the service-account key:',
            el: 'Η ακύρωση γίνεται από τον επεξεργαστή διαγραφών, που αφαιρεί τη σήμανση από τα δεδομένα και κλείνει το αίτημα· ο χώρος εκπαιδευτικού δεν μπορεί να γράψει σε κανένα από τα δύο. Πριν λήξει η περίοδος χάριτος, εκτελέστε την παρακάτω εντολή από το αποθετήριο, με το κλειδί του λογαριασμού υπηρεσίας:' },
        'hub.er.review': { en: 'Review',
            el: 'Έλεγχος' },
        'hub.er.reviewHow': { en: 'The automatic check could not confirm that the request came from the learner the pseudonym belongs to. Approve only if that learner told you they withdrew consent. Approving starts the erasure at the next daily run; rejecting closes the request and erases nothing.',
            el: 'Ο αυτόματος έλεγχος δεν μπόρεσε να επιβεβαιώσει ότι το αίτημα ήρθε από τον μαθητή στον οποίο ανήκει το ψευδώνυμο. Εγκρίνετέ το μόνο αν ο μαθητής σάς είπε ότι ανακάλεσε τη συγκατάθεσή του. Η έγκριση ξεκινά τη διαγραφή στην επόμενη καθημερινή διαδικασία· η απόρριψη κλείνει το αίτημα χωρίς να διαγραφεί τίποτα.' },
        'hub.er.approve': { en: 'Approve erasure',
            el: 'Έγκριση διαγραφής' },
        'hub.er.reject': { en: 'Reject',
            el: 'Απόρριψη' },
        'hub.er.approvedOk': { en: 'Request approved. The next daily run marks the data.',
            el: 'Το αίτημα εγκρίθηκε. Η επόμενη καθημερινή διαδικασία θα σημαδέψει τα δεδομένα.' },
        'hub.er.rejectedOk': { en: 'Request rejected. Nothing was erased.',
            el: 'Το αίτημα απορρίφθηκε. Δεν διαγράφηκε τίποτα.' },
        'hub.er.reviewFail': { en: 'The decision could not be saved. Check your connection, then try again.',
            el: 'Δεν ήταν δυνατή η αποθήκευση της απόφασης. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.' },
        'hub.er.reviewDenied': { en: 'Only an admin account can review erasure requests.',
            el: 'Μόνο λογαριασμός διαχειριστή μπορεί να ελέγξει αιτήματα διαγραφής.' },
        'hub.er.copy': { en: 'Copy command',
            el: 'Αντιγραφή εντολής' },
        'hub.er.copied': { en: 'Command copied.',
            el: 'Η εντολή αντιγράφηκε.' },
        'hub.er.copyFail': { en: 'The command could not be copied: select it and copy it by hand.',
            el: 'Δεν ήταν δυνατή η αντιγραφή της εντολής: επιλέξτε την και αντιγράψτε την με το χέρι.' },
        'hub.er.downloaded': { en: 'Erasure record saved: {files}.',
            el: 'Το αρχείο διαγραφών αποθηκεύτηκε: {files}.' },

        // ── Admin › Research programme (js/research-archive.js) ────────
        // The section only the designated admin sees. The English is each
        // call site's fallback, byte for byte (tests/unit/research-archive-
        // view.test.mjs). The Greek is AI-drafted and awaits a native
        // speaker; like the rest of the table it is not rendered on the Hub.
        'hub.ra.title': { en: 'Research programme',
            el: 'Ερευνητικό πρόγραμμα' },
        'hub.ra.err.tooMany': { en: 'A layout can hold up to 1,000 studies.',
            el: 'Μια διάταξη χωράει έως 1.000 μελέτες.' },
        'hub.ra.err.noName': { en: 'Give every study you add a name.',
            el: 'Δώστε όνομα σε κάθε μελέτη που προσθέτετε.' },
        'hub.ra.err.dates': { en: 'The last day of “{name}” is before its first day.',
            el: 'Η τελευταία ημέρα του «{name}» είναι πριν από την πρώτη.' },
        'hub.ra.arrange': { en: 'Arrange studies',
            el: 'Οργάνωση μελετών' },
        'hub.ra.refresh': { en: 'Refresh',
            el: 'Ανανέωση' },
        'hub.ra.loading': { en: 'Loading the research programme…',
            el: 'Φόρτωση του ερευνητικού προγράμματος…' },
        'hub.ra.denied': { en: 'Only the designated admin account can open the research programme.',
            el: 'Μόνο ο ορισμένος λογαριασμός διαχειριστή μπορεί να ανοίξει το ερευνητικό πρόγραμμα.' },
        'hub.ra.loadFail': { en: 'The research programme could not be loaded. Check your connection, then choose Refresh.',
            el: 'Δεν ήταν δυνατή η φόρτωση του ερευνητικού προγράμματος. Ελέγξτε τη σύνδεσή σας και πατήστε «Ανανέωση».' },
        'hub.ra.hiddenOne': { en: '1 study is hidden. Arrange studies shows it again.',
            el: '1 μελέτη είναι κρυφή. Η «Οργάνωση μελετών» την εμφανίζει ξανά.' },
        'hub.ra.hiddenMany': { en: '{n} studies are hidden. Arrange studies shows them again.',
            el: '{n} μελέτες είναι κρυφές. Η «Οργάνωση μελετών» τις εμφανίζει ξανά.' },
        'hub.ra.stageN': { en: 'Study {n}',
            el: 'Μελέτη {n}' },
        'hub.ra.status.done': { en: 'Completed',
            el: 'Ολοκληρώθηκε' },
        'hub.ra.status.planned': { en: 'Planned',
            el: 'Προγραμματισμένο' },
        'hub.ra.status.now': { en: 'Under way',
            el: 'Σε εξέλιξη' },
        'hub.ra.platformUntitled': { en: 'Study run on the platform',
            el: 'Μελέτη στην πλατφόρμα' },
        'hub.ra.noDates': { en: 'Dates to be set',
            el: 'Οι ημερομηνίες θα οριστούν' },
        'hub.ra.platformWhere': { en: 'Its sessions, events and questionnaires are in the platform itself: Analytics shows them, and Data Export above downloads them.',
            el: 'Οι συνεδρίες, τα συμβάντα και τα ερωτηματολόγιά της βρίσκονται στην ίδια την πλατφόρμα: τα Αναλυτικά στοιχεία τα δείχνουν και η Εξαγωγή δεδομένων παραπάνω τα κατεβάζει.' },
        'hub.ra.openAnalytics': { en: 'Open Analytics',
            el: 'Άνοιγμα αναλυτικών στοιχείων' },
        'hub.ra.missing': { en: 'The study’s records are no longer in the archive. Arrange studies can remove its card.',
            el: 'Τα δεδομένα της μελέτης δεν βρίσκονται πια στο αρχείο. Η «Οργάνωση μελετών» μπορεί να αφαιρέσει την κάρτα της.' },
        'hub.ra.participantsOne': { en: '1 participant',
            el: '1 συμμετέχων/ουσα' },
        'hub.ra.participants': { en: '{n} participants',
            el: '{n} συμμετέχοντες' },
        'hub.ra.collected': { en: 'data collected {range}',
            el: 'συλλογή δεδομένων {range}' },
        'hub.ra.tables': { en: 'Tables',
            el: 'Πίνακες' },
        'hub.ra.replay': { en: 'Re-create the evaluation session (sample data)',
            el: 'Αναπαράσταση της συνεδρίας αξιολόγησης (δείγμα δεδομένων)' },
        'hub.ra.replayNote': { en: 'The setup the teachers evaluated, with their six tasks, re-created on sample data in a new tab. No participant data is shown.',
            el: 'Το περιβάλλον που αξιολόγησαν οι εκπαιδευτικοί, με τις έξι εργασίες τους, αναπαράγεται με δείγμα δεδομένων σε νέα καρτέλα. Δεν εμφανίζονται δεδομένα συμμετεχόντων.' },
        'hub.ra.f.design': { en: 'Design',
            el: 'Σχεδιασμός' },
        'hub.ra.f.researcher': { en: 'Researcher',
            el: 'Ερευνητής/τρια' },
        'hub.ra.f.supervisor': { en: 'Supervisor',
            el: 'Επιβλέπων/ουσα' },
        'hub.ra.about': { en: 'About the study',
            el: 'Σχετικά με τη μελέτη' },
        'hub.ra.check.count': { en: '⚠ {found} rows found, {expected} expected: check the data before using them.',
            el: '⚠ Βρέθηκαν {found} γραμμές, αναμένονταν {expected}: ελέγξτε τα δεδομένα πριν τα χρησιμοποιήσετε.' },
        'hub.ra.check.changed': { en: '⚠ The rows have changed since the import: check the data before using them.',
            el: '⚠ Οι γραμμές άλλαξαν μετά την εισαγωγή τους: ελέγξτε τα δεδομένα πριν τα χρησιμοποιήσετε.' },
        'hub.ra.check.unknown': { en: 'The browser could not verify the rows.',
            el: 'Αυτές οι γραμμές δεν ήταν δυνατό να επαληθευτούν σε αυτό το πρόγραμμα περιήγησης.' },
        'hub.ra.check.identical': { en: '✓ Verified: the {n} rows match the original data file.',
            el: '✓ Επαληθεύτηκε: αυτές οι {n} γραμμές ταυτίζονται με το αρχικό αρχείο δεδομένων.' },
        'hub.ra.check.complete': { en: '✓ Verified: all {n} rows are complete and unchanged.',
            el: '✓ Επαληθεύτηκε: και οι {n} γραμμές είναι πλήρεις και αμετάβλητες.' },
        'hub.ra.rows': { en: '{n} rows',
            el: '{n} γραμμές' },
        'hub.ra.excel': { en: 'Open the CSV in a text editor or a statistics package: Excel can turn values such as 1-3 into dates.',
            el: 'Ανοίξτε το CSV σε επεξεργαστή κειμένου ή σε στατιστικό πρόγραμμα: το Excel μπορεί να μετατρέψει τιμές όπως 1-3 σε ημερομηνίες.' },
        'hub.ra.download': { en: 'Download CSV',
            el: 'Λήψη CSV' },
        'hub.ra.close': { en: 'Close',
            el: 'Κλείσιμο' },
        'hub.ra.loadingRows': { en: 'Loading {table}…',
            el: 'Φόρτωση: {table}…' },
        'hub.ra.rowsFail': { en: 'The rows could not be loaded. Check your connection, then open the table again.',
            el: 'Δεν ήταν δυνατή η φόρτωση των γραμμών. Ελέγξτε τη σύνδεσή σας και ανοίξτε ξανά τον πίνακα.' },
        'hub.ra.capped': { en: 'Showing the first {shown} of {n} rows. The CSV has them all.',
            el: 'Εμφανίζονται οι πρώτες {shown} από {n} γραμμές. Το CSV τις περιέχει όλες.' },
        'hub.ra.discard': { en: 'Leave without saving? Your changes to the layout will be lost.',
            el: 'Έξοδος χωρίς αποθήκευση; Οι αλλαγές σας στη διάταξη θα χαθούν.' },
        'hub.ra.discardOk': { en: 'Leave without saving',
            el: 'Έξοδος χωρίς αποθήκευση' },
        'hub.ra.keepEditing': { en: 'Keep editing',
            el: 'Συνέχεια επεξεργασίας' },
        'hub.ra.saving': { en: 'Saving…',
            el: 'Αποθήκευση…' },
        'hub.ra.save': { en: 'Save layout',
            el: 'Αποθήκευση διάταξης' },
        'hub.ra.arrangeHint': { en: 'Choose which studies show and in what order. The programme’s studies keep their names; the notes and dates are yours, and the archive’s records never change.',
            el: 'Επιλέξτε ποιες μελέτες εμφανίζονται και με ποια σειρά. Οι μελέτες του προγράμματος κρατούν τα ονόματά τους· οι σημειώσεις και οι ημερομηνίες είναι δικές σας, και οι εγγραφές του αρχείου δεν αλλάζουν ποτέ.' },
        'hub.ra.add': { en: 'Add a study run on the platform',
            el: 'Προσθήκη μελέτης στην πλατφόρμα' },
        'hub.ra.kind.platform': { en: 'Data recorded on the platform',
            el: 'Δεδομένα που καταγράφηκαν στην πλατφόρμα' },
        'hub.ra.kind.archive': { en: 'Imported study records',
            el: 'Εισαγμένα δεδομένα μελέτης' },
        'hub.ra.up': { en: 'Move “{name}” up',
            el: 'Μετακίνηση του «{name}» πάνω' },
        'hub.ra.down': { en: 'Move “{name}” down',
            el: 'Μετακίνηση του «{name}» κάτω' },
        'hub.ra.show': { en: 'Show',
            el: 'Εμφάνιση' },
        'hub.ra.remove': { en: 'Remove',
            el: 'Αφαίρεση' },
        'hub.ra.name': { en: 'Name',
            el: 'Όνομα' },
        'hub.ra.paper': { en: 'Paper {code}',
            el: 'Άρθρο {code}' },
        'hub.ra.namePh': { en: 'For example: Teacher workshop',
            el: 'Για παράδειγμα: Εργαστήριο εκπαιδευτικών' },
        'hub.ra.note': { en: 'Note',
            el: 'Σημείωση' },
        'hub.ra.from': { en: 'First day',
            el: 'Πρώτη ημέρα' },
        'hub.ra.to': { en: 'Last day',
            el: 'Τελευταία ημέρα' },
        'hub.ra.planned': { en: 'Planned: {range}',
            el: 'Προγραμματισμός: {range}' },
        'hub.ra.tablesShown': { en: 'Tables shown',
            el: 'Εμφανιζόμενοι πίνακες' },
        'hub.ra.removeConfirm': { en: 'Remove the study from the list? Only its name, dates and note go; no research data is deleted.',
            el: 'Αφαίρεση αυτής της μελέτης από τη λίστα; Φεύγουν μόνο το όνομα, οι ημερομηνίες και η σημείωσή της· δεν διαγράφεται κανένα ερευνητικό δεδομένο.' },
        'hub.ra.saveDenied': { en: 'The layout was refused, so nothing was saved. Refresh the page, then try again.',
            el: 'Η διάταξη απορρίφθηκε, οπότε δεν αποθηκεύτηκε τίποτα. Ανανεώστε τη σελίδα και δοκιμάστε ξανά.' },
        'hub.ra.saveFail': { en: 'The layout could not be saved. Check your connection, then save again.',
            el: 'Δεν ήταν δυνατή η αποθήκευση της διάταξης. Ελέγξτε τη σύνδεσή σας και αποθηκεύστε ξανά.' },
        'hub.ra.saved': { en: 'Layout saved.',
            el: 'Η διάταξη αποθηκεύτηκε.' },
        'hub.ra.saveTimeout': { en: 'Not saved yet — the connection is not responding. Keep the tab open and the layout will finish saving once you are back online.',
            el: 'Δεν αποθηκεύτηκε ακόμη — η σύνδεση δεν αποκρίνεται. Κρατήστε την καρτέλα ανοιχτή και η διάταξη θα αποθηκευτεί μόλις επανέλθει η σύνδεση.' },

        // ── Content Library › Print Materials subtab ───────────────────
        'hub.pm.title':            { en: 'Instructional Materials',                                               el: 'Διδακτικό υλικό' },
        'hub.pm.tab.qr':           { en: 'QR Codes (AR Condition)',                                               el: 'Κωδικοί QR (συνθήκη AR)' },
        'hub.pm.tab.cards':        { en: 'Physical Cards (Control Condition)',                                    el: 'Έντυπες κάρτες (συνθήκη ελέγχου)' },
        'hub.pm.qr.label':         { en: 'For teams in the AR condition — generates one QR code that opens the student app (students sign in or continue as a guest)',
                                     el: 'Για ομάδες στη συνθήκη AR — δημιουργεί έναν κωδικό QR που ανοίγει την εφαρμογή των μαθητών (οι μαθητές συνδέονται ή συνεχίζουν ως επισκέπτες)' },
        'hub.pm.opt.selectScenario':{ en: '-- Select Scenario --',                                               el: '-- Επιλέξτε σενάριο --' },
        'hub.pm.opt.libraryLighter':{ en: 'weeks 4–6, lighter support',                                           el: 'εβδομάδες 4–6, λίγη βοήθεια στο γράψιμο' },
        'hub.pm.ph.baseUrl':       { en: 'Base URL',                                                             el: 'Διεύθυνση (URL)' },
        'hub.pm.btn.generateQR':   { en: 'Generate QR Code',                                                      el: 'Δημιουργία κωδικού QR' },
        'hub.pm.btn.print':        { en: 'Print',                                                                el: 'Εκτύπωση' },
        'hub.pm.cards.label':      { en: "For teams in the Paper conditions — printable station kits without AR. Pick the mechanism that matches the class's assigned arm: Asymmetric gives each role private evidence, Symmetric gives every role the same evidence.",
                                     el: 'Για ομάδες στις συνθήκες με χαρτί — έντυπα σετ σταθμών χωρίς AR. Διαλέξτε τι βλέπει κάθε μαθητής, όπως ορίζει η συνθήκη της τάξης: η Ασύμμετρη δίνει σε κάθε ρόλο δικά του στοιχεία, η Συμμετρική δίνει σε όλους τους ρόλους τα ίδια στοιχεία.' },
        'hub.pm.survey.label':     { en: 'Paper micro-survey — the 3 data-collection questions after each station. Open on one device and pass it around the team.',
                                     el: 'Σύντομο ερωτηματολόγιο για τις τάξεις με χαρτί — οι 3 ερωτήσεις μετά από κάθε σταθμό. Ανοίξτε το σε μία συσκευή και δώστε τη από μαθητή σε μαθητή στην ομάδα.' },
        'hub.pm.survey.open':      { en: 'Open survey page',
                                     el: 'Άνοιγμα σελίδας ερωτηματολογίου' },
        'hub.pm.btn.generateCards':{ en: 'Generate Printable Cards',                                              el: 'Δημιουργία καρτών για εκτύπωση' },
        // One Print button meant every week cost a full kit. The labels mirror
        // the kit's assembly guide, and the two .title tooltips name exactly the
        // sheets CM_SUBSETS prints (the word bank is weekly), as do hub.html's
        // title= defaults — print-kit-tooltips-name-sheets.test.mjs pins both.
        'hub.pm.btn.printCards':   { en: 'Print whole kit',                                                      el: 'Εκτύπωση όλου του σετ' },
        'hub.pm.btn.printOnce':    { en: 'Print once (reusable)',                                                el: 'Εκτύπωση μία φορά (για πολλές χρήσεις)' },
        'hub.pm.btn.printOnce.title': { en: 'The assembly guide and role deck — cut and laminate the role cards once, then reuse them every week.',
                                        el: 'Ο οδηγός συναρμολόγησης και οι κάρτες ρόλων — κόψτε και πλαστικοποιήστε τις κάρτες ρόλων μία φορά και χρησιμοποιήστε τις κάθε εβδομάδα.' },
        'hub.pm.btn.printWeek':    { en: 'Print weekly pages',                                                    el: 'Εκτύπωση σελίδων της εβδομάδας' },
        'hub.pm.btn.printWeek.title': { en: 'The word bank, station mats, report sheets, evidence slips and observer coding sheets — the current week’s terms, the pages students write on and the teacher’s coding sheets, all printed fresh each week.',
                                        el: 'Η τράπεζα λέξεων, τα πλάνα σταθμών, τα φύλλα αναφοράς, τα δελτία στοιχείων και τα φύλλα κωδικοποίησης παρατήρησης — οι όροι της εβδομάδας, οι σελίδες όπου γράφουν οι μαθητές και τα φύλλα κωδικοποίησης του εκπαιδευτικού, που τυπώνονται από την αρχή κάθε εβδομάδα.' },
        'hub.pm.print.generateFirst': { en: 'Please generate the cards first before printing.',
                                        el: 'Δημιουργήστε πρώτα τις κάρτες και μετά εκτυπώστε.' },
        'hub.pm.print.nothingInRun':  { en: 'The kit has no pages for that print run. Generate the cards again, or use Print whole kit.',
                                        el: 'Το σετ δεν έχει σελίδες για αυτή την εκτύπωση. Δημιουργήστε ξανά τις κάρτες ή πατήστε «Εκτύπωση όλου του σετ».' },
        // Print-kit language picker. Deliberately bilingual in BOTH hub
        // languages: the kit language is independent of the hub UI language,
        // and a Greek-printing teacher on an English hub must still spot it.
        // One instance left behind. The teacher tier was
        // English-only by decision until 2 Dec 2026 (HubI18n.getLanguage()
        // hard-returned 'en'), precisely to remove the half-translated BLEND
        // a Greek teacher saw.
        // The picker's label carried the blend inside a single string, so it rendered
        // "Print language / Γλώσσα εκτύπωσης" on a surface that is supposed to
        // be one language — the very thing that decision removed, hiding from
        // the coverage scan because the key was defined in both tables.
        // Each entry is now its own language, so re-enabling Greek gives a
        // clean Greek label rather than putting the blend back.
        'hub.pm.lang.label':       { en: 'Print language',                                                       el: 'Γλώσσα εκτύπωσης' },
        // The print MECHANISM control. Before it there was one generator
        // and it always printed the asymmetric kit, so PAPER_SYMMETRIC classes
        // silently received the asymmetric treatment.
        'hub.pm.mech.label':       { en: 'Mechanism',                                                             el: 'Τι βλέπει κάθε μαθητής' },
        'hub.pm.mech.asym':        { en: 'Role-divided (asymmetric) — private evidence per role',                 el: 'Ανά ρόλο (ασύμμετρη) — κάθε ρόλος βλέπει δικά του στοιχεία' },
        'hub.pm.mech.sym':         { en: 'Shared (symmetric) — same evidence for every role',                     el: 'Τα ίδια για όλους (συμμετρική) — τα ίδια στοιχεία για κάθε ρόλο' },

        // ── Analytics › Data Collection inventory cards ────────────────
        // Session & Context
        'hub.an.data.c.sessionMeta.h':   { en: 'Session Metadata',                                               el: 'Στοιχεία συνεδρίας' },
        'hub.an.data.c.sessionMeta.p':   { en: 'Start/end times, duration, device info, browser, screen size',   el: 'Ώρες έναρξης/λήξης, διάρκεια, πληροφορίες συσκευής, πρόγραμμα περιήγησης, μέγεθος οθόνης' },
        'hub.an.data.c.teamConfig.h':    { en: 'Team Configuration',                                             el: 'Στοιχεία ομάδας' },
        'hub.an.data.c.teamConfig.p':    { en: 'Team name, size, specialization, current week/scaffolding level', el: 'Όνομα ομάδας, μέγεθος, ειδικότητα, τρέχουσα εβδομάδα/βοήθεια στο γράψιμο' },
        'hub.an.data.c.roleAssign.h':    { en: 'Role Assignment',                                                el: 'Ανάθεση ρόλων' },
        'hub.an.data.c.roleAssign.p':    { en: 'Role selection (Navigator, Narrator, Recorder, Critic)',         el: 'Επιλογή ρόλου (Πλοηγός, Αφηγητής, Καταγραφέας, Κριτικός)' },
        'hub.an.data.c.scenarioSel.h':   { en: 'Scenario Selection',                                             el: 'Επιλογή σεναρίου' },
        'hub.an.data.c.scenarioSel.p':   { en: 'Chosen scenario, story genre, difficulty level',                el: 'Επιλεγμένο σενάριο, είδος ιστορίας, επίπεδο δυσκολίας' },
        // Collaboration
        'hub.an.data.c.roleInfo.h':      { en: 'Role-Specific Info Access',                                      el: 'Πρόσβαση σε πληροφορίες ανά ρόλο' },
        'hub.an.data.c.roleInfo.p':      { en: 'Exclusive information viewed, time spent, repeat views',         el: 'Αποκλειστικές πληροφορίες που προβλήθηκαν, χρόνος, επαναλαμβανόμενες προβολές' },
        'hub.an.data.c.infoShare.h':     { en: 'Information Sharing',                                            el: 'Μοίρασμα πληροφοριών' },
        'hub.an.data.c.infoShare.p':     { en: 'Information gap resolution patterns',                            el: 'Πώς η ομάδα καλύπτει τα κενά πληροφόρησης' },
        'hub.an.data.c.decisionPts.h':   { en: 'Decision Points',                                                el: 'Σημεία απόφασης' },
        'hub.an.data.c.decisionPts.p':   { en: 'Time at decisions, options considered, final choice',           el: 'Χρόνος στις αποφάσεις, επιλογές που εξετάστηκαν, τελική επιλογή' },
        'hub.an.data.c.turnTaking.h':    { en: 'Turn-Taking',                                                    el: 'Εναλλαγή στη συζήτηση' },
        'hub.an.data.c.turnTaking.p':    { en: 'Pause patterns, edit clusters suggesting negotiation',          el: 'Μοτίβα παύσεων, ομάδες επεξεργασιών που υποδηλώνουν διαπραγμάτευση' },
        'hub.an.data.c.peerScaffold.h':  { en: 'Peer Scaffolding',                                               el: 'Βοήθεια από συμμαθητές' },
        'hub.an.data.c.peerScaffold.p':  { en: 'Support level switches after team discussion',                  el: 'Αλλαγές στη βοήθεια στο γράψιμο μετά από συζήτηση της ομάδας' },
        'hub.an.data.c.collabWriting.h': { en: 'Collaborative Writing',                                          el: 'Συνεργατική γραφή' },
        'hub.an.data.c.collabWriting.p': { en: 'Writing bursts vs. pauses, content changes',                    el: 'Συνεχόμενο γράψιμο και παύσεις, αλλαγές περιεχομένου' },
        // Storytelling
        'hub.an.data.c.narrProg.h':      { en: 'Narrative Progression',                                          el: 'Εξέλιξη της αφήγησης' },
        'hub.an.data.c.narrProg.p':      { en: 'Time at each phase: Exposition → Climax → Resolution',           el: 'Χρόνος σε κάθε φάση: Εισαγωγή → Κορύφωση → Λύση' },
        'hub.an.data.c.charInteract.h':  { en: 'Character Interaction',                                          el: 'Αλληλεπίδραση με χαρακτήρες' },
        'hub.an.data.c.charInteract.p':  { en: 'Character info accessed, empathy indicators',                   el: 'Πληροφορίες χαρακτήρων που άνοιξαν, δείκτες ενσυναίσθησης' },
        'hub.an.data.c.discovery.h':     { en: 'Discovery Engagement',                                           el: 'Εμπλοκή στην ανακάλυψη' },
        'hub.an.data.c.discovery.p':     { en: 'Information discovery sequence, "aha moments"',                  el: 'Ακολουθία ανακάλυψης πληροφοριών, «στιγμές αποκάλυψης»' },
        'hub.an.data.c.stakes.h':        { en: 'Stakes Awareness',                                               el: 'Επίγνωση του διακυβεύματος' },
        'hub.an.data.c.stakes.p':        { en: 'Time on consequences, revisits to critical info',               el: 'Χρόνος στις συνέπειες, επανεπισκέψεις σε κρίσιμες πληροφορίες' },
        'hub.an.data.c.coherence.h':     { en: 'Narrative Coherence',                                            el: 'Συνοχή της αφήγησης' },
        'hub.an.data.c.coherence.p':     { en: 'Story element references in writing output',                    el: 'Αναφορές σε στοιχεία της ιστορίας στο γραπτό αποτέλεσμα' },
        // Language Learning
        'hub.an.data.c.vocab.h':         { en: 'Vocabulary Engagement',                                          el: 'Χρήση λεξιλογίου' },
        'hub.an.data.c.vocab.p':         { en: 'Terms viewed, time per term, repeat lookups',                   el: 'Όροι που άνοιξαν, χρόνος ανά όρο, επαναλαμβανόμενες αναζητήσεις' },
        'hub.an.data.c.langFunc.h':      { en: 'Language Functions',                                             el: 'Γλωσσικές λειτουργίες' },
        'hub.an.data.c.langFunc.p':      { en: 'Describing, explaining, recommending, clarifying',              el: 'Περιγραφή, εξήγηση, σύσταση, αποσαφήνιση' },
        'hub.an.data.c.register.h':      { en: 'Register Usage',                                                 el: 'Χρήση ύφους' },
        'hub.an.data.c.register.p':      { en: 'Formal/informal language aligned with task',                    el: 'Επίσημη/ανεπίσημη γλώσσα ανάλογα με την εργασία' },
        'hub.an.data.c.audio.h':         { en: 'Audio Support',                                                  el: 'Βοήθεια με ήχο' },
        'hub.an.data.c.audio.p':         { en: 'TTS activations, pronunciation practice',                       el: 'Εκφώνηση κειμένου (TTS), εξάσκηση προφοράς' },
        'hub.an.data.c.scaffoldProg.h':  { en: 'Scaffolding Progression',                                        el: 'Εξέλιξη της βοήθειας στο γράψιμο' },
        'hub.an.data.c.scaffoldProg.p':  { en: 'Support level transitions, independence growth',                el: 'Αλλαγές στο επίπεδο βοήθειας, αυξανόμενη αυτονομία' },
        // Writing Production
        'hub.an.data.c.writingProc.h':   { en: 'Writing Process',                                                el: 'Διαδικασία γραφής' },
        'hub.an.data.c.writingProc.p':   { en: 'Time to first keystroke, writing/pause ratios',                 el: 'Χρόνος ως το πρώτο πάτημα πλήκτρου, αναλογία γραφής/παύσης' },
        'hub.an.data.c.output.h':        { en: 'Output Metrics',                                                 el: 'Μετρήσεις παραγωγής' },
        'hub.an.data.c.output.p':        { en: 'Word count, sentence count, vocabulary diversity',              el: 'Αριθμός λέξεων, αριθμός προτάσεων, ποικιλία λεξιλογίου' },
        'hub.an.data.c.tmplComplete.h':  { en: 'Template Completion',                                            el: 'Συμπλήρωση προτύπου' },
        'hub.an.data.c.tmplComplete.p':  { en: 'Fields completed, template adherence',                          el: 'Πεδία που συμπληρώθηκαν, τήρηση προτύπου' },
        'hub.an.data.c.contentQual.h':   { en: 'Content Quality',                                                el: 'Ποιότητα περιεχομένου' },
        'hub.an.data.c.contentQual.p':   { en: 'Key info inclusion, technical term usage',                      el: 'Συμπερίληψη βασικών πληροφοριών, χρήση τεχνικών όρων' },
        // Navigation & AR
        'hub.an.data.c.movement.h':      { en: 'Physical Movement',                                              el: 'Κίνηση στον χώρο' },
        // No QR scan is logged and no camera is opened: the AR view is a 2D
        // scene reached from the AR View button (ar_view_opened). Greek
        // AI-drafted; awaits a native speaker's review.
        'hub.an.data.c.movement.p':      { en: 'Location sequence, time at stations',                           el: 'Σειρά σταθμών, χρόνος στους σταθμούς' },
        'hub.an.data.c.arEngage.h':      { en: 'AR Engagement',                                                  el: 'Χρήση του AR' },
        // The card lists events the build logs: ar_view_opened,
        // ar_overlay_activated and hotspot_tap (no zoom event exists).
        // Greek AI-drafted; awaits a native speaker's review.
        'hub.an.data.c.arEngage.p':      { en: 'AR view openings, overlay views, hotspot taps',                 el: 'Ανοίγματα της προβολής AR, προβολές επικάλυψης, πατήματα σε σημεία' },
        'hub.an.data.c.panel.h':         { en: 'Panel Interactions',                                             el: 'Χρήση πάνελ' },
        'hub.an.data.c.panel.p':         { en: 'Expand/collapse events, scroll depth',                          el: 'Συμβάντα ανάπτυξης/σύμπτυξης, βάθος κύλισης' },
        'hub.an.data.c.completion.h':    { en: 'Completion Metrics',                                             el: 'Μετρήσεις ολοκλήρωσης' },
        'hub.an.data.c.completion.p':    { en: 'Scenario completion, total time, tasks submitted',              el: 'Ολοκλήρωση σεναρίου, συνολικός χρόνος, εργασίες που στάλθηκαν' },
        // Export formats
        'hub.an.data.export.h':          { en: 'Export Formats',                                                 el: 'Μορφές εξαγωγής' },
        'hub.an.data.export.json':       { en: 'Python/R analysis',                                              el: 'Ανάλυση Python/R' },
        'hub.an.data.export.csv':        { en: 'SPSS/Excel',                                                     el: 'SPSS/Excel' },

        // ── Content Library › Templates-mode card gallery ──────────────
        'hub.tpl.btn.use':         { en: 'Use Template',                                                 el: 'Χρήση του προτύπου' },
        'hub.tpl.scenesFmt':       { en: '{n} Scenes',                                                          el: '{n} σκηνές' },
        // Template 1 — The Guided Protocol
        'hub.tpl.t1.week':         { en: 'WEEK 1',                                                              el: 'ΕΒΔΟΜΑΔΑ 1' },
        'hub.tpl.t1.title':        { en: 'The Guided Protocol',                                                 el: 'Το καθοδηγούμενο πρωτόκολλο' },
        'hub.tpl.t1.sub':          { en: 'Linear procedural narrative with structured progression',             el: 'Γραμμική διαδικαστική αφήγηση με δομημένη εξέλιξη' },
        'hub.tpl.t1.desc':         { en: 'Students follow a professional through sequential steps: <strong>Problem → Investigation → Documentation</strong>. Clear structure with full writing help.',
                                     el: 'Οι μαθητές ακολουθούν έναν επαγγελματία μέσα από διαδοχικά βήματα: <strong>Πρόβλημα → Διερεύνηση → Τεκμηρίωση</strong>. Σαφής δομή με πλήρη βοήθεια στο γράψιμο.' },
        'hub.tpl.t1.tag1':         { en: 'Linear Flow',                                                         el: 'Γραμμική ροή' },
        'hub.tpl.t1.tag2':         { en: 'Fixed Roles',                                                         el: 'Σταθεροί ρόλοι' },
        'hub.tpl.t1.tag3':         { en: 'Full writing help',                                                       el: 'Πλήρης βοήθεια στο γράψιμο' },
        'hub.tpl.t1.best':         { en: '<strong>Best for:</strong> First-time users, foundational language structures, procedural workplace tasks',
                                     el: '<strong>Ιδανικό για:</strong> Όσους το χρησιμοποιούν πρώτη φορά, βασικές γλωσσικές δομές, διαδικαστικές εργασίες στον χώρο εργασίας' },
        // Template 2 — The Reconstruction
        'hub.tpl.t2.week':         { en: 'WEEK 2',                                                              el: 'ΕΒΔΟΜΑΔΑ 2' },
        'hub.tpl.t2.title':        { en: 'The Reconstruction',                                                  el: 'Η ανασύνθεση' },
        'hub.tpl.t2.sub':          { en: 'Forensic narrative working backward from outcome',                    el: 'Αφήγηση έρευνας που ξεκινά από το αποτέλεσμα και πάει προς τα πίσω' },
        'hub.tpl.t2.desc':         { en: 'Students arrive at a <strong>finished outcome</strong> (failure, complaint, incident) and investigate <strong>backward</strong> to discover what happened. Story emerges from evidence.',
                                     el: 'Οι μαθητές φτάνουν σε ένα <strong>ολοκληρωμένο αποτέλεσμα</strong> (βλάβη, παράπονο, συμβάν) και διερευνούν <strong>αντίστροφα</strong> για να ανακαλύψουν τι συνέβη. Η ιστορία προκύπτει από τα στοιχεία.' },
        'hub.tpl.t2.tag1':         { en: 'Reverse Flow',                                                        el: 'Αντίστροφη ροή' },
        'hub.tpl.t2.tag2':         { en: 'Investigator Roles',                                                  el: 'Ρόλοι ερευνητή' },
        'hub.tpl.t2.tag3':         { en: 'Evidence-Based',                                                      el: 'Βάσει στοιχείων' },
        'hub.tpl.t2.tag4':         { en: 'Synthesis',                                                           el: 'Σύνθεση' },
        'hub.tpl.t2.best':         { en: '<strong>Best for:</strong> Troubleshooting skills, incident analysis, critical thinking, past tense narration',
                                     el: '<strong>Ιδανικό για:</strong> Δεξιότητες επίλυσης προβλημάτων, ανάλυση συμβάντων, κριτική σκέψη, αφήγηση σε παρελθόντα χρόνο' },
        // Template 3 — The Parallel Worlds
        'hub.tpl.t3.week':         { en: 'WEEK 3',                                                              el: 'ΕΒΔΟΜΑΔΑ 3' },
        'hub.tpl.t3.title':        { en: 'The Parallel Worlds',                                                 el: 'Οι παράλληλοι κόσμοι' },
        'hub.tpl.t3.sub':          { en: 'Same moment, different character perspectives',                       el: 'Ίδια στιγμή, διαφορετικές οπτικές χαρακτήρων' },
        'hub.tpl.t3.desc':         { en: 'Same scenario unfolds but each team member sees AR content from a <strong>different character\'s viewpoint</strong>. Truth emerges when perspectives are <strong>reconciled</strong>.',
                                     el: 'Το ίδιο σενάριο εκτυλίσσεται, αλλά κάθε μέλος της ομάδας βλέπει περιεχόμενο AR από την <strong>οπτική διαφορετικού χαρακτήρα</strong>. Η αλήθεια αναδύεται όταν οι οπτικές <strong>συμφιλιώνονται</strong>.' },
        'hub.tpl.t3.tag1':         { en: 'Multi-Perspective',                                                   el: 'Πολλαπλές οπτικές' },
        'hub.tpl.t3.tag2':         { en: 'Character Roles',                                                      el: 'Ρόλοι χαρακτήρων' },
        'hub.tpl.t3.tag3':         { en: 'Reconciliation',                                                      el: 'Συμφιλίωση' },
        'hub.tpl.t3.tag4':         { en: 'Empathy',                                                             el: 'Ενσυναίσθηση' },
        'hub.tpl.t3.best':         { en: '<strong>Best for:</strong> Communication skills, stakeholder management, reported speech, perspective-taking',
                                     el: '<strong>Ιδανικό για:</strong> Δεξιότητες επικοινωνίας, διαχείριση εμπλεκομένων, πλάγιο λόγο, υιοθέτηση οπτικής' },
        // Template 4 — The Inheritance
        'hub.tpl.t4.week':         { en: 'WEEK 4',                                                              el: 'ΕΒΔΟΜΑΔΑ 4' },
        'hub.tpl.t4.title':        { en: 'The Inheritance',                                                     el: 'Η κληρονομιά' },
        'hub.tpl.t4.sub':          { en: 'Asynchronous handover between teams',                                 el: 'Ασύγχρονη παράδοση μεταξύ ομάδων' },
        'hub.tpl.t4.desc':         { en: 'Team A starts scenario, documents decisions, exits. Team B <strong>continues from handover</strong>, seeing AR "traces" of previous work. <strong>Documentation IS communication.</strong>',
                                     el: 'Η ομάδα Α ξεκινά το σενάριο, καταγράφει αποφάσεις και αποχωρεί. Η ομάδα Β <strong>συνεχίζει από την παράδοση</strong>, βλέποντας «ίχνη» AR της προηγούμενης δουλειάς. <strong>Η τεκμηρίωση ΕΙΝΑΙ επικοινωνία.</strong>' },
        'hub.tpl.t4.tag1':         { en: 'Async Collab',                                                        el: 'Ασύγχρονη συνεργασία' },
        'hub.tpl.t4.tag2':         { en: 'Shift Handover',                                                      el: 'Παράδοση βάρδιας' },
        'hub.tpl.t4.tag3':         { en: 'Doc-Focused',                                                         el: 'Έμφαση στην τεκμηρίωση' },
        'hub.tpl.t4.tag4':         { en: 'Continuity',                                                          el: 'Συνέχεια' },
        'hub.tpl.t4.best':         { en: '<strong>Best for:</strong> Professional documentation, shift reports, clarity in writing, workplace continuity',
                                     el: '<strong>Ιδανικό για:</strong> Επαγγελματική τεκμηρίωση, αναφορές βάρδιας, σαφήνεια στη γραφή, εργασιακή συνέχεια' },
        // Template 5 — The Ripple
        'hub.tpl.t5.week':         { en: 'WEEK 5',                                                              el: 'ΕΒΔΟΜΑΔΑ 5' },
        'hub.tpl.t5.title':        { en: 'The Ripple',                                                          el: 'Ο κυματισμός' },
        'hub.tpl.t5.sub':          { en: 'Branching consequences from team decisions',                          el: 'Διακλαδιζόμενες συνέπειες από τις αποφάσεις της ομάδας' },
        'hub.tpl.t5.desc':         { en: 'At decision points, teams make choices that <strong>change subsequent AR content</strong>. Different teams experience <strong>different stories</strong>. No undo - live with consequences.',
                                     el: 'Στα σημεία απόφασης, οι ομάδες κάνουν επιλογές που <strong>αλλάζουν το επόμενο περιεχόμενο AR</strong>. Διαφορετικές ομάδες ζουν <strong>διαφορετικές ιστορίες</strong>. Χωρίς αναίρεση — οι συνέπειες μένουν.' },
        'hub.tpl.t5.tag1':         { en: 'Branching',                                                           el: 'Διακλάδωση' },
        'hub.tpl.t5.tag2':         { en: 'Consequences',                                                        el: 'Συνέπειες' },
        'hub.tpl.t5.tag3':         { en: 'Decision-Based',                                                      el: 'Βάσει αποφάσεων' },
        'hub.tpl.t5.tag4':         { en: 'Reflection',                                                          el: 'Αναστοχασμός' },
        'hub.tpl.t5.best':         { en: '<strong>Best for:</strong> Decision-making language, conditionals, consequence awareness, ethical reasoning',
                                     el: '<strong>Ιδανικό για:</strong> Γλώσσα λήψης αποφάσεων, υποθετικοί λόγοι, επίγνωση συνεπειών, ηθική συλλογιστική' },
        // Template 6 — The Confluence
        'hub.tpl.t6.week':         { en: 'WEEK 6',                                                              el: 'ΕΒΔΟΜΑΔΑ 6' },
        'hub.tpl.t6.title':        { en: 'The Confluence',                                                      el: 'Η συμβολή' },
        'hub.tpl.t6.sub':          { en: 'Multi-team convergence on shared situation',                          el: 'Σύγκλιση πολλών ομάδων σε κοινή κατάσταση' },
        'hub.tpl.t6.desc':         { en: 'Multiple teams play <strong>different professional roles</strong> dealing with the same situation. Teams must <strong>physically meet</strong> at convergence points to share information.',
                                     el: 'Πολλές ομάδες παίζουν <strong>διαφορετικούς επαγγελματικούς ρόλους</strong> αντιμετωπίζοντας την ίδια κατάσταση. Οι ομάδες πρέπει να <strong>συναντηθούν φυσικά</strong> σε σημεία σύγκλισης για να μοιραστούν πληροφορίες.' },
        'hub.tpl.t6.tag1':         { en: 'Inter-Team',                                                          el: 'Μεταξύ ομάδων' },
        'hub.tpl.t6.tag2':         { en: 'Multi-Stakeholder',                                                   el: 'Πολλοί εμπλεκόμενοι' },
        'hub.tpl.t6.tag3':         { en: 'Negotiation',                                                         el: 'Διαπραγμάτευση' },
        'hub.tpl.t6.tag4':         { en: 'Coordination',                                                        el: 'Συντονισμός' },
        'hub.tpl.t6.best':         { en: '<strong>Best for:</strong> Negotiation skills, inter-professional communication, collaborative writing, meetings',
                                     el: '<strong>Ιδανικό για:</strong> Δεξιότητες διαπραγμάτευσης, διεπαγγελματική επικοινωνία, συνεργατική γραφή, συσκέψεις' },

        // ── Story-template comparison table (hub.html Templates mode) ──
        'hub.tplcmp.title':        { en: 'Template Comparison',          el: 'Σύγκριση προτύπων' },
        'hub.tplcmp.col.template': { en: 'Template',                     el: 'Πρότυπο' },
        'hub.tplcmp.col.flow':     { en: 'Narrative Flow',               el: 'Ροή αφήγησης' },
        'hub.tplcmp.col.collab':   { en: 'Collaboration Type',           el: 'Τύπος συνεργασίας' },
        'hub.tplcmp.col.scaffold': { en: 'Writing help',                  el: 'Βοήθεια στο γράψιμο' },
        'hub.tplcmp.col.language': { en: 'Key Language Focus',           el: 'Βασική γλωσσική εστίαση' },
        // Row 1 — Guided Protocol
        'hub.tplcmp.r1.name':      { en: 'Guided Protocol',              el: 'Καθοδηγούμενο πρωτόκολλο' },
        'hub.tplcmp.r1.flow':      { en: 'Linear →',                     el: 'Γραμμική →' },
        'hub.tplcmp.r1.collab':    { en: 'Within team',                  el: 'Εντός ομάδας' },
        'hub.tplcmp.r1.scaffold':  { en: 'High',                         el: 'Πλήρης' },
        'hub.tplcmp.r1.lang':      { en: 'Procedural, imperatives',      el: 'Διαδικαστική, προστακτικές' },
        // Row 2 — Reconstruction
        'hub.tplcmp.r2.name':      { en: 'Reconstruction',               el: 'Ανασύνθεση' },
        'hub.tplcmp.r2.flow':      { en: 'Reverse ←',                    el: 'Αντίστροφη ←' },
        'hub.tplcmp.r2.collab':    { en: 'Evidence sharing',             el: 'Μοίρασμα στοιχείων' },
        'hub.tplcmp.r2.scaffold':  { en: 'High',                         el: 'Πλήρης' },
        'hub.tplcmp.r2.lang':      { en: 'Past tense, deduction',        el: 'Παρελθοντικοί χρόνοι, συμπεράσματα' },
        // Row 3 — Parallel Worlds
        'hub.tplcmp.r3.name':      { en: 'Parallel Worlds',              el: 'Παράλληλοι κόσμοι' },
        'hub.tplcmp.r3.flow':      { en: 'Simultaneous ⇄',               el: 'Ταυτόχρονη ⇄' },
        'hub.tplcmp.r3.collab':    { en: 'Perspective reconciliation',   el: 'Συμφιλίωση οπτικών' },
        'hub.tplcmp.r3.scaffold':  { en: 'High',                         el: 'Πλήρης' },
        'hub.tplcmp.r3.lang':      { en: 'Reported speech, viewpoints',  el: 'Πλάγιος λόγος, οπτικές γωνίες' },
        // Row 4 — Inheritance
        'hub.tplcmp.r4.name':      { en: 'Inheritance',                  el: 'Κληρονομιά' },
        'hub.tplcmp.r4.flow':      { en: 'Sequential handover',          el: 'Διαδοχική παράδοση' },
        'hub.tplcmp.r4.collab':    { en: 'Async (between teams)',        el: 'Ασύγχρονη (μεταξύ ομάδων)' },
        'hub.tplcmp.r4.scaffold':  { en: 'Low',                          el: 'Λίγη' },
        'hub.tplcmp.r4.lang':      { en: 'Clarity, handover notes',      el: 'Σαφήνεια, σημειώσεις παράδοσης' },
        // Row 5 — Ripple
        'hub.tplcmp.r5.name':      { en: 'Ripple',                       el: 'Κυματισμός' },
        'hub.tplcmp.r5.flow':      { en: 'Branching ⑂',                  el: 'Διακλάδωση ⑂' },
        'hub.tplcmp.r5.collab':    { en: 'Consensus decisions',          el: 'Αποφάσεις με συμφωνία' },
        'hub.tplcmp.r5.scaffold':  { en: 'Low',                          el: 'Λίγη' },
        'hub.tplcmp.r5.lang':      { en: 'Conditionals, justification',  el: 'Υποθετικοί λόγοι, αιτιολόγηση' },
        // Row 6 — Confluence
        'hub.tplcmp.r6.name':      { en: 'Confluence',                   el: 'Συμβολή' },
        'hub.tplcmp.r6.flow':      { en: 'Convergent ><',                el: 'Συγκλίνουσα ><' },
        'hub.tplcmp.r6.collab':    { en: 'Inter-team meetings',          el: 'Συναντήσεις μεταξύ ομάδων' },
        'hub.tplcmp.r6.scaffold':  { en: 'Low',                          el: 'Λίγη' },
        'hub.tplcmp.r6.lang':      { en: 'Negotiation, meetings',        el: 'Διαπραγμάτευση, συναντήσεις' },

        // ── Shared row controls (JS-generated wizard + editor rows) ────
        'hub.row.remove':          { en: 'Remove',                                                              el: 'Αφαίρεση' },
        'hub.row.name':            { en: 'Name',                                                                el: 'Όνομα' },
        'hub.row.role':            { en: 'Role',                                                                el: 'Ρόλος' },
        'hub.row.ph.charName':     { en: 'e.g., Maria Papadopoulos',                                            el: 'π.χ. Μαρία Παπαδοπούλου' },

        // ── Create-story wizard › JS-cloned rows ───────────────────────
        'hub.ce.row.charFmt':      { en: 'Character {n}',                                                       el: 'Χαρακτήρας {n}' },
        'hub.ce.row.ph.charRole':  { en: 'e.g., Supervisor',                                                    el: 'π.χ. Προϊστάμενος' },
        'hub.ce.row.descLabel':    { en: 'Description (optional)',                                              el: 'Περιγραφή (προαιρετικά)' },
        'hub.ce.row.ph.charDesc':  { en: 'e.g., Experienced HVAC technician, thorough but under pressure',      el: 'π.χ. Έμπειρος τεχνικός HVAC, σχολαστικός αλλά υπό πίεση' },
        'hub.ce.row.assignHint':   { en: 'Assign characters to locations in Step 3.',                           el: 'Ορίστε σε ποιους σταθμούς εμφανίζεται κάθε χαρακτήρας στο Βήμα 3.' },
        'hub.ce.row.loc1':         { en: 'Loc 1',                                                               el: 'Σταθμός 1' },
        'hub.ce.row.loc2':         { en: 'Loc 2',                                                               el: 'Σταθμός 2' },
        'hub.ce.row.ph.dpQuestion':{ en: 'What must the team decide together?',                                 el: 'Τι πρέπει να αποφασίσει η ομάδα μαζί;' },
        'hub.ce.row.ph.dpOptions': { en: 'Possible options (comma-separated)',                                  el: 'Πιθανές επιλογές (χωρισμένες με κόμμα)' },
        'hub.ce.row.aria.removeDp':{ en: 'Remove decision point',                                               el: 'Αφαίρεση σημείου απόφασης' },
        'hub.ce.row.media.image':  { en: 'Image',                                                               el: 'Εικόνα' },
        'hub.ce.row.media.video':  { en: 'Video',                                                               el: 'Βίντεο' },
        'hub.ce.row.media.diagram':{ en: 'Diagram',                                                             el: 'Διάγραμμα' },
        'hub.ce.row.media.document':{ en: 'Document',                                                           el: 'Έγγραφο' },
        'hub.ce.row.ph.mediaUrl':  { en: 'URL or filename',                                                     el: 'Διεύθυνση (URL) ή όνομα αρχείου' },
        'hub.ce.row.ph.mediaCaption':{ en: 'Caption',                                                           el: 'Λεζάντα' },
        'hub.ce.row.aria.removeMedia':{ en: 'Remove media item',                                                el: 'Αφαίρεση πολυμέσου' },
        'hub.ce.row.ph.vocabTerm': { en: 'Term',                                                                el: 'Όρος' },
        'hub.ce.row.ph.vocabDef':  { en: 'Definition',                                                          el: 'Ορισμός' },
        'hub.ce.row.ph.vocabExample':{ en: 'Example in context',                                                el: 'Παράδειγμα μέσα σε πρόταση' },
        'hub.ce.row.aria.removeVocab':{ en: 'Remove vocabulary term',                                           el: 'Αφαίρεση όρου λεξιλογίου' },
        'hub.ce.row.selectStation':{ en: '-- Select station --',                                                el: '-- Επιλέξτε σταθμό --' },
        'hub.ce.row.addLocFirst':  { en: '-- Add locations in Step 3 first --',                                 el: '-- Προσθέστε πρώτα σταθμούς στο Βήμα 3 --' },
        'hub.ce.row.locFmt':       { en: 'Location {n}',                                                        el: 'Σταθμός {n}' },

        // ── Edit-existing mode › Characters list ───────────────────────
        'hub.ee.char.empty':       { en: 'No characters defined. Add characters to create role-play interactions.',
                                     el: 'Δεν έχουν οριστεί χαρακτήρες ακόμη. Προσθέστε χαρακτήρες με τους οποίους θα μιλούν οι μαθητές.' },
        'hub.ee.char.noStation':   { en: '-- No Station Assigned --',                                           el: '-- Χωρίς σταθμό --' },
        'hub.ee.char.stationFmt':  { en: 'Station {n}: {name}',                                                 el: 'Σταθμός {n}: {name}' },
        'hub.ee.char.ph.role':     { en: 'e.g., Supervisor, Client',                                            el: 'π.χ. Προϊστάμενος, Πελάτης' },
        'hub.ee.char.appearsAt':   { en: 'Appears at Location',                                                 el: 'Εμφανίζεται στον σταθμό' },

        // ── Edit-existing mode › Scenes list ───────────────────────────
        'hub.ee.scene.empty':      { en: 'No scenes/locations defined.',                                        el: 'Δεν έχουν οριστεί σκηνές/σταθμοί.' },
        'hub.ee.scene.phase1':     { en: 'Exposition (Setup)',                                                  el: 'Εισαγωγή (το σκηνικό)' },
        'hub.ee.scene.phase2':     { en: 'Rising Action',                                                       el: 'Κλιμάκωση της δράσης' },
        'hub.ee.scene.phase3':     { en: 'Climax & Resolution',                                                 el: 'Κορύφωση και λύση' },
        'hub.ee.scene.word':       { en: 'Scene',                                                               el: 'Σκηνή' },
        'hub.ee.scene.fmt':        { en: 'Scene {n}: {phase}',                                                  el: 'Σκηνή {n}: {phase}' },
        'hub.ee.scene.locName':    { en: 'Location Name',                                                       el: 'Όνομα σταθμού' },
        'hub.ee.scene.ph.locName': { en: 'e.g., Walk-in Cooler',                                                el: 'π.χ. Ψυκτικός θάλαμος' },
        'hub.ee.scene.intro':      { en: 'Introduction',                                                        el: 'Εισαγωγή' },
        'hub.ee.scene.ph.intro':   { en: 'What students see when arriving...',                                  el: 'Τι βλέπουν οι μαθητές όταν φτάνουν...' },
        'hub.ee.scene.scenario':   { en: 'Scenario / What Happens',                                             el: 'Σενάριο / Τι συμβαίνει' },
        'hub.ee.scene.ph.scenario':{ en: 'What story event unfolds?',                                           el: 'Ποιο γεγονός της ιστορίας εκτυλίσσεται;' },

        // ── Edit-existing mode › Decision points list ──────────────────
        'hub.ee.dp.tip':           { en: '<strong>Tip:</strong> Add 2 decision points per location ({total} total for {n} locations). Decision points appear when students press the DECIDE button.',
                                     el: '<strong>Συμβουλή:</strong> Προσθέστε 2 σημεία απόφασης ανά σταθμό ({total} συνολικά για {n} σταθμούς). Εμφανίζονται όταν οι μαθητές πατούν το κουμπί της απόφασης (DECIDE).' },
        'hub.ee.dp.empty':         { en: 'No decision points defined. Add 2 per location.',                      el: 'Δεν έχουν οριστεί σημεία απόφασης. Προσθέστε 2 ανά σταθμό.' },
        'hub.ee.dp.ph.question':   { en: 'What must the team decide?',                                          el: 'Τι πρέπει να αποφασίσει η ομάδα;' },
        'hub.ee.dp.ph.options':    { en: 'Options (comma-separated)',                                           el: 'Επιλογές (χωρισμένες με κόμμα)' },

        // ── Edit-existing mode › Vocabulary list ───────────────────────
        'hub.ee.vocab.empty':      { en: 'No vocabulary terms.',                                            el: 'Δεν υπάρχουν όροι λεξιλογίου ακόμη.' },
        'hub.ee.vocab.aria.remove':{ en: 'Remove vocabulary item',                                             el: 'Αφαίρεση όρου λεξιλογίου' },

        // ── Edit-existing mode › AR media list ─────────────────────────
        'hub.ee.media.empty':      { en: 'No media added.',                                                 el: 'Δεν έχουν προστεθεί πολυμέσα ακόμη.' },
        'hub.ee.media.ph.video':   { en: 'YouTube embed URL or video URL',                                      el: 'Διεύθυνση ενσωμάτωσης YouTube ή διεύθυνση βίντεο' },
        'hub.ee.media.ph.image':   { en: 'Image URL',                                                           el: 'Διεύθυνση εικόνας' },
        'hub.ee.media.aria.remove':{ en: 'Remove AR image',                                                     el: 'Αφαίρεση εικόνας AR' },

        // ── Needs-attention queue (teacher-dashboard/attention-queue.js) ──
        // Resolved through HubI18n.map by the queue's hubText() helper; the
        // queue carries inline EN/EL fallbacks for the standalone dashboard
        // page, which does not load hub-i18n.js.
        'hub.attn.clearAll':       { en: 'Clear all',                                                           el: 'Εκκαθάριση όλων' },
        'hub.attn.filtersLabel':   { en: 'Filter by urgency',                                                   el: 'Φίλτρο κατά προτεραιότητα' },
        'hub.attn.dismiss':        { en: 'Hide the alert',                                                   el: 'Απόκρυψη αυτής της ειδοποίησης' },

        // ── Shared with student surfaces (js/leaderboard-ui.js) ───────────
        // leaderboard-ui.js is loaded by BOTH hub.html and
        // student-progress.html, and each page resolves `window.i18nT`
        // through a DIFFERENT table — hub-i18n.js here, login-i18n.js there.
        // The four keys below were defined only in login-i18n.js, so the student page
        // was correct while the hub rendered English for the same module.
        //
        // Copied VERBATIM from login-i18n.js rather than re-translated: two
        // tables holding two different Greek strings for one key is the next
        // bug in the same family, and a divergence nothing would catch.
        'progress.empty.leaderboard': { en: "Complete sessions to see your team's performance!",          el: 'Ολοκλήρωσε συνεδρίες για να δεις την επίδοση της ομάδας σου!' },
        'progress.empty.leaderboard.untracked': { en: 'Your completed scenarios have no recorded performance data — sessions played as a guest are not tracked. Complete a new session with data collection enabled to see your standing.',
                                                  el: 'Τα ολοκληρωμένα σενάριά σου δεν έχουν καταγεγραμμένα δεδομένα επίδοσης — οι συνεδρίες ως επισκέπτης δεν καταγράφονται. Ολοκλήρωσε μια νέα συνεδρία με ενεργή συλλογή δεδομένων για να δεις την κατάταξή σου.' },
        // Same module, so the same key must exist in both tables. The
        // coverage scan caught the one-sided key the moment it was
        // added to login-i18n.js alone, which is precisely the gap it exists
        // to close. Greek copied VERBATIM, for the reason recorded above.
        'leaderboard.notYetCounted':  { en: 'Your newest work is not in the standings yet — your teacher publishes them after the lesson.',
                                        el: 'Η πιο πρόσφατη δουλειά σου δεν έχει καταχωρηθεί ακόμη σε αυτή την κατάταξη — ο/η εκπαιδευτικός τη δημοσιεύει μετά το μάθημα.' },
        'paper.standings.title':      { en: 'Class standings',                                              el: 'Κατάταξη τάξης' },
        'paper.standings.empty':      { en: 'Class standings will appear here once your teacher publishes them.',
                                          el: 'Η κατάταξη της τάξης θα εμφανιστεί εδώ μόλις τη δημοσιεύσει ο/η εκπαιδευτικός.' },
        // The paper view shows the student's own team and the one on either
        // side (as the AR view does); a team missing from the published
        // list sees no other team, and is told why.
        'paper.standings.notListed':  { en: "Your team's standing will appear here once your teacher publishes it.",
                                          el: 'Η θέση της ομάδας σου θα εμφανιστεί εδώ μόλις τη δημοσιεύσει ο/η εκπαιδευτικός.' },

        // ---------------------------------------------------------------------
        // The 38 keys that were REFERENCED but never DEFINED.
        //
        // The row read as "36-38 hub strings need Greek". It was not that: none of
        // the keys existed in the table in EITHER language. Every call site passes an
        // English fallback (`hubT(key, 'English')`), so the hub looked correct and the
        // gap was invisible — an English string rendered because no entry was FOUND,
        // not because English was chosen. The Greek below is what was missing; the
        // English is the fallback each call site already carried, copied VERBATIM so
        // the table cannot disagree with the page it describes.
        //
        // ⚠ THE GREEK IS AI-DRAFTED AND AWAITS A NATIVE SPEAKER'S REVIEW. It is safe
        // to ship unreviewed only because `getLanguage()` hard-returns 'en' for the
        // teacher tier, so none of it renders today. Register and
        // terminology follow the existing entries: informal singular address, and
        // Ομάδα / Τάξη / Κατάλογος / βαθμός / συνεδρία / Ερευνητική συνθήκη /
        // Ανατροφοδότηση / υποβολές.
        // ---------------------------------------------------------------------
        // team-manager-ui.js — the paper-arm banner. The genuine remainder:
        // 37 of its 39 reported keys were never gaps at all (they are defined here,
        // with Greek, and that module is loaded only by hub.html). The two below were.
        'team.paper.banner.title': { en: 'Paper class — accounts only',
                                    el: 'Τάξη με χαρτί — μόνο λογαριασμοί' },
        'team.paper.banner.body': { en: 'Add your paper students by email below. They create an account ' +
                                    'and sign in only to fill the research questionnaire — the app ' +
                                    'shows them a notice instead of the AR lessons. Rostering here is ' +
                                    'what links each student\'s psychometrics to the class and its ' +
                                    'study arm. Log their weekly progress in the Grading tab.',
                                    el: 'Προσθέστε παρακάτω τους μαθητές της τάξης με χαρτί, με το e-mail τους. Δημιουργούν λογαριασμό και συνδέονται μόνο για να συμπληρώσουν το ερευνητικό ερωτηματολόγιο — η εφαρμογή τους δείχνει μια ειδοποίηση αντί για τα μαθήματα AR. Η καταχώρισή τους εδώ συνδέει τα ψυχομετρικά δεδομένα κάθε μαθητή με την τάξη και την ερευνητική της συνθήκη. Καταγράψτε την εβδομαδιαία πρόοδό τους στην καρτέλα Βαθμολόγηση.' },

        // hub.html — the team-grading dialog. Two grading paths were collapsed into the
        // dialog, so the strings below are what a teacher now reads while grading.
        'hub.mc.grading.teamNote': { en: 'Each card is one team’s report. Where the app auto-checked the ' +
                                    'answers, a suggested grade is shown — confirm or edit it. The ' +
                                    'grade is recorded once for the whole team; collaborative work is ' +
                                    'graded together, not per student.',
                                    el: 'Κάθε κάρτα είναι η αναφορά μίας ομάδας. Όπου η εφαρμογή έλεγξε αυτόματα τις απαντήσεις, εμφανίζεται προτεινόμενος βαθμός — επιβεβαιώστε τον ή αλλάξτε τον. Ο βαθμός καταγράφεται μία φορά για όλη την ομάδα· η ομαδική εργασία βαθμολογείται μαζί, όχι ανά μαθητή.' },
        // Under the team note: the Week-0 training scenario is excluded from all
        // scoring, so its reports never reach the lists.
        'hub.mc.grading.trainingNote': { en: 'Training reports are not listed: the training scenario is excluded from all scoring.',
                                    el: 'Οι αναφορές της Εκπαίδευσης (εβδομάδα 0) δεν εμφανίζονται: το σενάριο της Εκπαίδευσης δεν μετράει σε καμία βαθμολογία.' },
        'hub.mc.grading.teamUnnamed': { en: 'Team (unnamed)',
                                    el: 'Ομάδα (χωρίς όνομα)' },
        'hub.mc.grading.submissions': { en: 'submissions',
                                    el: 'αναφορές' },
        'hub.mc.grading.submittedBy': { en: 'Submitted by:',
                                    el: 'Υποβλήθηκε από:' },
        'hub.mc.grading.agFacts': { en: 'Facts',
                                    el: 'Στοιχεία' },
        'hub.mc.grading.agOpen': { en: 'Open',
                                    el: 'Ανοιχτές' },
        'hub.mc.grading.agRoles': { en: 'Roles integrated',
                                    el: 'Ενσωμάτωση ρόλων' },
        'hub.mc.grading.agEstimate': { en: '(estimate — no answer key)',
                                    el: '(εκτίμηση — χωρίς σωστές απαντήσεις)' },
        'hub.mc.grading.agUnvalidated': { en: 'none — the report could not be auto-checked. Grade it by hand.',
                                    el: 'καμία — η αναφορά δεν μπόρεσε να ελεγχθεί αυτόματα. Βαθμολογήστε τη με το χέρι.' },
        'hub.mc.grading.agSuggest': { en: 'Auto-grade suggestion:',
                                    el: 'Προτεινόμενος βαθμός (αυτόματος έλεγχος):' },
        'hub.mc.grading.gradeTeamBtn': { en: 'Grade team report',
                                    el: 'Βαθμολόγηση αναφοράς ομάδας' },
        'hub.mc.grading.enterTeamGradeSuggested': { en: 'The auto-check suggests {n}/100. Confirm or edit the team’s ' +
                                    'grade:',
                                    el: 'Ο αυτόματος έλεγχος προτείνει {n}/100. Επιβεβαιώστε ή αλλάξτε τον βαθμό της ομάδας:' },
        'hub.mc.grading.enterTeamGrade': { en: 'Enter one grade for the whole team (for example 17/20 or 85/100):',
                                    el: 'Γράψτε έναν βαθμό για όλη την ομάδα (για παράδειγμα 17/20 ή 85/100):' },
        'hub.mc.grading.changeTeamGrade': { en: 'Change the team’s grade (now {g}):',
                                    el: 'Αλλάξτε τον βαθμό της ομάδας (τώρα {g}):' },
        'hub.mc.grading.gradeRequired': { en: 'Type a grade to save it, or press Cancel.',
                                    el: 'Γράψτε έναν βαθμό για να αποθηκευτεί ή πατήστε «Ακύρωση».' },
        'hub.mc.grading.gradeNotOnScale': { en: '“{g}” is not a grade. Type a number out of 20 (for example 17/20) or out of 100 ' +
                                    '(for example 85/100).',
                                    el: 'Το «{g}» δεν είναι βαθμός. Γράψτε έναν αριθμό στα 20 (για παράδειγμα 17/20) ή στα 100 ' +
                                    '(για παράδειγμα 85/100).' },
        'hub.mc.grading.changeGradeBtn': { en: 'Change grade',
                                    el: 'Αλλαγή βαθμού' },
        'hub.mc.grading.gradeTeamTitle': { en: 'Grade team report',
                                    el: 'Βαθμολόγηση αναφοράς ομάδας' },
        'hub.mc.grading.enterFeedback': { en: 'Feedback for the team (optional):',
                                    el: 'Ανατροφοδότηση για την ομάδα (προαιρετικά):' },
        'hub.mc.grading.saveGrade': { en: 'Save grade',
                                    el: 'Αποθήκευση βαθμού' },
        'hub.mc.grading.teamGraded': { en: 'Team report graded.',
                                    el: 'Η αναφορά της ομάδας βαθμολογήθηκε.' },

        // hub.html — the paper-condition tab.
        'hub.pp.intro3': { en: 'Students come from the class roster. Tick attendance and ' +
                                    'stations for each week, and add the writing grade after you mark ' +
                                    'their paper. Only you see the names.',
                                    el: 'Οι μαθητές έρχονται από τη λίστα της τάξης. Σημειώστε την παρουσία και τους σταθμούς για κάθε εβδομάδα και προσθέστε τον βαθμό του γραπτού αφού διορθώσετε το φύλλο τους. Μόνο εσείς βλέπετε τα ονόματα.' },
        'hub.pp.refresh': { en: 'Refresh roster',
                                    el: 'Ανανέωση λίστας' },
        'hub.pp.empty2': { en: 'No students. Roster your paper students by email in the Teams ' +
                                    'tab — once they sign in (to fill the questionnaire) they appear ' +
                                    'here automatically. Then use “Refresh roster”.',
                                    el: 'Κανένας μαθητής. Καταχωρίστε τους μαθητές της τάξης με χαρτί με το e-mail τους στην καρτέλα Ομάδες — μόλις συνδεθούν (για να συμπληρώσουν το ερωτηματολόγιο), εμφανίζονται εδώ αυτόματα. Μετά πατήστε «Ανανέωση λίστας».' },
        'hub.pp.grade': { en: 'Writing grade',
                                    el: 'Βαθμός γραπτού' },
        'hub.pp.notInRoster': { en: '(not in current roster)',
                                    el: '(εκτός της τρέχουσας λίστας)' },
        'hub.pp.gradePh': { en: 'e.g. 8/10',
                                    el: 'π.χ. 8/10' },
        // Week 0 of the paper progress log: the training session, never scored.
        'hub.pp.week0Note': { en: 'Training is the first session: tick attendance and stations. It is not graded or scored.',
                                    el: 'Η Εκπαίδευση είναι το πρώτο μάθημα: σημειώστε παρουσίες και σταθμούς. Δεν βαθμολογείται.' },
        'hub.pp.week0NotGraded': { en: 'Not graded: training',
                                    el: 'Δεν βαθμολογείται: Εκπαίδευση' },
        'hub.pp.refreshing': { en: 'Refreshing roster…',
                                    el: 'Ανανέωση λίστας…' },
        'hub.pp.refreshed': { en: 'Roster updated.',
                                    el: 'Η λίστα ενημερώθηκε.' },

        // hub.html — the admin-PIN panel.
        'hub.admin.pin.weak': { en: '⚠ The current PIN was set before PINs had to be 8–12 digits. Set a new one below.',
            el: '⚠ Το τρέχον PIN ορίστηκε πριν γίνουν υποχρεωτικά τα 8–12 ψηφία. Ορίστε νέο παρακάτω.' },
        'hub.admin.pin.isSet': { en: '✓ A teacher PIN is currently set.',
                                    el: '✓ Έχει οριστεί PIN εκπαιδευτικών.' },
        'hub.admin.pin.notSet': { en: '⚠ No teacher PIN is set — new teachers cannot activate until you ' +
                                    'set one below.',
                                    el: '⚠ Δεν έχει οριστεί PIN εκπαιδευτικών — οι νέοι εκπαιδευτικοί δεν μπορούν να ενεργοποιηθούν μέχρι να ορίσετε ένα παρακάτω.' },
        'hub.admin.pin.adminOnly': { en: 'Only an admin can set the teacher PIN.',
                                    el: 'Μόνο διαχειριστής μπορεί να ορίσει το PIN εκπαιδευτικών.' },
        'hub.admin.pin.invalid': { en: 'Use 8–12 digits.',
                                    el: 'Χρησιμοποιήστε 8–12 ψηφία.' },
        'hub.admin.pin.confirm': { en: 'Set the new teacher activation PIN? Teachers you share it ' +
                                    'with can then request an account (you still approve each one).',
                                    el: 'Να οριστεί το νέο PIN ενεργοποίησης εκπαιδευτικών; Όσοι εκπαιδευτικοί το λάβουν από εσάς θα μπορούν να ζητήσουν λογαριασμό (εσείς εγκρίνετε τον καθένα).' },
        'hub.admin.pin.set': { en: 'Set PIN',
                                    el: 'Ορισμός PIN' },
        'hub.admin.pin.saved': { en: 'PIN saved. Share it with your teachers.',
                                    el: 'Το PIN αποθηκεύτηκε. Δώστε το στους εκπαιδευτικούς σας.' },
        'hub.admin.pin.failed': { en: 'Could not save the PIN (admin only). Refresh and try again.',
                                    el: 'Δεν ήταν δυνατή η αποθήκευση του PIN (μόνο διαχειριστής). Ανανεώστε τη σελίδα και δοκιμάστε ξανά.' },

        // hub.html — the condition-sync failure toasts. The two toasts say a research
        // condition may not have reached the students, so a teacher reading them in
        // the wrong language is a data-integrity problem, not a cosmetic one.
        'hub.mc.teams.condSyncFailed': { en: 'Couldn\'t sync the class research condition to some teams in the ' +
                                    'cloud — students may still get the OLD condition. Check your ' +
                                    'connection, then reopen the class\'s Teams tab to retry.',
                                    el: 'Η ερευνητική συνθήκη της τάξης δεν συγχρονίστηκε σε ορισμένες ομάδες στο διαδίκτυο — οι μαθητές μπορεί να έχουν ακόμη την ΠΑΛΙΑ συνθήκη. Ελέγξτε τη σύνδεσή σας και ανοίξτε ξανά την καρτέλα Ομάδες της τάξης για νέα προσπάθεια.' },
        'hub.mc.settings.condSyncFailed': { en: 'Saved, but syncing to some teams failed — students may still get ' +
                                    'the old condition. Check your connection and reopen the Teams ' +
                                    'tab to retry.',
                                    el: 'Αποθηκεύτηκε, αλλά ο συγχρονισμός σε ορισμένες ομάδες απέτυχε — οι μαθητές μπορεί να έχουν ακόμη την παλιά συνθήκη. Ελέγξτε τη σύνδεσή σας και ανοίξτε ξανά την καρτέλα Ομάδες για νέα προσπάθεια.' },

        // ---- Demo fix for partners (branch claude/demo-for-partners) ----
        // Kept in one block so the branch's keys never interleave with
        // another branch's additions above.
        'hub.mc.cls.sandboxBadge':  { en: 'Testing sandbox',                                                        el: 'Δοκιμαστική τάξη' },
        'hub.mc.session.trainingGroup':     { en: 'Training',                                                       el: 'Εκπαίδευση' },
        'hub.mc.session.libraryGroupShort': { en: 'Library',                                                        el: 'Βιβλιοθήκη' },
        // Research mode (hub Settings): the switch, and the ordinary-view
        // wording that stands in for hidden research controls.
        'hub.mc.research.title':        { en: 'Research mode',                                        el: 'Λειτουργία έρευνας' },
        'hub.mc.research.help':         { en: 'Shows the study controls: research condition, research ID, condition labels, the research exports and the data collection inventory. For the MARS-VET research team. Students see no difference. It is on by itself when one of your classes has a research condition; otherwise the setting is kept in your browser only.',
                                          el: 'Δείχνει τις ρυθμίσεις της μελέτης: ερευνητική συνθήκη, ερευνητικό κωδικό, ετικέτες συνθηκών, ερευνητικές εξαγωγές και τον κατάλογο συλλογής δεδομένων. Για την ερευνητική ομάδα του MARS-VET. Οι μαθητές δεν βλέπουν καμία διαφορά. Ανοίγει μόνη της όταν μία από τις τάξεις σας έχει ερευνητική συνθήκη· αλλιώς η ρύθμιση ισχύει μόνο σε αυτό το πρόγραμμα περιήγησης.' },
        'hub.mc.detail.researchId':     { en: 'Research ID: {id}',                                    el: 'Ερευνητικός κωδικός: {id}' },
        'hub.mc.settings.fixedByStudy': { en: 'Fixed because the class is part of a research study. Research mode shows the study settings.',
                                          el: 'Σταθερό, επειδή η τάξη συμμετέχει σε ερευνητική μελέτη. Η λειτουργία έρευνας δείχνει τις ρυθμίσεις της μελέτης.' },
        'hub.mc.settings.teamsInStudy': { en: 'Some teams in the class are part of a research study, which decides the setting for their students.',
                                          el: 'Κάποιες ομάδες της τάξης συμμετέχουν σε ερευνητική μελέτη, που ορίζει αυτή τη ρύθμιση για τους μαθητές τους.' },
        'hub.mc.settings.renameHelpPlain': { en: 'Rename the class.',                                 el: 'Αλλάξτε το όνομα της τάξης.' },
        'hub.mc.settings.deleteHelpPlain': { en: 'Remove the class from your list. The work your students have saved is not deleted.',
                                          el: 'Αφαιρεί την τάξη από τη λίστα σας. Η εργασία που έχουν αποθηκεύσει οι μαθητές σας δεν διαγράφεται.' },
        'hub.pm.tab.qrPlain':           { en: 'QR codes for the app',                                 el: 'Κωδικοί QR για την εφαρμογή' },
        'hub.pm.tab.cardsPlain':        { en: 'Printed station kits (no app)',                        el: 'Έντυπα σετ σταθμών (χωρίς εφαρμογή)' },
        'hub.pm.qr.labelPlain':         { en: 'Generates one QR code that opens the student app (students sign in or continue as a guest)',
                                          el: 'Δημιουργεί έναν κωδικό QR που ανοίγει την εφαρμογή των μαθητών (οι μαθητές συνδέονται ή συνεχίζουν ως επισκέπτες)' },
        'hub.pm.cards.labelPlain':      { en: 'Printable station kits for classes that work on paper, without the app. Pick the Information that matches the class: Role-divided gives each role private evidence, Shared gives every role the same evidence.',
                                          el: 'Έντυπα σετ σταθμών για τάξεις που δουλεύουν σε χαρτί, χωρίς την εφαρμογή. Διαλέξτε τι βλέπει κάθε μαθητής, όπως στην τάξη σας: «Ανά ρόλο» δίνει σε κάθε ρόλο δικά του στοιχεία, «Τα ίδια για όλους» δίνει σε όλους τους ρόλους τα ίδια στοιχεία.' },
        'hub.pm.mech.labelPlain':       { en: 'Information',                                          el: 'Τι βλέπει κάθε μαθητής' },
        // Teams tab, "Logged-in students": groups, selection, Move to, Form teams.
        'hub.roster.selectAll':         { en: 'Select all waiting',                                   el: 'Επιλογή όλων όσων περιμένουν' },
        'hub.roster.selected':          { en: '{n} selected',                                         el: '{n} επιλεγμένοι' },
        'hub.roster.moveTo':            { en: 'Move to',                                              el: 'Μετακίνηση σε' },
        'hub.roster.pickTeam':          { en: 'choose a team',                                        el: 'διαλέξτε ομάδα' },
        'hub.roster.moveBtn':           { en: 'Move',                                                 el: 'Μετακίνηση' },
        'hub.roster.formSize':          { en: 'Team size',                                            el: 'Μέγεθος ομάδας' },
        'hub.roster.formBtn':           { en: 'Form teams',                                           el: 'Σχηματισμός ομάδων' },
        'hub.roster.formTitle':         { en: 'Puts the ticked students into new teams of about the chosen size', el: 'Βάζει τους επιλεγμένους μαθητές σε νέες ομάδες, περίπου του μεγέθους που διαλέξατε' },
        'hub.roster.sec.here':          { en: 'In teams',                                             el: 'Σε ομάδες' },
        'hub.roster.sec.toPlace':       { en: 'Waiting for a team',                                   el: 'Περιμένουν ομάδα' },
        'hub.roster.sec.unclaimed':     { en: 'New sign-ins, not yet in any of your classes',         el: 'Νέες συνδέσεις, όχι ακόμη σε καμία τάξη σας' },
        'hub.roster.sec.elsewhere':     { en: 'Placed in another class',                              el: 'Σε άλλη τάξη' },
        'hub.roster.tickAria':          { en: 'Select {name}',                                        el: 'Επιλογή: {name}' },
        'hub.roster.elsewhereAt':       { en: '{cls} · {team}',                                       el: '{cls} · {team}' },
        'hub.roster.err.notReady':      { en: 'The class settings are still loading. Try again in a moment.', el: 'Οι ρυθμίσεις της τάξης φορτώνουν ακόμη. Δοκιμάστε ξανά σε λίγο.' },
        'hub.roster.err.checkFailed':   { en: 'Couldn’t check your classes’ teams online, so nothing was changed. Check your connection and try again.',
                                          el: 'Δεν ήταν δυνατός ο έλεγχος των ομάδων των τάξεών σας, οπότε δεν άλλαξε τίποτα. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.' },
        'hub.roster.err.noneSelected':  { en: 'Tick the students first.',                             el: 'Σημειώστε πρώτα τους μαθητές.' },
        'hub.roster.err.pickTeam':      { en: 'Choose the team to move them to.',                     el: 'Διαλέξτε την ομάδα όπου θα πάνε.' },
        'hub.roster.err.nothingToMoveTo':{ en: 'None of the ticked students can be moved to {team}.', el: 'Κανείς από τους επιλεγμένους μαθητές δεν μπορεί να μετακινηθεί στην ομάδα {team}.' },
        'hub.roster.err.teamFull':      { en: '{team} would have {n} students; a team holds at most 4.', el: 'Η ομάδα {team} θα είχε {n} μαθητές· μια ομάδα έχει το πολύ 4.' },
        'hub.roster.skip.already':      { en: 'Already in that team: {names}', el: 'Είναι ήδη σε αυτή την ομάδα: {names}' },
        'hub.roster.skip.here':         { en: 'Already in a team of the class (Move to changes it): {names}', el: 'Είναι ήδη σε ομάδα της τάξης (αλλάζει με τη «Μετακίνηση σε»): {names}' },
        'hub.roster.skip.joined':       { en: 'Already joined a team (change it from their own menu): {names}', el: 'Μπήκαν ήδη σε ομάδα (αλλάζει από το δικό τους μενού): {names}' },
        'hub.roster.skip.other':        { en: 'In a team of another of your classes: {names}', el: 'Είναι σε ομάδα άλλης τάξης σας: {names}' },
        'hub.roster.err.notSaved':      { en: 'Not saved online, check your connection and try again: {names}', el: 'Δεν αποθηκεύτηκε στο διαδίκτυο, ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά: {names}' },
        'hub.roster.err.tooFew':        { en: 'Tick at least two students who are not in a team yet.', el: 'Σημειώστε τουλάχιστον δύο μαθητές που δεν έχουν ακόμη ομάδα.' },
        'hub.roster.confirmFormOne':    { en: 'Place {n} students in one new team?', el: 'Να μπουν {n} μαθητές σε μία νέα ομάδα;' },
        'hub.roster.confirmFormNew':    { en: 'Place {n} students in {k} new teams ({sizes})?', el: 'Να μπουν {n} μαθητές σε {k} νέες ομάδες ({sizes});' },
        'hub.roster.confirmUnclaimed':  { en: '{n} of them signed in but are not yet in any of your classes.', el: '{n} από αυτούς συνδέθηκαν αλλά δεν είναι ακόμη σε καμία τάξη σας.' },
        'hub.roster.confirmFormTitle':  { en: 'Form teams?',                                          el: 'Σχηματισμός ομάδων;' },
        'hub.roster.formDoneNone':      { en: 'No student was placed.', el: 'Δεν μπήκε κανένας μαθητής σε ομάδα.' },
        'hub.roster.formDoneOneStudent':{ en: 'Placed 1 student in a new team.', el: 'Ένας μαθητής μπήκε σε νέα ομάδα.' },
        'hub.roster.formDoneOneTeam':   { en: 'Placed {n} students in one new team.', el: '{n} μαθητές μπήκαν σε μία νέα ομάδα.' },
        'hub.roster.formDoneNew':       { en: 'Placed {n} students in {k} new teams.', el: '{n} μαθητές μπήκαν σε {k} νέες ομάδες.' },
        'hub.roster.err.teamsShort':    { en: 'Only {made} of the {needed} teams could be made (no team IDs left, or a team was not saved online), so the following students were not placed: {names}',
                                          el: 'Έγιναν μόνο {made} από τις {needed} ομάδες (δεν έμειναν κωδικοί ομάδων ή μια ομάδα δεν αποθηκεύτηκε), οπότε αυτοί οι μαθητές δεν μπήκαν σε ομάδα: {names}' },
        // New sign-ins counted in the summary; how to tick them; busy and done lines.
        'hub.roster.summaryNew':        { en: '{n} students · {assigned} in teams · {toPlace} waiting · {fresh} new sign-ins', el: '{n} μαθητές · {assigned} σε ομάδες · {toPlace} περιμένουν · {fresh} νέες συνδέσεις' },
        'hub.roster.unclaimedHint':     { en: 'The students below signed in but are in none of your classes yet, and the list can include students of other schools. Type your students’ names or e-mails in the search box, then press “Select all waiting”, or pick a team for each one.', el: 'Οι παρακάτω μαθητές συνδέθηκαν αλλά δεν είναι ακόμη σε καμία τάξη σας, και η λίστα μπορεί να έχει και μαθητές άλλων σχολείων. Γράψτε τα ονόματα ή τα e-mail των μαθητών σας στην αναζήτηση και πατήστε «Επιλογή όλων όσων περιμένουν», ή διαλέξτε ομάδα για τον καθένα.' },
        'hub.roster.searchFirst':       { en: 'New sign-ins are ticked only from a search: type your students’ names or e-mails in the search box first.', el: 'Οι νέες συνδέσεις επιλέγονται μόνο μέσα από αναζήτηση: γράψτε πρώτα στην αναζήτηση τα ονόματα ή τα e-mail των μαθητών σας.' },
        'hub.roster.busy.checking':     { en: 'Checking your classes’ teams online…', el: 'Έλεγχος των ομάδων των τάξεών σας…' },
        'hub.roster.busy.saving':       { en: 'Saving…', el: 'Αποθήκευση…' },
        'hub.roster.movedOne':          { en: 'Moved 1 student to {team}.', el: 'Ένας μαθητής μετακινήθηκε στην ομάδα {team}.' },
        'hub.roster.moved':             { en: 'Moved {n} students to {team}.', el: '{n} μαθητές μετακινήθηκαν στην ομάδα {team}.' },
        // A team of a class that is not in the list (deleted, or a legacy team's).
        'hub.roster.orphanAt':          { en: '{team} · a class not in your list', el: '{team} · τάξη που δεν είναι στη λίστα σας' },
        'hub.roster.unknownClass':      { en: 'a class not in your list', el: 'τάξη που δεν είναι στη λίστα σας' },
        'hub.roster.takeOff':           { en: 'Take off the team', el: 'Αφαίρεση από την ομάδα' },
        'hub.roster.takeOffTitle':      { en: 'Take the student off the team?', el: 'Να αφαιρεθεί ο μαθητής από την ομάδα;' },
        'hub.roster.takeOffOk':         { en: 'Take off', el: 'Αφαίρεση' },
        'hub.roster.takeOffConfirm':    { en: '{name} is on {team}, a team of a class that is not in your list (deleted, or not yours). Take them off it, so you can place them in one of your classes? The work they saved stays where it is.', el: 'Ο/Η {name} είναι στην ομάδα {team}, ομάδα μιας τάξης που δεν είναι στη λίστα σας (διαγραμμένη ή όχι δική σας). Να αφαιρεθεί, ώστε να μπει σε μία από τις τάξεις σας; Η εργασία που έχει αποθηκεύσει μένει όπου είναι.' },
        'hub.roster.tookOff':           { en: '{name} is off {team} and can be placed now.', el: 'Ο/Η {name} βγήκε από την ομάδα {team} και μπορεί τώρα να μπει σε ομάδα.' },
        'hub.roster.skip.orphan':       { en: 'On a team of a class not in your list (take them off it under “Placed in another class” first): {names}', el: 'Σε ομάδα τάξης που δεν είναι στη λίστα σας (αφαιρέστε τους πρώτα από αυτή, στο «Σε άλλη τάξη»): {names}' },
        'team.createdOne':              { en: 'Created 1 team. Place students in it from the list above; they join automatically, no code.', el: 'Δημιουργήθηκε 1 ομάδα. Βάλτε μαθητές σε αυτήν από τη λίστα πιο πάνω· μπαίνουν αυτόματα, χωρίς κωδικό.' },
        // Display fixes of 2 Dec 2026 (the demo review, decisions 5, 14, 30).
        // Team sizes in plain words (the roster's Form teams menu, the team cards).
        'hub.team.size.2':              { en: 'Pair',                                                 el: 'Ζευγάρι' },
        'hub.team.size.3':              { en: 'Team of 3',                                            el: 'Ομάδα των 3' },
        'hub.team.size.4':              { en: 'Team of 4',                                            el: 'Ομάδα των 4' },
        // "Take all off": every student still on a team of a deleted class.
        'hub.roster.takeAllNoteOne':    { en: '1 student is still on a team of a class that is not in your list (deleted, or not yours).',
                                          el: '1 μαθητής είναι ακόμη σε ομάδα μιας τάξης που δεν είναι στη λίστα σας (διαγραμμένη ή όχι δική σας).' },
        'hub.roster.takeAllNote':       { en: '{n} students are still on teams of a class that is not in your list (deleted, or not yours).',
                                          el: '{n} μαθητές είναι ακόμη σε ομάδες μιας τάξης που δεν είναι στη λίστα σας (διαγραμμένη ή όχι δική σας).' },
        'hub.roster.takeAllBtn':        { en: 'Take all off',                                         el: 'Αφαίρεση όλων' },
        'hub.roster.takeAllTitle':      { en: 'Take the students off those teams?',                   el: 'Να αφαιρεθούν οι μαθητές από εκείνες τις ομάδες;' },
        'hub.roster.takeAllConfirm':    { en: 'Take {n} students off the teams of a class that is not in your list (deleted, or not yours), so you can place them in your classes? The work they saved stays where it is.',
                                          el: 'Να αφαιρεθούν {n} μαθητές από τις ομάδες μιας τάξης που δεν είναι στη λίστα σας (διαγραμμένη ή όχι δική σας), ώστε να μπουν στις τάξεις σας; Η εργασία που έχουν αποθηκεύσει μένει όπου είναι.' },
        'hub.roster.tookAllOffOne':     { en: '1 student is off the team and can be placed now.',     el: '1 μαθητής βγήκε από την ομάδα και μπορεί τώρα να μπει σε ομάδα.' },
        'hub.roster.tookAllOff':        { en: '{n} students are off those teams and can be placed now.', el: '{n} μαθητές βγήκαν από εκείνες τις ομάδες και μπορούν τώρα να μπουν σε ομάδα.' },
        'hub.roster.takeAllFailed':     { en: 'Couldn’t update the teams online for: {names}. They are still on those teams for their devices. Check your connection and press Take all off again.',
                                          el: 'Δεν ήταν δυνατή η ενημέρωση των ομάδων για: {names}. Στις συσκευές τους είναι ακόμη σε εκείνες τις ομάδες. Ελέγξτε τη σύνδεσή σας και πατήστε ξανά «Αφαίρεση όλων».' },
        // Print Materials: the labels of the address box and the scenario list.
        'hub.pm.baseUrl.label':         { en: 'Address the QR code opens',                            el: 'Η διεύθυνση που ανοίγει ο κωδικός QR' },
        'hub.pm.scenario.label':        { en: 'Scenario',                                             el: 'Σενάριο' },
        // Wording of 2 Dec 2026 (the demo review, decisions 15 and 24): Week 0 is
        // "Training", the print kit's Information options in plain words, the
        // Scenario editor's weeks by their writing help, "1 word".
        'hub.mc.session.training':      { en: 'Training',                                             el: 'Εκπαίδευση' },
        'hub.pm.mech.asymPlain':        { en: 'Role-divided — private evidence per role',             el: 'Ανά ρόλο — κάθε ρόλος βλέπει δικά του στοιχεία' },
        'hub.pm.mech.symPlain':         { en: 'Shared — same evidence for every role',                el: 'Τα ίδια για όλους — τα ίδια στοιχεία για κάθε ρόλο' },
        'hub.ce.weekFullHelp':          { en: 'full writing help',                                    el: 'πλήρης βοήθεια στο γράψιμο' },
        'hub.ce.weekLightHelp':         { en: 'light writing help',                                   el: 'λίγη βοήθεια στο γράψιμο' },
        'hub.mc.grading.word':          { en: 'word',                                                 el: 'λέξη' },
        // The class workspace of 2 Dec 2026: the folding "Needs attention"
        // panel, the Session tab's clock and print link, the Teams menu, and
        // Help's first lesson.
        'hub.mc.attn.hide':             { en: 'Hide the panel',                                       el: 'Απόκρυψη του πλαισίου' },
        'hub.mc.attn.show':             { en: 'Needs attention',                                      el: 'Χρειάζονται προσοχή' },
        'hub.mc.session.running':       { en: 'Running {n} min',                                      el: 'Σε εξέλιξη {n} λεπτά' },
        'hub.mc.session.locksAt':       { en: 'locks automatically at {time}',                        el: 'κλειδώνει αυτόματα στις {time}' },
        'hub.mc.session.printLink':     { en: 'Print materials for the lesson',                       el: 'Εκτύπωση υλικού για το μάθημα' },
        'hub.mc.session.printHint':     { en: 'Opens Print Materials on the class’s scenario and Information: the QR code to the app, or the printed station kit.',
                                          el: 'Ανοίγει το Υλικό εκτύπωσης με το σενάριο της τάξης και τη ρύθμισή της «Τι βλέπει κάθε μαθητής»: τον κωδικό QR για την εφαρμογή ή το έντυπο σετ σταθμών.' },
        'hub.pm.presetFor':             { en: 'Set for {class}: choose the print language, then Generate Printable Cards.',
                                          el: 'Ρυθμισμένο για την τάξη {class}: διαλέξτε τη γλώσσα εκτύπωσης και πατήστε «Δημιουργία καρτών για εκτύπωση».' },
        'team.btn.more':                { en: 'More',                                                 el: 'Περισσότερα' },
        'team.btn.moreAria':            { en: 'More team actions',                                    el: 'Περισσότερες ενέργειες για τις ομάδες' },
        'team.btn.deleteAllTeams':      { en: 'Delete all teams',                                     el: 'Διαγραφή όλων των ομάδων' },
        'hub.help.first.title':         { en: 'Your first lesson in 5 steps',                         el: 'Το πρώτο σας μάθημα σε 5 βήματα' },
        'hub.help.first.s1.h':          { en: 'Create a class',                                       el: 'Δημιουργήστε μια τάξη' },
        'hub.help.first.s1.p':          { en: 'My Classes › “+ New class”: its name, its subject and the week it starts in.',
                                          el: 'Οι τάξεις μου › «+ Νέα τάξη»: το όνομά της, η ειδικότητα και η εβδομάδα από την οποία ξεκινά.' },
        'hub.help.first.s1.go':         { en: 'New class',                                            el: 'Νέα τάξη' },
        'hub.help.first.s2.h':          { en: 'Form teams',                                           el: 'Σχηματίστε ομάδες' },
        'hub.help.first.s2.p':          { en: 'The class’s Teams tab: tick the students who are waiting, choose a team size, press “Form teams”. Students join from their own phones, with no code.',
                                          el: 'Η καρτέλα Ομάδες της τάξης: σημειώστε τους μαθητές που περιμένουν, διαλέξτε μέγεθος ομάδας, πατήστε «Σχηματισμός ομάδων». Οι μαθητές μπαίνουν από τα κινητά τους, χωρίς κωδικό.' },
        'hub.help.first.s2.go':         { en: 'Teams tab',                                            el: 'Καρτέλα Ομάδες' },
        'hub.help.first.s3.h':          { en: 'Choose the week',                                      el: 'Διαλέξτε την εβδομάδα' },
        'hub.help.first.s3.p':          { en: 'The class’s Settings tab › “Curriculum week”. The week decides the scenario students play.',
                                          el: 'Η καρτέλα Ρυθμίσεις της τάξης › «Εβδομάδα προγράμματος». Η εβδομάδα ορίζει το σενάριο που παίζουν οι μαθητές.' },
        'hub.help.first.s3.go':         { en: 'Settings tab',                                         el: 'Καρτέλα Ρυθμίσεις' },
        'hub.help.first.s4.h':          { en: 'Print',                                                el: 'Εκτυπώστε' },
        'hub.help.first.s4.p':          { en: 'The class’s Session tab › “Print materials for the lesson”: the QR code that opens the app, or the printed station kit for a class that works on paper.',
                                          el: 'Η καρτέλα Μάθημα της τάξης › «Εκτύπωση υλικού για το μάθημα»: ο κωδικός QR που ανοίγει την εφαρμογή ή το έντυπο σετ σταθμών για μια τάξη που δουλεύει σε χαρτί.' },
        'hub.help.first.s4.go':         { en: 'Print Materials',                                      el: 'Υλικό εκτύπωσης' },
        'hub.help.first.s5.h':          { en: 'Start, watch, grade',                                  el: 'Ξεκινήστε, παρακολουθήστε, βαθμολογήστε' },
        'hub.help.first.s5.p':          { en: 'The Session tab: “Start Session”, then “Open live lesson” to follow every team. Afterwards, the Grading tab has each team’s report.',
                                          el: 'Η καρτέλα Μάθημα: «Έναρξη μαθήματος», μετά «Παρακολούθηση μαθήματος» για να βλέπετε κάθε ομάδα. Στο τέλος, η καρτέλα Βαθμολόγηση έχει την αναφορά κάθε ομάδας.' },
        'hub.help.first.s5.go':         { en: 'Session tab',                                          el: 'Καρτέλα Μάθημα' },
        // ---- The teacher hub in Greek (2 Dec 2026) ----
        // Strings that were still hard-coded in English when Greek was turned on
        // for teachers, keyed here with their Greek.
        'hub.update.title': { en: 'Update Available',
            el: 'Υπάρχει νέα έκδοση' },
        'hub.update.text': { en: 'A new version has been deployed.',
            el: 'Μια νέα έκδοση της εφαρμογής είναι διαθέσιμη.' },
        'hub.update.refresh': { en: 'Refresh',
            el: 'Ανανέωση' },
        'hub.update.dismiss': { en: 'Dismiss',
            el: 'Κλείσιμο' },
        'hub.update.dismissAria': { en: 'Dismiss update banner',
            el: 'Κλείσιμο της ειδοποίησης για τη νέα έκδοση' },
        'hub.brand.aria': { en: 'MARS-VET Hub',
            el: 'MARS-VET · Χώρος εκπαιδευτικού' },
        'hub.brand.badge': { en: 'Hub',
            el: 'Εκπαιδευτικός' },
        'hub.build.title': { en: 'Running build — click to reload',
            el: 'Η έκδοση που τρέχει — πατήστε για επαναφόρτωση' },
        'hub.build.label': { en: 'Build {build}',
            el: 'Έκδοση {build}' },
        'hub.build.stale': { en: '⟳ Update — {build} available',
            el: '⟳ Νέα έκδοση — {build}' },
        'hub.mc.tabs.aria': { en: 'Class sections',
            el: 'Ενότητες της τάξης' },
        'hub.subj.ph.auto': { en: 'AUTO',
            el: 'αυτόματα' },
        'hub.subj.trackColorAria': { en: 'Track color',
            el: 'Χρώμα ειδικότητας' },
        'hub.teacher.fallbackName': { en: 'Teacher',
            el: 'Εκπαιδευτικός' },
        'hub.ce.opt.chooseScenario': { en: '-- Choose a scenario --',
            el: '-- Επιλέξτε σενάριο --' },
        'hub.ce.locationN': { en: 'Location {n}',
            el: 'Σταθμός {n}' },
        'hub.mc.cls.weekShort': { en: 'W{n}',
            el: 'Εβδ. {n}' },
        'hub.pm.err.baseUrl': { en: 'Please enter the base URL',
            el: 'Γράψτε τη διεύθυνση που θα ανοίγει ο κωδικός QR.' },
        'hub.pm.err.qrLoading': { en: 'QR Code library is still loading. Please wait a moment and try again.',
            el: 'Το εργαλείο για τους κωδικούς QR φορτώνει ακόμη. Περιμένετε λίγο και δοκιμάστε ξανά.' },
        'hub.pm.err.qrFailed': { en: 'Error generating QR code',
            el: 'Ο κωδικός QR δεν δημιουργήθηκε' },
        'hub.pm.err.qrFirst': { en: 'Please generate QR codes first before printing.',
            el: 'Δημιουργήστε πρώτα τον κωδικό QR και μετά εκτυπώστε.' },
        'hub.pm.err.selectScenario': { en: 'Please select a scenario',
            el: 'Επιλέξτε ένα σενάριο.' },
        'hub.pm.qr.scanDemo': { en: 'Scan to open the MARS-VET demo',
            el: 'Σαρώστε για να ανοίξει η δοκιμή του MARS-VET' },
        'hub.pm.qr.scanApp': { en: 'Scan to open MARS-VET',
            el: 'Σαρώστε για να ανοίξει το MARS-VET' },
        'hub.pm.qr.hintDemo': { en: 'On the phone, choose “Enter as a student”. Everything runs on sample data.',
            el: 'Στο κινητό, πατήστε «Μπες ως μαθητής». Όλα τρέχουν με δοκιμαστικά δεδομένα.' },
        'hub.pm.qr.hintApp': { en: 'Sign in to continue your progress, or start as a guest.',
            el: 'Συνδεθείτε για να συνεχίσετε από εκεί που μείνατε ή ξεκινήστε ως επισκέπτης.' },
        'hub.pm.qr.printTitle': { en: 'MARS-VET QR Codes',
            el: 'MARS-VET · Κωδικός QR' },
        'hub.pm.qr.printDemo': { en: 'The QR opens the MARS-VET demo on sample data: on the phone, choose “Enter as a student”.',
            el: 'Ο κωδικός QR ανοίγει τη δοκιμή του MARS-VET με δοκιμαστικά δεδομένα: στο κινητό, πατήστε «Μπες ως μαθητής».' },
        'hub.pm.qr.printApp': { en: 'Post one copy where the class can see it. The QR opens the MARS-VET student app — scenarios and stations are chosen inside the app.',
            el: 'Κολλήστε ένα αντίγραφο σε σημείο που το βλέπει όλη η τάξη. Ο κωδικός QR ανοίγει την εφαρμογή μαθητών του MARS-VET· τα σενάρια και οι σταθμοί επιλέγονται μέσα στην εφαρμογή.' },
        'hub.sb.confirmDeleteTitle': { en: 'Delete scene?',
            el: 'Διαγραφή της σκηνής;' },
        'hub.sb.delete': { en: 'Delete',
            el: 'Διαγραφή' },
        'hub.common.unknownError': { en: 'unknown error',
            el: 'άγνωστο σφάλμα' },
        'hub.roster.err.assign': { en: 'Could not assign that student.',
            el: 'Ο μαθητής δεν μπήκε στην ομάδα.' },
        'hub.sandbox.resetOnly': { en: 'Reset is only available for the Default Class testing sandbox.',
            el: 'Η επαναφορά γίνεται μόνο στη δοκιμαστική τάξη «Default Class».' },
        'hub.sandbox.resetMsg': { en: 'Clears all sandbox student data (responses, teams, roles, local analytics). Class settings are kept.',
            el: 'Σβήνει όλα τα δεδομένα μαθητών της δοκιμαστικής τάξης (απαντήσεις, ομάδες, ρόλους, τοπικά αναλυτικά στοιχεία). Οι ρυθμίσεις της τάξης μένουν.' },
        'hub.sandbox.resetTitle': { en: 'Reset the testing sandbox?',
            el: 'Επαναφορά της δοκιμαστικής τάξης;' },
        'hub.sandbox.resetOk': { en: 'Reset',
            el: 'Επαναφορά' },
        'hub.sandbox.resetDoneOne': { en: 'Sandbox reset — cleared 1 key.',
            el: 'Η δοκιμαστική τάξη επανήλθε — σβήστηκε 1 εγγραφή.' },
        'hub.sandbox.resetDone': { en: 'Sandbox reset — cleared {n} keys.',
            el: 'Η δοκιμαστική τάξη επανήλθε — σβήστηκαν {n} εγγραφές.' },
        'hub.mc.newClass.created': { en: 'Created "{name}"',
            el: 'Δημιουργήθηκε η τάξη «{name}»' },
        'hub.mc.live.pickClass': { en: 'Pick a class first.',
            el: 'Επιλέξτε πρώτα μια τάξη.' },
        'hub.mc.live.noRecord': { en: 'Class record not found.',
            el: 'Η τάξη δεν βρέθηκε.' },
        'hub.mc.live.noScenario': { en: 'No scenario is registered for the selected track/week. Opening the manual scenario picker…',
            el: 'Δεν υπάρχει σενάριο για αυτή την ειδικότητα και εβδομάδα. Ανοίγει η επιλογή σεναρίου…' },
        'hub.admin.study.title': { en: 'Teacher evaluation',
            el: 'Αξιολόγηση από εκπαιδευτικούς' },
        'hub.admin.study.teacherN': { en: 'Teacher {n}',
            el: 'Εκπαιδευτικός {n}' },
        'hub.admin.noCloud': { en: 'Cloud storage is not configured.',
            el: 'Η αποθήκευση στο διαδίκτυο δεν έχει ρυθμιστεί.' },
        'hub.admin.teacherHandle': { en: 'Teacher · {code}',
            el: 'Εκπαιδευτικός · {code}' },
        'hub.admin.noTeachers': { en: 'No activated teachers',
            el: 'Κανένας ενεργός εκπαιδευτικός' },
        'hub.admin.badge': { en: 'Admin',
            el: 'Διαχειριστής' },
        'hub.admin.activatedOn': { en: 'Activated: {date}',
            el: 'Ενεργός από: {date}' },
        'hub.admin.unknown': { en: 'Unknown',
            el: 'Άγνωστο' },
        'hub.admin.makeAdmin': { en: 'Make Admin',
            el: 'Ορισμός ως διαχειριστή' },
        'hub.admin.yourAccount': { en: 'Your account',
            el: 'Ο λογαριασμός σας' },
        'hub.admin.revoke': { en: 'Revoke',
            el: 'Ανάκληση' },
        'hub.admin.onlyRevoke': { en: 'Only admins can revoke teacher access.',
            el: 'Μόνο οι διαχειριστές ανακαλούν την πρόσβαση εκπαιδευτικών.' },
        'hub.admin.selfRevoke': { en: 'You can\'t revoke your own admin access — ask another admin to do it, so the console is never left without an admin.',
            el: 'Δεν μπορείτε να ανακαλέσετε τη δική σας πρόσβαση διαχειριστή. Ζητήστε το από άλλον διαχειριστή, ώστε να υπάρχει πάντα διαχειριστής.' },
        'hub.admin.selfRevokeTitle': { en: 'Can\'t revoke yourself',
            el: 'Δεν γίνεται για τον δικό σας λογαριασμό' },
        'hub.admin.revokeConfirm': { en: 'Revoke the teacher\'s access? They will need to re-enter the PIN to regain access.',
            el: 'Ανάκληση της πρόσβασης του εκπαιδευτικού; Για να ξαναμπεί θα πρέπει να γράψει ξανά το PIN.' },
        'hub.admin.revokeTitle': { en: 'Revoke access?',
            el: 'Ανάκληση πρόσβασης;' },
        'hub.admin.revoked': { en: 'Teacher access revoked.',
            el: 'Η πρόσβαση του εκπαιδευτικού ανακλήθηκε.' },
        'hub.admin.onlyPromote': { en: 'Only admins can promote other teachers to admin.',
            el: 'Μόνο οι διαχειριστές ορίζουν άλλους εκπαιδευτικούς ως διαχειριστές.' },
        'hub.admin.makeAdminConfirm': { en: 'Make the teacher an admin? Admins can manage other teachers.',
            el: 'Να γίνει ο εκπαιδευτικός διαχειριστής; Οι διαχειριστές διαχειρίζονται τους άλλους εκπαιδευτικούς.' },
        'hub.admin.makeAdminTitle': { en: 'Make admin?',
            el: 'Ορισμός ως διαχειριστή;' },
        'hub.admin.makeAdminOk': { en: 'Make admin',
            el: 'Ορισμός ως διαχειριστή' },
        'hub.admin.nowAdmin': { en: 'Teacher is now an admin.',
            el: 'Ο εκπαιδευτικός είναι πλέον διαχειριστής.' },
        'hub.admin.onlyApprove': { en: 'Only admins can approve teachers.',
            el: 'Μόνο οι διαχειριστές εγκρίνουν εκπαιδευτικούς.' },
        'hub.admin.onlyManage': { en: 'Only admins can manage teachers.',
            el: 'Μόνο οι διαχειριστές διαχειρίζονται εκπαιδευτικούς.' },
        'hub.ee.err.pickFirstMedia': { en: 'Please select a scenario first before adding media.',
            el: 'Επιλέξτε πρώτα ένα σενάριο και μετά προσθέστε εικόνες ή βίντεο.' },
        'hub.ee.videoAdded': { en: 'Video added! Enter a YouTube embed URL or direct video URL in the image list.',
            el: 'Το βίντεο προστέθηκε. Γράψτε στη λίστα τη διεύθυνση ενσωμάτωσης του YouTube ή τη διεύθυνση του βίντεο.' },
        'hub.ee.err.pickFirstVocab': { en: 'Please select a scenario first before adding vocabulary.',
            el: 'Επιλέξτε πρώτα ένα σενάριο και μετά προσθέστε λεξιλόγιο.' },
        'hub.ee.err.pickFirst': { en: 'Please select a scenario first.',
            el: 'Επιλέξτε πρώτα ένα σενάριο.' },
        'hub.ee.err.noCloud': { en: 'Cloud storage is not configured, so changes cannot be saved.',
            el: 'Η αποθήκευση στο διαδίκτυο δεν έχει ρυθμιστεί, οπότε οι αλλαγές δεν αποθηκεύονται.' },
        'hub.ee.resetMsg': { en: 'Your custom changes will be deleted.',
            el: 'Οι αλλαγές σας θα διαγραφούν.' },
        'hub.ee.resetTitle': { en: 'Reset scenario to original?',
            el: 'Επαναφορά του σεναρίου στην αρχική του μορφή;' },
        'hub.ee.resetOk': { en: 'Reset',
            el: 'Επαναφορά' },
        'hub.export.noModule': { en: 'DataExport module not loaded. Please include analytics/data-export.js.',
            el: 'Το εργαλείο εξαγωγής (analytics/data-export.js) δεν φόρτωσε. Ανανεώστε τη σελίδα.' },
        'hub.export.tablesDone': { en: 'Exporting research tables for {n} sessions, plus {q} questionnaire response(s) — 7 CSV files and the register of known dataset discontinuities.',
            el: 'Εξάγονται οι ερευνητικοί πίνακες για {n} συνεδρίες και {q} απαντήσεις ερωτηματολογίων: 7 αρχεία CSV και το μητρώο των γνωστών ασυνεχειών των δεδομένων.' },
        'hub.export.failed': { en: 'Error exporting data: {msg}',
            el: 'Σφάλμα στην εξαγωγή των δεδομένων: {msg}' },
        'hub.export.bundleDone': { en: 'Exported research bundle for {n} sessions, plus {q} questionnaire response(s).',
            el: 'Εξήχθη το ερευνητικό πακέτο για {n} συνεδρίες και {q} απαντήσεις ερωτηματολογίων.' },
        'hub.ce.tpl.creatingWith': { en: 'Creating with: {name} Template',
            el: 'Δημιουργία με το πρότυπο «{name}»' },
        'hub.ce.tpl.change': { en: 'Change Template',
            el: 'Αλλαγή προτύπου' },
        'hub.ce.tpl.flow.linear': { en: 'linear flow',
            el: 'γραμμική ροή' },
        'hub.ce.tpl.flow.reverse': { en: 'reverse flow',
            el: 'αντίστροφη ροή' },
        'hub.ce.tpl.flow.simultaneous': { en: 'simultaneous flow',
            el: 'παράλληλη ροή' },
        'hub.ce.tpl.flow.handover': { en: 'handover flow',
            el: 'ροή με παράδοση' },
        'hub.ce.tpl.flow.branching': { en: 'branching flow',
            el: 'ροή με διακλαδώσεις' },
        'hub.ce.tpl.flow.convergent': { en: 'convergent flow',
            el: 'ροή που συγκλίνει' },
        'hub.ce.tpl.flowName.linear': { en: 'linear',
            el: 'γραμμική' },
        'hub.ce.tpl.flowName.reverse': { en: 'reverse',
            el: 'αντίστροφη' },
        'hub.ce.tpl.flowName.simultaneous': { en: 'simultaneous',
            el: 'παράλληλη' },
        'hub.ce.tpl.flowName.handover': { en: 'handover',
            el: 'με παράδοση' },
        'hub.ce.tpl.flowName.branching': { en: 'branching',
            el: 'με διακλαδώσεις' },
        'hub.ce.tpl.flowName.convergent': { en: 'convergent',
            el: 'που συγκλίνει' },
        'hub.ce.tpl.level.high': { en: 'high',
            el: 'πλήρης' },
        'hub.ce.tpl.level.low': { en: 'low',
            el: 'λίγη' },
        'hub.tpl.guided-protocol.name': { en: 'The Guided Protocol',
            el: 'Το καθοδηγούμενο πρωτόκολλο' },
        'hub.tpl.guided-protocol.description': { en: 'Linear procedural narrative - students follow sequential steps from problem to solution.',
            el: 'Γραμμική ιστορία διαδικασίας: οι μαθητές ακολουθούν βήμα βήμα τη διαδρομή από το πρόβλημα στη λύση.' },
        'hub.tpl.reconstruction.name': { en: 'The Reconstruction',
            el: 'Η ανασύνθεση' },
        'hub.tpl.reconstruction.description': { en: 'Forensic narrative - students work backward from outcome to discover what happened.',
            el: 'Ιστορία έρευνας: οι μαθητές ξεκινούν από το αποτέλεσμα και πηγαίνουν προς τα πίσω για να βρουν τι συνέβη.' },
        'hub.tpl.parallel-worlds.name': { en: 'The Parallel Worlds',
            el: 'Οι παράλληλοι κόσμοι' },
        'hub.tpl.parallel-worlds.description': { en: 'Multi-perspective narrative - same event seen through different character eyes.',
            el: 'Ιστορία με πολλές ματιές: το ίδιο γεγονός όπως το βλέπουν διαφορετικοί χαρακτήρες.' },
        'hub.tpl.inheritance.name': { en: 'The Inheritance',
            el: 'Η παράδοση βάρδιας' },
        'hub.tpl.inheritance.description': { en: 'Asynchronous collaboration - Team A hands over to Team B via documentation.',
            el: 'Συνεργασία σε διαφορετικό χρόνο: η ομάδα Α παραδίδει τη δουλειά στην ομάδα Β με γραπτές σημειώσεις.' },
        'hub.tpl.ripple.name': { en: 'The Ripple',
            el: 'Το κύμα των συνεπειών' },
        'hub.tpl.ripple.description': { en: 'Branching narrative - decisions change subsequent content and outcomes.',
            el: 'Ιστορία με διακλαδώσεις: οι αποφάσεις αλλάζουν ό,τι ακολουθεί και το τέλος.' },
        'hub.tpl.confluence.name': { en: 'The Confluence',
            el: 'Η συνάντηση' },
        'hub.tpl.confluence.description': { en: 'Multi-team convergence - different teams must coordinate on shared situation.',
            el: 'Συνάντηση ομάδων: διαφορετικές ομάδες συντονίζονται για μια κοινή κατάσταση.' },
        'hub.ce.pv.unnamed': { en: '(unnamed)',
            el: '(χωρίς όνομα)' },
        'hub.ce.pv.none': { en: 'None added.',
            el: 'Δεν προστέθηκε τίποτα.' },
        'hub.ce.pv.sceneN': { en: 'Scene {n}',
            el: 'Σκηνή {n}' },
        'hub.ce.pv.decisions': { en: 'Decision Points',
            el: 'Σημεία απόφασης' },
        'hub.ce.pv.writing': { en: 'Writing Task',
            el: 'Εργασία γραφής' },
        'hub.ce.pv.vocab': { en: 'Vocabulary',
            el: 'Λεξιλόγιο' },
        'hub.ce.pv.characters': { en: 'Characters',
            el: 'Χαρακτήρες' },
        'hub.ce.pv.scenes': { en: 'Scenes',
            el: 'Σκηνές' },
        'hub.ce.pv.aria': { en: 'Story preview',
            el: 'Προεπισκόπηση της ιστορίας' },
        'hub.ce.pv.untitled': { en: 'Untitled Story',
            el: 'Ιστορία χωρίς τίτλο' },
        'hub.ce.pv.close': { en: 'Close preview',
            el: 'Κλείσιμο της προεπισκόπησης' },
        'hub.ce.scrollMore': { en: 'Scroll to see more content',
            el: 'Κυλήστε για να δείτε περισσότερα' },
        'team.btn.deleteTeamTitle': { en: 'Delete team',
            el: 'Διαγραφή ομάδας' },
        'team.captainSuffix': { en: ' (Captain)',
            el: ' (αρχηγός)' },
        'hub.ra.programme.teacher-evaluation': { en: 'Teacher evaluation',
            el: 'Αξιολόγηση από εκπαιδευτικούς' },
        'hub.ra.programme.formative-evaluation': { en: 'Formative evaluation (experts and learners)',
            el: 'Διαμορφωτική αξιολόγηση (ειδικοί και μαθητές)' },
        'hub.ra.programme.classroom-evaluation-1': { en: 'Classroom evaluation 1',
            el: 'Αξιολόγηση στην τάξη 1' },
        'hub.ra.programme.classroom-evaluation-2': { en: 'Classroom evaluation 2',
            el: 'Αξιολόγηση στην τάξη 2' },
        'hub.sb.week0Short': { en: 'W0',
            el: 'Εκπαίδευση' },
        'hub.subj.onboarding': { en: 'Onboarding',
            el: 'Πρώτη γνωριμία' },
    };

    // The hub's language is the teacher layer's (js/i18n-core.js, loaded just
    // before this file): the stored choice under `marsvet_language`, else the
    // browser's first language. The owner turned Greek on for teachers on
    // 2 Dec 2026; until then this returned 'en' to keep a half-translated hub
    // from showing. Every teacher surface now resolves through the same layer,
    // and the suite fails on English left on a Greek teacher page
    // (tests/e2e/teacher-greek-coverage.spec.mjs). Without the layer (a test
    // that runs this file on its own) the same rule is applied here.
    function getLanguage() {
        if (window.MarsI18n && typeof window.MarsI18n.lang === 'function') return window.MarsI18n.lang();
        let stored = null;
        try { stored = localStorage.getItem(STORAGE_KEY); } catch (e) { stored = null; }
        if (stored === 'el' || stored === 'en') return stored;
        try {
            const nav = (typeof navigator !== 'undefined') ? navigator : null;
            const first = nav ? String((nav.languages && nav.languages[0]) || nav.language || '') : '';
            if (/^el\b/i.test(first)) return 'el';
        } catch (e) { /* the default */ }
        return DEFAULT_LANG;
    }

    function setLanguage(lang) {
        if (lang !== 'en' && lang !== 'el') return;
        if (window.MarsI18n && typeof window.MarsI18n.set === 'function') { window.MarsI18n.set(lang); return; }
        try { localStorage.setItem(STORAGE_KEY, lang); } catch (e) { /* this page only */ }
        apply(lang);
        document.documentElement.lang = lang;
        document.dispatchEvent(new CustomEvent('marsvet-language-changed', { detail: { lang } }));
    }

    function toggle() {
        setLanguage(getLanguage() === 'en' ? 'el' : 'en');
    }

    // The «ΕΛ | EN» switch in the hub's header: the option in use changes nothing.
    function choose(lang) {
        if (lang !== 'en' && lang !== 'el') return;
        if (lang === getLanguage()) return;
        setLanguage(lang);
    }

    function apply(lang) {
        if (window.MarsI18n && typeof window.MarsI18n.apply === 'function') {
            return window.MarsI18n.apply(document, lang);
        }
        const target = lang || getLanguage();
        document.documentElement.lang = target;
        const pick = (entry) => ((entry[target] != null && entry[target] !== '') ? entry[target] : entry.en);

        document.querySelectorAll('[data-i18n]').forEach((el) => {
            const entry = i18n[el.getAttribute('data-i18n')];
            if (entry) el.textContent = pick(entry);
        });
        // Same as data-i18n but assigned via innerHTML so the translation can
        // carry simple markup (e.g. a <strong> lead-in).
        document.querySelectorAll('[data-i18n-html]').forEach((el) => {
            const entry = i18n[el.getAttribute('data-i18n-html')];
            if (entry) el.innerHTML = pick(entry);
        });
        document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
            const entry = i18n[el.getAttribute('data-i18n-aria-label')];
            if (entry) el.setAttribute('aria-label', pick(entry));
        });
        document.querySelectorAll('[data-i18n-title]').forEach((el) => {
            const entry = i18n[el.getAttribute('data-i18n-title')];
            if (entry) el.title = pick(entry);
        });
        document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
            const entry = i18n[el.getAttribute('data-i18n-placeholder')];
            if (entry) el.placeholder = pick(entry);
        });
        const titleEl = document.querySelector('title[data-i18n]');
        if (titleEl) {
            const entry = i18n[titleEl.getAttribute('data-i18n')];
            if (entry) document.title = pick(entry);
        }
        return target;
    }

    // The hub's table joins the teacher layer, which walks the page with it.
    if (window.MarsI18n && typeof window.MarsI18n.addTable === 'function') {
        window.MarsI18n.addTable(i18n, 'hub');
    }

    // Another surface (another tab, the switch) changed the shared choice.
    document.addEventListener('marsvet-language-changed', () => {
        apply(getLanguage());
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => apply());
    } else {
        apply();
    }

    window.HubI18n = { getLanguage, setLanguage, toggle, choose, apply, map: i18n };
    // The helper the student surfaces expose too, so JS-generated hub UI
    // resolves keys the same way: window.i18nT(key, fallback).
    if (typeof window.i18nT !== 'function') {
        window.i18nT = function (key, fallback) {
            const entry = i18n[key];
            if (entry) {
                const lang = getLanguage();
                return (entry[lang] != null && entry[lang] !== '') ? entry[lang] : entry.en;
            }
            if (window.MarsI18n && typeof window.MarsI18n.has === 'function' && window.MarsI18n.has(key)) {
                return window.MarsI18n.t(key, fallback);
            }
            return fallback != null ? fallback : key;
        };
    }
})();
