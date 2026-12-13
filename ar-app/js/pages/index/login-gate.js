// Part of index.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
    (function studentLoginGate() {
        // A decision, not just a consent record.
        //
        // The two consent-wall gates in index.html read only
        // `marsvet_research_consent`. A student who pressed "Continue as Guest"
        // also has `marsvet_guest_mode`, and nothing here ever looked at it —
        // so the guest flag, the one thing that says "the student has already
        // answered", was unread at the exact point the wall decides whether to
        // appear.
        //
        // Today both keys are written together by ConsentManager, so the wall
        // IS skipped correctly. That makes the omission a single point of failure
        // rather than a live bug: lose the consent record alone — a partial
        // clear, a quota eviction, a future sweep that preserves one key and
        // not the other — and a student who already declined is asked to decide
        // again, with their answer sitting unread beside the question.
        // error-reporting.js and ar-hotspots.js already treat the guest flag as
        // independently authoritative; the two index.html gates were the odd ones out.
        //
        // DECLARED ABOVE THE try, deliberately: the fail-open catch below calls
        // it, and a `var` assigned inside the try is still undefined if
        // anything above it throws — which would make the fail-open path itself
        // throw, the one thing it exists to prevent.
        // Delegates to the one reader, installed in <head> so the
        // consent screen can be resolved before it is painted. Keeping a
        // second copy of the storage read here is exactly the drift the
        // "only the shared helper may read the record directly" rule exists
        // to prevent. Falls back to false — i.e. SHOW the form — if the head
        // script did not run.
        var hasDecidedConsent = function () {
            return !!(window.MARSVET_hasDecidedConsent
                && window.MARSVET_hasDecidedConsent());
        };
        try {
            // Already entered through a login flow in the current browser session.
            if (sessionStorage.getItem('marsvet-entered') === '1') return;
            // Manual kill switch for the pilot.
            if (localStorage.getItem('marsvet-disable-gate') === '1') {
                sessionStorage.setItem('marsvet-entered', '1');
                return;
            }
            // Never block when Firebase isn't available — fail open.
            if (!window.IS_FIREBASE_CONFIGURED || typeof firebase === 'undefined' || !firebase.auth) {
                sessionStorage.setItem('marsvet-entered', '1');
                return;
            }

            // The Firebase app is initialised by analytics/firebase-service.js,
            // which loads AFTER the login gate. Without initialising it here,
            // firebase.auth() below throws "No Firebase App", the gate's
            // catch fails open, and login is NEVER enforced. Initialise it
            // ourselves — idempotent, guarded on firebase.apps.length, through
            // MV.fb.ensure as firebase-service.js and student-login.html do.
            // No App Check here (firebase-service.js starts it), and with no
            // config the gate carries on without an app, to that fail-open.
            var fb = MV.fb.ensure({ appCheck: false, onMissingConfig: 'open' });

            // Order should be login → consent → app. A visitor who is about to be
            // bounced to login must not first SEE the consent screen flash. Hide the
            // initially-active consent screen until the async auth check decides:
            // reveal on allow() (logged in) and on any fail-open; on redirect we
            // navigate away, so it simply stays hidden. Visibility only — never
            // display:none, so a thrown error that skips reveal can't strand layout.
            var consentScreenEl = document.getElementById('consent-screen');

            // The consent screen flashed on EVERY page load for a
            // student who had already consented, which on the AR round-trip
            // (index -> scene-viewer -> index) means several times a lesson.
            //
            // #consent-screen ships as `class="screen active"`, and the code
            // that swaps to the landing screen is app.js checkConsentOnLoad(),
            // which runs on DOMContentLoaded. But revealGated() runs from
            // onAuthStateChanged, and on a round-trip the auth state is
            // already warm — so it resolves almost immediately, while app.js
            // (a very large file) is still parsing. The gate un-hid a consent
            // screen that was still the active one, and it stayed on screen
            // until app.js finally booted and swapped it away.
            //
            // A student re-reading a research consent form every time they
            // come back from the AR view is not a cosmetic problem: it makes
            // a settled decision look unsettled.
            //
            // The stored decision is in localStorage, so the gate can do the
            // swap ITSELF, synchronously, before revealing anything. app.js's
            // own check still runs and is still authoritative — the gate's swap only
            // stops the wrong screen being the one that gets revealed.
            var advancePastConsentIfDecided = function () {
                try {
                    if (!hasDecidedConsent()) return;
                    var landing = document.getElementById('landing-screen');
                    if (!consentScreenEl || !landing) return;
                    consentScreenEl.classList.remove('active');
                    landing.classList.add('active');
                } catch (e) { /* storage unavailable — app.js still decides */ }
            };
            // The LANDING screen has to be hidden too, not just consent.
            //
            // An earlier fix hid #consent-screen so a visitor about to be bounced would
            // not first see a research consent form. But app.js's own
            // checkConsentOnLoad() runs on DOMContentLoaded and swaps the
            // active screen to #landing-screen — and that swap does not wait
            // for the login gate. So for a student who had already consented, the
            // landing screen became active and visible while the auth check
            // was still outstanding, and stayed up until the redirect fired
            // (or until the 4s timeout did).
            //
            // The result is the app's home screen appearing for a second and
            // then vanishing to a login page: it reads as the app rejecting
            // someone it had already let in.
            //
            // Visibility only, never display:none — for the same reason
            // as before: a thrown error that skips the reveal must not be able to
            // strand the layout.
            var landingScreenEl = document.getElementById('landing-screen');
            var revealGated = function () {
                advancePastConsentIfDecided();
                if (consentScreenEl) consentScreenEl.style.visibility = '';
                if (landingScreenEl) landingScreenEl.style.visibility = '';
            };
            if (consentScreenEl) consentScreenEl.style.visibility = 'hidden';
            if (landingScreenEl) landingScreenEl.style.visibility = 'hidden';

            var decided = false;
            var allow = function () {
                if (decided) return; decided = true;
                revealGated();
                sessionStorage.setItem('marsvet-entered', '1');
            };
            var redirect = function () {
                if (decided) return; decided = true;
                // replace() so the bounced page doesn't enter history and
                // create a back-button loop.
                window.location.replace('student-login.html');
            };

            // No auth state restored in time → treat as not-logged-in.
            // Named so a confirmed real account can CANCEL it (below): once we
            // know the browser holds a logged-in account, the not-logged-in
            // timer must not fire.
            var redirectTimer = setTimeout(function () { if (!decided) redirect(); }, 4000);

            // app.js signs in anonymously during init, so an anonymous user
            // is NOT proof of login — only a persisted real account passes.
            fb.auth.onAuthStateChanged(function (user) {
                if (decided) return;
                if (user && !user.isAnonymous) {
                    // We now KNOW the browser holds a real (logged-in)
                    // account, so cancel the not-logged-in timer — the only
                    // remaining question is whether the account was
                    // teacher-removed (deletedStudents/{uid} tombstone, which
                    // students may read for their own uid). A slow tombstone
                    // read must NOT bounce a legitimately signed-in student to
                    // the login page, so the removal check gets its own short,
                    // FAIL-OPEN budget: a removed account is rare and the login
                    // page + firestore.rules still block it on the next real
                    // interaction, so a stalled read defaults to letting the
                    // valid student in.
                    clearTimeout(redirectTimer);
                    var tombDecided = false;
                    var settleAllow = function () {
                        if (tombDecided) return; tombDecided = true;
                        if (!decided) allow();
                    };
                    var settleRemoved = function () {
                        if (tombDecided) return; tombDecided = true;
                        if (decided) return;
                        try { sessionStorage.removeItem('marsvet-entered'); } catch (e2) {}
                        Promise.resolve(firebase.auth().signOut()).catch(function () {})
                            .then(function () { redirect(); });
                    };
                    // A teacher session must not be admitted as a student.
                    //
                    // The gate passed on `user && !user.isAnonymous` and read
                    // only the removal tombstone. On a shared device where a
                    // teacher signed into the hub and did not log out (Firebase
                    // LOCAL persistence, same origin), a student opening
                    // index.html — fresh tab, PWA cold start, bookmark, QR —
                    // entered the app running as the TEACHER's uid: the Me
                    // panel showed the teacher's name and email as the student,
                    // email-scoped roster reads ran as the teacher, and every
                    // auth-dependent write was attributed to the teacher
                    // account. Silently, and with no way for the student to
                    // notice.
                    //
                    // student-login.html has guarded exactly the teacher-session case
                    // all along (showTeacherNotice on an activated teachers/{uid}),
                    // which is why the bounce goes there rather than inventing
                    // a second notice here.
                    //
                    // Sent WITHOUT signing out, deliberately: the teacher's
                    // session is not the student's to end — they may be
                    // mid-lesson on the hub in another tab — and
                    // student-login's notice offers the choice explicitly.
                    // Contrast settleRemoved above, where the account itself is
                    // revoked and signing out is the point.
                    var settleTeacher = function () {
                        if (tombDecided) return; tombDecided = true;
                        if (decided) return;
                        try { sessionStorage.removeItem('marsvet-entered'); } catch (e2) {}
                        redirect();
                    };
                    // Both reads share the one 3s FAIL-OPEN budget. A stalled
                    // read still lets a valid student in — the cost of bouncing
                    // every student on a slow network is higher than the rare
                    // shared-device case, which firestore.rules and the login
                    // page still catch on the next real interaction.
                    setTimeout(settleAllow, 3000);
                    try {
                        var db = firebase.firestore();
                        Promise.all([
                            db.collection('deletedStudents').doc(user.uid).get()
                                .catch(function () { return null; }),
                            // `allow get` on /teachers is self-or-admin, so a
                            // teacher always reads their OWN doc and a student's
                            // read simply resolves to nothing. Either way the
                            // answer is available without extra permissions.
                            db.collection('teachers').doc(user.uid).get()
                                .catch(function () { return null; })
                        ]).then(function (docs) {
                            var tomb = docs[0], teacher = docs[1];
                            if (tomb && tomb.exists) { settleRemoved(); return; }
                            // `activated` matches student-login's guard: a
                            // pending teacher application is not yet a teacher.
                            if (teacher && teacher.exists &&
                                (teacher.data() || {}).activated === true) {
                                settleTeacher(); return;
                            }
                            settleAllow();
                        }).catch(function () { settleAllow(); });
                    } catch (e2) { settleAllow(); }
                }
                else { redirect(); }
            });
        } catch (e) {
            // Any failure must fail OPEN — never lock a student out, and never
            // leave the consent screen hidden if we bailed after hiding it.
            // Same swap on the fail-open path, or a thrown error in
            // the gate would put the flash back for everyone.
            try {
                if (hasDecidedConsent()) {
                    var csa = document.getElementById('consent-screen');
                    var lnd = document.getElementById('landing-screen');
                    if (csa && lnd) { csa.classList.remove('active'); lnd.classList.add('active'); }
                }
            } catch (e4) {}
            // The fail-open path has to un-hide BOTH, or a thrown gate
            // leaves the landing screen invisible and the student staring at
            // an empty page with no way forward. Failing open must fail all
            // the way open.
            try { var cs = document.getElementById('consent-screen'); if (cs) cs.style.visibility = ''; } catch (e3) {}
            try { var ln = document.getElementById('landing-screen'); if (ln) ln.style.visibility = ''; } catch (e5) {}
            try { sessionStorage.setItem('marsvet-entered', '1'); } catch (e2) {}
        }
    })();
