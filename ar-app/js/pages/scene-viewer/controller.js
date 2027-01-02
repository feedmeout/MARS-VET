// Part of scene-viewer.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
    (function() {
        'use strict';

        // PAPER-ARM HARD GATE (defense-in-depth). The scene viewer renders AR scene
        // content and is reachable outside app.js's showScreen() gate (camera
        // view, direct URL, QR). A paper-condition student must never see it —
        // send them to their profile. Reads the persisted condition blob
        // directly so it doesn't depend on ConditionSystem being loaded here.
        try {
            var _cond = (JSON.parse(localStorage.getItem('marsvet-condition') || 'null') || {}).condition;
            if (_cond === 'PAPER_ASYMMETRIC' || _cond === 'PAPER_SYMMETRIC') {
                window.location.replace('student-progress.html?tab=research&paper=1');
                return;
            }
        } catch (e) { /* no condition stored — proceed as AR */ }

        // Authoritative cross-check (async, best-effort). The sync guard
        // above fails OPEN: an empty or stale-AR condition blob sails
        // through (cleared storage, or a device cached before the teacher
        // repinned the class to a paper arm), and the scene viewer is reachable by
        // direct URL / QR without app.js's gate ever running. Re-check the
        // team doc — the same teacher-only-writable source app.js trusts —
        // and eject mid-render if it says PAPER. Needs the student's
        // persisted sign-in (rules scope team reads to rostered students);
        // a fresh device with no cached team has no rostered identity and
        // nothing to enforce, so the quiet fallthrough is correct there.
        (function paperArmAuthoritativeCheck() {
            var teamId = null;
            try { teamId = (JSON.parse(localStorage.getItem('marsvet-team') || 'null') || {}).teamId || null; } catch (e) {}
            if (!teamId) return;
            try {
                if (typeof firebase === 'undefined' || !window.IS_FIREBASE_CONFIGURED) return;
                MV.fb.ensure({ appCheck: true, onMissingConfig: 'throw' });
                var eject = function (cond) {
                    try {
                        localStorage.setItem('marsvet-condition', JSON.stringify({
                            condition: cond, setBy: 'scene_viewer_authoritative', setAt: new Date().toISOString()
                        }));
                    } catch (e) {}
                    window.location.replace('student-progress.html?tab=research&paper=1');
                };
                var check = function (user) {
                    var ref = firebase.firestore().collection('teams').doc(teamId);
                    var armSeen;   // null: a team with no arm yet
                    var inspect = function (doc) {
                        if (!doc || !doc.exists) return;
                        var cond = (doc.data() || {}).condition || null;
                        if (cond === 'PAPER_ASYMMETRIC' || cond === 'PAPER_SYMMETRIC') { eject(cond); return; }
                        // Another AR arm from the teacher: back to the station page, which
                        // takes the arm. Only a change seen on this page counts, so an arm
                        // that differs from the stored one can never keep the scene shut.
                        // The first arm of a team that had none is a change too.
                        if (armSeen !== undefined && cond && cond !== armSeen) {
                            leaveViewer('index.html?' + new URLSearchParams({
                                resume: 'ar', scenario: scenarioId, location: currentLocation, lang: currentLang, role: currentRole
                            }));
                        }
                        if (cond || armSeen === undefined) armSeen = cond;
                    };
                    // A change to the roster can revoke access while Confirm is open.
                    var live = MV.json.parseStored('marsvet-live-cache', null);
                    if (user && user.emailVerified && live && live.endMs > Date.now()) {
                        ref.onSnapshot(inspect, function (err) {
                            if (err && err.code === 'permission-denied') {
                                window.MARSVET_SESSION_OVER = true;
                                window.location.replace('index.html');
                            }
                        });
                    } else {
                        ref.get().then(inspect).catch(function () { /* the sync guard already ran */ });
                    }
                };
                if (firebase.auth) {
                    // Wait for the persisted session to restore first — an
                    // unauthenticated team read is always denied by rules.
                    var off = firebase.auth().onAuthStateChanged(function (user) {
                        try { off(); } catch (e) {}
                        check(user);
                    });
                } else {
                    check();
                }
            } catch (e) { /* best effort — never block the viewer */ }
        })();

        // Another account signed in on the browser takes the page with it.
        if (typeof window.MARSVET_leaveOnAccountChange === 'function') window.MARSVET_leaveOnAccountChange();

        // ── URL params ──
        var params = new URLSearchParams(window.location.search);
        var scenarioId = params.get('scenario') || 'hvac-refrigeration-01';
        // `parseInt('-1', 10) || 0` is -1, not 0: the `|| 0` only catches
        // NaN, and a negative number is perfectly truthy. That value went
        // straight to loadLocation, where `index % locations.length` PRESERVES
        // THE SIGN in JavaScript (-1 % 3 === -1), so locations[-1] was
        // undefined and the next line threw on loc.name. A shared or mistyped
        // ?location=-1 link crashed the viewer on load.
        //
        // Only the lower bound and NaN can be settled here — locations are not
        // loaded yet, so the upper bound is clamped in loadLocation against the
        // real length.
        var _rawStart = parseInt(params.get('location'), 10);
        var startLocation = (isFinite(_rawStart) && _rawStart > 0) ? _rawStart : 0;
        // Honour the language the student already chose elsewhere in the app
        // when the URL omits it (the in-app links pass ?lang=, but a refresh /
        // bookmark / re-share would otherwise silently revert a Greek student
        // to English). Standard key: marsvet_language (underscore).
        var currentLang = params.get('lang') || localStorage.getItem('marsvet_language') || 'en';
        var currentRole = params.get('role') || 'navigator';
        var currentCondition = params.get('condition') || 'AR_ASYM';

        // URL params are a deep-link convenience, NOT an authority. An
        // assigned student's arm and the current week's role live in the state the
        // app flow persisted; trusting the address bar let an ASYMMETRIC
        // student flip ?condition= to see every role's exclusive clues at
        // once (defeating the study's core manipulation), let ?role= cycle
        // through other roles' evidence, and mis-tagged every logged event
        // with the URL's values — and a stale bookmark/QR did the same by
        // accident. Reconcile against the stored state; the URL value only
        // survives when no stored state exists (guest/demo deep links).
        try {
            var _storedArm = (JSON.parse(localStorage.getItem('marsvet-condition') || 'null') || {}).condition;
            if (_storedArm && _storedArm.indexOf('AR_') === 0) currentCondition = _storedArm;
        } catch (e) { /* no stored arm — keep the URL value */ }
        try {
            var _storedRole = (JSON.parse(localStorage.getItem('marsvet-team') || 'null') || {}).role;
            if (_storedRole) currentRole = _storedRole;
        } catch (e) { /* no stored role — keep the URL value */ }

        // Which hotspots and overlay rings the student sees. The research
        // arm decides whenever there is one: the stored arm, or the arm the
        // app put in the URL (it passes ?condition= only when one is
        // assigned). Only a student with NO arm follows the class's
        // "Information" setting, which app.js caches as
        // marsvet-class-info-mode when the class record arrives. Shared
        // means the full set, which visibleSubset gives any condition string
        // without _ASYM. currentCondition itself is untouched: it stays the
        // arm (or the AR_ASYM default) because it tags the telemetry, and
        // the hotspot events record what was actually shown in a separate
        // `visibility` field.
        var visibilityCondition = currentCondition;
        try {
            var _armAssigned = !!params.get('condition') || !!_storedArm;
            if (!_armAssigned && localStorage.getItem('marsvet-class-info-mode') === 'shared') {
                visibilityCondition = 'CLASS_SHARED';
            }
        } catch (e) { /* storage unavailable — keep the arm's filter */ }

        // ── Bring the vocabulary dictionary up on the AR surface ──
        //
        // The scene viewer loads vocab.js and vocab-popup.js, but nothing
        // calls MarsVocab.init() here. Only
        // app.js does (_loadVocabSpec), and app.js is not loaded here — the
        // app.js does (_loadVocabSpec), and app.js is not loaded here — the
        // scene viewer is a separate page.
        //
        // Uninitialised, MarsVocab is not merely empty, it is INERT:
        //   - state.dict stays {}, so showForTerm() returns false for every
        //     term and VocabPopup silently falls back to its plain shim
        //   - init() is what registers the document click delegate for
        //     `.vocab-word` spans, so inline vocabulary was completely
        //     untappable here
        //   - loadPersisted() never ran, so the student's known/seen marks —
        //     which the study tracks — did not apply on the AR surface
        //
        // i.e. vocabulary support was dead on the one screen that carries the
        // most technical terminology, for the Greek EFL students it exists
        // for. Mirrors app.js's loader, including the force-cache hint;
        // js/vocab-spec.json is in the service worker's install list, so the loader
        // works offline.
        (function initVocabForScene() {
            if (!window.MarsVocab || typeof window.MarsVocab.init !== 'function') return;
            fetch('js/vocab-spec.json', { cache: 'force-cache' })
                .then(function (r) { return r.ok ? r.json() : null; })
                .then(function (spec) {
                    if (!spec) return;
                    window.__vocabSpec = spec;
                    window.MarsVocab.init({ dict: spec.dict || {}, lang: currentLang });
                })
                .catch(function (err) {
                    // Never block the scene on a dictionary: the AR content
                    // itself is the lesson, vocabulary is an affordance.
                    console.warn('[scene-viewer] vocab spec load failed:', err);
                });
        })();

        // ── State ──
        var currentScenario = null;
        var locations = [];
        var currentLocation = 0;
        // The collaboration-reactive scene's controller (js/collab-scene.js),
        // armed with LivingStory in initSubsystems.
        var collabScene = null;

        // ── DOM refs ──
        var imgEl = document.getElementById('scene-image');
        var wrapperEl = document.getElementById('scene-image-wrapper');
        var titleEl = document.getElementById('location-title');
        var badgeEl = document.getElementById('location-badge');

        // ── UI chrome localisation ──
        // The scenario CONTENT (titles, intro, vocab, character data) is
        // localised inline from the {en,el} data. The static UI chrome
        // (buttons, panel titles, tracker text, status labels) is not
        // hardcoded English: it follows the EN/EL toggle, so a
        // Greek learner does not see a half-translated screen. UI_STRINGS is the
        // single source for every chrome string; applyChromeLang() paints
        // the static elements and the runtime builders call t() inline.
        // Greek is tone-matched and pending a native review.
        var UI_STRINGS = {
            en: {
                // Accessible names for the controls the scene viewer had left in
                // English. It loads neither login-i18n nor hub-i18n (it owns its
                // own t()/UI_STRINGS), so nothing here was ever walked by a
                // data-i18n pass and ten aria-labels stayed hardcoded — several
                // of them announcing English over already-localised Greek text,
                // which also breaks voice control (WCAG 2.5.3 Label in Name).
                a11yClose: 'Close',
                a11yZoomIn: 'Zoom in',
                a11yZoomOut: 'Zoom out',
                a11yZoomReset: 'Reset zoom',
                panLeft: 'Pan left', panRight: 'Pan right', panUp: 'Pan up', panDown: 'Pan down',
                back: 'Back',
                talk: 'Talk',
                more: 'More',
                docTitle: 'Scene Viewer — MARS-VET',
                motion: 'Reduce motion',
                characters: 'Characters',
                info: 'Station Info',
                decide: 'Decide',
                decisionOpensThere: 'The next decision opens at that station.',
                decisionMissedThere: 'Your team still has a decision to make there.',
                decisionOpenThere: 'The decision you opened there is still open.',
                goToStation: 'Go to Station {n}',
                done: 'Done',
                locationInfo: 'Station Info',
                charactersPanel: 'Characters',
                decisionPoint: 'Decision Point',
                continue: 'Continue',
                // Said by the Decide button's dot (updateDecideButtonState).
                decisionPending: 'Decision pending',
                // The team's answer came in with the card closed: the Decide
                // button's words, and what its dot then says.
                seeAnswer: 'See answer',
                // The Recorder is away and this student sends the answer.
                sendAnswer: 'Send answer',
                decisionAnswered: 'The team\'s answer is in',
                loading: 'Loading…',
                location: 'Station',
                scene: 'Scene',
                scenarioImage: 'Scenario image',
                scenarioNotFound: 'Scenario not found',
                photoNotAdded: 'Photo not added',
                photoNotLoaded: 'The photo did not load. Check your connection.',
                // The header's count: "Findings 1/3".
                findCount: 'Findings',
                noCharacters: 'No characters available for the current scenario.',
                tapToTalk: 'Read what the character says',
                characterHelp: 'Choose a character to read what they say. Discuss any questions with your team.',
                unknown: 'Unknown',
                greetingPrefix: 'Hi, I’m ',
                findH: 'Inspection findings',
                findEmpty: 'Tap a clue on the scene, then make the call.',
                findEmptyRead: 'Tap a clue on the scene and read its card.',
                cmpObs: 'observed',
                cmpExp: 'expected',
                logged: 'Logged',
                change: 'change',
                findNudge: 'Look again — compare it to the expected value.',
                findPrefill: 'Use these findings when you write your report.',
                findRetry: 'Findings not saved. Free up space and tap to retry.',
                findLocked: 'Log every finding to unlock the report.',
                findReport: 'Begin inspection report',
                findClues: 'Clues',
                findClue: 'Clue',
                findOf: 'of',
                findMakeCall: 'Make the call',
                findRecord: 'Record the finding',
                // Label of the card's second step, the cloze under the judgement.
                findBuilder: 'Finding Builder',
                findNext: 'Next clue',
                findAllDone: 'All findings logged.',
                findShare: 'Share what you found with your team to find the cause.',
                // A teammate's share, the chip over the findings panel.
                shareChip: '{role} shared their piece',
                shareCount: '({n} of {total})',
                shareRole_navigator: 'The Navigator',
                shareRole_narrator: 'The Narrator',
                shareRole_recorder: 'The Recorder',
                shareRole_critic: 'The Critic',
                // The same chip at a decision: the student's own suggestion,
                // as its card closes, and the answer the team sent.
                suggestChip: 'You suggested {opt} to the {role}',
                unsentChoice: '{opt} was not sent',
                // The team's answer the Recorder confirmed before a reload,
                // sent once the team's record could be reached.
                sentChip: 'Your answer {opt}, confirmed earlier, was sent to the team',
                suggestUnsent: 'Tell the {role} your answer, {opt}. You are not taking part in the research, so your device sends nothing.',
                // The Recorder not in the research, before the seat has passed:
                // the role who sends would be themselves.
                suggestUnsentSelf: 'Your answer is {opt}. You are not taking part in the research, so your device sends nothing: a teammate who takes part sends the team\'s answer.',
                answerChip: 'The {role} sent the team\'s answer: {opt}',
                // The Recorder's seat passed to this student with the card closed.
                sendChip: 'You send the team\'s answer'
            },
            el: {
                a11yClose: 'Κλείσιμο',
                a11yZoomIn: 'Μεγέθυνση',
                a11yZoomOut: 'Σμίκρυνση',
                a11yZoomReset: 'Επαναφορά ζουμ',
                panLeft: 'Μετακίνηση αριστερά', panRight: 'Μετακίνηση δεξιά',
                panUp: 'Μετακίνηση πάνω', panDown: 'Μετακίνηση κάτω',
                back: 'Πίσω',
                talk: 'Συνομιλία',
                more: 'Περισσότερα',
                docTitle: 'Προβολή AR — MARS-VET',
                motion: 'Περιορισμός κίνησης',
                characters: 'Χαρακτήρες',
                info: 'Πληροφορίες σταθμού',
                decide: 'Απόφαση',
                decisionOpensThere: 'Η επόμενη απόφαση ανοίγει σε εκείνον τον σταθμό.',
                decisionMissedThere: 'Εκεί η ομάδα σου έχει ακόμα μια απόφαση να πάρει.',
                decisionOpenThere: 'Η απόφαση που άνοιξες εκεί είναι ακόμα ανοιχτή.',
                goToStation: 'Πήγαινε στον Σταθμό {n}',
                done: 'Ολοκληρώθηκε',
                locationInfo: 'Πληροφορίες σταθμού',
                charactersPanel: 'Χαρακτήρες',
                decisionPoint: 'Σημείο απόφασης',
                continue: 'Συνέχεια',
                decisionPending: 'Εκκρεμεί απόφαση',
                seeAnswer: 'Δες την απάντηση',
                sendAnswer: 'Αποστολή',
                decisionAnswered: 'Ήρθε η απάντηση της ομάδας',
                loading: 'Φόρτωση…',
                location: 'Σταθμός',
                scene: 'Σκηνή',
                scenarioImage: 'Εικόνα του σεναρίου',
                scenarioNotFound: 'Το σενάριο δεν βρέθηκε',
                photoNotAdded: 'Η φωτογραφία δεν έχει προστεθεί ακόμη',
                photoNotLoaded: 'Η φωτογραφία δεν φόρτωσε. Έλεγξε τη σύνδεσή σου.',
                findCount: 'Ευρήματα',
                noCharacters: 'Δεν υπάρχουν διαθέσιμοι χαρακτήρες για αυτό το σενάριο.',
                tapToTalk: 'Διάβασε τι λέει ο χαρακτήρας',
                characterHelp: 'Διάλεξε έναν χαρακτήρα για να διαβάσεις τι λέει. Αν κάνει ερώτηση, συζήτησέ τη με την ομάδα σου.',
                unknown: 'Άγνωστο',
                greetingPrefix: 'Γεια, είμαι ο/η ',
                findH: 'Ευρήματα ελέγχου',
                findEmpty: 'Πάτα έναν κύκλο στη σκηνή και μετά απάντησε στην κάρτα.',
                findEmptyRead: 'Πάτα έναν κύκλο στη σκηνή και διάβασε την κάρτα.',
                cmpObs: 'βλέπεις',
                cmpExp: 'κανονικά',
                logged: 'Καταγράφηκε',
                change: 'αλλαγή',
                findNudge: 'Κοίτα ξανά — σύγκρινε με το κανονικό.',
                findPrefill: 'Η αναφορά σου θα στηριχθεί σε αυτά τα ευρήματα.',
                findRetry: 'Τα ευρήματα δεν αποθηκεύτηκαν. Ελευθέρωσε χώρο και πάτησε εδώ για νέα προσπάθεια.',
                findLocked: 'Κατάγραψε όλα τα ευρήματα για να ξεκλειδώσεις την αναφορά.',
                findReport: 'Ξεκίνα την αναφορά ελέγχου',
                findClues: 'Στοιχεία',
                findClue: 'Στοιχείο',
                findOf: 'από',
                findMakeCall: 'Πάρε απόφαση',
                findRecord: 'Κατάγραψε το εύρημα',
                findBuilder: 'Συμπλήρωσε το εύρημα',
                findNext: 'Επόμενο στοιχείο',
                findAllDone: 'Όλα τα ευρήματα καταγράφηκαν.',
                findShare: 'Μοιράσου με την ομάδα όσα βρήκες, για να βρεθεί η αιτία.',
                shareChip: '{role} μοιράστηκε το κομμάτι του',
                shareCount: '({n} από {total})',
                shareRole_navigator: 'Ο Πλοηγός',
                shareRole_narrator: 'Ο Αφηγητής',
                shareRole_recorder: 'Ο Καταγραφέας',
                shareRole_critic: 'Ο Κριτικός',
                suggestChip: 'Πρότεινες το {opt} στον {role}',
                unsentChoice: 'Το {opt} δεν στάλθηκε',
                sentChip: 'Η απάντησή σου {opt}, που επιβεβαίωσες νωρίτερα, στάλθηκε στην ομάδα',
                suggestUnsent: 'Πες στον {role} την απάντησή σου, το {opt}. Δεν συμμετέχεις στην έρευνα, οπότε η συσκευή σου δεν στέλνει τίποτα.',
                suggestUnsentSelf: 'Η απάντησή σου είναι το {opt}. Δεν συμμετέχεις στην έρευνα, οπότε η συσκευή σου δεν στέλνει τίποτα: την απάντηση της ομάδας τη στέλνει ένα μέλος της ομάδας σου που συμμετέχει.',
                answerChip: 'Ο {role} έστειλε την απάντηση της ομάδας: {opt}',
                sendChip: 'Στέλνεις εσύ την απάντηση της ομάδας'
            }
        };
        function t(key) {
            var pack = UI_STRINGS[currentLang] || UI_STRINGS.en;
            return (pack && pack[key] != null) ? pack[key] : (UI_STRINGS.en[key] || '');
        }

        // Decision-system labels: that shared module resolves a few of its
        // own strings via window.i18nT (defined in app.js, which the scene viewer
        // does not load). Provide a minimal shim so the feedback chip
        // ("points" / "No points earned") localises here too.
        var DECISION_I18N = {
            'decision.points': { en: 'points', el: 'πόντοι' },
            'decision.noPoints': { en: 'No points earned', el: 'Χωρίς πόντους' },
            // Discussion-window timer chip — without the two keys below the countdown
            // rendered in English inside Greek sessions.
            'decision.discussTimer': { en: '⏱️ Discuss: {n}s', el: '⏱️ Συζήτηση: {n}\u00a0δ.' },
            'decision.timeToDecide': { en: '⏱️ Time to decide!', el: '⏱️ Ώρα να αποφασίσεις!' },
            // Recorder gate (decision-system.js): only the Recorder logs the
            // official team answer; teammates suggest an option and watch the
            // Recorder's answer land live. Keys mirror login-i18n.js.
            'decision.gateNote': { en: 'Suggest an answer. The {role} sends it.', el: 'Πρότεινε μια απάντηση. Τη στέλνει ο {role}.' },
            'decision.tellSender': { en: 'Show the {role} your choice. Your phone does not send it because you are not taking part in the research.', el: 'Δείξε την απάντησή σου στον {role}. Το κινητό σου δεν στέλνει την πρότασή σου γιατί δεν συμμετέχεις στην έρευνα.' },
            'decision.you': { en: 'You', el: 'Εσύ' },
            'decision.discussHold': { en: 'Discuss first. You can send when all have suggested.', el: 'Πρώτα συζήτησε με την ομάδα. Μπορείς να στείλεις όταν προτείνουν όλοι.' },
            'decision.answeredByRecorder': { en: 'Answered by your Recorder.', el: 'Απάντησε ο Καταγραφέας της ομάδας σου.' },
            'decision.answeredByTeam': { en: 'Answered by your team.', el: 'Απάντησε η ομάδα σου.' },
            'decision.notInResearchSender': { en: "You are not taking part in the research, so your device does not send the team's answer. It passes to a teammate who takes part. If nobody in your team takes part, tell your teacher.", el: 'Δεν συμμετέχεις στην έρευνα, οπότε η συσκευή σου δεν στέλνει την απάντηση της ομάδας. Περνά σε ένα μέλος της ομάδας σου που συμμετέχει. Αν κανείς στην ομάδα σου δεν συμμετέχει, πες το στον εκπαιδευτικό σου.' },
            'decision.seatTaken': { en: "You send the team's answer here, in place of the Recorder.", el: 'Στέλνεις εσύ την απάντηση της ομάδας εδώ, στη θέση του Καταγραφέα.' },
            // vocab-popup.js asks for the vocab.close key on its close button's
            // aria-label; login-i18n.js carries it but is not loaded on the
            // page, so the shim must — a Greek screen-reader session was
            // getting the English fallback.
            'vocab.close': { en: 'Close', el: 'Κλείσιμο' },
            // offline-manager.js banner + toasts — login-i18n.js carries
            // the keys but is not loaded on the page, so the shim must, or a
            // Greek session shows the English banner (same shape as
            // vocab.close above).
            'offline.banner': { en: "You're offline. Changes will sync when connection is restored.", el: 'Είσαι εκτός σύνδεσης. Οι αλλαγές θα συγχρονιστούν όταν επανέλθει η σύνδεση.' },
            'offline.limit': { en: 'The app has reached its limit for today. Your work is safe on the device. To send it, open the app on the same device tomorrow after 10:00.', el: 'Η εφαρμογή έφτασε το όριό της για σήμερα. Η δουλειά σου είναι ασφαλής σε αυτή τη συσκευή. Για να σταλεί, άνοιξε εδώ την εφαρμογή αύριο μετά τις 10:00.' },
            'offline.limitMorning': { en: 'The app has reached its limit for now. Your work is safe on the device. To send it, open the app on the same device after 10:00.', el: 'Η εφαρμογή έφτασε το όριό της για την ώρα. Η δουλειά σου είναι ασφαλής σε αυτή τη συσκευή. Για να σταλεί, άνοιξε εδώ την εφαρμογή μετά τις 10:00.' },
            'offline.reconnected': { en: 'Back online! Your work is being synced.', el: 'Επανασύνδεση! Η εργασία σου συγχρονίζεται.' },
            'update.applied': { en: 'Updated in the background. Reload to finish.', el: 'Ενημερώθηκε στο παρασκήνιο. Κάνε επαναφόρτωση για να ολοκληρωθεί.' },
            'update.reload': { en: 'Reload', el: 'Επαναφόρτωση' },
            'update.dismiss': { en: 'Not now', el: 'Όχι τώρα' },
            // The open demo's simulated Recorder (js/demo-mode.js) confirms
            // the visitor's suggestion at a decision (decision-system.js
            // _noteDemoRecorderConfirmed); demo only.
            'decision.demoRecorderConfirmed': { en: 'Your Recorder (simulated in the demo) confirmed your suggestion: {opt}.', el: 'Ο Καταγραφέας σου (εικονικός στη δοκιμή) επιβεβαίωσε την πρότασή σου: {opt}.' },
            // Characters panel type badges (see renderCharacters below) —
            // the raw machine value was shown uppercased, always in English.
            'char.type.mentor': { en: 'Mentor', el: 'Μέντορας' },
            'char.type.client': { en: 'Client', el: 'Πελάτης' },
            'char.type.decision-maker': { en: 'Decision-maker', el: 'Λήπτης αποφάσεων' },
            'char.type.peer': { en: 'Peer', el: 'Συνάδελφος' },
            'char.type.npc': { en: 'Character', el: 'Χαρακτήρας' }
        };
        if (typeof window.i18nT !== 'function') {
            window.i18nT = function (key, fallback) {
                return MV.i18n.makeT(DECISION_I18N, {
                    lang: function () { return currentLang; },
                    missing: 'falsy',
                    fallbackLast: true,
                })(key, fallback);
            };
        }

        // Paint every static chrome element for the active language. Safe to
        // call repeatedly (boot + every toggle); each lookup is idempotent.
        function applyChromeLang() {
            // Keep the DECLARED document language in step with what is
            // rendered. The scene viewer is entered from app.js with ?lang=el and the
            // <html lang="en"> was never re-stamped, so a Greek AR session —
            // the AR arm's primary screen for all six weeks — was announced to
            // assistive tech as English: the screen reader applied English
            // phoneme rules to Greek titles, the aria-live findings band, NPC
            // dialogue, decision options and vocabulary. It also made
            // error-reporting's `language` field constant across the study.
            // Normalised rather than assigned raw: ?lang= is unvalidated here
            // and t() falls back to EN for anything that is not 'el', so the
            // raw value could declare a language the page is not rendering.
            document.documentElement.lang = (currentLang === 'el') ? 'el' : 'en';
            // The browser tab's title too, as on every other page.
            document.title = t('docTitle');
            // The «ΕΛ | EN» switch (js/lang-switch.js): both options shown,
            // the one in use marked. It showed the current language alone, and
            // as "EL" in Latin letters, beside an "ΕΛ" on every other page.
            if (window.MarsvetLangSwitch) window.MarsvetLangSwitch.paint(currentLang);
            var aria = function (id, label) {
                var el = document.getElementById(id);
                if (el) el.setAttribute('aria-label', label);
            };
            aria('back-btn', t('back'));
            aria('zoom-in', t('a11yZoomIn'));
            aria('zoom-out', t('a11yZoomOut'));
            aria('zoom-reset', t('a11yZoomReset'));
            document.querySelectorAll('[data-pan]').forEach(function (b) {
                b.title = t('pan' + b.dataset.pan);
                b.setAttribute('aria-label', b.title);
            });
            // The zoom trio is glyph-only, so its `title` is a VISIBLE tooltip
            // and has to move with the label.
            ['zoom-in', 'zoom-out', 'zoom-reset'].forEach(function (id) {
                var el = document.getElementById(id);
                if (el) el.title = el.getAttribute('aria-label') || '';
            });
            aria('fd-back', t('findClues'));
            // The panels' × buttons. All of them close now: Decide's "−" went
            // with its card (the Decide page closes with ← Back).
            Array.prototype.forEach.call(
                document.querySelectorAll('.dialogue-close'),
                function (b) { b.setAttribute('aria-label', t('a11yClose')); });
            var set = function (id, value) {
                var el = document.getElementById(id);
                if (el) el.textContent = value;
            };
            var back = document.getElementById('back-btn');
            if (back) back.textContent = '← ' + t('back');
            // Only localise the title while it's still the boot placeholder —
            // never clobber a real, already-loaded location name on toggle.
            if (titleEl && (titleEl.textContent === 'Loading...' || titleEl.textContent === UI_STRINGS.en.loading || titleEl.textContent === UI_STRINGS.el.loading)) {
                titleEl.textContent = t('loading');
            }
            var zoom = document.getElementById('zoom-indicator');
            if (zoom) zoom.textContent = zoomLabel();
            set('lbl-talk', t('talk'));
            set('lbl-more', t('more'));
            set('lbl-motion', t('motion'));
            set('lbl-characters', t('characters'));
            set('lbl-info', t('info'));
            set('info-panel-title', t('locationInfo'));
            set('agents-panel-title', t('charactersPanel'));
            set('decision-title', t('decisionPoint'));
            set('decision-continue-btn', t('continue'));
            // The Decide/Done label is state-dependent — let its own handler
            // (which also localises) set it.
            updateDecideButtonState();
        }

        // ── Load scenario data ──
        function loadScenarioData() {
            console.log('[SceneViewer] Loading scenario:', scenarioId);

            // Reset before scanning: the re-run (after the customScenarios
            // overlay replaces catalogue slots) must walk EVERY bucket. A
            // stale truthy currentScenario made the `if (currentScenario)
            // break` below exit on the FIRST bucket, so overlaid tourism
            // scenarios (second bucket) never refreshed and students played
            // the pristine built-in copy. Safe for all call sites: the
            // overlay only replaces or appends, never removes, so a re-scan
            // always re-finds at least the scenario found at boot.
            currentScenario = null;

            if (typeof SCENARIOS_DATA !== 'undefined') {
                for (var key in SCENARIOS_DATA) {
                    var category = SCENARIOS_DATA[key];
                    if (category.scenarios) {
                        for (var i = 0; i < category.scenarios.length; i++) {
                            if (category.scenarios[i].id === scenarioId) {
                                currentScenario = category.scenarios[i];
                                break;
                            }
                        }
                        if (currentScenario) break;
                    }
                }
            }

            if (!currentScenario) {
                console.error('[SceneViewer] Scenario not found:', scenarioId);
                document.getElementById('location-title').textContent = t('scenarioNotFound');
                // A real dead-end state, not half-loaded chrome: the
                // always-visible findings band kept its hardcoded English
                // copy and invited tapping clues that do not exist, and the
                // "Station 1/2" placeholder stayed up. Hide both; the
                // header's back button remains the way out.
                try {
                    const findings = document.getElementById('inspection-findings');
                    if (findings) findings.style.display = 'none';
                    const meta = document.querySelector('.ar-meta');
                    if (meta) meta.style.display = 'none';
                } catch (e) { /* chrome cleanup is best-effort */ }
                return;
            }
            // Found, perhaps only on the re-run once the teachers' scenarios
            // came in (a teacher's own scenario is never in the static
            // bundles, so the first look always misses it): the findings band
            // and the station line come back where that first look hid them.
            try {
                const findingsBand = document.getElementById('inspection-findings');
                if (findingsBand && findingsBand.style.display === 'none') findingsBand.style.display = '';
                const metaLine = document.querySelector('.ar-meta');
                if (metaLine && metaLine.style.display === 'none') metaLine.style.display = '';
            } catch (e) { /* chrome cleanup is best-effort */ }

            console.log('[SceneViewer] Loaded scenario:', currentScenario.name?.en || scenarioId);

            // The Week-0 training scenario is identical across conditions:
            // every role sees the full hotspot set and every ring in every
            // arm, as app.js _sharedInformation shows every role the full
            // brief. A value without _ASYM is the full set (visibleSubset);
            // currentCondition still tags the telemetry, and the hotspot
            // events record visibility 'shared'.
            // The open demo only (js/demo-mode.js sets the flag): with no arm
            // the training scenario follows the class's Information setting,
            // as app.js _visibilityCondition does for the briefing.
            if (!(window.MARSVET_DEMO_FOLLOWS_CLASS_INFO === true && !_armAssigned)
                    && window.ConditionSystem && typeof window.ConditionSystem.isPracticeScenario === 'function'
                    && window.ConditionSystem.isPracticeScenario(currentScenario)) {
                visibilityCondition = 'PRACTICE_SHARED';
            }

            locations = currentScenario.locations.map(function(loc, idx) {
                return {
                    id: loc.id,
                    // keep the raw {en,el} so the title can localise on toggle
                    nameI18n: loc.name,
                    name: loc.name?.en || loc.name || ('Location ' + (idx + 1)),
                    sceneImage: loc.sceneImage || '',
                    // Teacher-authored scene reference (Scene Builder). The
                    // image lives in the customScenes doc, not the scenario
                    // doc — resolved lazily in loadLocation.
                    customSceneId: loc.customSceneId || '',
                    content: loc.content
                };
            });

            console.log('[SceneViewer] Loaded', locations.length, 'locations');
        }

        // Every role the student's seat holds. Four roles operate in every
        // team: a team of three seats one student on Navigator+Narrator and
        // a team of two pairs Recorder+Critic too (TeamComposition.seatsFor),
        // and a paired seat sees the hotspots and rings of both roles, as its
        // briefing shows both. Sized by TeamSize.seats, as app.js
        // _getEffectiveRoles sizes the briefing.
        function seatRolesFor(role) {
            try {
                var TC = window.TeamComposition;
                var TS = window.TeamSize;
                var size = !TS ? 4 : (TS.seats ? TS.seats() : TS.capacity());
                if (TC && typeof TC.getCombinedRoles === 'function') {
                    var roles = TC.getCombinedRoles(role, size || 4);
                    if (Array.isArray(roles) && roles.length) return roles;
                }
            } catch (e) { /* the picked role alone */ }
            return [role];
        }

        // The Recorder's seat at this station (js/recorder-seat.js):
        // the device checks in from here and follows
        // the scenario's record, so the Decide card's gate knows who sends
        // when the Recorder is not there. The team is the marsvet-team blob's,
        // as the Decide gate's; no team, the open demo or no Firestore:
        // nothing to follow, and the Recorder keeps the seat.
        function enterSeat() {
            var S = window.MARSVET_RecorderSeat;
            if (!S || typeof S.enter !== 'function' || !currentScenario) return;
            var team = null;
            try {
                var blob = JSON.parse(localStorage.getItem('marsvet-team') || 'null');
                if (blob && blob.teamId) team = blob.teamId;
            } catch (e) { /* no team on the device */ }
            // A page of another week during a live lesson (ar-session-guard)
            // is closed for work, and checks in to no seat.
            if (!team || window.MARSVET_DEMO_SIMULATED_TEAM === true ||
                window.MARSVET_NOT_THIS_LESSON === true) { S.leave(); return; }
            // Not in the research (js/guest-mode.js): the device follows the
            // seat and keeps none (js/recorder-seat.js, watchOnly).
            var notInResearch = false;
            try { notInResearch = !!(window.MARSVET_isGuestMode && window.MARSVET_isGuestMode()); } catch (e) { /* in it */ }
            S.enter({
                team: team,
                scenarioId: currentScenario.id,
                locationIndex: currentLocation,
                roles: seatRolesFor(currentRole),
                listen: true,
                watchOnly: notInResearch
            });
        }

        // ── Load a location ──
        var lastSceneKey = null;   // distinguishes a fresh scene entry from a language re-render
        // Until the server has answered with the teacher's stories, a station
        // may still get the points of the teacher's own picture: saved marks
        // that match none of the built-in ones are kept for them (ar-hotspots.js).
        var teacherStoryRead = false;
        function loadLocation(index) {
            if (locations.length === 0) return;
            // Was `index % locations.length`, which looks like
            // wrap-around but is not: every in-app caller already comes
            // through goToLocation, which clamps with
            // Math.max(0, Math.min(length - 1, index)), and both nav buttons
            // clamp again themselves. The modulo only ever saw an out-of-range
            // value from the ?location= deep link — where it turned a negative
            // into an undefined lookup and a crash.
            //
            // Clamping matches the scene viewer's own established convention rather
            // than introducing a second one. For an over-large deep link it
            // also lands on the LAST location, which is what a reader of the
            // URL expects; the modulo silently sent ?location=999 back to the
            // first.
            currentLocation = Math.max(0, Math.min(locations.length - 1, index));
            var loc = locations[currentLocation];

            console.log('[SceneViewer] Loading location', currentLocation, ':', loc.name);

            // Keep the address bar's ?location= in step with in-app navigation
            // (replaceState — no history spam), so a refresh or a shared/
            // bookmarked link reopens the SAME location: boot already reads the
            // param (startLocation). `params` is the module-level snapshot, so
            // later reads (e.g. analytics) see the same value.
            try {
                if (params.get('location') !== String(currentLocation)) {
                    params.set('location', String(currentLocation));
                    history.replaceState(null, '', window.location.pathname + '?' + params.toString());
                }
            } catch (e) { /* history API unavailable — non-fatal */ }

            // Set scene image. Teacher-authored scenes (Scene Builder) keep
            // their photo in the customScenes doc — resolve it lazily and
            // swap it in if the student is still on the same location.
            if (loc.customSceneId && !loc.customSceneLoaded && window.CustomScenes) {
                (function (locIndex, locRef) {
                    CustomScenes.getForLocation(currentScenario.id, locRef.id).then(function (doc) {
                        if (!doc || !doc.image) return;
                        locRef.sceneImage = doc.image; // cache for re-entry
                        locRef.customSceneLoaded = true;
                        if (typeof CustomScenes.toStage === 'function') locRef.scenePoints = CustomScenes.toStage(doc);
                        // Register the engine scene BEFORE the
                        // staleness guard: registration is
                        // location-independent, and skipping it when the
                        // student had already tapped Next meant the image
                        // was cached but the animations never were — on
                        // re-entry the plain sceneImage branch found no
                        // registered scene, losing the teacher's authored
                        // animations until a full page reload.
                        var engineScene = null;
                        try {
                            if (window.AROverlay && typeof CustomScenes.toEngineScene === 'function') {
                                engineScene = CustomScenes.toEngineScene(doc);
                                if (engineScene) {
                                    engineScene.locationIndex = locIndex;
                                    AROverlay.registerScene(engineScene);
                                    locRef.customOverlay = true;
                                }
                            }
                        } catch (e) { console.warn('[SceneViewer] custom-scene register failed:', e); }
                        if (currentLocation !== locIndex) return;
                        imgEl.style.display = 'block';
                        imgEl.src = doc.image;
                        var ph = wrapperEl.querySelector('.placeholder');
                        if (ph) ph.remove();
                        // Its points stand where the teacher put them on it.
                        wrapperEl.querySelectorAll('.scene-hotspot').forEach(function (dot) { placeDot(dot, locRef, null); });
                        // The picture is in: its 3D view, where it has objects.
                        offerScene3d(locRef);
                        // AR animations (Scene Builder): the doc resolves
                        // lazily, so the synchronous maybeActivate ran before
                        // the engine scene existed — activate now (display
                        // only; the registration above already happened).
                        try {
                            if (engineScene) activateOverlayForLocation(locRef, locIndex);
                            else clearLocationOverlay();
                        } catch (e) { console.warn('[SceneViewer] custom-scene overlay activate failed:', e); }
                    });
                })(currentLocation, loc);
            }
            if (loc.sceneImage) {
                imgEl.style.display = 'block';
                imgEl.src = loc.sceneImage;
                var existing = wrapperEl.querySelector('.placeholder');
                if (existing) existing.remove();
            } else {
                showPlaceholder();
            }

            // Clear existing hotspot divs
            var old = wrapperEl.querySelectorAll('.scene-hotspot');
            for (var i = 0; i < old.length; i++) old[i].remove();

            // Create hotspot divs
            var hotspots = (loc.content && Array.isArray(loc.content.hotspots))
                ? loc.content.hotspots : [];

            // Filter hotspots before rendering so numbering/count match what
            // the student actually sees. ONE filter for the whole page:
            // ARHotspots.visibleSubset(hotspots, role, condition), built on
            // THE visibility predicate (ARHotspots.isVisibleTo) that
            // getObservationState() counts with and the overlay rings ask,
            // so the rendered markers, the rings and the required-observation
            // total agree by construction in BOTH arms. Under AR_SYMMETRIC
            // every role gets the COMPLETE set (the arm's defining property);
            // only an ASYMMETRIC condition applies the roleVisibility jigsaw.
            // The page has no copy of the rule: without the module (it loads
            // before the page script) no hotspot is drawn rather than
            // another role's.
            var visibleCounter = 0;
            // The seat's roles, not only the role picked (seatRolesFor).
            var seatRoles = seatRolesFor(currentRole);
            var visibleIds = new Set();
            if (window.ARHotspots && typeof window.ARHotspots.visibleSubset === 'function') {
                visibleIds = new Set(window.ARHotspots.visibleSubset(hotspots, seatRoles, visibilityCondition).map(function (h) { return h.id; }));
            }
            for (var j = 0; j < hotspots.length; j++) {
                var h = hotspots[j];
                var visibleToRole = visibleIds.has(h.id);
                var div = document.createElement('div');
                div.className = 'scene-hotspot';
                if (h.visualStyle) div.classList.add('style-' + h.visualStyle);
                div.dataset.hotspotId = h.id;
                div.dataset.sceneViewer = 'true';

                if (visibleToRole) {
                    visibleCounter += 1;
                    div.dataset.idx = String(visibleCounter);
                } else {
                    // Hidden anyway, but still number slot for debug.
                    div.dataset.idx = '';
                    div.style.display = 'none';
                }

                var label = '';
                if (h.label) {
                    label = (typeof h.label === 'object') ? (h.label[currentLang] || h.label.en || '') : h.label;
                }
                div.dataset.label = label;

                // The dots were bare divs, wired click-only by BOTH
                // binders (ARHotspots.bindDOMClickHandlers and the findings
                // band's wireBareHotspots), with no role, tabindex or key
                // handler anywhere. Where an AR overlay spec exists the visible
                // targets are real <button> elements with aria-labels, but the
                // page's own note says that in a bare scene "the .scene-hotspot
                // dots are the visible markers" — and every teacher-authored
                // custom scene ships without an overlay, so its REQUIRED
                // observations ran entirely on the .scene-hotspot divs. A keyboard student
                // could not complete such a scene at all.
                //
                // Dispatching a click keeps both existing binders as the single
                // place that knows what a tap means. Only role-visible dots are
                // reachable: the others are display:none and must stay out of
                // the tab order. The aria-label is the authored label when there
                // is one — no English is invented for a Greek surface.
                if (visibleToRole) {
                    div.setAttribute('role', 'button');
                    div.setAttribute('tabindex', '0');
                    if (label) div.setAttribute('aria-label', label);
                    div.addEventListener('keydown', function (ev) {
                        if (ev.key !== 'Enter' && ev.key !== ' ') return;
                        ev.preventDefault();
                        this.click();
                    });
                }

                placeDot(div, loc, h);

                wrapperEl.appendChild(div);
            }

            // Wire up hotspot system via ARHotspots
            if (window.ARHotspots) {
                // resetForGuest only on a GENUINE new-scene entry (not a language
                // flip, which re-runs loadLocation with the same scene) — a guest
                // then starts each scene clean; a logged-in student resumes.
                var sceneKey = currentScenario.id + '::' + (loc.id || 'loc_' + currentLocation) + '::' + (currentRole || '');
                var freshEntry = sceneKey !== lastSceneKey;
                lastSceneKey = sceneKey;
                if (freshEntry) freshCameraEntry = true;   // a new entry starts with the camera
                window.ARHotspots.loadLocation(
                    currentScenario.id,
                    loc.id || 'loc_' + currentLocation,
                    hotspots,
                    currentRole,
                    currentCondition,
                    { resetForGuest: freshEntry, visibilityCondition: visibilityCondition,
                        keepUnplaced: !teacherStoryRead, seatRoles: seatRoles }
                );
                console.log('[SceneViewer] Hotspot system loaded:', hotspots.length, 'hotspots');
            }

            // Update header (localised — the data carries {en, el})
            if (titleEl) {
                titleEl.textContent = (loc.nameI18n && typeof loc.nameI18n === 'object')
                    ? (loc.nameI18n[currentLang] || loc.nameI18n.en || loc.name)
                    : loc.name;
                imgEl.alt = t('scene') + ': ' + titleEl.textContent;
            }
            if (badgeEl) badgeEl.textContent = t('location') + ' ' + (currentLocation + 1) + '/' + locations.length;

            // Sync the findings count with any restored state (persisted
            // taps rehydrated inside ARHotspots.loadLocation). It once
            // hard-reset to "0 / total", which hid the student's
            // already-logged observations when they came back to a scene
            // they had partially completed.
            syncObservationUIFromState();

            // Reset zoom
            resetZoom();

            // ── AR overlay ──
            // For a built-in scene with a registered config (js/ar-scenes/*.js)
            // the engine swaps in the neutral target and runs the augmented
            // sequence; for a scene with no config the call is a no-op (plain photo
            // + dots). Teacher-authored scenes register lazily once their doc
            // resolves (see the customSceneId branch above), then re-activate.
            function clearLocationOverlay() {
                if (window.AROverlay) window.AROverlay.deactivate();
                if (window.CameraAR) window.CameraAR.leave();
                camStation = null;
                updateCameraButton();
            }
            if (loc.customSceneId && (loc.customSceneLoaded || !loc.sceneImage) && !loc.customOverlay) {
                clearLocationOverlay();
            } else {
                activateOverlayForLocation(loc, currentLocation);
            }

            // A teacher's scene in 3D (js/scene-3d.js): a new visit on a fresh
            // entry; a language flip keeps the view as it is.
            var s3dKey = currentScenario.id + '::' + (loc.id || 'loc_' + currentLocation) + '::' + (currentRole || '');
            if (s3dKey !== scene3dFor) { scene3dFor = s3dKey; scene3dSeq += 1; }
            offerScene3d(loc);

            // Inspection findings: refresh for the current location (and re-apply
            // language on a flip). Runs after the overlay so the panel sees the
            // active role's clue set and any already-logged verdicts.
            Findings.setScene();

            // The guide character: the station it speaks about and, on a
            // fresh entry, the role prompt.
            armGuide(loc);
        }

        // A dot at its share of the stage. On a teacher's picture that is
        // where the point is on the picture (CustomScenes.toStage), once the
        // scene is in; the story's copy of the numbers does not know the
        // picture's shape. h null: a dot already on the page, moved only when
        // the scene has a place for it.
        function placeDot(dot, locRef, h) {
            var at = locRef.scenePoints && locRef.scenePoints[dot.dataset.hotspotId];
            if (!at && !h) return;
            var x = at ? at.x : (typeof h.sceneX === 'number') ? h.sceneX : 50;
            var y = at ? at.y : (typeof h.sceneY === 'number') ? h.sceneY : 50;
            dot.style.left = x + '%';
            dot.style.top = y + '%';
            dot.classList.toggle('label-above', y > 60);
            dot.classList.toggle('label-right', x < 34);
            dot.classList.toggle('label-left', x > 66);
        }

        // ── A teacher's scene in 3D ──
        // Where the location's picture is a teacher's (the Scene Builder's,
        // with objects placed on it), the bar's "See in 3D" stands the objects
        // out of the picture (js/scene-3d.js). Offered on every load of a
        // location and once a teacher's picture comes in; the same visit and
        // picture keep the view as it is.
        var scene3dFor = null, scene3dSeq = 0;
        function offerScene3d(locRef) {
            if (!window.Scene3D) return;
            if (locRef && !locRef.customSceneLoaded) locRef = null;
            try {
                window.Scene3D.offer({
                    image: (locRef && locRef.customSceneId && locRef.sceneImage) || null,
                    wrapper: wrapperEl, img: imgEl,
                    button: document.getElementById('scene-3d'), label: document.getElementById('scene-3d-lbl'),
                    panel: document.getElementById('inspection-findings'), dock: document.getElementById('cam-guide-dock'),
                    info: { scenarioId: currentScenario && currentScenario.id, locationIndex: currentLocation, role: currentRole },
                    entryKey: (currentScenario && currentScenario.id) + '::' + currentLocation + '#' + scene3dSeq,
                    lang: currentLang
                });
            } catch (e) { console.warn('[SceneViewer] 3D view offer failed:', e); }
        }

        // Activate the AR overlay for a location. Shared by the synchronous
        // load path and the lazy custom-scene resolve (which registers an
        // authored animation config first), so both go through one ctx shape.
        function activateOverlayForLocation(locRef, locIndex) {
            if (!window.AROverlay || !locRef) return;
            var locHotspots = (locRef.content && Array.isArray(locRef.content.hotspots))
                ? locRef.content.hotspots : [];
            var cameraFrame = null;
            try {
                var overlayCtx = ({
                    scenarioId: currentScenario && currentScenario.id,
                    locationIndex: locIndex,
                    locationId: locRef.id,
                    role: currentRole,
                    // A paired seat sees the rings of both its roles, matching
                    // the markers and the tracker's required count above.
                    seatRoles: seatRolesFor(currentRole),
                    // Condition decides the visible set with the role (see
                    // buildFaults): AR_SYMMETRIC renders the COMPLETE ring set
                    // for every role, matching the tracker's required count.
                    // The visibility value, so a class on Shared information
                    // gets the same rings as its markers; the overlay uses it
                    // for visibility only and logs no condition.
                    condition: visibilityCondition,
                    hotspots: locHotspots,
                    wrapperEl: wrapperEl,
                    imgEl: imgEl,
                    lang: currentLang,
                    // Suppress the overlay's foot-docked diagnosis card (it
                    // would reveal expectedDiagnosis); the
                    // scene's ambient augmentation stays as-is.
                    suppressCallout: true,
                    // And its caption over the scene ("Inspect the scene.",
                    // then the share-with-your-team line) as the rings come
                    // in: the findings panel's idle line already says what
                    // to do, and the guide character speaks in its own slot
                    quietGuide: true,
                    // Option B: a ring tap FOCUSES the clue in the findings band
                    // — it does NOT mark/green it. The student's logged verdict
                    // is what marks it observed (the band clicks the hidden
                    // .scene-hotspot then). The overlay's ring greens off the
                    // resulting ARHotspots state, not the tap.
                    deferMark: true,
                    // On a ring tap, hand the findings panel the marker's point +
                    // that hotspot's reading / observed / expected / judgment
                    // (from the scene config — never the diagnosis).
                    // A ring tap with a panel open in the findings panel's
                    // place (Station Info, Characters, a character's line)
                    // closes it first, so the clue's card shows.
                    onInspect: function (info) { if (window.closeLayers) window.closeLayers(); Findings.focus(info); },
                    onReport: goToReport
                });
                // Camera AR mode (js/camera-mode.js, behind the switch in
                // js/camera-ar-config.js): when the station opens in the
                // camera, the SAME activation gets a camera frame and the
                // overlay is laid onto the tracked card. With the switch off,
                // or on a station without a printed card, cameraFrame is null
                // and this is the screen view exactly as before.
                cameraFrame = cameraFrameFor(overlayCtx, locRef, locIndex);
                if (cameraFrame) overlayCtx.camera = cameraFrame;
                window.AROverlay.maybeActivate(overlayCtx);
                // A role with nothing to draw at the station gets no overlay;
                // the camera would only hide the plain scene dots, so the
                // station stays in the screen view.
                if (cameraFrame && !(window.AROverlay.cameraActive && window.AROverlay.cameraActive())) {
                    window.CameraAR.leave();
                    cameraFrame = null;
                }
            } catch (e) { console.warn('[SceneViewer] AR overlay activate failed:', e); }
            if (cameraFrame && window.CameraAR) {
                try { window.CameraAR.start(); } catch (e) { console.warn('[SceneViewer] camera start failed:', e); }
            }
            updateCameraButton();
        }

        // Which camera frame, if any, the station's overlay goes into. Asked on
        // every activation; CameraAR keeps the run for the same station entry
        // (a language flip re-renders, it does not restart the camera) and
        // starts a fresh one on every new entry. On a fallback the overlay is
        // re-activated here, in the screen view; "Try camera again" re-activates
        // it in the camera.
        var cameraEntrySeq = 0, cameraEntryFor = null;
        if (window.CameraAR) window.CameraAR.setLang(currentLang);
        // The camera demo: the camera saw another station's card (t, from
        // assets/mind/manifest.json) and opens that station. A station of
        // the same scenario opens in the page, as "Next" does; another
        // scenario's opens as a new page, the address's other settings kept.
        function openCardStation(t) {
            if (!t || !currentScenario) return;
            if (t.scenarioId === currentScenario.id) { goToLocation(t.locationIndex); return; }
            var p = new URLSearchParams(window.location.search);
            p.set('scenario', t.scenarioId);
            p.set('location', String(t.locationIndex));
            p.set('lang', currentLang);
            window.location.replace('scene-viewer.html?' + p.toString());
        }
        function cameraFrameFor(ctx, locRef, locIndex) {
            if (!window.CameraAR || typeof window.CameraAR.forStation !== 'function') return null;
            var key = currentScenario.id + '::' + locIndex;
            if (cameraEntryFor !== key || freshCameraEntry) { cameraEntryFor = key; cameraEntrySeq += 1; freshCameraEntry = false; }
            var reactivate = function () {
                try { window.AROverlay.deactivate(); } catch (e) { /* already down */ }
                activateOverlayForLocation(locRef, locIndex);
                try { Findings.setScene(); } catch (e) { /* the band re-reads on the next tap */ }
            };
            var info = {
                scenarioId: ctx.scenarioId, locationId: ctx.locationId, locationIndex: locIndex,
                role: ctx.role, condition: currentCondition,
                scene: window.AROverlay._sceneFor ? window.AROverlay._sceneFor(ctx) : null,
                container: document.getElementById('scene-container'),
                entryKey: key + '#' + cameraEntrySeq,
                onFallback: reactivate,
                onRetry: reactivate,
                onCard: openCardStation
            };
            // The camera button asks about the same station (updateCameraButton).
            camStation = { info: info, reactivate: reactivate };
            return window.CameraAR.forStation(info);
        }

        // ── The camera button ──
        // Only demos and opted-in local tests can switch views at a station with a card.
        var camStation = null;   // { info, reactivate }: the station cameraFrameFor last asked about
        function cameraOn() {
            var st = (window.CameraAR && typeof window.CameraAR.state === 'function') ? window.CameraAR.state() : null;
            return !!(st && !st.fallback);
        }
        function updateCameraButton() {
            var btn = document.getElementById('fd-cam');
            if (!btn) return;
            var CAM = window.CameraAR, CFG = window.CameraARConfig;
            var overlayUp = !!(window.AROverlay && window.AROverlay._state && window.AROverlay._state.active);
            var show = !!(camStation && overlayUp && CAM && typeof CAM.usable === 'function' && CAM.usable(camStation.info)
                && CFG && typeof CFG.canChoose === 'function' && CFG.canChoose() && typeof CFG.copy === 'function');
            btn.hidden = !show;
            if (show) {
                var on = cameraOn();
                btn.classList.toggle('is-on', on);
                var lbl = document.getElementById('fd-cam-lbl');
                if (lbl) lbl.textContent = CFG.copy(currentLang, on ? 'toScreen' : 'toCamera');
                var ic = btn.querySelector('.micon');
                if (ic) ic.className = 'micon ' + (on ? 'micon-image' : 'micon-camera');
            }
        }
        function toggleStationCamera() {
            if (!camStation || !window.CameraAR || typeof window.CameraAR.choose !== 'function') return;
            if (!window.CameraARConfig || typeof window.CameraARConfig.canChoose !== 'function' || !window.CameraARConfig.canChoose()) return;
            window.CameraAR.choose(!cameraOn(), camStation.info);
            freshCameraEntry = true;
            camStation.reactivate();
        }
        (function () {
            var btn = document.getElementById('fd-cam');
            if (btn && typeof btn.addEventListener === 'function') btn.addEventListener('click', toggleStationCamera);
        })();
        // Back to the page with the browser's own Forward button: it comes back
        // as it was left, without loading, and the camera view, with the rings
        // on it, ended when it was left. The station opens as on a new entry.
        window.addEventListener('pageshow', function (e) {
            if (!e || !e.persisted || !camStation) return;
            freshCameraEntry = true;
            camStation.reactivate();
        });
        // Set on a genuine new entry to a station (loadLocation's freshEntry),
        // so returning to a station is a new entry with the camera again.
        var freshCameraEntry = false;

        // ── Placeholder on image error ──
        window.showPlaceholder = function() {
            imgEl.style.display = 'none';
            var existing = wrapperEl.querySelector('.placeholder');
            if (existing) existing.remove();

            // Localised, like the header above — the data carries {en, el};
            // the placeholder must not print the raw English loc.name inside
            // Greek sessions.
            var loc = locations[currentLocation];
            var name = 'Scene';
            if (loc) {
                name = (loc.nameI18n && typeof loc.nameI18n === 'object')
                    ? (loc.nameI18n[currentLang] || loc.nameI18n.en || loc.name)
                    : loc.name;
            }

            var ph = document.createElement('div');
            ph.className = 'placeholder';
            var nameEl = document.createElement('div');
            nameEl.textContent = name; // teacher-authored — never innerHTML
            ph.innerHTML = '<div class="placeholder-icon">&#128247;</div>';
            ph.appendChild(nameEl);
            var hint = document.createElement('div');
            hint.style.cssText = 'font-size:0.8rem;opacity:0.6;';
            // A photo with an address is there: it only did not arrive. The
            // address is the one on the page, as the AR overlay puts its own
            // drawing of the station there.
            var src = (loc && loc.sceneImage && (imgEl.getAttribute('src') || loc.sceneImage)) || '';
            hint.textContent = t(src ? 'photoNotLoaded' : 'photoNotAdded');
            ph.appendChild(hint);
            wrapperEl.appendChild(ph);
            if (src && photoRetry.src !== src) {
                clearTimeout(photoRetry.timer);
                photoRetry = { src: src, tries: 0, timer: setTimeout(retryPhoto, 5000) };
            }
        };

        // A photo that did not load on a bad line is asked for again: once after
        // a few seconds and each time the connection returns, four times at most.
        // Only the picture is asked for, so the clues already found stay as they are.
        var photoRetry = { src: '', tries: 0, timer: 0 };
        function retryPhoto() {
            var loc = locations[currentLocation];
            if (!loc || !loc.sceneImage || imgEl.getAttribute('src') !== photoRetry.src) return;
            if (photoRetry.tries >= 4 || !wrapperEl.querySelector('.placeholder')) return;
            photoRetry.tries += 1;
            imgEl.src = photoRetry.src;
        }
        function photoArrived() {
            var loc = locations[currentLocation];
            // A late picture of the station just left is not for one without a photo.
            if (!loc || !loc.sceneImage) return;
            clearTimeout(photoRetry.timer);
            photoRetry = { src: '', tries: 0, timer: 0 };
            var ph = wrapperEl.querySelector('.placeholder');
            if (ph) ph.remove();
            imgEl.style.display = 'block';
        }
        if (imgEl && typeof imgEl.addEventListener === 'function') imgEl.addEventListener('load', photoArrived);
        window.addEventListener('online', retryPhoto);

        // ── The findings count ──
        // "Findings 1/3" over the station's name: the clues the student has
        // logged out of every clue they see, green with a tick once all are
        // in, so the count, the markers and the report gate agree. Called from
        // loadLocation (restored taps) and from the ARHotspots subscription
        // (every new one).
        function renderObservationState(state) {
            var countEl = document.getElementById('obs-count');
            var textEl = document.getElementById('obs-count-text');
            if (!countEl || !textEl) return;
            var total = (state && state.total) || 0;
            var marked = (state && state.markedTotal) || 0;
            textEl.textContent = t('findCount') + ' ' + marked + '/' + total;
            // 0 is the widest digit: the room the count keeps at every number.
            countEl.dataset.room = (t('findCount') + ' ' + total + '/' + total).replace(/\d/g, '0');
            var done = !!(state && state.complete && total > 0);
            countEl.classList.toggle('complete', done);
            countEl.parentElement.classList.toggle('complete', done);
        }

        function syncObservationUIFromState() {
            if (!window.ARHotspots) return;
            renderObservationState(window.ARHotspots.getObservationState());
        }

        function initObservationTracker() {
            if (!window.ARHotspots) return;
            window.ARHotspots.subscribe(renderObservationState);
            syncObservationUIFromState();
        }

        // Hand off to the writing/report task: return to the in-app AR screen
        // for the current location (resume=ar) and signal index.html to open the
        // report form. Shared by the log's report CTA and the (suppressed)
        // overlay CTA.
        function goToReport() {
            var p = new URLSearchParams();
            p.set('resume', 'ar');
            if (currentScenario && currentScenario.id) p.set('scenario', currentScenario.id);
            p.set('location', String(currentLocation));
            if (currentLang) p.set('lang', currentLang);
            if (currentRole) p.set('role', currentRole);
            p.set('writing', '1');
            // Replaces rather than pushes — see leaveViewer() below.
            leaveViewer('index.html?' + p.toString(), 'report');
        }
        // Expose for the findings band's inline onclick (the script body is
        // wrapped, so a bare `function goToReport` is NOT global — same reason
        // goBackSmart / toggleLanguage are assigned to window).
        // The bare reference above still works for ctx.onReport.
        window.goToReport = goToReport;

        // ── Inspection Findings ─────────────────────────────────────────
        // The band turns each clue into an ASSESSED finding. It owns the focus
        // (which clue) + the student's verdicts; ARHotspots stays the source of
        // truth for "observed". A clue is observed once a verdict is LOGGED: the
        // verdict clicks the hidden .scene-hotspot to mark it, and "change"
        // clicks again to unmark — so the markers, dots, progress strip and
        // report gate all read one state. A marker tap (an AR ring via
        // ctx.onInspect, or a bare .scene-hotspot when no overlay runs) only
        // FOCUSES a clue; it does not mark it. The reading / observed / expected
        // and the judgment all arrive from the scene config via the overlay; the
        // diagnosis is never shown or stored (getObservationState can't see it).
        // Verdicts persist to localStorage so the report opens pre-filled.
        var Findings = (function () {
            var els = {};
            var active = null;          // focused clue id (null = idle)
            var meta = {};              // id -> { reading, observed, expected, judge, note } from onInspect
            var verdicts = {};          // id -> chosen option index (the student's call); persisted
            var wrongPick = null;       // finding-builder: index of a wrong word just tried on the active clue (null = none)
            // The card asks the two-option judgement FIRST; only the correct
            // call opens the Finding Builder below it, and only the correct
            // word then logs the observation. callOk holds step one for clues
            // still on step two (in memory: a logged verdict already implies
            // the right call, see callMade).
            var callOk = {};            // id -> index of the correct judgement option picked
            var wrongCall = null;       // index of a wrong judgement option just tried on the active clue (null = none)
            var locKey = null;
            var storeKey = null;
            var saveFailed = false;
            var booted = false;
            var subscribed = false;

            function $(id) { return document.getElementById(id); }

            function boot() {
                if (booted) return;
                els = {
                    band: $('inspection-findings'), eyebrow: $('fd-eyebrow'),
                    empty: $('fd-empty'), emptyText: $('fd-empty-text'),
                    card: $('fd-card'), vocab: $('fd-vocab'), reading: $('fd-reading'),
                    rlabel: $('fd-rlabel'), now: $('fd-now'), elabel: $('fd-elabel'), exp: $('fd-exp'),
                    q: $('fd-q'), opts: $('fd-opts'), logged: $('fd-logged'), nudge: $('fd-nudge'),
                    build: $('fd-build'),
                    clueHead: $('fd-clue-head'), back: $('fd-back'), backLbl: $('fd-back-lbl'), step: $('fd-step'),
                    go: $('fd-go'), goLbl: $('fd-go-lbl'), retry: $('fd-retry'),
                    report: $('fd-report'), reportLabel: $('fd-report-label'), prefill: $('fd-prefill'), reportNotes: $('fd-report-notes'),
                    spare: $('fd-spare')
                };
                if (!els.band) return;
                els.emptyIc = els.empty ? els.empty.querySelector('.micon') : null;
                els.goIc = els.go ? els.go.querySelector('.micon') : null;
                booted = true;
                if (els.back) els.back.addEventListener('click', toPicker);
                if (els.go) els.go.addEventListener('click', onGo);
                if (els.retry) els.retry.addEventListener('click', function () {
                    if (window.ARHotspots) window.ARHotspots.retrySave?.();
                    persistVerdicts(window.ARHotspots && window.ARHotspots.getObservationState());
                    render();
                });
                // The panel fits itself again when its room changes: a resize
                // or turn, a guide line arriving in its slot, late fonts.
                try {
                    window.addEventListener('resize', refit);
                    window.addEventListener('orientationchange', function () { setTimeout(refit, 250); });
                    var dock = $('cam-guide-dock');
                    // A line arriving, a line opening or folding (an open
                    // line pushes the findings down).
                    if (dock && typeof MutationObserver === 'function') new MutationObserver(onDock).observe(dock, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
                    // A camera notice, the collaboration nudge or the 3D
                    // view's hint coming or going in the flow under the slot.
                    if (typeof MutationObserver === 'function') new MutationObserver(refit).observe(els.band, { childList: true });
                    // Not document.fonts.ready: the font stylesheet arrives after
                    // this, so that promise is settled before any font is asked for.
                    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', refit);
                    // Safari never sends that event. The station's line and the
                    // question change size with their fonts, and not with refit(),
                    // so watching the two cannot go round.
                    if (typeof ResizeObserver === 'function') {
                        var late = new ResizeObserver(refit);
                        [badgeEl, els.q].forEach(function (el) { if (el) late.observe(el); });
                    }
                } catch (e) { /* the panel scrolls as before */ }
                // Re-render the report gate (and a focused card) on every
                // ARHotspots change — a logged verdict marks the clue, which
                // notifies here.
                if (window.ARHotspots && typeof window.ARHotspots.subscribe === 'function' && !subscribed) {
                    subscribed = true;
                    window.ARHotspots.subscribe(function () { if (booted) render(); });
                }
            }

            // From loadLocation. Reset focus + verdict store on a real location
            // (or role) change; a language flip keeps the same key, so the focus
            // and logged calls survive and just re-render in the new language.
            function setScene() {
                if (!booted) boot();
                if (!booted) return;
                var sid = (currentScenario && currentScenario.id) || '';
                var key = sid + '::' + currentLocation + '::' + (currentRole || '');
                if (key !== locKey) {
                    active = null; meta = {};
                    callOk = {}; wrongCall = null; wrongPick = null;
                    locKey = key;
                    storeKey = 'marsvet:findings:' + key;
                    saveFailed = false;
                    // Guest = fresh each attempt: drop any saved findings for the
                    // scene so the report draft starts empty (matching the cleared
                    // tap marks). A logged-in student resumes. Only on a real scene
                    // / role change — never on a language flip (same key).
                    if (window.ARHotspots && typeof window.ARHotspots.isGuest === 'function' && window.ARHotspots.isGuest()) {
                        try { obsStore().removeItem(storeKey); } catch (e) { }
                    }
                    verdicts = loadVerdicts();
                    // Re-hydrate meta from the scene config for any RESTORED
                    // verdicts (logged-in resume), so the report draft renders on a
                    // fresh load — meta is otherwise only filled when a clue is
                    // focused via the overlay's onInspect.
                    try {
                        var sc = window.AR_SCENES && window.AR_SCENES[sid] && window.AR_SCENES[sid][currentLocation];
                        var vis = sc && sc.visuals;
                        if (vis) Object.keys(verdicts).forEach(function (id) {
                            if (!meta[id] && vis[id]) {
                                var v = vis[id];
                                meta[id] = { reading: v.reading || null, observed: v.observed || null, expected: v.expected || null, judge: v.judge || null, note: v.note || null };
                            }
                        });
                    } catch (e) { /* scene config unavailable — non-fatal */ }
                }
                wireBareHotspots();
                render();
            }

            // Bare-scene fallback: with no AR overlay the .scene-hotspot dots are
            // the visible markers, so focus off their tap. No reading / judge is
            // available then (the overlay supplies those via ctx.onInspect), so
            // the card degrades to the observation prompt.
            function wireBareHotspots() {
                if (!wrapperEl) return;
                var nodes = wrapperEl.querySelectorAll('.scene-hotspot[data-hotspot-id]');
                for (var i = 0; i < nodes.length; i++) {
                    (function (node) {
                        if (node.__fdBound) return;
                        node.__fdBound = true;
                        node.addEventListener('click', function () {
                            focus({ id: node.getAttribute('data-hotspot-id') });
                        });
                    })(nodes[i]);
                }
            }

            // Public: a marker was tapped → focus that clue. info carries the id
            // and, when the overlay supplies it, the bilingual reading / observed
            // / expected / judge. Re-tapping the same marker re-focuses (never
            // idles). A bare {id} (synthetic click / bare scene) must NOT wipe
            // meta already captured from a richer overlay tap.
            function focus(info) {
                if (!booted || !info || !info.id) return;
                var freshClue = info.id !== active;
                // Count clue work as on-task activity. None of the
                // page's core interactions fed LivingStory's activity
                // clock, so 90 seconds of exactly the work the scene viewer exists
                // for (studying clues, logging findings) decayed timeOnTask
                // to intervention territory.
                try {
                    if (window.LivingStory && typeof window.LivingStory.noteActivity === 'function') {
                        window.LivingStory.noteActivity();
                    }
                } catch (e) { /* activity signal is best-effort */ }
                if (info.id !== active) { wrongPick = null; wrongCall = null; }   // new clue → clear any prior wrong-pick feedback
                active = info.id;
                var hasData = info.reading || info.observed || info.expected || info.judge || info.note;
                if (hasData || !meta[info.id]) {
                    meta[info.id] = {
                        reading: info.reading || null, observed: info.observed || null,
                        expected: info.expected || null, judge: info.judge || null, note: info.note || null
                    };
                }
                // Tapping a clue opens its finding task directly — the two-call
                // judgement, then the fill-the-gap cloze. The Stage-1 zoom/loupe was removed:
                // magnifying text & panel clues mangled them and added nothing
                // (a rejected approach in the implementation notes).
                render();
                // Camera view: a guide line open in the panel's slot folds to
                // its chip, so it does not sit over the card just opened.
                try {
                    if (window.dialogueSystem && typeof window.dialogueSystem.guideFold === 'function') window.dialogueSystem.guideFold();
                } catch (e) { /* the guide never blocks a clue */ }
                // The guide character's trigger-keyed hint for the clue
                // (js/guide-lines.js), once per clue: a bubble beside the
                // card, never over it.
                if (freshClue) {
                    try {
                        var guide = window.dialogueSystem;
                        if (guide && typeof guide.showHint === 'function') guide.showHint('hotspot:' + info.id);
                    } catch (e) { /* the guide never blocks a clue */ }
                }
            }

            function applyLang() {
                if (els.eyebrow) els.eyebrow.textContent = t('findH');
                if (els.reportLabel) els.reportLabel.textContent = t('findReport');
                if (els.backLbl) els.backLbl.textContent = t('findClues');
                // els.emptyText is state-dependent (idle prompt vs "all logged") — render() sets it.
            }

            function pick(v) {
                if (!v) return '';
                if (typeof v === 'string') return v;
                return v[currentLang] || v.en || v.el || '';
            }
            // The English task stays English in Greek mode
            // (docs/AR_SCENE_PLAYBOOK.md section 8): the Finding
            // Builder's word choices, the term and the finding sentence, also
            // as logged for the report. Its instructions, the definition that
            // serves as the clue, the feedback and the buttons follow the
            // language (otherwise the cloze would become a Greek exercise and the
            // findings be logged in Greek).
            function task(v) {
                if (!v) return '';
                if (typeof v === 'string') return v;
                return v.en || v[currentLang] || v.el || '';
            }
            function itemFor(snap, id) {
                var items = (snap && snap.items) || [];
                for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
                return null;
            }
            function isMarked(snap, id) { var it = itemFor(snap, id); return !!(it && it.marked); }
            // Toggle ARHotspots' marked state for a clue by clicking its hidden
            // .scene-hotspot (the public mark path; a 2nd click unmarks).
            function toggleHotspot(id) {
                if (!wrapperEl) return;
                var node = wrapperEl.querySelector('.scene-hotspot[data-hotspot-id="' + id + '"]');
                if (node) { try { node.click(); } catch (e) { } }
            }

            // localStorage: the student's verdicts, stored as a self-contained
            // record per clue (label / reading / observed / expected / question)
            // so the report page can pre-fill without the scene config. Never
            // stores the diagnosis. Read back as a plain id -> index map.
            // Same persistence backend as the tap marks (ARHotspots.obsStore):
            // one durable localStorage store for everyone. A guest's draft is
            // cleared by the per-entry guest removeItem in setScene above (and
            // by the teacher reset / consent wipe), not by a separate store.
            // Falls back to localStorage if ARHotspots is unavailable.
            function obsStore() {
                try {
                    if (window.ARHotspots && typeof window.ARHotspots.obsStore === 'function') return window.ARHotspots.obsStore();
                } catch (e) { }
                return window.localStorage;
            }
            function loadVerdicts() {
                try {
                    var raw = storeKey && obsStore().getItem(storeKey);
                    if (!raw) return {};
                    var obj = JSON.parse(raw) || {};
                    var out = {};
                    var f = obj.findings || {};
                    Object.keys(f).forEach(function (id) { if (f[id] && typeof f[id].verdict === 'number') out[id] = f[id].verdict; });
                    return out;
                } catch (e) { return {}; }
            }
            function persistVerdicts(snap) {
                if (!storeKey) return;
                try {
                    var findings = {};
                    Object.keys(verdicts).forEach(function (id) {
                        var idx = verdicts[id];
                        var m = meta[id] || {};
                        var j = m.judge || {};
                        // A cloze clue's verdict indexes the WORD bank; its
                        // call is the judgement option picked first (the
                        // correct one, or a verdict could not exist).
                        var callIdx = m.note
                            ? (Object.prototype.hasOwnProperty.call(callOk, id) ? callOk[id] : okIndex(j))
                            : idx;
                        var opt = (j.opts && j.opts[callIdx]) || null;
                        var item = itemFor(snap, id);
                        findings[id] = {
                            verdict: idx,
                            // The assembled professional finding sentence (note
                            // clues) or "<term> — <call>" (judge clues). Stored so
                            // the report page can show the student their logged
                            // observations without loading the AR scene config.
                            text: findingText(id, snap) || '',
                            label: opt ? opt.label : null,
                            anomaly: opt ? !!opt.ok : null,
                            question: j.q || null,
                            vocab: (item && item.vocabularyLink) || '',
                            // The word the Finding Builder taught ({en, el}),
                            // so the review before sending can count it when
                            // the report uses it (app.js _vocabularyUsed).
                            term: (m.note && m.note.term) || null,
                            reading: m.reading || null,
                            observed: m.observed || null,
                            expected: m.expected || null
                        };
                    });
                    obsStore().setItem(storeKey, JSON.stringify({
                        scenario: (currentScenario && currentScenario.id) || '',
                        location: currentLocation, role: currentRole || '',
                        updatedAt: Date.now(), findings: findings
                    }));
                    saveFailed = false;
                } catch (e) { saveFailed = true; }
            }

            // Record the verdict + mark the clue observed (once). Reached only
            // through a CORRECT answer: the right judgement on a judgement-only
            // clue, or the right word once the right call opened the Finding
            // Builder (pickCall / pickWord). A wrong answer returns feedback and
            // logs nothing, so a green marker means the observation is right.
            function logVerdict(idx) {
                if (active == null) return;
                verdicts[active] = idx;
                var snap = window.ARHotspots && window.ARHotspots.getObservationState();
                if (!isMarked(snap, active)) toggleHotspot(active);     // mark observed
                persistVerdicts(window.ARHotspots && window.ARHotspots.getObservationState());
                render();
            }
            // Re-open a logged call → drop the verdict + unmark the clue (mirrors
            // the reference: "change" un-observes, so markers / progress / gate
            // stay in lockstep). The student then makes the call again.
            function changeVerdict() {
                if (active == null) return;
                var had = focusInCard();
                delete verdicts[active];
                // Back to step one: the observation is the judgement AND the
                // finding, so re-opening it re-asks both.
                delete callOk[active]; wrongCall = null; wrongPick = null;
                var snap = window.ARHotspots && window.ARHotspots.getObservationState();
                if (isMarked(snap, active)) toggleHotspot(active);      // unmark
                persistVerdicts(window.ARHotspots && window.ARHotspots.getObservationState());
                render();
                if (had) refocus('.fd-opt, .fd-word');
            }

            // Finding Builder — step two of the card. A clue's `note` drives an
            // ESP language micro-task under the judgement: the key term withheld,
            // its definition as the clue, and a professional finding sentence
            // with ONE blank the student completes from a three-word bank. The
            // CORRECT word logs the completed sentence as the finding (and marks
            // the clue); a wrong word gets the feedback authored for it and does
            // NOT log — formative, guiding the student to the right sentence.
            function buildSentence(note, idx) {
                var o = note.options && note.options[idx];
                return task(note.pre) + (o ? task(o.word) : '') + task(note.post);
            }
            function renderBuild(m, judged) {
                var note = m.note;
                // Hide the target word until it's solved: a real cloze, not a
                // matching game. Before solving, the DEFINITION is the clue and
                // neither the chip nor the sentence shows the answer; once the
                // right word is chosen the term is revealed and the finding logs.
                els.vocab.textContent = judged ? task(note.term) : (currentLang === 'el' ? 'συμπλήρωσε' : 'fill in');
                clear(els.build);
                // Section label, so the card reads as the pair the design
                // describes: the judgement above, the Finding Builder below.
                // It also names the #fd-build group for a screen reader.
                var bh = document.createElement('div'); bh.className = 'fd-build-h'; bh.id = 'fd-build-h';
                bh.textContent = t('findBuilder');
                els.build.appendChild(bh);
                els.build.setAttribute('aria-labelledby', 'fd-build-h');
                var gl = document.createElement('div'); gl.className = 'fd-gloss';
                if (judged) {
                    var glb = document.createElement('b'); glb.lang = 'en'; glb.textContent = task(note.term);
                    gl.appendChild(glb); gl.appendChild(document.createTextNode(' — ' + pick(note.gloss)));
                } else {
                    gl.appendChild(document.createTextNode(
                        currentLang === 'el' ? 'Διάλεξε τη λέξη που σημαίνει: «' + pick(note.gloss) + '»'
                            : 'Choose the word that means: “' + pick(note.gloss) + '”'));
                }
                els.build.appendChild(gl);
                var s = document.createElement('div'); s.className = 'fd-sentence'; s.lang = 'en';
                s.appendChild(document.createTextNode(task(note.pre)));
                var blank = document.createElement('span');
                if (judged) { blank.className = 'fd-blank filled'; blank.textContent = task((note.options[verdicts[active]] || {}).word); }
                else { blank.className = 'fd-blank'; blank.textContent = ' ______ '; }
                s.appendChild(blank);
                s.appendChild(document.createTextNode(task(note.post)));
                els.build.appendChild(s);
                if (!judged) {
                    var wrap = document.createElement('div'); wrap.className = 'fd-words'; wrap.lang = 'en';
                    optionOrder((note.options || []).length, 'cloze').forEach(function (i) {
                        var o = note.options[i];
                        var b = document.createElement('button'); b.type = 'button'; b.className = 'fd-word'; b.lang = 'en';
                        b.setAttribute('data-i', String(i));   // the authored index: what is logged
                        b.textContent = task(o.word);
                        if (wrongPick === i) {
                            b.className += ' wrong';   // keep the tried-wrong word flagged
                            b.setAttribute('aria-describedby', 'fd-bhint');   // …and described by its feedback
                        }
                        b.addEventListener('click', function () { pickWord(i); });
                        wrap.appendChild(b);
                    });
                    els.build.appendChild(wrap);
                    if (wrongPick != null) {
                        // The gloss line above just repeats the meaning the hint is
                        // about to give, so hide it once feedback shows — that keeps
                        // the whole card (sentence + options + hint) on one phone
                        // screen without scrolling.
                        gl.style.display = 'none';
                        // Error-specific feedback: why THAT word is wrong (authored
                        // per distractor as options[i].why), else a non-circular
                        // redirect to the meaning being sought — never a bare
                        // restatement of the answer's gloss.
                        var wo = (note.options || [])[wrongPick] || {};
                        var why = wo.why ? pick(wo.why) : '';
                        var h = document.createElement('div'); h.className = 'fd-bhint show'; h.id = 'fd-bhint';
                        var word = document.createElement('span'); word.lang = 'en'; word.textContent = task(wo.word);
                        h.textContent = why ? '✗ ' : (currentLang === 'el' ? '✗ «' : '✗ “');
                        h.appendChild(word);
                        h.appendChild(document.createTextNode(why ? ' — ' + why : (currentLang === 'el'
                            ? '» δεν ταιριάζει εδώ. Ψάξε τη λέξη που σημαίνει «' + pick(note.gloss) + '».'
                            : '” doesn’t fit here. Look for the word that means “' + pick(note.gloss) + '”.')));
                        els.build.appendChild(h);
                    }
                } else {
                    var done = document.createElement('div'); done.className = 'fd-built-done';
                    var ic = document.createElement('span'); ic.className = 'micon micon-check'; ic.setAttribute('aria-hidden', 'true');
                    done.appendChild(ic);
                    done.appendChild(document.createTextNode(' ' + (currentLang === 'el' ? 'Καταγράφηκε στην αναφορά' : 'Logged to the report')));
                    var chg = document.createElement('button'); chg.type = 'button'; chg.className = 'fd-change'; chg.textContent = t('change');
                    chg.addEventListener('click', changeVerdict);
                    done.appendChild(chg);
                    els.build.appendChild(done);
                }
                els.build.classList.add('show');
            }
            function pickWord(i) {
                var m = meta[active] || {}; var note = m.note; if (!note || !note.options || !note.options[i]) return;
                if (hasJudge(m) && !callMade(active, m)) return;   // the judgement comes first
                var had = focusInCard();
                var ok = !!note.options[i].ok;
                logAttempt('cloze', i, ok);
                if (ok) { wrongPick = null; logVerdict(i); if (had) focusAfterLog(); }
                else { wrongPick = i; render(); if (had) refocus('.fd-word', i); }
            }

            // ── Step one: the two-option professional judgement ───────────
            function hasJudge(m) { var j = m && m.judge; return !!(j && j.q && j.opts && j.opts.length); }
            function hasNote(m) { return !!(m && m.note && m.note.options && m.note.options.length); }
            function okIndex(j) {
                var opts = (j && j.opts) || [];
                for (var i = 0; i < opts.length; i++) if (opts[i] && opts[i].ok) return i;
                return -1;
            }
            // Has the clue's correct call been made? A logged verdict on a
            // cloze clue implies it — no other path reaches the word bank — so
            // a finding restored from storage shows its call as made.
            function callMade(id, m) {
                if (Object.prototype.hasOwnProperty.call(callOk, id)) return true;
                return !!(hasNote(m) && Object.prototype.hasOwnProperty.call(verdicts, id));
            }
            // A judgement option picked. Wrong → the feedback authored for that
            // option (or the general "compare it" nudge), nothing logged. Right
            // → the Finding Builder opens below it on the same card; on a
            // judgement-only clue the call itself is the finding and logs.
            function pickCall(i) {
                if (active == null) return;
                var m = meta[active] || {}; var j = m.judge;
                if (!j || !j.opts || !j.opts[i]) return;
                var had = focusInCard();
                var ok = !!j.opts[i].ok;
                logAttempt('judgement', i, ok);
                if (!ok) { wrongCall = i; render(); if (had) refocus('.fd-opt', i); return; }
                wrongCall = null;
                callOk[active] = i;
                if (hasNote(m)) { wrongPick = null; render(); if (had) refocus('.fd-word'); return; }
                logVerdict(i);
                if (had) focusAfterLog();
            }
            // Research telemetry: every answer on the card, step and outcome,
            // so the judgement leaves a trace as well as the logged
            // observation (hotspot_tap, via the mark). Never the diagnosis.
            function logAttempt(step, choice, correct) {
                try {
                    if (!window.LA || typeof window.LA.logEvent !== 'function') return;
                    var snap = window.ARHotspots && window.ARHotspots.getObservationState();
                    window.LA.logEvent('finding_attempt', {
                        locationKey: (snap && snap.locationKey) || null,
                        hotspotId: active,
                        step: step,                 // 'judgement' | 'cloze'
                        choice: choice,             // option index as authored
                        correct: !!correct,
                        scenario: (currentScenario && currentScenario.id) || null,
                        location: currentLocation, role: currentRole, condition: currentCondition
                    });
                } catch (e) { /* analytics must never break the card */ }
            }
            // Keyboard and screen-reader continuity: a re-render replaces the
            // button that was just pressed, which would drop focus to <body>.
            // When focus was on the card, put it back on the control that
            // carries on from the answer.
            function focusInCard() {
                try { var a = document.activeElement; return !!(a && els.card && els.card.contains(a)); }
                catch (e) { return false; }
            }
            // The option with authored index i (its data-i: the options show
            // in their shuffled order), or the first one shown.
            function refocus(sel, i) {
                try {
                    var nodes = els.card.querySelectorAll(sel);
                    var n = null;
                    if (i != null) {
                        for (var k = 0; k < nodes.length; k++) {
                            if (nodes[k].getAttribute && nodes[k].getAttribute('data-i') === String(i)) { n = nodes[k]; break; }
                        }
                    }
                    if (!n) n = nodes[0];
                    if (n && typeof n.focus === 'function') { n.focus(); return true; }
                } catch (e) { }
                return false;
            }
            // A clue's options in their fixed shuffled order (js/option-order.js):
            // authored indices in display order (the right option does not always
            // come first). The key
            // is [scenarioId, locationId, clueId, part], part 'call' or 'cloze',
            // so the order is the same on every visit and device; without the
            // module, the authored order.
            function optionOrder(count, part) {
                var O = window.MarsOptionOrder;
                if (!O || typeof O.permutation !== 'function' || typeof O.key !== 'function') {
                    var same = []; for (var i = 0; i < count; i++) same.push(i);
                    return same;
                }
                var sid = (currentScenario && currentScenario.id) || '';
                var sc = window.AR_SCENES && window.AR_SCENES[sid] && window.AR_SCENES[sid][currentLocation];
                var loc = ((currentScenario && currentScenario.locations) || [])[currentLocation] || {};
                var locId = (sc && sc.locationId) || loc.id || String(currentLocation);
                return O.permutation(count, O.key((sc && sc.scenarioId) || sid, locId, active, part));
            }
            function focusAfterLog() {
                if (els.go && els.go.classList.contains('show')) { try { els.go.focus(); return; } catch (e) { } }
                refocus('.fd-change', 0);
            }
            // The completed finding for a clue, or '' if not yet logged. A `note`
            // clue yields the assembled professional sentence; a judgment-only clue
            // (no note authored yet) falls back to "<term> — <call>" so the row
            // still fills. Observation-level only — never the cause/diagnosis.
            function findingText(id, snap) {
                if (!Object.prototype.hasOwnProperty.call(verdicts, id)) return '';
                var m = meta[id] || {};
                if (m.note) return buildSentence(m.note, verdicts[id]);
                if (m.judge && m.judge.opts) {
                    var o = m.judge.opts[verdicts[id]] || {};
                    var item = itemFor(snap, id);
                    var term = (item && item.vocabularyLink) || (item && pick(item.label)) || id;
                    return term + ' — ' + pick(o.label);
                }
                return '';
            }
            // Always-present "Location report" sheet. Every role-visible clue gets a
            // numbered row: a dashed placeholder while pending (the focused one amber),
            // the assembled finding sentence once logged. The sheet fills the band as the
            // student works — the scene → decide → report payoff in place. (The
            // production report reuses the measured writing pipeline; the sheet is the
            // in-scene draft that pre-fills it.)
            // The numbered AR rings sort by the scene config's
            // visuals.order, but the findings band numbered clues by DATA
            // order — so ring 3 opened "CLUE 4 OF 5" and the report draft
            // listed findings under different numbers than the rings on
            // screen (8 locations disagree). The band's consumers now walk
            // ring order; the fallback (no scene config registered) keeps
            // data order, which is exactly when the data-order-numbered
            // bare-scene dots are visible instead of rings. ARHotspots'
            // own item order is untouched — it feeds analytics payloads and
            // the bare-dot numbering, which must keep data order.
            function orderedItems(snap) {
                var items = (snap && snap.items) || [];
                try {
                    var sid = (currentScenario && currentScenario.id) || '';
                    var sc = window.AR_SCENES && window.AR_SCENES[sid] && window.AR_SCENES[sid][currentLocation];
                    var vis = sc && sc.visuals;
                    if (vis && items.every(function (it) { return vis[it.id] && typeof vis[it.id].order === 'number'; })) {
                        return items.slice().sort(function (a, b) { return vis[a.id].order - vis[b.id].order; });
                    }
                } catch (e) { /* fall through to data order */ }
                return items;
            }

            function renderReportPreview(snap) {
                if (!els.reportNotes) return;
                // Required clues + any OPTIONAL clue the student actually answered —
                // so the draft never shows an empty "pending" row for an unobserved
                // bonus clue (which read as "the report has a clue not answered"),
                // yet still credits a bonus finding once it is logged.
                var items = orderedItems(snap);
                clear(els.reportNotes);
                if (!items.length) { els.reportNotes.classList.remove('show'); return; }
                var h = document.createElement('h4');
                h.textContent = (currentLang === 'el' ? 'Αναφορά σταθμού — προσχέδιο' : 'Station report — draft');
                els.reportNotes.appendChild(h);
                var rows = document.createElement('div'); rows.className = 'fd-rows';
                items.forEach(function (it, n) {
                    var text = findingText(it.id, snap);
                    var row = document.createElement('div');
                    row.className = 'fd-row ' + (text ? 'done' : 'pending') + (it.id === active && !text ? ' active' : '');
                    var rn = document.createElement('span'); rn.className = 'fd-rn'; rn.textContent = (n + 1) + '.';
                    var rt = document.createElement('span'); rt.className = 'fd-rtext'; rt.textContent = text || ' ';
                    if (text && meta[it.id] && meta[it.id].note) rt.lang = 'en';
                    row.appendChild(rn); row.appendChild(rt); rows.appendChild(row);
                });
                els.reportNotes.appendChild(rows);
                els.reportNotes.classList.add('show');
            }

            // One dot per required clue; green once observed (verdict logged).
            function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }

            // ── Staged-flow helpers ───────────────────────────────────────
            function setEmptyIcon(name) { if (els.emptyIc) els.emptyIc.className = 'micon ' + name; }
            function setGoIcon(name) { if (els.goIc) els.goIc.className = 'micon ' + name; }

            // Back to the idle "tap a clue" picker (the scene's markers ARE the picker).
            function toPicker() { active = null; wrongPick = null; wrongCall = null; render(); }

            // Full focus() payload for a clue: prefer meta already captured from a
            // richer overlay tap; otherwise hydrate reading / observed / expected /
            // judge / note straight from the scene config so a clue reached via
            // "Next clue" (never tapped) still renders its real finding task instead
            // of a bare, degraded card.
            function infoFor(id) {
                var info = { id: id };
                var m = meta[id];
                if (m && (m.reading || m.observed || m.expected || m.judge || m.note)) {
                    info.reading = m.reading; info.observed = m.observed; info.expected = m.expected;
                    info.judge = m.judge; info.note = m.note; return info;
                }
                try {
                    var sid = (currentScenario && currentScenario.id) || '';
                    var sc = window.AR_SCENES && window.AR_SCENES[sid] && window.AR_SCENES[sid][currentLocation];
                    var v = sc && sc.visuals && sc.visuals[id];
                    if (v) { info.reading = v.reading || null; info.observed = v.observed || null; info.expected = v.expected || null; info.judge = v.judge || null; info.note = v.note || null; }
                } catch (e) { /* scene config unavailable — card degrades to the prompt */ }
                return info;
            }

            // The next REQUIRED clue (after `fromId`, wrapping) with no logged verdict
            // yet — the required set is what the header's count and the report gate
            // both track, so "Next clue" walks the same set. Returns a focus() payload,
            // or null once every required clue is judged.
            function nextRequiredUnjudged(fromId) {
                var snap = window.ARHotspots && window.ARHotspots.getObservationState();
                // Ring order — "Next clue" must walk the numbers on screen.
                var items = orderedItems(snap);
                if (!items.length) return null;
                var start = -1;
                for (var i = 0; i < items.length; i++) { if (items[i].id === fromId) { start = i; break; } }
                for (var k = 1; k <= items.length; k++) {
                    var it = items[(start + k) % items.length];
                    if (it && !Object.prototype.hasOwnProperty.call(verdicts, it.id)) return infoFor(it.id);
                }
                return null;
            }

            // "Next clue": jump straight to the next required clue still needing a
            // finding rather than dumping back to the idle "tap a clue" prompt (which
            // read as "leads nowhere"). Falls back to the idle picker only once every
            // required clue is judged — there the docked report CTA takes over.
            function onGo() {
                if (active == null) return;
                if (!Object.prototype.hasOwnProperty.call(verdicts, active)) return;
                var had = focusInCard();
                var next = nextRequiredUnjudged(active);
                if (next) focus(next); else toPicker();
                if (had && next) refocus('.fd-opt, .fd-word');
                // Camera view: open the next clue on the card too, so the
                // zoom shows the clue the card asks about (and closes the
                // last one when every clue is judged). A no-op elsewhere.
                try {
                    if (window.AROverlay && typeof window.AROverlay.cameraPin === 'function') window.AROverlay.cameraPin(next ? next.id : null);
                } catch (e) { /* the card still works without the zoom */ }
            }

            // The task on a focused clue's card: the two-option professional
            // judgement FIRST, then — once the correct call is made on a clue
            // that authors a `note` — the Finding Builder cloze below it, on the
            // same card. A wrong call shows the feedback authored for that
            // option (`why`), else the general "compare it" nudge, and logs
            // nothing. A judgement with no `note` (teacher-authored / not yet
            // fully authored) logs on the right call itself; a `note` with no
            // judgement goes straight to the cloze; neither → the observation
            // prompt.
            function renderJudgment(m, item, judged) {
                var j = hasJudge(m) ? m.judge : null;
                var cloze = hasNote(m);
                var made = j ? (judged || callMade(active, m)) : true;
                var onCloze = cloze && made;
                // Reading line only when the scene actually authored a reading /
                // observed / expected — otherwise (custom scenes, bare-scene
                // fallback: no meta at all) the row rendered as a dashes-only
                // "OBSERVED — · EXPECTED —", an empty state that read as broken.
                // It frames the judgement; once the cloze shows, the finding
                // sentence carries the reading, so the line steps aside and the
                // card stays on one phone screen.
                var hasReading = !!(pick(m.reading) || pick(m.observed) || pick(m.expected));
                els.reading.style.display = (hasReading && !onCloze) ? '' : 'none';
                els.vocab.textContent = cloze
                    ? (judged ? task(m.note.term) : (currentLang === 'el' ? 'συμπλήρωσε' : 'fill in'))
                    : ((item && item.vocabularyLink) || (item && pick(item.label)) || active);
                if (hasReading) {
                    els.rlabel.textContent = t('cmpObs');
                    els.now.textContent = pick(m.reading) || pick(m.observed) || '—';
                    els.elabel.textContent = t('cmpExp');
                    els.exp.textContent = pick(m.expected) || '—';
                }
                els.opts.classList.remove('show'); clear(els.opts);
                els.logged.classList.remove('show'); els.logged.classList.remove('is-call'); clear(els.logged);
                els.nudge.classList.remove('show'); els.nudge.textContent = '';
                if (j && !made) {
                    // Step one: the question and the two calls.
                    els.q.style.display = 'block';
                    els.q.textContent = pick(j.q);
                    optionOrder(j.opts.length, 'call').forEach(function (i) {
                        var o = j.opts[i];
                        var b = document.createElement('button');
                        b.type = 'button'; b.className = 'fd-opt' + (wrongCall === i ? ' wrong' : '');
                        b.setAttribute('data-i', String(i));   // the authored index: what is logged
                        b.textContent = pick(o.label);
                        // The flagged option is described by its feedback, so a
                        // screen reader landing on it hears why.
                        if (wrongCall === i) b.setAttribute('aria-describedby', 'fd-nudge');
                        b.addEventListener('click', function () { pickCall(i); });
                        els.opts.appendChild(b);
                    });
                    els.opts.classList.add('show');
                    if (wrongCall != null) {
                        var wo = j.opts[wrongCall] || {};
                        var why = wo.why ? pick(wo.why) : '';
                        els.nudge.textContent = why ? ('✗ ' + why) : t('findNudge');
                        els.nudge.classList.add('show');
                    }
                } else if (j && cloze) {
                    // Step one done: the call stays on the card as a compact
                    // line above the Finding Builder.
                    var ci = Object.prototype.hasOwnProperty.call(callOk, active) ? callOk[active] : okIndex(j);
                    var co = j.opts[ci] || {};
                    els.q.style.display = 'none';
                    var callEl = document.createElement('span');
                    callEl.className = 'fd-verdict';
                    var cic = document.createElement('span'); cic.className = 'micon micon-check'; cic.setAttribute('aria-hidden', 'true');
                    callEl.appendChild(cic);
                    // One inline run, so the question and the call wrap as a sentence.
                    var ct = document.createElement('span');
                    ct.appendChild(document.createTextNode(pick(j.q) + ' '));
                    var cb = document.createElement('b'); cb.textContent = pick(co.label); ct.appendChild(cb);
                    callEl.appendChild(ct);
                    els.logged.appendChild(callEl);
                    els.logged.classList.add('show');
                    els.logged.classList.add('is-call');
                } else if (j) {
                    // A judgement-only clue, logged: the call is the finding.
                    var o = j.opts[verdicts[active]] || {};
                    els.q.style.display = 'block';
                    els.q.textContent = pick(j.q);
                    var verdictEl = document.createElement('span');
                    verdictEl.className = 'fd-verdict';
                    var ic = document.createElement('span'); ic.className = 'micon micon-check'; ic.setAttribute('aria-hidden', 'true');
                    verdictEl.appendChild(ic);
                    verdictEl.appendChild(document.createTextNode(' ' + t('logged') + ': '));
                    var strong = document.createElement('b'); strong.textContent = pick(o.label); verdictEl.appendChild(strong);
                    var chg = document.createElement('button');
                    chg.type = 'button'; chg.className = 'fd-change'; chg.textContent = t('change');
                    chg.addEventListener('click', changeVerdict);
                    els.logged.appendChild(verdictEl); els.logged.appendChild(chg);
                    els.logged.classList.add('show');
                    // Only a draft saved before the right-call rule can hold a
                    // wrong call here; it keeps its nudge.
                    if (!o.ok) { els.nudge.textContent = t('findNudge'); els.nudge.classList.add('show'); }
                } else if (!cloze) {
                    var prompt = item && pick(item.observationPrompt);
                    els.q.textContent = prompt || '';
                    els.q.style.display = prompt ? 'block' : 'none';
                } else {
                    els.q.style.display = 'none';
                }
                if (onCloze) renderBuild(m, judged);
                else { els.build.classList.remove('show'); clear(els.build); }
            }

            // One screen at a time: idle picker → the clue's finding task → next.
            // No zoom step, no long scroll, no always-on report button.
            function render() {
                if (!booted) return;
                applyLang();
                var snap = window.ARHotspots && window.ARHotspots.getObservationState();
                // Ring order — the breadcrumb's "CLUE n OF m" must agree with
                // the numbered ring the student just tapped.
                var items = orderedItems(snap);
                var ready = !!(snap && snap.complete && snap.total > 0);
                if (els.retry) {
                    var retry = saveFailed || !!(snap && snap.saveFailed);
                    els.retry.classList.toggle('show', retry);
                    els.retry.textContent = retry ? t('findRetry') : '';
                }

                // ── IDLE / picker — nothing focused (the scene's markers are the picker)
                if (active == null) {
                    els.card.classList.remove('show');
                    els.clueHead.classList.remove('show');
                    els.empty.classList.remove('hidden');
                    if (ready) {
                        // every clue judged → calm confirmation + the report draft + CTA
                        els.empty.classList.add('done');
                        setEmptyIcon('micon-check');
                        // A role without the cause adds the line (the
                        // collaboration nudge) the overlay no longer puts over the scene: one place, in the panel.
                        var ov = window.AROverlay && window.AROverlay._state;
                        var share = !!(ov && ov.active && ov.faults && ov.faults.length && !ov.hasRoot);
                        els.emptyText.textContent = t('findAllDone') + (share ? ' ' + t('findShare') : '');
                        renderReportPreview(snap);
                        els.report.classList.add('ready');
                        els.prefill.textContent = t('findPrefill');
                    } else {
                        els.empty.classList.remove('done');
                        setEmptyIcon('micon-target');
                        // The cards of a teacher's scene ask nothing: there is only a text to read.
                        var asks = !items.length || items.some(function (it) { var c = infoFor(it.id); return hasJudge(c) || hasNote(c); });
                        els.emptyText.textContent = t(asks ? 'findEmpty' : 'findEmptyRead');
                        if (els.reportNotes) els.reportNotes.classList.remove('show');
                        els.report.classList.remove('ready');
                        els.prefill.textContent = '';
                    }
                    fitPanel();
                    keepActionInView();
                    return;
                }

                // ── A clue is focused — show the card, hide idle + the docked CTA
                els.empty.classList.add('hidden');
                els.empty.classList.remove('done');
                els.card.classList.add('show');
                els.clueHead.classList.add('show');
                if (els.reportNotes) els.reportNotes.classList.remove('show');
                var item = itemFor(snap, active);
                var m = meta[active] || {};
                var judged = Object.prototype.hasOwnProperty.call(verdicts, active);
                // Dock the report CTA on a focused screen ONLY when the active clue is
                // already judged (e.g. just after the final required clue is logged).
                // Never float "Begin inspection report" over a clue whose finding is
                // still unanswered — that read as "the report appeared with a clue
                // not answered". The numbered draft stays on the idle screen.
                els.report.classList.toggle('ready', ready && judged);
                els.prefill.textContent = (ready && judged) ? t('findPrefill') : '';

                // breadcrumb — position within the REQUIRED set (what the count +
                // report gate track). An optional bonus clue (tapped from the scene,
                // not in that set) shows a bare "CLUE" label — no misleading "X of N".
                var pos = -1; for (var i = 0; i < items.length; i++) { if (items[i].id === active) { pos = i; break; } }
                // CSS uppercases the label, not JS: String.toUpperCase keeps the
                // Greek tonos ("ΣΤΟΙΧΕΊΟ"), which is a misspelling — Greek
                // all-caps drops it. text-transform applies the
                // locale-correct rule (the same fix login-i18n.js:828
                // documents for the task badge).
                els.step.style.textTransform = 'uppercase';
                els.step.textContent = (pos >= 0
                    ? (t('findClue') + ' ' + (pos + 1) + ' ' + t('findOf') + ' ' + (items.length || 1))
                    : t('findClue'));

                // ── the finding task: the two-call judgement, then the cloze ──
                renderJudgment(m, item, judged);

                // in-card "Next clue" only when a finding is logged AND clues remain;
                // once the report unlocks, the docked "Begin inspection report" takes over.
                if (judged && !ready) {
                    els.go.classList.add('is-next');
                    els.goLbl.textContent = t('findNext');
                    setGoIcon('micon-arrow-right');
                    els.go.classList.add('show');
                } else {
                    els.go.classList.remove('show');
                }
                fitPanel();
                keepActionInView();
            }

            // The step to act on stays in sight, and so does what it asks:
            // the panel scrolls, only as far as it must, to the word hint, the
            // words, "Next clue", the calls or the report button, never so far
            // that the question over the calls (or the sentence over the
            // words) leaves the top. On a phone the third word sat under the
            // panel's bottom edge; in Safari on an iPhone the question, then
            // the fill-the-gap card's top, went up under the guide's slot.
            // The panel scrolls as one, the slot with the rest, and in whole
            // pieces: its top edge comes to rest at the panel's top or just
            // under the guide's slot, a notice, the idle line, the card or the
            // draft, and only in a card taller than the panel under one of the
            // card's lines. So nothing is cut in half at the top, and as much
            // as fits stays in sight above the step.
            function keepActionInView() {
                try {
                    var band = els.band;
                    if (!band || typeof band.getBoundingClientRect !== 'function') return;
                    spare(0);
                    var shown = function (el) { return !!(el && el.offsetParent); };
                    var target = null, prompt = null, lead = null;
                    if (active == null) {
                        // Every clue logged: the report button, under the draft.
                        if (els.report.classList.contains('ready')) target = els.report;
                    } else {
                        target = els.build.querySelector('.fd-bhint') || els.build.querySelector('.fd-words')
                            || (els.go.classList.contains('show') ? els.go : null)
                            || (els.opts.classList.contains('show')
                                // …and after a wrong call, the reason under it.
                                ? (els.nudge.classList.contains('show') ? els.nudge : els.opts) : null)
                            || (els.report.classList.contains('ready') ? els.report : null);
                        // What the step asks: the question over the calls, the
                        // sentence over the words or their hint; and the line
                        // that leads into it, the reading over the question,
                        // the definition over the sentence.
                        if (target === els.opts || target === els.nudge) { prompt = els.q; lead = els.reading; }
                        else if (target && target !== els.go && target !== els.report) {
                            prompt = els.build.querySelector('.fd-sentence'); lead = els.build.querySelector('.fd-gloss');
                        }
                    }
                    // Nothing to act on (the idle line): the panel from its top.
                    if (shown(els.retry) && (!target || target === els.go || target === els.report)) target = els.retry;
                    if (!shown(target)) { if (active == null) band.scrollTop = 0; return; }
                    if (!shown(prompt)) prompt = null;
                    if (!prompt || !shown(lead)) lead = null;
                    // Where an element starts and ends in the panel's scroll.
                    var box = band.getBoundingClientRect();
                    var from = function (el) { return el.getBoundingClientRect().top - box.top - band.clientTop + band.scrollTop; };
                    var to = function (el) { return el.getBoundingClientRect().bottom - box.top - band.clientTop + band.scrollTop; };
                    var view = band.clientHeight;
                    // The first line to keep in sight: the lead when the whole
                    // step fits the panel, else the prompt.
                    var first = prompt || target;
                    if (lead && to(target) - from(lead) <= view - 8) first = lead;
                    var least = to(target) + 4 - view;   // the step to act on in sight
                    var most = from(first) - 2;           // the first line still in sight
                    var stops = [0];
                    var pieces = band.querySelectorAll(':scope > :not(.fd-main):not(.fd-report):not(.fd-spare), .fd-body > *, .fd-report-notes, #fd-card > *, #fd-build > *');
                    for (var i = 0; i < pieces.length; i++) {
                        if (shown(pieces[i]) && getComputedStyle(pieces[i]).position !== 'absolute') stops.push(to(pieces[i]));
                    }
                    var at = -1;
                    stops.forEach(function (s) { if (s >= least && s <= most && (at < 0 || s < at)) at = s; });
                    // A card taller than the panel, with no line to rest under:
                    // as far as the step needs, the first line kept.
                    if (at < 0) at = Math.max(0, Math.min(least, most));
                    // Resting under the guide's slot can take more scroll than
                    // the findings give (a short step that just overruns the
                    // panel): the room under them makes up the rest, so the
                    // slot goes out of sight whole, never cut.
                    var max = band.scrollHeight - band.clientHeight;
                    if (at > max) spare(Math.ceil(at - max));
                    band.scrollTop = Math.round(at);
                } catch (e) { /* never in the card's way */ }
            }
            function spare(h) {
                if (els.spare) els.spare.style.height = h > 0 ? h + 'px' : '';
            }

            // A panel too short for what it shows gets .fd-tight (see the
            // CSS), measured in the full layout every time, so the class
            // never flips back and forth. On every render, a resize or turn,
            // and a guide line arriving in its slot.
            function fitPanel() {
                try {
                    var band = els.band;
                    if (!band) return;
                    spare(0);
                    band.classList.remove('fd-tight');
                    if (band.scrollHeight > band.clientHeight + 1) band.classList.add('fd-tight');
                } catch (e) { /* the panel scrolls as before */ }
            }
            function refit() {
                if (!booted) return;
                fitPanel();
                keepActionInView();
                // A control reached with the keyboard stays in sight: a guide
                // line or the web font that came late scrolled "Change" away
                // from under the focus, at double text size.
                try {
                    var on = document.activeElement;
                    if (on && els.band.contains(on) && on.matches(':focus-visible')) on.scrollIntoView({ block: 'nearest' });
                } catch (e) { /* the step is in sight */ }
            }
            // The guide's slot changed: a line arriving, folding, or opening.
            // A line the student opens stays in sight, whole: the panel goes
            // back to its top, where the slot is, and the step waits under
            // it, in the flow (folding the line brings the step back up).
            var lineOpen = false;
            function onDock() {
                if (!booted) return;
                var dock = $('cam-guide-dock');
                var open = !!(dock && dock.querySelector('.gd-open'));
                var opened = open && !lineOpen;
                lineOpen = open;
                if (!opened) { refit(); return; }
                fitPanel();
                els.band.scrollTop = 0;
            }

            return { boot: boot, setScene: setScene, focus: focus, toPicker: toPicker };
        })();
        window.Findings = Findings;

        // ── A station change inside the page ──
        // Go to a specific location (clamped to range). No control in the AR
        // view calls it: Next and Previous are on the station
        // page, so the student reads each station's role card before its
        // scene (Next here would skip it, and with it the jigsaw's own piece).
        // window.nextLocation below stays the page's one way to change
        // station in place, which the browser tests use. The camera demo,
        // which has no station page, also calls it: a card of the scenario's
        // other station, seen by the camera, opens that station
        // (openCardStation).
        function goToLocation(index) {
            if (!locations.length) return;
            var from = currentLocation;
            currentLocation = Math.max(0, Math.min(locations.length - 1, index));
            if (window.decisionSystem) window.decisionSystem.locationIndex = currentLocation;
            if (currentLocation !== from) enterSeat();
            // loadLocation rebuilds hotspots, header, overlay and Findings
            // but never touched the panels, and the "Next" button sat above
            // their top edge so it was never covered. A student with Info or
            // Vocab open could tap Next and be left reading location 1's
            // content over location 2's scene, with nothing marking it stale.
            //
            // Here rather than in loadLocation, the more obvious site:
            // loadLocation is ALSO how the language toggle
            // redraws the scene (it calls loadLocation(currentLocation) on the
            // same location), so closing there would shut the panel on every
            // EN/EL tap and undo the repaint-in-place.
            //
            // Guarded on an actual change so a same-location refresh stays a
            // no-op, and closeAllPanels() rather than a repaint because the
            // decision and dialogue cards close too — those belong to the
            // location that was left and cannot be meaningfully rewritten for
            // the new one.
            //
            // The STORY layer is per-station too, exactly like
            // decisionSystem.locationIndex above. RashomonNarrative snapshots
            // the leaving station's completeness and resets its shared-
            // perspective map on advanceLocation, and the teamShares doc is
            // keyed ..._loc<index>. app.js does both (navigateLocation →
            // advanceLocation, renderCurrentLocation → _armTeamShareSync);
            // the scene viewer did neither, so after "Next" it still held station 1's
            // shares — LivingStory weights sharing at 0.70 and read a healthy
            // score at a station where nobody had shared yet, while a
            // teammate's station-2 share went to a doc nobody here watched.
            //
            // Order matters: advanceLocation first (it clears the map), then
            // re-subscribe so the new station's snapshot repopulates it.
            if (currentLocation !== from) {
                try {
                    if (window.RashomonNarrative && window.RashomonNarrative.isActive &&
                        window.RashomonNarrative.isActive()) {
                        window.RashomonNarrative.advanceLocation(currentLocation);
                    }
                } catch (e) { /* the station still changes */ }
                armTeamShareSync();
                closeAllPanels();
            }
            loadLocation(currentLocation);
            updateDecideButtonState();
        }

        // Advances if possible, never wraps.
        window.nextLocation = function() {
            goToLocation(Math.min(currentLocation + 1, locations.length - 1));
        };

        /**
         * Every way OUT of the AR view, and why it replaces rather
         * than pushes.
         *
         * The exits do not navigate back; they navigate forward to
         * index.html and rely on the URL to restore the right screen (see
         * goBackSmart below for why history.back() was not enough). That was
         * right, but `location.href =` also PUSHES a history entry, so the
         * viewer stayed on the stack behind the shell.
         *
         * Measured on a phone with a real rostered student in a live session:
         * from the station, three presses of the device Back button gave
         * scenarios, then team setup, then nothing — and the fourth put them
         * straight back inside the AR view they had deliberately left, still
         * on the same location. Leaving a room by walking through the door
         * should not leave the door behind you.
         *
         * location.replace() drops the viewer entry as we go, so Back from
         * the shell reaches the page the student was on BEFORE the AR view.
         * The paper-arm redirects at the top of the file already use replace();
         * leaveViewer() makes the intentional exits agree with them.
         *
         * A station opened from the camera AR demo (camera-demo.html) has no
         * student app behind it: the demo sets up no team, no class and no
         * consent, so "← Back" from such
         * a station must not show the research consent form. In a camera-demo tab
         * every exit goes back to the demo page instead
         * (CameraARConfig.demoReturn, null in every other tab), save the
         * report button: it marks the tab ('camera-demo-report') and goes on
         * to the report, which index.html opens for the tab as a guest
         * holding the station's role (owner's phone test, 11 December 2026;
         * it led back to the demo page with a note). A student's exits are
         * unchanged.
         */
        function leaveViewer(url, why) {
            var demo = (window.CameraARConfig && typeof window.CameraARConfig.demoReturn === 'function')
                ? window.CameraARConfig.demoReturn() : null;
            if (demo && why === 'report') {
                // The camera demo's report opens as a student's does: the
                // mark lets the tab into the student app for it (index.html).
                try { sessionStorage.setItem('camera-demo-report', '1'); } catch (e) { url = demo; }
            } else if (demo) {
                url = demo;
            }
            window.location.replace(url);
        }

        // ── Back to app ──
        window.backToApp = function() {
            leaveViewer('index.html');
        };

        // Smart back: go back to the in-app AR screen with enough
        // context for index.html to restore it (scenario + location).
        // Relying on history.back() alone was unreliable because the
        // browser sometimes rebuilds index.html from scratch and
        // lands the student on the team-setup screen, not ar-screen.
        window.goBackSmart = function() {
            // On the Decide page, ← Back is one step: back to the scene.
            var decide = document.getElementById('decision-container');
            if (decide && decide.classList.contains('active') && window.minimizeDecision) {
                window.minimizeDecision();
                return;
            }
            // So it is on Station Info, Characters and a character's line,
            // pages under the header too.
            if (layerOpen()) {
                closeLayers();
                return;
            }
            var p = new URLSearchParams();
            p.set('resume', 'ar');
            if (scenarioId) p.set('scenario', scenarioId);
            p.set('location', String(currentLocation));
            if (currentLang) p.set('lang', currentLang);
            if (currentRole) p.set('role', currentRole);
            leaveViewer('index.html?' + p.toString());
        };

        // ── Info panel ──
        // Action-bar panels are mutually exclusive: opening one closes the
        // others. Previously each opener closed only an ad-hoc subset — Info,
        // Vocab and Characters closed each other, but nothing closed Talk
        // (dialogue) or Decide (Decision Point) — so those two could stack on
        // top of an already-open panel. closeAllPanels() closes all four;
        // pass the id of the panel you are about to open so it is left alone.
        function closeAllPanels(exceptId) {
            setMoreMenu(false);
            if (exceptId !== 'dialogue-container') {
                if (window.dialogueSystem) { try { window.dialogueSystem.hide(); } catch (e) {} }
                var dlg = document.getElementById('dialogue-container');
                if (dlg) dlg.classList.remove('active');
            }
            if (exceptId !== 'agents-panel') {
                var ag = document.getElementById('agents-panel');
                if (ag) { ag.style.display = 'none'; ag.classList.remove('active'); }
            }
            if (exceptId !== 'ar-info-panel') {
                var inf = document.getElementById('ar-info-panel');
                if (inf) inf.classList.remove('active');
            }
            if (exceptId !== 'decision-container') {
                if (window.decisionSystem) { try { window.decisionSystem.hide(); } catch (e) {} }
                var dec = document.getElementById('decision-container');
                if (dec) dec.classList.remove('active');
            }
        }
        window.closeAllPanels = closeAllPanels;

        /** Is Station Info, Characters or a character's line open? */
        function layerOpen() {
            return ['ar-info-panel', 'agents-panel', 'dialogue-container'].some(function (id) {
                var n = document.getElementById(id);
                return !!n && n.classList.contains('active') && n.style.display !== 'none';
            });
        }

        /** Close Station Info, Characters and a character's line, and nothing else (not Decide). */
        function closeLayers() {
            setMoreMenu(false);
            if (window.dialogueSystem) { try { window.dialogueSystem.hide(); } catch (e) {} }
            var dlg = document.getElementById('dialogue-container');
            if (dlg) dlg.classList.remove('active');
            var ag = document.getElementById('agents-panel');
            if (ag) { ag.style.display = 'none'; ag.classList.remove('active'); }
            var inf = document.getElementById('ar-info-panel');
            if (inf) inf.classList.remove('active');
        }
        window.closeLayers = closeLayers;

        // ── More: the station's information and its characters ──
        // One button in the bar opens both Station Info and Characters.
        // Vocabulary is not a row here: the station page's Words list and
        // the writing page's word bank already carry the station's words.
        // A row opens its panel as its button did, and the menu closes; a tap anywhere else,
        // Escape, or another panel opening closes it too. Focus goes to the
        // first row, and back to More when the menu closes with it inside,
        // so a panel opened from a row hands focus back to More on closing.
        function moreMenuOpen() {
            var m = document.getElementById('more-menu');
            return !!(m && !m.hidden);
        }
        function setMoreMenu(open) {
            var m = document.getElementById('more-menu');
            var b = document.getElementById('more-btn');
            if (!m || !b) return;
            var band = document.getElementById('inspection-findings');
            var zoom = document.getElementById('zoom-ctrl');
            var scene = document.getElementById('scene-container');
            if (open) {
                if (zoom && scene && !scene.classList.contains('cam-on')) m.appendChild(zoom);
                m.style.left = Math.max(0, b.offsetLeft) + 'px';
                m.hidden = false;
                if (band) band.classList.add('has-menu');
                b.setAttribute('aria-expanded', 'true');
                var first = m.querySelector('button');
                if (first && typeof first.focus === 'function') first.focus();
            } else if (!m.hidden) {
                var at = window.MV && MV.html.opener ? MV.html.opener() : document.activeElement;
                var inside = !!(at && m.contains(at));
                m.hidden = true;
                if (zoom && scene && m.contains(zoom)) scene.appendChild(zoom);
                if (band) band.classList.remove('has-menu');
                b.setAttribute('aria-expanded', 'false');
                if (inside && typeof b.focus === 'function') b.focus();
            }
        }
        window.toggleMoreMenu = function () { setMoreMenu(!moreMenuOpen()); };
        window.openFromMore = function (which) {
            setMoreMenu(false);
            if (which === 'info') window.toggleInfoPanel();
            else if (which === 'characters') window.toggleAgentsPanel();
        };
        (function wireMoreMenu() {
            var motion = document.getElementById('reduce-motion');
            var media = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
            function applyMotion() {
                document.body.classList.toggle('scene-still', motion.checked);
                if (window.AROverlay && window.AROverlay.refreshMotion) window.AROverlay.refreshMotion();
            }
            if (motion) {
                motion.addEventListener('change', applyMotion);
                if (media && media.addEventListener) media.addEventListener('change', applyMotion);
                else if (media && media.addListener) media.addListener(applyMotion);
            }
            // Capture: an overlay ring stops its click from bubbling, and a
            // tap on the scene still closes the menu.
            document.addEventListener('click', function (e) {
                if (!moreMenuOpen()) return;
                var m = document.getElementById('more-menu');
                var b = document.getElementById('more-btn');
                if ((m && m.contains(e.target)) || (b && b.contains(e.target))) return;
                setMoreMenu(false);
            }, true);
            document.addEventListener('keydown', function (e) {
                if ((e.key === 'Escape' || e.key === 'Esc') && moreMenuOpen()) {
                    e.preventDefault();
                    var b = document.getElementById('more-btn');
                    setMoreMenu(false);
                    if (b && typeof b.focus === 'function') b.focus();
                }
            });
            // Tab out of the menu closes it too.
            var menu = document.getElementById('more-menu');
            if (menu && typeof menu.addEventListener === 'function') menu.addEventListener('focusout', function (e) {
                var to = e.relatedTarget;
                var b = document.getElementById('more-btn');
                if (!to || menu.contains(to) || (b && b.contains(to))) return;
                setMoreMenu(false);
            });
        })();

        window.toggleInfoPanel = function() {
            var panel = document.getElementById('ar-info-panel');
            var isActive = panel.classList.contains('active');

            // Only one action-bar panel open at a time.
            closeAllPanels();

            if (!isActive) {
                populateInfoPanel();
                panel.classList.add('active');
            }
        };

        function populateInfoPanel() {
            var contentEl = document.getElementById('ar-info-content');
            if (!contentEl) return;
            var loc = locations[currentLocation];
            if (!loc) return;

            var scenarioLoc = currentScenario.locations[currentLocation];
            var intro = '';
            if (scenarioLoc && scenarioLoc.content) {
                var introObj = scenarioLoc.content.introduction;
                if (introObj) intro = (typeof introObj === 'object') ? (introObj[currentLang] || introObj.en || '') : introObj;
                var scenarioObj = scenarioLoc.content.scenario;
                if (!intro && scenarioObj) intro = (typeof scenarioObj === 'object') ? (scenarioObj[currentLang] || scenarioObj.en || '') : scenarioObj;
            }

            var arContent = (scenarioLoc && scenarioLoc.content && scenarioLoc.content.arContent) || [];
            var arHtml = '';
            // Resolve title/content tolerating either a localised {en,el} object
            // or a plain string (the Template 5-6 HVAC scenes author title as a
            // bare string, which the old `obj[lang]||obj.en` lookup turned into
            // ''). Skip any card with no body content — those rendered as empty
            // boxes at the foot of the Info panel (hvac-05/06 had title-less,
            // contentless placeholder cards).
            var localise = function (v) {
                if (v == null) return '';
                return (typeof v === 'object') ? (v[currentLang] || v.en || '') : String(v);
            };
            // customScenarios overlays make every field here teacher-entered
            // free text — escape at the sink (mirrors ms-states/ui-dialogs).
            // MV.html.escape: every use is element text or a double-quoted
            // attribute, so the &#39; it adds reads the same.
            var esc = function (s) {
                return MV.html.escape(s);
            };
            for (var i = 0; i < arContent.length; i++) {
                var ac = arContent[i];
                var acTitle = localise(ac.title).trim();
                var acContent = localise(ac.content).trim();
                if (!acContent) continue; // no body → don't render an empty card
                var styleColor = ac.style === 'warning' ? '#8A5210' : ac.style === 'alert' ? '#8E2F26' : '#0E5468';
                arHtml += '<div style="background: #EDF1F5; padding: 10px; border-radius: 8px; margin-bottom: 8px; border-left: 3px solid ' + styleColor + ';">';
                if (acTitle) arHtml += '<strong style="color: ' + styleColor + ';">' + esc(acTitle) + '</strong><br>';
                arHtml += '<span style="font-size: 0.9em; color: #3E4A57; white-space: pre-line;">' + esc(acContent) + '</span>';
                arHtml += '</div>';
            }

            // Teacher-added AR images/videos (Content Editor "+ Add
            // Image"/"+ Add Video", stored as locations[i].arObjects; the
            // Story Creator writes the same shape) had NO renderer on any
            // student surface — a fully dead authoring control. The Info
            // panel is the live custom-scenario sink, so media renders here.
            // URLs are scheme-checked to http(s) so a compromised teacher
            // account cannot inject javascript:/data: URLs; all text goes
            // through esc().
            var media = (scenarioLoc && (scenarioLoc.arObjects ||
                (scenarioLoc.content && scenarioLoc.content.arObjects))) || [];
            var httpUrl = function (u) {
                var s = String(u == null ? '' : u).trim();
                return /^https?:\/\//i.test(s) ? s : '';
            };
            for (var m = 0; m < media.length; m++) {
                var mo = media[m] || {};
                var moUrl = httpUrl(mo.url);
                if (!moUrl) continue;
                var moCaption = localise(mo.caption).trim();
                if (mo.type === 'image' || mo.type === 'diagram') {
                    arHtml += '<figure style="margin: 0 0 8px; background: #EDF1F5; padding: 10px; border-radius: 8px;">' +
                        '<img src="' + esc(moUrl) + '" alt="' + esc(moCaption || t('scenarioImage')) + '" style="max-width: 100%; border-radius: 6px; display: block;" loading="lazy">' +
                        (moCaption ? '<figcaption style="font-size: 0.8em; color: #3E4A57; margin-top: 6px;">' + esc(moCaption) + '</figcaption>' : '') +
                        '</figure>';
                } else if (mo.type === 'video' || mo.type === 'document') {
                    arHtml += '<div style="background: #EDF1F5; padding: 10px; border-radius: 8px; margin-bottom: 8px;">' +
                        '<a href="' + esc(moUrl) + '" target="_blank" rel="noopener noreferrer" style="color: #0D5DC1; font-size: 0.9em; word-break: break-all;">' +
                        '<span class="micon micon-' + (mo.type === 'video' ? 'play' : 'file-text') + '" aria-hidden="true"></span> ' +
                        esc(moCaption || moUrl) + '</a></div>';
                }
            }

            // No line pointing to Vocabulary: the station page's Words list
            // and the writing page's word bank carry the station's words
            // No station name either:
            // the header over the scene says it (one place for each thing).
            contentEl.innerHTML =
                (intro ? '<div style="font-size: 0.9em; color: #3E4A57; margin-bottom: 12px; line-height: 1.5;">' + esc(intro).replace(/\n/g, '<br>') + '</div>' : '') +
                arHtml;
        }

        // ── The guide character (js/guide-lines.js, js/dialogue-system.js) ──
        // armGuide tells the guide which scenario, station and roles the
        // student is at, on every loadLocation (a language redraw included),
        // and on a fresh entry to a station schedules the role prompt: the
        // prompt for each role the student holds under the asymmetric arm,
        // an invitation to the whole team under shared information (the
        // symmetric arm, a class on Shared information, the training
        // scenario). Hints and role prompts work in every AR arm; the mood
        // lines follow LivingStory and stay off wherever it is off. A clue's
        // hint fires from Findings.focus; a decision's from
        // dialogue-system.js's own 'decision-triggered' listener.
        var lastGuideKey = null;
        function armGuide(loc) {
            var ds = window.dialogueSystem;
            if (!ds || typeof ds.setGuideContext !== 'function' || !currentScenario || !loc) return;
            var raw = (currentScenario.locations || [])[currentLocation] || {};
            var roles = seatRolesFor(currentRole);
            var who = String(currentRole || '');
            try {
                var blob = JSON.parse(localStorage.getItem('marsvet-team') || 'null') || {};
                who = String(blob.teamId || blob.teamName || '') + ':' + who;
            } catch (e) { /* no team on the device */ }
            ds.setGuideContext({
                scenarioId: currentScenario.id,
                locationId: loc.id || ('loc_' + currentLocation),
                locationIndex: currentLocation,
                locationCharacterId: raw.characterId || null,
                characters: currentScenario.characters || [],
                role: currentRole,
                roles: roles,
                // The first page after an update can meet an older guide-lines.js:
                // sw.js serves its copy of a file that stays silent. Without the
                // guard boot() stopped here and Decide asked a built-in question.
                bare: roles.filter(function (r) { return window.GuideLines && window.GuideLines.holdsDetail && !window.GuideLines.holdsDetail(raw, r); }),
                shared: String(visibilityCondition || '').indexOf('_ASYM') === -1,
                phases: currentScenario.phases || null,
                who: who,
                // The guide keeps off the picture, in the camera view and in
                // the screen view (a tip must not cover rings 1-2):
                // its lines go to the slot at the top of
                // the findings panel. Each arrives as a one-line chip with
                // the speaker's face and opens only on a tap, which
                // dialogue-system.js logs as guide_line_opened. A line that
                // arrived open covered the panel's idle line and the card
                // under it.
                host: function () {
                    var dock = document.getElementById('cam-guide-dock');
                    if (dock) return { el: dock, dock: true, open: false };
                    return document.getElementById('scene-container');
                },
                // A share: a chip, not the dialogue panel.
                onShare: function (detail) { return showShareChip(detail, roles); }
            });
            var key = currentScenario.id + '::' + (loc.id || currentLocation) + '::' + (currentRole || '');
            if (key !== lastGuideKey) {
                lastGuideKey = key;
                if (typeof ds.scheduleRolePrompt === 'function') ds.scheduleRolePrompt();
            }
        }

        // A share, as dialogue-system.js's 'perspective-shared' listener
        // hands it over (onShare above; only where that listener speaks, the
        // asymmetric arm). A teammate's share that arrives while the student
        // is in the AR view: a chip over the station's name in the header
        // for a few seconds, naming the role and how many of the team's
        // pieces are in. Nothing for the student's own share: they know, and
        // it came back from the team's record on entry as a pop-up thanking
        // them. Nothing either for the shares
        // already in the team's record when the view opens (armTeamShareSync
        // marks them as replayed): the station page showed them, and on
        // entry the chip would announce them as news ("The Critic shared their piece (3 of 4)").
        // Returns true: the share is handled, no panel opens.
        var shareChipTimer = null;
        var shareReplaying = false;
        var SHARE_CHIP_MS = 5000;
        /**
         * One line over the station's name for a few seconds (a share, a
         * decision); the latest one shows. `own`: it answers the student's own
         * press. With large text the page scrolls and the header can be out of
         * view, so it is brought back, after the closing panel has given the
         * focus back (that moves the page too). News from a teammate moves
         * nobody's page.
         */
        function showHeadChip(text, summary, own) {
            var host = document.getElementById('ar-head-mid');
            if (!host) return;
            var chip = document.getElementById('sv-share-chip');
            if (!chip) {
                chip = document.createElement('div');
                chip.id = 'sv-share-chip';
                chip.className = 'sv-share-chip';
                chip.setAttribute('role', 'status');
                chip.setAttribute('aria-live', 'polite');
                host.appendChild(chip);
            }
            chip.textContent = '';
            chip.lang = currentLang;
            var ic = document.createElement('span');
            ic.className = summary ? 'micon micon-info' : 'micon micon-check';
            ic.setAttribute('aria-hidden', 'true');
            chip.appendChild(ic);
            var span = document.createElement('span');
            span.textContent = text;
            chip.appendChild(span);
            if (summary) {
                span.className = 'sr-only';
                var short = document.createElement('span');
                short.setAttribute('aria-hidden', 'true');
                short.textContent = summary;
                chip.appendChild(short);
            }
            chip.classList.add('show');
            host.classList.add('is-sharing');
            if (own) setTimeout(function () { chip.scrollIntoView({ block: 'nearest' }); }, 0);
            if (shareChipTimer) clearTimeout(shareChipTimer);
            shareChipTimer = setTimeout(function () {
                shareChipTimer = null;
                chip.classList.remove('show');
                chip.textContent = '';
                host.classList.remove('is-sharing');
            }, SHARE_CHIP_MS);
        }
        function showShareChip(detail, held) {
            var role = detail && detail.role;
            if (!role) return false;
            if ((held || []).indexOf(role) !== -1) return true;
            if (shareReplaying) return true;
            if (!document.getElementById('ar-head-mid')) return false;
            var done = 0, total = 0;
            try {
                var sc = window.RashomonNarrative && window.RashomonNarrative.getStoryCompleteness();
                if (sc && Array.isArray(sc.sharedRoles) && Array.isArray(sc.missingRoles)) {
                    total = sc.sharedRoles.length + sc.missingRoles.length;
                    done = Math.min(total, sc.sharedRoles.length + (sc.sharedRoles.indexOf(role) === -1 ? 1 : 0));
                }
            } catch (e) { /* the role alone */ }
            var name = t('shareRole_' + role) || role;
            var text = t('shareChip').replace('{role}', name);
            text += total ? ' ' + t('shareCount').replace('{n}', done).replace('{total}', total) : '';
            showHeadChip(text);
            return true;
        }

        // ── NPC Dialogue ──
        // Resolve which scenario character a student "Talks" to at a location:
        // the location's explicit characterId if present, otherwise the
        // scenario's mentor, otherwise the first character.
        function resolveDialogueCharacter(loc) {
            var chars = (currentScenario && currentScenario.characters) || [];
            if (!chars.length) return null;
            if (loc && loc.characterId) {
                var byId = chars.find(function (c) { return c.id === loc.characterId; });
                if (byId) return byId;
            }
            return chars.find(function (c) { return c.type === 'mentor'; }) || chars[0];
        }

        // Map a scenario character id to a hard-coded rich-dialogue NPC if one
        // exists (handles "maria" and prefixed variants like "tech_maria").
        function matchHardcodedNPC(charId) {
            var ds = window.dialogueSystem;
            if (!ds || !ds.npcs || charId == null) return null;
            if (ds.npcs[charId]) return charId;
            var stripped = String(charId).replace(/^(tech_|manager_|owner_|npc_)/, '');
            return ds.npcs[stripped] ? stripped : null;
        }

        // Greet using a scenario character's own data — used when there is no
        // authored rich dialogue tree for the character/location, so Talk and
        // the Characters panel never open an empty box.
        function presentScenarioCharacterGreeting(char) {
            var ds = window.dialogueSystem;
            if (!ds || !char) return false;
            var localized = function (v) {
                if (v == null) return '';
                return (typeof v === 'object') ? (v[currentLang] || v.en || '') : v;
            };
            // Language changes repaint this line without opening another visit.
            function paintGreeting(instant) {
                var name = (currentLang === 'el' && char.nameEl) ? char.nameEl : (char.name || (currentLang === 'el' ? 'Χαρακτήρας' : 'Character'));
                var role = localized(char.role);
                var said = localized(char.line) || localized(char.keyInfo) || localized(char.description);
                var pieces = [said];
                var avatarGlyph = (typeof ds.resolveAvatarGlyph === 'function')
                    ? ds.resolveAvatarGlyph(char.avatar) : '\u{1F9D1}';
                if (ds.avatarElement) ds.avatarElement.textContent = avatarGlyph;
                if (ds.nameElement) ds.nameElement.textContent = name;
                if (ds.roleElement) ds.roleElement.textContent = role;
                if (instant) ds.showInstantMessage(pieces.join('\n\n'));
                else {
                    ds.show();
                    ds.displayDialogue(pieces.join('\n\n'));
                }
                ds.refreshCharacter = paintGreeting;
            }
            try {
                var LAx = window.LA;
                if (LAx && typeof LAx.logEvent === 'function') {
                    var here = locations[currentLocation];
                    LAx.logEvent('character_line_opened', {
                        scenario_id: (currentScenario && currentScenario.id) || null,
                        location_id: (here && here.id) || null,
                        location_index: currentLocation,
                        character_id: char.id || null,
                        character_type: char.type || null,
                        authored_line: !!char.line
                    });
                }
            } catch (e) { /* telemetry never blocks the line */ }
            try {
                paintGreeting(false);
                return true;
            } catch (err) {
                console.warn('[SceneViewer] Character greeting failed:', err);
                return false;
            }
        }

        window.showDialogue = function() {
            var ds = window.dialogueSystem;
            if (!ds) {
                console.warn('[SceneViewer] Talk: dialogueSystem not ready');
                return;
            }
            var loc = locations[currentLocation];
            var char = resolveDialogueCharacter(loc);

            // Prefer an authored rich-dialogue NPC when one exists for the CURRENT
            // location (e.g. HVAC-01's Maria); otherwise greet using the
            // scenario character's own data so Talk never opens an empty box.
            var matchedKey = char ? matchHardcodedNPC(char.id) : null;
            var hasLocDlg = matchedKey && ds.npcs[matchedKey].dialogues
                && ds.npcs[matchedKey].dialogues[loc && loc.id]
                && ds.npcs[matchedKey].dialogues[loc.id].greeting;
            if (hasLocDlg) {
                ds.setNPC(matchedKey);
                ds.showGreeting(loc.id);
            } else if (char) {
                presentScenarioCharacterGreeting(char);
            } else if (loc && loc.id && ds.currentNPC.dialogues[loc.id]) {
                ds.showGreeting(loc.id);
            } else {
                console.warn('[SceneViewer] Talk: no dialogue available for', loc && loc.id);
                return;
            }
            // Only one action-bar panel open at a time.
            closeAllPanels('dialogue-container');
            var c = document.getElementById('dialogue-container');
            if (c && !c.classList.contains('active')) c.classList.add('active');
        };

        window.closeDialogue = function() {
            if (window.dialogueSystem) {
                window.dialogueSystem.hide();
            }
        };

        // ── Agents / Characters panel ──
        window.toggleAgentsPanel = function() {
            var panel = document.getElementById('agents-panel');
            if (!panel) return;

            var isVisible = panel.style.display !== 'none' && panel.classList.contains('active');

            // Only one action-bar panel open at a time.
            closeAllPanels();
            if (isVisible) return;   // was open → now toggled closed

            populateAgentsPanel();
            panel.style.display = 'block';
            panel.classList.add('active');
        };

        // Split out of toggleAgentsPanel so an open panel can be rebuilt
        // in the new language without being closed and reopened. Every card is
        // language-dependent (char.role[currentLang] and the reading cue),
        // so before the split the Characters panel had exactly
        // the same half-translated state the Info panel had.
        // Custom-scenario characters are teacher-entered free text — escaped
        // at the card sink below. Top-level (not inside populateAgentsPanel)
        // so the panel function keeps its original extractable shape.
        // MV.html.escape: every use is element text, so the &#39; it adds
        // reads the same.
        function escC(s) {
            return MV.html.escape(s);
        }

        function populateAgentsPanel() {
            var panel = document.getElementById('agents-panel');
            if (!panel) return;
            var list = document.getElementById('agents-list');
            if (list) {
                list.innerHTML = '';
                // Only the characters this station uses (a character's
                // `stations`, when the scenario gives one; every station
                // otherwise).
                var here = locations[currentLocation];
                var characters = (currentScenario ? (currentScenario.characters || []) : []).filter(function (c) {
                    return !(c && Array.isArray(c.stations) && c.stations.length && here && here.id && c.stations.indexOf(here.id) === -1);
                });

                var help = document.getElementById('agents-help');
                if (help) help.textContent = characters.length ? t('characterHelp') : '';
                if (characters.length === 0) {
                    list.innerHTML = '<p style="color: #3E4A57; padding: 10px; text-align: center;">' + t('noCharacters') + '</p>';
                } else {
                    var typeColors = { 'mentor': '#121A24', 'client': '#0D5DC1', 'decision-maker': '#11657D', 'peer': '#4E5F94', 'antagonist': '#E8857C' };

                    characters.forEach(function(char) {
                        var color = typeColors[char.type] || '#121A24';
                        var name = (currentLang === 'el' && char.nameEl) ? char.nameEl : (char.name || t('unknown'));
                        var role = typeof char.role === 'string' ? char.role : (char.role && (char.role[currentLang] || char.role.en) || '');
                        // Resolve through the dialogue system's avatar map so the
                        // card never shows a raw internal ID like "manager_male".
                        var dlg = window.dialogueSystem;
                        var avatar = (dlg && typeof dlg.resolveAvatarGlyph === 'function')
                            ? dlg.resolveAvatarGlyph(char.avatar) : '\u{1F9D1}';
                        // Localise the type through the shim (raw machine
                        // value was shown before, always in English), and let
                        // CSS uppercase it — JS toUpperCase keeps the Greek
                        // tonos, which all-caps Greek must drop.
                        var typeKey = String(char.type || 'npc').toLowerCase();
                        var typeLabel = window.i18nT('char.type.' + typeKey,
                            window.i18nT('char.type.npc', typeKey));

                        var card = document.createElement('div');
                        card.style.cssText = 'background: #EDF1F5; border-radius: 6px; padding: 12px; margin-bottom: 8px; border-left: 4px solid ' + color + '; cursor: pointer; transition: transform 0.15s;';
                        card.innerHTML =
                            '<div style="display: flex; align-items: center; flex-wrap: wrap; gap: 10px;">' +
                                '<span style="font-size: 1.6em; flex-shrink: 0;">' + escC(avatar) + '</span>' +
                                '<div style="flex: 1 1 4em; min-width: 0; overflow-wrap: anywhere;">' +
                                    '<div style="font-weight: 600; font-size: 0.95em; color: #121A24;">' + escC(name) + '</div>' +
                                    '<div style="font-size: 0.8em; color: #3E4A57;">' + escC(role) + '</div>' +
                                '</div>' +
                                '<span style="font-size: max(0.75rem, 0.65em); background: ' + color + '; color: ' + (typeKey === 'antagonist' ? '#121A24' : 'white') + '; padding: 2px 8px; border-radius: 6px; font-weight: 600; text-transform: uppercase;">' + escC(typeLabel) + '</span>' +
                                // Name, job and type only: what a character
                                // says is one line, a tap away (no bio to
                                // read first).
                                '<span class="micon micon-message-circle" aria-hidden="true" style="flex-shrink: 0; font-size: 1.2em; color: ' + color + ';"></span>' +
                            '</div>';
                        // A plain div with onclick is invisible to the
                        // keyboard. Enter and Space open the same line as a tap.
                        var openCharacter = function() {
                            panel.style.display = 'none';
                            panel.classList.remove('active');
                            var ds = window.dialogueSystem;
                            if (!ds) return;
                            var loc = locations[currentLocation];
                            // Prefer a hard-coded rich-dialogue NPC for the
                            // character + location (e.g. Maria); otherwise greet
                            // from the scenario character's own data so clicking
                            // Nikos/Elena/etc. shows THEIR text, not Maria's.
                            // A character with a line of their own says it
                            // the authored
                            // dialogue trees stay for characters without one.
                            if (!char.line) {
                                var matchedKey = matchHardcodedNPC(char.id);
                                var hasLocDlg = matchedKey && ds.npcs[matchedKey].dialogues
                                    && ds.npcs[matchedKey].dialogues[loc && loc.id]
                                    && ds.npcs[matchedKey].dialogues[loc.id].greeting;
                                if (hasLocDlg) {
                                    ds.setNPC(matchedKey);
                                    ds.showGreeting(loc.id);
                                    return;
                                }
                            }
                            presentScenarioCharacterGreeting(char);
                        };
                        card.setAttribute('role', 'button');
                        card.setAttribute('tabindex', '0');
                        card.setAttribute('aria-label', name + ' — ' + role + ' — ' + t('tapToTalk'));
                        card.onclick = openCharacter;
                        card.onkeydown = function(ev) {
                            if (ev.key !== 'Enter' && ev.key !== ' ') return;
                            ev.preventDefault();
                            openCharacter();
                        };
                        list.appendChild(card);
                    });
                }
            }
        }

        // ── Decision Point ──
        /**
         * A decision opened and left: ← Back, Escape, or another panel took
         * the page while the team's answer, or its feedback, was still to
         * come. The Decide button is the one way back to it (it had a
         * pulsing "Decision Pending" button of its own, a second way to
         * the same thing).
         */
        function decisionLeftOpen() {
            var ds = window.decisionSystem;
            var page = document.getElementById('decision-container');
            return !!(ds && ds.currentDecision && !(page && page.classList.contains('active')));
        }

        window.triggerDecisionPoint = function() {
            var ds = window.decisionSystem;
            if (!ds || ds.loadingStory) return;
            var target = decideTarget();
            if (target.kind === 'reopen') {
                // Back to the one that was left, through the engine: reopen()
                // re-arms the discuss window that hide() stopped (a bare
                // classList.add left every option disabled), and it shows a
                // team answer that came in meanwhile, with its Continue.
                // Asking for the next unanswered decision skipped that answer,
                // or found none and greyed the button out. Only one page at a
                // time: whatever else is open closes.
                closeAllPanels('decision-container');
                if (typeof ds.reopen === 'function') ds.reopen();
                else document.getElementById('decision-container').classList.add('active');
                updateDecideButtonState();
                return;
            }
            if (target.kind === 'open') {
                closeAllPanels('decision-container');
                ds.triggerDecision(target.decision.id);
                return;
            }
            // A decision of an earlier station, missed or left open there:
            // the way back is that station, where it opens.
            if (target.kind === 'elsewhere' && target.reason !== 'later') {
                goToLocation(target.index);
                return;
            }
            // A later station's decision, or none left: nothing opens here.
            updateDecideButtonState();
        };

        window.continueAfterDecision = function() {
            if (window.decisionSystem) window.decisionSystem.continue();
            updateDecideButtonState();
        };

        /** Back to the scene: the decision stays open, and the Decide button marks it. */
        window.minimizeDecision = function() {
            document.getElementById('decision-container').classList.remove('active');
            updateDecideButtonState();
        };

        /** Has the Recorder's seat passed to this student (js/recorder-seat.js), so that they send the answer? */
        function sendsForRecorder() {
            var ds = window.decisionSystem;
            var seat = ds && typeof ds._seatHolder === 'function' ? ds._seatHolder() : null;
            return !!(seat && seat !== 'recorder' && ds._canSubmit());
        }

        /**
         * The index of the station a decision belongs to, or -1 when it names
         * none (a custom question without a location opens anywhere).
         */
        function stationOf(decision) {
            var target = decision && (decision.locationId || decision.location);
            // Some custom questions use locationId on the authored point.
            // Normalisation only copies the location spelling.
            if (decision && !target && Array.isArray(currentScenario?.decisionPoints)) {
                target = currentScenario.decisionPoints.find(function (p) { return p?.id === decision.id; })?.locationId;
            }
            return target ? locations.findIndex(function (loc) { return loc.id === target; }) : -1;
        }

        /**
         * What Decide does at this station. A decision is asked and answered
         * only at its own station, in both directions: never before the team
         * has seen the station's evidence, and never at a later station with
         * that station's evidence in front of it. The team's shared order and
         * decision ids are unchanged; only where a decision opens is bound.
         *
         *   reopen     a decision opened and left at this station, or one
         *              already answered, whose feedback is read-only
         *   open       this station's next unanswered decision
         *   elsewhere  { index, reason }: 'open' (left open at an earlier
         *              station) or 'missed' (unanswered at an earlier
         *              station): the button goes back there; 'later' (the
         *              next decision is a later station's): it opens nothing
         *   done       every decision answered
         */
        function decideTarget() {
            var ds = window.decisionSystem;
            if (!ds) return { kind: 'done' };
            if (decisionLeftOpen()) {
                var at = stationOf(ds.currentDecision);
                if (at === -1 || at === currentLocation || ds.answerSelected) return { kind: 'reopen' };
                return { kind: 'elsewhere', index: at, reason: at < currentLocation ? 'open' : 'later' };
            }
            var all = Object.values(ds.decisionPoints || {});
            var open = all.filter(function (dp) { return !ds.isDecisionAnswered(dp.id); });
            if (!open.length) return { kind: 'done' };
            var here = open.find(function (dp) { var at = stationOf(dp); return at === -1 || at === currentLocation; });
            if (here) return { kind: 'open', decision: here };
            var missed = open.find(function (dp) { return stationOf(dp) < currentLocation; });
            if (missed) return { kind: 'elsewhere', index: stationOf(missed), reason: 'missed' };
            return { kind: 'elsewhere', index: stationOf(open[0]), reason: 'later' };
        }

        function updateDecideButtonState() {
            // Target the label by stable id, not by matching
            // the English text "Decide"/"Done", which breaks once the labels
            // are localised.
            var labelEl = document.getElementById('lbl-decide');
            if (!labelEl) return;
            var btn = labelEl.closest('.control-btn');
            if (window.decisionSystem && window.decisionSystem.loadingStory) {
                if (btn) { btn.style.pointerEvents = 'none'; btn.setAttribute('aria-disabled', 'true'); }
                labelEl.textContent = t('loading');
                return;
            }
            var left = decisionLeftOpen();
            // With the card closed, the button's words say what is news: the
            // team's answer is in, or the Recorder is away and this student
            // sends it. The dot alone looks the same in every case.
            var answered = left && !!window.decisionSystem.answerSelected;
            var sends = left && !answered && sendsForRecorder();
            // A decision left with its feedback still to read is not done,
            // even if its answer was the last one.
            var allDone = !left && window.decisionSystem && typeof window.decisionSystem.areAllDecisionsComplete === 'function' && window.decisionSystem.areAllDecisionsComplete();
            // A decision of another station (decideTarget): a later one
            // opens nothing here; an earlier one, missed or left open, turns
            // the button into the way back to that station.
            var target = allDone ? { kind: 'done' } : decideTarget();
            var elsewhere = target.kind === 'elsewhere' ? target : null;
            var later = !!(elsewhere && elsewhere.reason === 'later');
            if (allDone) {
                if (btn) { btn.style.opacity = '0.4'; btn.style.pointerEvents = 'none'; btn.setAttribute('aria-disabled', 'true'); }
                labelEl.textContent = t('done');
            } else if (later) {
                // Not faded: the cue on the button has to stay readable.
                if (btn) { btn.style.opacity = ''; btn.style.pointerEvents = 'none'; btn.setAttribute('aria-disabled', 'true'); }
                labelEl.textContent = t('decide');
            } else if (elsewhere) {
                if (btn) { btn.style.opacity = ''; btn.style.pointerEvents = ''; btn.removeAttribute('aria-disabled'); }
                labelEl.textContent = t('goToStation').replace('{n}', String(elsewhere.index + 1));
            } else {
                if (btn) { btn.style.opacity = ''; btn.style.pointerEvents = ''; btn.removeAttribute('aria-disabled'); }
                labelEl.textContent = t(answered ? 'seeAnswer' : (sends ? 'sendAnswer' : 'decide'));
            }
            if (btn) btn.classList.toggle('is-later', later);
            if (btn) btn.classList.toggle('is-pending', left);
            var state = document.getElementById('decide-state');
            if (state) state.textContent = !left ? '' : t(answered ? 'decisionAnswered' : (sends ? 'sendChip' : 'decisionPending'));

            // Which station has the decision, while it is another station's.
            var cue = document.getElementById('decide-cue');
            if (cue) {
                var message = '';
                var station = elsewhere ? locations[elsewhere.index] : null;
                if (station) {
                    var name = station.nameI18n?.[currentLang] || station.name;
                    message = t('location') + ' ' + (elsewhere.index + 1) + (name ? ' · ' + name : '') + ' — '
                        + t(later ? 'decisionOpensThere' : (elsewhere.reason === 'open' ? 'decisionOpenThere' : 'decisionMissedThere'));
                }
                cue.textContent = message;
                if (btn) btn.classList.toggle('has-cue', !!message);
            }
        }
        window.addEventListener('decision-complete', updateDecideButtonState);

        // The decisions answered on this device, per team and scenario, kept
        // across reloads of the AR view (marsvet-decisions-answered). The
        // team's record (decisionSystem.loadTeamAnswers) covers the other
        // devices; this covers a solo device and a team device offline. A
        // student handover clears every marsvet key (firebase-config.js).
        var ANSWERED_KEY = 'marsvet-decisions-answered';
        function answeredKey(teamId) {
            return String(teamId || 'solo') + '::' + String((currentScenario && currentScenario.id) || '');
        }
        function restoreAnsweredDecisions(teamId) {
            var ds = window.decisionSystem;
            if (!ds || typeof ds.markAnswered !== 'function') return;
            try {
                var all = JSON.parse(localStorage.getItem(ANSWERED_KEY) || '{}') || {};
                var mine = all[answeredKey(teamId)] || {};
                Object.keys(mine).forEach(function (id) { ds.markAnswered(id, mine[id]); });
            } catch (e) { /* unreadable: nothing restored */ }
        }
        function rememberAnsweredDecisions() {
            var ds = window.decisionSystem;
            if (!ds || !Array.isArray(ds.decisionHistory)) return;
            try {
                var teamId = (JSON.parse(localStorage.getItem('marsvet-team') || 'null') || {}).teamId || null;
                var all = JSON.parse(localStorage.getItem(ANSWERED_KEY) || '{}') || {};
                var mine = all[answeredKey(teamId)] || {};
                ds.decisionHistory.forEach(function (h) {
                    if (h && h.decisionId && h.selectedOption) mine[h.decisionId] = h.selectedOption;
                });
                all[answeredKey(teamId)] = mine;
                localStorage.setItem(ANSWERED_KEY, JSON.stringify(all));
            } catch (e) { /* storage full or blocked: the team record still holds it */ }
        }
        ['decision-made', 'decision-complete'].forEach(function (type) {
            window.addEventListener(type, rememberAnsweredDecisions);
        });

        /**
         * A suggestion closes the card (owner's test, 12 December 2026: "as
         * long as I click option the card closes"). A teammate who is not
         * sending has nothing more to do on it, and ← Back was the only way
         * out. The chip says what was suggested and to whom, and the Decide
         * button reopens the card, where another tap changes it. The sender's
         * card is not closed by a tap: theirs asks to confirm, then shows the
         * feedback with its Continue.
         */
        window.addEventListener('decision-suggested', function (e) {
            var d = (e && e.detail) || {};
            window.minimizeDecision();
            var self = d.sent === false && d.toSelf === true;
            showHeadChip(t(self ? 'suggestUnsentSelf' : (d.sent === false ? 'suggestUnsent' : 'suggestChip')).replace('{opt}', d.letter || '')
                .replace('{role}', window.decisionSystem._roleLabel(d.toRole || 'recorder', 'acc')),
                d.sent === false ? t('unsentChoice').replace('{opt}', d.letter || '') : '', true);
        });

        /**
         * The team's answer, from the sender's phone. With the card open it
         * shows there; with the card closed the chip says who sent what, and
         * the Decide button reads "See answer" until the student has looked.
         */
        window.addEventListener('decision-made', function (e) {
            var d = (e && e.detail) || {};
            var ds = window.decisionSystem;
            if (d.remote && d.option && decisionLeftOpen()) {
                showHeadChip(t('answerChip').replace('{opt}', ds._optionLetter(d.option.id))
                    .replace('{role}', ds._roleLabel(d.submittedByRole || 'recorder')));
            }
            // Never silently: the Recorder is told the earlier answer went.
            if (d.resumed && d.option) {
                showHeadChip(t('sentChip').replace('{opt}', ds._optionLetter(d.option.id)));
            }
            updateDecideButtonState();
        });

        // The seat passed while the card was closed: whoever it passed to is
        // told, since the team now waits for them.
        document.addEventListener('recorder-seat-changed', function () {
            var ds = window.decisionSystem;
            if (decisionLeftOpen() && !ds.answerSelected && sendsForRecorder()) showHeadChip(t('sendChip'));
            updateDecideButtonState();
        });

        /**
         * The Decide page starts where the header ends (.decision-container's
         * top), and so do Station Info, Characters and a character's line. The header is one line or two (the station's name), lower on
         * a phone with a notch and under the open demo's DEMO bar, so its
         * edge is measured: when the page opens, and when the header or the
         * window changes size. Each time the page opens or closes, the
         * Decide button's mark follows too (closeAllPanels closes the page
         * without passing through minimizeDecision).
         */
        function placeDecidePage() {
            var head = document.querySelector('.ar-header');
            if (!head) return;
            // Unrounded: a header 84.3 px tall would otherwise leave a hairline
            // of the scene between it and the page.
            var edge = Math.max(0, head.getBoundingClientRect().bottom || 0);
            document.documentElement.style.setProperty('--sv-head-bottom', edge + 'px');
        }
        window.placeDecidePage = placeDecidePage;
        (function () {
            placeDecidePage();
            window.addEventListener('resize', placeDecidePage);
            window.addEventListener('scroll', placeDecidePage, { passive: true });
            window.addEventListener('orientationchange', placeDecidePage);
            try {
                var head = document.querySelector('.ar-header');
                if (head && typeof ResizeObserver === 'function') new ResizeObserver(placeDecidePage).observe(head);
                var page = document.getElementById('decision-container');
                if (page && typeof MutationObserver === 'function') {
                    new MutationObserver(function () {
                        if (page.classList.contains('active')) placeDecidePage();
                        updateDecideButtonState();
                    }).observe(page, { attributes: true, attributeFilter: ['class'] });
                }
                // Station Info, Characters and a character's line start at
                // the same edge.
                if (typeof MutationObserver === 'function') {
                    ['ar-info-panel', 'agents-panel', 'dialogue-container'].forEach(function (id) {
                        var layer = document.getElementById(id);
                        if (!layer) return;
                        new MutationObserver(function () {
                            if (layer.classList.contains('active')) placeDecidePage();
                        }).observe(layer, { attributes: true, attributeFilter: ['class'] });
                    });
                }
            } catch (e) { /* the first measure stays */ }
        })();

        // ── Language toggle ──
        // The scenario data has English ('en') and Greek ('el') strings
        // only — the earlier 'th' (Thai) code was stale and left the UI
        // in an unsupported state, so the button looked broken.
        /**
         * Repaint whichever action-bar panel is open, in the current
         * language, without changing what is open.
         *
         * Keyed on the same "open" signal the rest of the file uses (.active
         * plus not display:none), and each panel goes through its OWN
         * populate function, so nothing here has to know how a panel is
         * built. The decision and dialogue subsystems are not listed: both
         * already re-localise themselves via setLanguage() a few lines above,
         * and calling them again here would repaint an open decision twice.
         */
        function refreshOpenPanels() {
            var open = function (id) {
                var n = document.getElementById(id);
                return n && n.classList.contains('active') && n.style.display !== 'none';
            };
            if (open('ar-info-panel')) populateInfoPanel();
            if (open('agents-panel')) populateAgentsPanel();
        }

        window.toggleLanguage = function() {
            // The «ΕΛ | EN» switch names the option tapped ('el' / 'en');
            // called without one the language flips. A tap on the language in
            // use changes nothing.
            var target = arguments[0];
            var fromLang = currentLang;
            if ((target === 'en' || target === 'el') && target === currentLang) return;
            currentLang = (target === 'en' || target === 'el') ? target : (currentLang === 'en' ? 'el' : 'en');
            // Persist so the choice survives a refresh / return to the app and
            // is shared with the rest of the app (same key the hub + student
            // shell use). Without the write, the scene-viewer toggle was per-render
            // only and reverted to English on reload.
            try {
                localStorage.setItem('marsvet_language', currentLang);
                document.dispatchEvent(new CustomEvent('marsvet-language-changed', { detail: { lang: currentLang } }));
            } catch (e) { /* storage unavailable — non-fatal */ }
            // Sync the URL's ?lang= too (same pattern loadLocation uses for
            // ?location=). Boot deliberately gives the URL precedence over
            // the stored language, so without the URL sync a refresh — F5 or the
            // offline-manager's update Reload — reverted the whole viewer to
            // the language the page was ENTERED with, and a re-shared
            // address-bar URL carried the stale language.
            try {
                params.set('lang', currentLang);
                history.replaceState(null, '', window.location.pathname + '?' + params.toString());
            } catch (e) { /* history unavailable — non-fatal */ }
            applyChromeLang();
            if (window.AROverlay) window.AROverlay.setLang(currentLang);
            if (window.CameraAR) window.CameraAR.setLang(currentLang);
            if (window.Scene3D) window.Scene3D.setLang(currentLang);
            updateCameraButton();
            // Re-localise the decision/dialogue subsystems on a mid-scene toggle.
            // decisionSystem.setLanguage also repaints an OPEN decision (question,
            // options, recorder-gate note) in place; dialogue follows on its next
            // render (Talk).
            if (window.decisionSystem && typeof window.decisionSystem.setLanguage === 'function') window.decisionSystem.setLanguage(currentLang);
            if (window.dialogueSystem && typeof window.dialogueSystem.setLanguage === 'function') window.dialogueSystem.setLanguage(currentLang);
            // Rashomon too, or a mid-scene toggle leaves the perspective
            // text and the NPC acknowledgement in the language the page opened
            // in. It resolves to a plain string before dispatching, so no
            // downstream consumer can correct it afterwards.
            if (window.RashomonNarrative && typeof window.RashomonNarrative.setLanguage === 'function') window.RashomonNarrative.setLanguage(currentLang);
            // LivingStory's next nudge, and the AR nudge already on screen.
            if (window.LivingStory && typeof window.LivingStory.setLanguage === 'function') window.LivingStory.setLanguage(currentLang);
            if (collabScene) collabScene.setLang(currentLang);
            // loadLocation calls resetZoom() unconditionally, which is
            // right for a real navigation (new image, refit) and wrong here:
            // the scene art is identical across languages, so a student who
            // had pinched in to read a baked-in label was thrown back to 1.0x
            // fit and had to find their place again, for a change that
            // touched no pixels of the image.
            //
            // Saved and restored around the reload rather than by teaching
            // loadLocation to skip the reset: goToLocation assigns
            // currentLocation BEFORE delegating, so loadLocation cannot tell
            // a navigation from a redraw — the same reason the guard lives
            // in goToLocation. Restoring here keeps the reset unconditional
            // for every other caller, including the deep-link boot path.
            var keepScale = scale, keepX = translateX, keepY = translateY;
            loadLocation(currentLocation);
            if (keepScale > 1.001) {
                scale = keepScale;
                translateX = keepX;
                translateY = keepY;
                applyTransform();
                // The zoom-in/out buttons are enabled from `scale`; without
                // syncZoomButtons() they would still describe the 1.0x the reset left.
                syncZoomButtons();
            }
            // loadLocation redraws the scene and the chrome, but a panel
            // that is already OPEN is only ever filled by its own toggle
            // handler. So the header/title retranslated and the body did not:
            // a student who hit EN/EL with Vocab open was left reading Greek
            // definitions under an English heading, with no way to fix it but
            // to close and reopen the panel.
            //
            // Rebuild in place rather than closing: the student opened that
            // panel deliberately, and shutting it on a language toggle would
            // trade a half-translated panel for a vanished one.
            refreshOpenPanels();
            // Research telemetry: record every language switch (default is English; Greek is opt-in).
            // Content shows ONE language at a time so the AR group gets no bilingual comprehension edge.
            try {
                if (window.LA && typeof window.LA.logEvent === 'function') {
                    window.LA.logEvent('language_changed', {
                        from: fromLang, to: currentLang, surface: 'scene',
                        scenario: params.get('scenario') || (currentScenario && currentScenario.id) || null,
                        location: currentLocation, role: currentRole, condition: currentCondition
                    });
                }
            } catch (e) { /* analytics must never break the toggle */ }
        };

        // ── Initialize subsystems (dialogue, decisions, agents, rashomon) ──
        // Arm the LEARNING-ANALYTICS session.
        //
        // Loading la-module.js is necessary but NOT sufficient. A fresh
        // LearningAnalytics has `isActive = false` and logEvent's very first
        // line is `if (!this.isActive) return;` — so with the script tag
        // alone, window.LA would exist and every decision_vote and
        // rashomon_sharing would still be dropped, just as silently.
        //
        // Hoisted out of initSubsystems so boot() can arm BEFORE the
        // first loadLocation. ARHotspots.loadLocation logs
        // hotspot_location_start — the observation-completion DENOMINATOR —
        // and AROverlay logs ar_overlay_activated, both synchronously, so on
        // every AR page load the ENTRY station's rows were dropped. And
        // unrecoverably: ar-hotspots' `rearm` guard suppresses any repeat for
        // the same location+role, so the station never logged a start at all.
        //
        // Only armLearningAnalytics() moves. The rest of initSubsystems reads
        // `currentLocation`, which loadLocation assigns — hoisting all of it
        // would bind the Rashomon init and the teamShares listener to loc0 for
        // any ?location=1 deep link. armLearningAnalytics() depends solely on module-level
        // scenarioId, currentRole and localStorage.
        //
        // Guarded the same way app.js guards its QR/resume path: only arm when
        // the device actually knows its team and role, and never re-arm for a
        // scenario already running, so a location jump inside one AR visit
        // cannot split the session.
        function armLearningAnalytics() {
            try {
                var _team = JSON.parse(localStorage.getItem('marsvet-team') || 'null') || {};
                // In revision nothing is recorded (app.js _unrecorded).
                var _live = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
                if (_team.teamId && sessionStorage.getItem('marsvet-revision') === _team.teamId &&
                    !(_live && _live.endMs > Date.now())) return;
                if (window.LA && _team.teamName && (_team.role || currentRole) &&
                    (!window.LA.isActive || !window.LA.sessionData ||
                     window.LA.sessionData.scenarioId !== scenarioId)) {
                    window.LA.trackSessionStart(
                        _team.teamName, _team.role || currentRole, scenarioId,
                        _team.specialization || null,
                        window.ConditionSystem ? window.ConditionSystem.getCondition() : null
                    );
                }
            } catch (e) { /* no team blob — the AR scene still renders */ }
        }

        // The teamShares doc is keyed `<team>_<scenario>_loc<index>`, so
        // the subscription has to be RE-KEYED on every station change. It was
        // built once inside initSubsystems, whose only callers are in boot():
        // after "Next →" the scene viewer kept listening to station 1's doc, so a
        // teammate's station-2 share landed somewhere nobody here was watching.
        // Mirrors app.js _armTeamShareSync; the handle lives out here so
        // goToLocation can tear the previous station's listener down.
        var teamShareUnsub = null;
        var shareTeamId = null;

        function armTeamShareSync() {
            try {
                if (typeof teamShareUnsub === 'function') {
                    try { teamShareUnsub(); } catch (e) { /* already gone */ }
                    teamShareUnsub = null;
                }
                if (!shareTeamId || !currentScenario || typeof firebase === 'undefined' ||
                    !firebase.firestore || !firebase.apps || !firebase.apps.length) return;
                // Same id as app.js _teamShareDocRef: `__` between the parts.
                var suffix = window.RashomonNarrative?.shareWeekSuffix?.() || '';
                var shareDocId = shareTeamId + '__' + currentScenario.id + '__loc' + currentLocation + suffix;
                // What the record holds when the view opens was shared
                // before the student came in: it is applied as a replay,
                // with no chip (showShareChip). That is the first snapshot,
                // and, where the device's cache answered first, everything
                // up to the server's first answer; hence the metadata
                // changes, or a cached record the server confirms unchanged
                // would leave the next real share counted as a replay. A
                // share in a later snapshot arrived while the student was
                // here, and shows the chip.
                var settled = false;
                teamShareUnsub = firebase.firestore().collection('teamShares').doc(shareDocId)
                    .onSnapshot({ includeMetadataChanges: true }, function (snap) {
                        var replay = !settled;
                        if (!(snap && snap.metadata && snap.metadata.fromCache)) settled = true;
                        if (!snap || !snap.exists) return;
                        var shares = (snap.data() || {}).shares || {};
                        shareReplaying = replay;
                        try {
                            Object.keys(shares).forEach(function (role) {
                                var info = shares[role] || {};
                                try {
                                    window.RashomonNarrative.applyRemoteShare(
                                        role, info.method || 'described_it',
                                        info.at ? Date.parse(info.at) : Date.now());
                                } catch (e) { /* idempotent — next snapshot retries */ }
                            });
                        } finally {
                            shareReplaying = false;
                        }
                    }, function (e) { console.warn('[SceneViewer] teamShares listener:', e); });
            } catch (e) { /* sharing sync is best-effort on the scene viewer */ }
        }

        function initSubsystems() {
            if (!currentScenario) return;

            // Dialogue system. init() wires DOM + listeners only; per-character
            // greetings are resolved at interaction time from the scenario's
            // characters (see showDialogue / the Characters panel), so nothing
            // is passed here.
            if (window.dialogueSystem) {
                window.dialogueSystem.init();
                // Propagate the page language so a Greek learner gets Greek NPC
                // dialogue (the modules default to 'en' and only switch on setLanguage).
                if (typeof window.dialogueSystem.setLanguage === 'function') window.dialogueSystem.setLanguage(currentLang);
                console.log('[SceneViewer] Dialogue system initialized');
            }

            // Decision system — the scenario's decision points live at the
            // scenario root (not per-location), so pass them in so the live UI
            // shows the CURRENT scenario's decisions rather than the built-in HVAC set.
            //
            // The team blob is read ONCE, here, because two subsystems
            // need it: the decisionSystem block and RashomonNarrative (a
            // 3-member team must not be graded against four roles).
            var gateTeamId = null;
            var gateTeamSize = null;
            try {
                var teamBlob = JSON.parse(localStorage.getItem('marsvet-team') || 'null');
                if (teamBlob && teamBlob.teamId) gateTeamId = teamBlob.teamId;
                if (teamBlob && teamBlob.teamMembers && teamBlob.teamMembers.length) {
                    gateTeamSize = teamBlob.teamMembers.length;
                }
            } catch (e) { /* no team on the device */ }

            if (window.decisionSystem) {
                var decisions = Array.isArray(currentScenario.decisionPoints)
                    ? currentScenario.decisionPoints : [];
                // A teacher can remove every question. Leave no ready questions behind.
                if (currentScenario.ownerUid || String(currentScenario.id || '').indexOf('custom-') === 0) {
                    window.decisionSystem.decisionPoints = {};
                }
                window.decisionSystem.init(decisions);
                // Propagate the page language so the Decide UI (question, options,
                // feedback) renders the scenario's authored Greek, not the 'en' default.
                if (typeof window.decisionSystem.setLanguage === 'function') window.decisionSystem.setLanguage(currentLang);
                // Tell the decision system which location is current, so its
                // decision_vote analytics are attributable per location.
                window.decisionSystem.locationIndex = currentLocation;
                // RECORDER GATE: hand over the student's role and team context
                // (the marsvet-team blob is written by the student shell on the
                // same origin) so only the Recorder logs the official team
                // answer and teammates follow it live. Without a team the gate
                // degrades open — solo/guest sessions are never blocked.
                if (typeof window.decisionSystem.setRole === 'function') {
                    window.decisionSystem.setRole(currentRole);
                }
                if (typeof window.decisionSystem.setTeamContext === 'function') {
                    window.decisionSystem.setTeamContext({ teamId: gateTeamId, scenarioId: currentScenario.id });
                    enterSeat();
                    // Ask the shared resolver rather than handing it
                    // the scene viewer's own reading. gateTeamSize came from the same
                    // `marsvet-team` blob js/team-size.js reads, only earlier
                    // (so it could predate the async team join) and without the
                    // capacity fallback — which is how a four-person team ended
                    // up running its consensus maths against the default of 3.
                    if (typeof window.decisionSystem.setTeamSize === 'function') {
                        window.decisionSystem.setTeamSize();
                    }
                }
                if (decisions.length > 0) {
                    console.log('[SceneViewer] Decision system initialized:', decisions.length, 'decision points');
                }
                // The page starts with no history, so a decision the team
                // answered at another station, or this device before a
                // reload, would read as still to make: Decide would send the
                // student back for it. Mark those answered first.
                restoreAnsweredDecisions(gateTeamId);
                updateDecideButtonState();
                if (typeof window.decisionSystem.loadTeamAnswers === 'function') {
                    window.decisionSystem.loadTeamAnswers().then(function (n) { if (n) updateDecideButtonState(); });
                }
            }

            // Arm the narrative record on the page where decisions are
            // actually made. initialize() rehydrates the same lesson's
            // persisted state, so a second station's visit continues the
            // record rather than restarting it.
            if (window.NarrativeBranch) {
                window.NarrativeBranch.initialize(currentScenario.id);
            }

            // Rashomon Narrative
            if (window.RashomonNarrative) {
                // Pass the team size. RashomonNarrative resolved it from
                // window.app._getTeamSize(), and app.js is not loaded on the
                // page, so it fell back to 4 and graded a 3-member team
                // against a Critic they never had: completeness stuck at 75%,
                // isComplete false forever, and the writing prompt telling
                // them to collect a viewpoint from a teammate who does not
                // exist.
                //
                // Completeness asks "can the perspective
                // ever arrive?", which is a GATE, so it takes presence. It now
                // goes through the shared resolver so an unreadable roster
                // falls back to CAPACITY rather than to a hardcoded 4 inside
                // RashomonNarrative — the same deadlock as before, reached by
                // a different route.
                var rashomonTeamSize = window.TeamSize
                    ? window.TeamSize.forGating(null, gateTeamId)
                    : gateTeamSize;
                // The page language, before init. setLanguage() was
                // called from nowhere in the app, so _language sat on the 'en'
                // default and a Greek student read the perspective text, the
                // NPC acknowledgement and the writing prompt in English.
                if (typeof window.RashomonNarrative.setLanguage === 'function') {
                    try { window.RashomonNarrative.setLanguage(currentLang); }
                    catch (e) { /* non-fatal */ }
                }
                // The week too. session_number was null on every row of
                // the rashomon_sharing table from every surface, because no
                // caller had ever passed it. The scene viewer does not load app.js,
                // so read the same key getCurrentWeek() reads.
                var rashomonWeek = parseInt(localStorage.getItem('marsvet-current-week') || '1', 10);
                if (teamBlob && Number.isInteger(teamBlob.roleWeek)) rashomonWeek = teamBlob.roleWeek;
                window.RashomonNarrative.init(currentScenario, currentRole, currentLocation,
                    { teamId: gateTeamId, teamSize: rashomonTeamSize,
                      sessionNumber: isFinite(rashomonWeek) ? rashomonWeek : null });
                console.log('[SceneViewer] Rashomon Narrative initialized');

                // Wire the SHARING signal into the scene viewer's Rashomon
                // (mirrors app.js _armTeamShareSync). Without it, story
                // completeness was hard-stuck at 0% for the whole AR visit
                // even after every teammate marked shared on their shells —
                // and LivingStory's health metric (70% weighted on sharing)
                // could never climb, so on-task asymmetric teams were
                // force-shown "worried NPC" interventions mid-AR.
                // applyRemoteShare is idempotent and records no research
                // data; solo/guest (no team/db) degrades to prior behavior.
                //
                // The listener itself moved to armTeamShareSync above so
                // a station change can re-key it. The call below is the first arm.
                shareTeamId = gateTeamId;
                armTeamShareSync();
            }

            // Living Story (only for asymmetric condition)
            if (window.LivingStory && currentCondition.indexOf('ASYM') !== -1) {
                // The page language first: LivingStory writes its nudges in
                // the language it holds, and nothing on the page told it.
                if (typeof window.LivingStory.setLanguage === 'function') window.LivingStory.setLanguage(currentLang);
                window.LivingStory.init();
                window.LivingStory.startSession(currentScenario.id);
                console.log('[SceneViewer] Living Story started');
                // The collaboration-reactive scene (js/collab-scene.js). It
                // acts only while LivingStory runs, so a symmetric arm, the
                // training scenario and a paper arm never see it.
                if (window.CollabScene && typeof window.CollabScene.attach === 'function') {
                    collabScene = window.CollabScene.attach({
                        wrapperEl: wrapperEl,
                        // Its nudge goes under the guide's slot in the
                        // findings panel, in the page's flow, never over the
                        // scene, and waits while Station Info, Characters or
                        // a character's line (.has-layer) or More's menu
                        // (.has-menu) is open.
                        noticeHost: document.getElementById('inspection-findings') || document.getElementById('scene-container') || wrapperEl,
                        noticeAfter: document.getElementById('cam-guide-dock'),
                        quiet: function () {
                            var band = document.getElementById('inspection-findings');
                            return !!(band && (band.classList.contains('has-layer') || band.classList.contains('has-menu')));
                        },
                        lang: currentLang,
                        context: function () {
                            return { scenarioId: currentScenario && currentScenario.id, locationIndex: currentLocation };
                        }
                    });
                }
            }
        }

        // ══════════════════════════════════════════════
        // Pinch-to-zoom and pan on .scene-image-wrapper
        // ══════════════════════════════════════════════
        var scale = 1;
        var translateX = 0;
        var translateY = 0;
        var minScale = 1;
        var maxScale = 4;

        var pinchStartDist = 0;
        var pinchStartScale = 1;
        var isPinching = false;
        var isPanning = false;
        var panStartX = 0;
        var panStartY = 0;
        var panStartTransX = 0;
        var panStartTransY = 0;
        var lastTapTime = 0;
        var lastTapX = 0;
        var lastTapY = 0;

        var zoomIndicator = document.getElementById('zoom-indicator');
        var zoomTimeout = null;

        function applyTransform() {
            wrapperEl.style.transform = 'scale(' + scale + ') translate(' + translateX + 'px, ' + translateY + 'px)';
        }

        function zoomLabel() {
            var level = scale.toFixed(1);
            return (currentLang === 'el' ? level.replace('.', ',') : level) + 'x';
        }

        function showZoomLevel() {
            if (zoomIndicator) {
                zoomIndicator.textContent = zoomLabel();
                zoomIndicator.classList.add('visible');
                clearTimeout(zoomTimeout);
                zoomTimeout = setTimeout(function() {
                    zoomIndicator.classList.remove('visible');
                }, 800);
            }
        }

        function clampTranslation() {
            if (scale <= 1) {
                translateX = 0;
                translateY = 0;
                return;
            }
            var maxX = (scale - 1) * wrapperEl.offsetWidth / (2 * scale);
            var maxY = (scale - 1) * wrapperEl.offsetHeight / (2 * scale);
            translateX = Math.max(-maxX, Math.min(maxX, translateX));
            translateY = Math.max(-maxY, Math.min(maxY, translateY));
        }

        function resetZoom() {
            scale = 1;
            translateX = 0;
            translateY = 0;
            applyTransform();
            syncZoomButtons();
        }

        function panScene(dx, dy) {
            translateX += dx / scale;
            translateY += dy / scale;
            clampTranslation();
            applyTransform();
        }

        // Transformed clues can take keyboard focus beyond the clipped picture.
        wrapperEl.addEventListener('focusin', function (e) {
            if (scale <= 1 || !e.target.matches('.arov-hotspot, .scene-hotspot')) return;
            var clue = e.target.getBoundingClientRect();
            var x = clue.left + clue.width / 2, y = clue.top + clue.height / 2;
            if (e.target.contains(document.elementFromPoint(x, y))) return;
            var view = wrapperEl.parentNode.getBoundingClientRect();
            panScene(view.left + view.width / 2 - x, view.top + view.height / 2 - y);
        });

        function getTouchDist(t1, t2) {
            var dx = t1.clientX - t2.clientX;
            var dy = t1.clientY - t2.clientY;
            return Math.sqrt(dx * dx + dy * dy);
        }

        // Touch events
        wrapperEl.addEventListener('touchstart', function(e) {
            if (e.touches.length === 2) {
                isPinching = true;
                isPanning = false;
                pinchStartDist = getTouchDist(e.touches[0], e.touches[1]);
                pinchStartScale = scale;
                e.preventDefault();
            } else if (e.touches.length === 1) {
                // Touching the scene (tap/pan start) is on-task
                // activity for LivingStory's clock (see focus()).
                try {
                    if (window.LivingStory && typeof window.LivingStory.noteActivity === 'function') {
                        window.LivingStory.noteActivity();
                    }
                } catch (err) { /* best-effort */ }
                // Double-tap detection. Two guards: the taps must land
                // CLOSE TOGETHER (~36px) — two quick taps on two different
                // clue rings are two interactions, not a zoom reset — and a
                // tap on an interactive marker never counts toward one, so
                // rapid taps on the SAME ring aren't swallowed either.
                var tx = e.touches[0].clientX;
                var ty = e.touches[0].clientY;
                var onMarker = e.target && e.target.closest &&
                    e.target.closest('.arov-hotspot, .scene-hotspot, button');
                var now = Date.now();
                if (!onMarker && now - lastTapTime < 300 &&
                    Math.hypot(tx - lastTapX, ty - lastTapY) < 36) {
                    resetZoom();
                    showZoomLevel();
                    e.preventDefault();
                    lastTapTime = 0;
                    return;
                }
                lastTapTime = onMarker ? 0 : now;
                lastTapX = tx;
                lastTapY = ty;

                if (scale > 1) {
                    isPanning = true;
                    panStartX = e.touches[0].clientX;
                    panStartY = e.touches[0].clientY;
                    panStartTransX = translateX;
                    panStartTransY = translateY;
                }
            }
        }, { passive: false });

        wrapperEl.addEventListener('touchmove', function(e) {
            if (isPinching && e.touches.length === 2) {
                var dist = getTouchDist(e.touches[0], e.touches[1]);
                scale = pinchStartScale * (dist / pinchStartDist);
                scale = Math.max(minScale, Math.min(maxScale, scale));
                syncZoomButtons();
                clampTranslation();
                applyTransform();
                showZoomLevel();
                wakeZoomControls();
                e.preventDefault();
            } else if (isPanning && e.touches.length === 1 && scale > 1) {
                var dx = (e.touches[0].clientX - panStartX) / scale;
                var dy = (e.touches[0].clientY - panStartY) / scale;
                translateX = panStartTransX + dx;
                translateY = panStartTransY + dy;
                clampTranslation();
                applyTransform();
                e.preventDefault();
            }
        }, { passive: false });

        wrapperEl.addEventListener('touchend', function(e) {
            if (e.touches.length < 2) isPinching = false;
            if (e.touches.length === 0) isPanning = false;
        });

        // Mouse wheel zoom for desktop
        document.getElementById('scene-container').addEventListener('wheel', function(e) {
            e.preventDefault();
            var delta = e.deltaY > 0 ? -0.15 : 0.15;
            scale = Math.max(minScale, Math.min(maxScale, scale + delta));
            clampTranslation();
            applyTransform();
            showZoomLevel();
            syncZoomButtons();
            wakeZoomControls();
        }, { passive: false });

        // Visible zoom controls + double-click. Zoom was gesture-only (pinch /
        // wheel), which is invisible — especially on desktop. The buttons give an
        // obvious, pointer- and keyboard-accessible way to zoom in and read the
        // baked scene labels, and to reset back to fit.
        function syncZoomButtons() {
            var zi = document.getElementById('zoom-in');
            var zo = document.getElementById('zoom-out');
            var focused = document.activeElement;
            if (zi) zi.disabled = scale >= maxScale - 0.001;
            if (zo) zo.disabled = scale <= minScale + 0.001;
            document.querySelectorAll('[data-pan]').forEach(function (b) { b.disabled = scale <= minScale; });
            if (focused && focused.disabled && (focused === zi || focused === zo)) {
                document.getElementById('zoom-reset').focus();
            }
        }
        // Brighten the (normally dimmed) zoom controls for a moment whenever the
        // student is actually zooming, then let them fade back so they stay out
        // of the way while reading/tapping the scene.
        var zoomWakeTimer = null;
        function wakeZoomControls() {
            var z = document.getElementById('zoom-ctrl');
            if (!z) return;
            z.classList.add('awake');
            clearTimeout(zoomWakeTimer);
            zoomWakeTimer = setTimeout(function () { z.classList.remove('awake'); }, 2200);
        }
        function zoomBy(delta) {
            scale = Math.max(minScale, Math.min(maxScale, scale + delta));
            clampTranslation();
            applyTransform();
            showZoomLevel();
            syncZoomButtons();
            wakeZoomControls();
        }
        (function wireZoomControls() {
            var zi = document.getElementById('zoom-in');
            var zo = document.getElementById('zoom-out');
            var zr = document.getElementById('zoom-reset');
            if (zi) zi.addEventListener('click', function () { zoomBy(0.5); });
            if (zo) zo.addEventListener('click', function () { zoomBy(-0.5); });
            if (zr) zr.addEventListener('click', function () { resetZoom(); showZoomLevel(); });
            document.querySelectorAll('[data-pan]').forEach(function (b) {
                b.addEventListener('click', function () {
                    var d = b.dataset.pan;
                    var x = d === 'Left' ? 1 : d === 'Right' ? -1 : 0;
                    var y = d === 'Up' ? 1 : d === 'Down' ? -1 : 0;
                    panScene(x * wrapperEl.offsetWidth / 3, y * wrapperEl.offsetHeight / 3);
                });
            });
            var sc = document.getElementById('scene-container');
            if (sc) sc.addEventListener('dblclick', function (e) {
                if (e.target.closest('button')) return;
                e.preventDefault();
                if (scale > 1.01) { resetZoom(); }
                else { scale = 2.2; clampTranslation(); applyTransform(); }
                showZoomLevel();
                syncZoomButtons();
            });
            syncZoomButtons();
        })();

        // Overlay teacher-published customScenarios over the static
        // bundles — same merge index.html performs at boot. Without it a
        // scenario authored for a registry subject (or a teacher-edited
        // built-in) is invisible to the scene viewer ("Scenario not found").
        // Resolves quickly and silently when Firebase isn't configured or
        // the device is offline; the static bundles still render.
        function overlayCustomScenarios() {
            try {
                if (typeof SCENARIOS_DATA === 'undefined') return Promise.resolve();
                if (typeof firebase === 'undefined' || !window.IS_FIREBASE_CONFIGURED) return Promise.resolve();
                // No App Check from here: the page's other scripts start it.
                MV.fb.ensure({ appCheck: false, onMissingConfig: 'throw' });
                // Scope to the joined class's teacher (same source the student
                // app uses) so only that teacher's scenario copies overlay; the
                // built-ins stay pristine. No class link → no overlay.
                var ownerUid = null;
                try {
                    var link = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
                    ownerUid = (link && link.teacherUid) || null;
                } catch (_) { /* no class link */ }
                if (!ownerUid || window.CustomScenes.usesReadyStories()) return Promise.resolve();
                var read = firebase.firestore().collection('customScenarios')
                    .where('ownerUid', '==', ownerUid).get();
                // Only the first answer counts. Wait for the teacher's key.
                var ds = window.decisionSystem;
                if (ds) { ds.loadingStory = true; updateDecideButtonState(); }
                return read.then(function (snap) {
                        // Without a connection the device answers, maybe with nothing.
                        teacherStoryRead = !(snap.metadata && snap.metadata.fromCache);
                        snap.forEach(function (docSnap) {
                            var custom = docSnap.data();
                            if (!custom || !custom.id || !Array.isArray(custom.locations)) return;
                            var placed = false;
                            // Replace EVERY bucket copy (the Week 0 training
                            // scenario is duplicated across subjects) — a
                            // first-hit stop left the other subjects stale.
                            Object.keys(SCENARIOS_DATA).forEach(function (key) {
                                var specData = SCENARIOS_DATA[key];
                                if (!specData || !Array.isArray(specData.scenarios)) return;
                                for (var i = 0; i < specData.scenarios.length; i++) {
                                    if (specData.scenarios[i].id === custom.id) {
                                        specData.scenarios[i] = window.CustomScenes.forStudent(custom, specData.scenarios[i]);
                                        placed = true;
                                        return;
                                    }
                                }
                            });
                            if (!placed && custom.specialization && window.CustomScenes.forStudent(custom)) {
                                if (!SCENARIOS_DATA[custom.specialization] &&
                                    window.SubjectsRegistry && SubjectsRegistry.get(custom.specialization)) {
                                    SCENARIOS_DATA[custom.specialization] = {
                                        name: SubjectsRegistry.labelFor(custom.specialization, 'en'),
                                        scenarios: []
                                    };
                                }
                                if (SCENARIOS_DATA[custom.specialization] &&
                                    Array.isArray(SCENARIOS_DATA[custom.specialization].scenarios)) {
                                    SCENARIOS_DATA[custom.specialization].scenarios.push(custom);
                                }
                            }
                        });
                    })
                    .catch(function (err) {
                        console.warn('[SceneViewer] customScenarios overlay skipped:', err && err.message);
                    }).finally(function () {
                        if (ds) { ds.loadingStory = false; updateDecideButtonState(); }
                    });
            } catch (err) {
                console.warn('[SceneViewer] customScenarios overlay skipped:', err && err.message);
                return Promise.resolve();
            }
        }

        // ── Init ──
        function boot() {
            // Paint the chrome for the active language first — applyChromeLang() also
            // syncs the EN/EL toggle button to the URL's ?lang= (it used to
            // stay "EN" even when the page loaded in Greek).
            applyChromeLang();
            loadScenarioData();
            // Before loadLocation: the entry station's hotspot_location_start
            // and ar_overlay_activated are logged synchronously inside it.
            armLearningAnalytics();
            if (locations.length > 0) {
                loadLocation(startLocation);
            }
            initObservationTracker();
            initSubsystems();
            setCalloutDock();
            // If the static bundles missed the scenario, retry once after
            // the custom-scenario overlay lands (teacher-authored subject).
            if (!currentScenario) {
                overlayCustomScenarios().then(function () {
                    loadScenarioData();
                    if (currentScenario && locations.length > 0) {
                        loadLocation(startLocation);
                        // The boot-time initSubsystems() ran with
                        // currentScenario === null and bailed, so without
                        // the re-run the Decide button kept the default
                        // built-in questions over an unrelated custom
                        // scenario, Rashomon never initialised, and
                        // LA.trackSessionStart never armed — every AR
                        // research event silently dropped.
                        initSubsystems();
                        updateDecideButtonState();
                    }
                });
            } else {
                // Built-in found — still overlay in the background, and
                // REFRESH when the overlay actually replaced the open
                // scenario: nothing re-read SCENARIOS_DATA after the merge,
                // so a teacher-edited copy never appeared in the scene viewer for
                // the whole page life while index.html showed it.
                overlayCustomScenarios().then(function () {
                    var before = currentScenario;
                    loadScenarioData();
                    if (currentScenario && currentScenario !== before) {
                        // Stay on the station the student is looking at NOW.
                        // Was `currentLocation || startLocation`: station 0
                        // is a falsy index, so a student who had pressed
                        // Previous back to the first station while the
                        // .get() was in flight was yanked to the ?location=
                        // deep-link station. Same order as boot and the re-init above:
                        // loadLocation first, so the per-station subsystems
                        // (decision locationIndex, Rashomon, teamShares doc)
                        // are keyed to the station actually shown.
                        loadLocation(currentLocation);
                        initSubsystems();
                        updateDecideButtonState();
                    }
                });
            }
        }

        // Keep the AR info callout (a fixed, bottom-docked panel from
        // ar-overlay.js) sitting just ABOVE the bottom controls bar rather than
        // behind it — the bar wraps to two rows on a phone, so a static offset
        // collided with it. Publish the bar's real height as a CSS var the
        // callout reads (--arov-dock-bottom), refreshed on resize/rotate.
        function setCalloutDock() {
            var bar = document.querySelector('.bottom-controls');
            var h = bar ? bar.offsetHeight : 72;
            document.documentElement.style.setProperty('--arov-dock-bottom', (h + 14) + 'px');
        }
        window.addEventListener('resize', setCalloutDock);
        window.addEventListener('orientationchange', function () { setTimeout(setCalloutDock, 250); });

        document.addEventListener('DOMContentLoaded', boot);

        // If DOM already loaded (script at bottom of body)
        if (document.readyState !== 'loading') {
            boot();
        }
    })();

    /* ====================================================================
       Dialog semantics for the four AR overlays (no Vocabulary panel).

       Decide, Talk (a character's line), Info and Characters are pages
       under the header; they opened as centred overlays over the camera
       view once, and none of them behaved like a dialog: a grep of scene-viewer.html for `role="dialog"`, `aria-modal`,
       `.focus()`, `keydown` and `Escape` returned ZERO matches.

       So a student navigating by keyboard pressed Enter on "Decide", the
       modal appeared, and focus stayed on the button in the bottom bar.
       They then had to Tab forward through the remaining bottom controls to
       reach the answer options, nothing announced that a modal had opened,
       and Escape did nothing — the only way out was a "−" the modal does not
       explain. The Decision point is the core graded interaction of the AR
       scene.

       Why an observer rather than editing the five open paths: they do not
       share one. Info/Characters toggle from scene-viewer.html, Talk goes
       through dialogueSystem.hide(), and the decision modal is opened by
       decision-system.js adding `.active`. All four DO agree on how "open"
       looks, so watching that is the one hook that covers the decision
       modal without reaching into another module.

       _sync() is separated from the observer that calls it so the behaviour
       can be driven directly by a unit test.
       ==================================================================== */
    window.MarsArDialogs = (function () {
        'use strict';

        // labelledBy is the element already on screen that names the dialog.
        // close is how the page itself closes it, so Escape does exactly what
        // the visible control does — including the "one panel at a time"
        // bookkeeping in closeAllPanels().
        var REGISTRY = [
            // page: Decide is a page under the header, not a card over the scene. It is a
            // labelled region like the in-page panels, Tab is not held in
            // it, and the header's ← Back stays in reach; what it covers (the
            // scene, the findings panel, the bar) is made inert while it is
            // open, so focus and taps cannot land on what cannot be seen.
            // The findings panel does not step aside for it (syncLayer).
            { id: 'decision-container', labelledBy: 'decision-title', inPage: true, page: true,
              close: function () { if (window.minimizeDecision) window.minimizeDecision(); } },
            // layer: a character's line, Station Info and Characters are
            // pages under the header as Decide is (owner's phone test,
            // 11 December 2026); they opened in the findings panel's place.
            // While one is open the findings panel carries .has-layer, so
            // the collaboration nudge waits (quiet) as it did then.
            { id: 'dialogue-container', labelledBy: 'npc-name', inPage: true, page: true, layer: true,
              close: function () { if (window.closeDialogue) window.closeDialogue(); } },
            { id: 'ar-info-panel', labelledBy: 'info-panel-title', inPage: true, page: true, layer: true,
              close: function () { if (window.toggleInfoPanel) window.toggleInfoPanel(); } },
            { id: 'agents-panel', labelledBy: 'agents-panel-title', inPage: true, page: true, layer: true,
              close: function () { if (window.toggleAgentsPanel) window.toggleAgentsPanel(); } }
        ];

        var FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), ' +
                        'select, textarea, [tabindex]:not([tabindex="-1"])';

        // Open dialogs, most recently opened last. Escape closes the last —
        // the one the student is actually looking at.
        var stack = [];
        // Where focus was before the FIRST dialog opened. Restored when the
        // last one closes; nested opens must not overwrite it with a node
        // inside a dialog that is about to disappear.
        var restoreTo = null;

        function el(id) { return document.getElementById(id); }

        /**
         * All four agree on the signal: `.active` plus not display:none.
         * Characters also toggles inline display, which is why both halves
         * are needed.
         */
        function isOpen(node) {
            return !!node && node.classList.contains('active') &&
                node.style.display !== 'none';
        }

        function focusablesIn(node) {
            return Array.prototype.filter.call(
                node.querySelectorAll(FOCUSABLE),
                function (f) { return f.offsetParent !== null || f === document.activeElement; }
            );
        }

        /**
         * Move focus into a dialog that has just opened. A page takes focus
         * itself, so its name is read and Tab goes on through it in order.
         * On Decide the first control is the guide's tip, which the guide
         * can replace a moment later, and focus on a replaced node falls
         * back to the body.
         */
        function focusInto(node, entry) {
            if (entry && entry.page) {
                node.setAttribute('tabindex', '-1');
                node.focus();
                return;
            }
            var list = focusablesIn(node);
            if (list.length) { list[0].focus(); return; }
            // Nothing focusable yet (options render asynchronously). Focus the
            // dialog itself so the student is at least inside it and the name
            // is announced, rather than left on the button behind it.
            node.setAttribute('tabindex', '-1');
            node.focus();
        }

        function markUp(entry, node) {
            var role = entry.inPage ? 'region' : 'dialog';
            if (node.getAttribute('role') !== role) node.setAttribute('role', role);
            if (entry.inPage) node.removeAttribute('aria-modal');
            else node.setAttribute('aria-modal', 'true');
            if (entry.labelledBy && el(entry.labelledBy)) {
                node.setAttribute('aria-labelledby', entry.labelledBy);
            }
        }

        /**
         * While Station Info, Characters or a character's line is open, the
         * findings panel says so (.has-layer) and the collaboration nudge
         * waits. The panel itself stays as it is under the page, so it comes
         * back where it was.
         */
        function syncLayer() {
            var host = el('inspection-findings');
            if (!host) return;
            var any = REGISTRY.some(function (entry) {
                return entry.layer && isOpen(el(entry.id));
            });
            host.classList.toggle('has-layer', any);
        }

        // What the open pages made inert, so that closing them gives back
        // exactly that and leaves alone anything inert for its own reasons,
        // and which pages they were: a page that takes another's place
        // (Characters, then a character's line) is covered afresh.
        var covered = [];
        var coveredFor = '';

        /** Fixed above the page (a notice, a banner): it is not covered. */
        function floatsAbove(child, page) {
            try {
                var cs = window.getComputedStyle(child);
                if (cs.position !== 'fixed') return false;
                var z = parseInt(cs.zIndex, 10);
                var mine = parseInt(window.getComputedStyle(page).zIndex, 10) || 0;
                return isFinite(z) && z > mine;
            } catch (e) { return false; }
        }

        /**
         * A page (Decide, Station Info, Characters, a character's line)
         * covers everything under the header: the body's other children take
         * no focus and no taps while it is open. The header, the open demo's
         * DEMO bar and the open pages themselves stay (Decide can open over
         * another page), and so do a live region (the offline line, which
         * must still be read out) and anything fixed above the page.
         */
        function syncCover() {
            var pages = [];
            REGISTRY.forEach(function (entry) {
                var node = el(entry.id);
                if (entry.page && isOpen(node)) pages.push(node);
            });
            var key = pages.map(function (p) { return p.id; }).join(' ');
            if (key === coveredFor) return;
            coveredFor = key;
            covered.forEach(function (child) { child.removeAttribute('inert'); });
            covered = [];
            if (!pages.length) return;
            Array.prototype.forEach.call(document.body.children, function (child) {
                if (pages.some(function (p) { return child === p || child.contains(p); })) return;
                if (child.matches && child.matches('.ar-header, #marsvet-demo-ribbon, script, style, ' +
                    '[role="status"], [role="alert"], [aria-live]')) return;
                if (child.hasAttribute('inert') || floatsAbove(child, pages[0])) return;
                child.setAttribute('inert', '');
                covered.push(child);
            });
        }

        /**
         * Reconcile the focus/stack state with what is actually on screen.
         * Idempotent: calling it when nothing changed does nothing.
         */
        function sync() {
            REGISTRY.forEach(function (entry) {
                // An ad-hoc dialog is not `.active`-driven, so the
                // reconciler must leave it alone. pushTransient owns its
                // lifetime; sync() would immediately pop it back off.
                if (entry.transient) return;
                var node = el(entry.id);
                if (!node) return;
                var open = isOpen(node);
                var at = stack.indexOf(entry.id);

                if (open && at === -1) {
                    if (!stack.length) {
                        var opener = window.MV && MV.html.opener ? MV.html.opener() : document.activeElement;
                        restoreTo = (opener && opener !== document.body) ? opener : null;
                    }
                    stack.push(entry.id);
                    markUp(entry, node);
                    // What the open pages cover is worked out before focus
                    // goes in: a page that takes another's place (a
                    // character's line after Characters) was covered by it.
                    syncCover();
                    focusInto(node, entry);
                } else if (!open && at !== -1) {
                    stack.splice(at, 1);
                    if (!entry.inPage) node.removeAttribute('aria-modal');
                    // What a page covered takes focus again first: the
                    // Decide button it returns to is in the covered bar.
                    syncCover();
                    if (!stack.length && restoreTo && restoreTo.focus) {
                        // Only if focus is still stranded in the thing that
                        // just closed — never yank it from wherever the
                        // student has since moved.
                        if (!document.activeElement ||
                            document.activeElement === document.body ||
                            node.contains(document.activeElement)) {
                            restoreTo.focus();
                        }
                        restoreTo = null;
                    }
                }
            });
            syncLayer();
            syncCover();
        }

        function topNode() {
            return stack.length ? el(stack[stack.length - 1]) : null;
        }

        /**
         * Take ownership of a dialog built AFTER start() ran.
         *
         * decision-system.js creates its confirm card when an option is
         * picked and appends it to <body>, so it is a SIBLING of the decision
         * modal rather than a child. The keydown handler is on document in the
         * CAPTURE phase, so it ran first and applied the decision modal's
         * trap to a keypress meant for the card: Tab dragged the student out
         * of the confirm and back into the modal it was covering, and Escape
         * closed the modal UNDERNEATH instead of the confirm on top.
         *
         * Registering the card makes it the top of the stack, so both
         * behaviours address the thing the student is actually looking at.
         */
        function pushTransient(node, close) {
            if (!node || !node.id || stack.indexOf(node.id) !== -1) return;
            REGISTRY.push({ id: node.id, labelledBy: null, transient: true,
                            close: function () { if (close) close(); } });
            stack.push(node.id);
            focusInto(node);
        }

        function popTransient(node) {
            if (!node || !node.id) return;
            var at = stack.indexOf(node.id);
            if (at !== -1) stack.splice(at, 1);
            for (var i = REGISTRY.length - 1; i >= 0; i--) {
                if (REGISTRY[i].transient && REGISTRY[i].id === node.id) REGISTRY.splice(i, 1);
            }
        }

        function onKeydown(e) {
            if (!stack.length) return;
            var key = e.key;

            if (key === 'Escape' || key === 'Esc') {
                var id = stack[stack.length - 1];
                var entry = REGISTRY.filter(function (r) { return r.id === id; })[0];
                if (entry) {
                    e.preventDefault();
                    entry.close();
                    sync();
                }
                return;
            }

            if (key !== 'Tab') return;
            // Keep Tab inside the dialog. Without the trap, Tab walks straight
            // out into the bottom control bar the modal is covering. A page
            // holds no trap: what it covers is inert, so Tab moves on through
            // the header and the page.
            var topId = stack[stack.length - 1];
            var topEntry = REGISTRY.filter(function (r) { return r.id === topId; })[0];
            if (topEntry && topEntry.inPage) return;
            var node = topNode();
            if (!node) return;
            var list = focusablesIn(node);
            if (!list.length) { e.preventDefault(); return; }
            var first = list[0], last = list[list.length - 1];
            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault(); last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault(); first.focus();
            } else if (!node.contains(document.activeElement)) {
                e.preventDefault(); first.focus();
            }
        }

        function start() {
            // Mark up front so the role is present before the first open —
            // a screen reader that has already walked the page should not
            // find the overlays as anonymous divs.
            REGISTRY.forEach(function (entry) {
                var node = el(entry.id);
                if (node) markUp(entry, node);
            });
            document.addEventListener('keydown', onKeydown, true);

            if (typeof MutationObserver === 'function') {
                var obs = new MutationObserver(sync);
                REGISTRY.forEach(function (entry) {
                    var node = el(entry.id);
                    if (node) obs.observe(node, { attributes: true,
                        attributeFilter: ['class', 'style'] });
                });
            }
            sync();
        }

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', start);
        } else {
            start();
        }

        // Exposed for tests; also lets any future open path force a sync.
        return { sync: sync, _onKeydown: onKeydown, _registry: REGISTRY,
                 pushTransient: pushTransient, popTransient: popTransient,
                 _stack: function () { return stack.slice(); }, _start: start };
    })();
