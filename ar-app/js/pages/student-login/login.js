// Part of student-login.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        let auth = null;
        let db = null;
        let currentUser = null;
        // True once this page starts a sign-in (the e-mail or Google button),
        // so the auth handler can tell a sign-in made here from a session
        // that was already open on the device.
        let signInStarted = false;
        let teacherOnDevice = false;
        // Settles when the signed-in student's earlier work is with the server.
        let workSent = Promise.resolve();
        // The sign-in SDK is served from a CDN. When that load is blocked or
        // fails — a school firewall, a content blocker, a dropped connection —
        // the global is simply absent, and reading `.apps` off it threw a
        // ReferenceError right here. That killed the rest of the script:
        // every function declared below went undefined and the page's buttons
        // quietly did nothing, with nothing on screen to explain it. Check
        // first, and say so.

        // Shown when the CDN-served sign-in components never arrived.
        // Deliberately self-contained — no page helpers, no i18n module, no
        // stylesheet class — because the circumstance it exists for is the one
        // where the rest of the page's wiring may also be missing.
        function showConnectionUnavailable() {
            try {
                if (!document.body) return;
                const bar = document.createElement('div');
                bar.setAttribute('role', 'alert');
                // Keep the language switch visible below a multi-line notice.
                bar.style.cssText = 'width:100%;max-width:420px;margin-bottom:12px;'
                    + 'background:#FCF6F5;border-bottom:1px solid #F3D2CE;color:#96201A;'
                    + 'padding:12px 16px;text-align:center;line-height:1.5;'
                    + 'font-family:system-ui,-apple-system,sans-serif;font-size:0.9rem;';
                const strong = document.createElement('strong');
                const span = document.createElement('span');
                const say = () => {
                    const el = (window.LoginI18n && typeof window.LoginI18n.getLanguage === 'function'
                        && window.LoginI18n.getLanguage() === 'el');
                    const title = el ? 'Δεν είναι δυνατή η σύνδεση αυτή τη στιγμή'
                                     : 'Cannot reach the sign-in service';
                    const body = el
                        ? 'Η σελίδα δεν μπόρεσε να φορτώσει όσα χρειάζεται για τη σύνδεση. Έλεγξε τη σύνδεσή σου ή το δίκτυο του σχολείου και ανανέωσε τη σελίδα.'
                        : 'The page could not load what it needs to sign you in. Check your connection or your school network, then refresh the page.';
                    strong.textContent = title;
                    span.textContent = ' ' + body;
                };
                say();
                document.addEventListener('marsvet-language-changed', say);
                bar.appendChild(strong);
                bar.appendChild(span);
                document.body.style.flexDirection = 'column';
                document.body.prepend(bar);
            } catch (e) { /* nothing further is possible here */ }
        }

        const SDK_READY = (typeof firebase !== 'undefined' && !!firebase && !!firebase.apps
            && typeof firebase.auth === 'function' && typeof firebase.firestore === 'function');
        if (window.IS_FIREBASE_CONFIGURED && !SDK_READY) {
            showConnectionUnavailable();
        }

        /**
         * An offline Firestore write NEVER SETTLES.
         *
         * It neither resolves nor rejects: the promise settles on SERVER ACK,
         * and offline there is no ack to wait for. `await`ing one is therefore
         * not "slow", it is permanent, and no try/catch can see it — every line
         * after the await simply never runs.
         *
         * On the login page the lines after the await include `showWelcome()`, which
         * holds the only "Start Learning" button. Measured in Chromium against
         * the page with nothing but the SDK boundary stubbed: with the write
         * hung, a signed-in student sat on the sign-in form with no alert, no
         * error and no boot-watchdog panel, indefinitely. The watchdog cannot
         * help — it stands down once readyState leaves "loading", and the hang
         * happens in an async callback long after load.
         *
         * The write is NOT dropped by the deadline. Firestore queues it locally
         * and flushes it when the network returns, so all the deadline changes is that
         * the UI stops waiting for an acknowledgement that may never come.
         *
         * 10s matches hub.html's HUB_SAVE_TIMEOUT_MS and the questionnaire's
         * SAVE_TIMEOUT_MS, and is deliberately generous for the same reason: a
         * slow-but-working school connection must finish first.
         */
        const PROFILE_WRITE_TIMEOUT_MS = 10000;

        function withWriteDeadline(promise, label) {
            let timer;
            return Promise.race([
                Promise.resolve(promise).finally(() => clearTimeout(timer)),
                new Promise((resolve) => {
                    timer = setTimeout(() => {
                        console.warn('[student-login] ' + label + ' was not acknowledged in '
                            + PROFILE_WRITE_TIMEOUT_MS + 'ms — continuing. Firestore will '
                            + 'flush the queued write when the network returns.');
                        resolve();
                    }, PROFILE_WRITE_TIMEOUT_MS);
                })
            ]);
        }

        // Initialize Firebase
        if (window.IS_FIREBASE_CONFIGURED && SDK_READY) {
            // With the offline cache, as the app: what a student wrote without
            // a connection waits in it, and goes out from here too once there
            // is one (see handleLogout).
            const fb = MV.fb.ensure({ appCheck: true, persistence: 'multiTab', onMissingConfig: 'throw' });
            if (fb.persistence) fb.persistence.catch(() => {});
            auth = fb.auth;
            db = fb.db;

            // Use typing time for the largest setup files. The next page still revalidates them.
            let hinted = false;
            function prefetchSetup() {
                if (hinted || navigator.onLine === false || navigator.connection?.saveData) return;
                try {
                    if (navigator.serviceWorker?.controller) return;
                    hinted = true;
                    for (const file of ['app.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) {
                        const link = document.createElement('link');
                        link.rel = 'prefetch';
                        link.as = 'script';
                        link.href = file;
                        document.head.appendChild(link);
                    }
                } catch (_) { /* Optional on restricted browsers. */ }
            }
            document.addEventListener('input', event => {
                if (/^(login|register)-(email|password)$/.test(event.target.id)) prefetchSetup();
            });

            // Check auth state
            auth.onAuthStateChanged(async (user) => {
                if (user) {
                    currentUser = user;
                    // A persisted ANONYMOUS session lands here too: guests are
                    // signed in anonymously once they use the app (app.js /
                    // session-join.js), and LOCAL persistence carries that
                    // session back to the login page. It has no name and no email,
                    // so a welcome screen would read "Welcome
                    // back!" over a blank name — hiding the sign-in form from
                    // the very visitor index.html's entry gate bounces here to
                    // sign in. Leave the login screen up: every entry method
                    // already handles the stale session itself (continueAsGuest
                    // signs it out; email/Google sign-in replace it).
                    if (user.isAnonymous) return;
                    // The designated admin (the `admin` claim, which only the
                    // Admin SDK sets; MARSVET_isDesignatedAdmin asks the
                    // rules) is admin from either door and never a student, so
                    // no students record is written for them: one on the
                    // account made the teacher login refuse it. A sign-in made
                    // on this page goes on to the teacher login, which opens
                    // the hub. A session that was already open (a shared
                    // device) gets the teacher notice and its two choices
                    // instead, so nobody else is put into the admin's hub.
                    let designatedAdmin = false;
                    try {
                        designatedAdmin = !!(window.MARSVET_isDesignatedAdmin &&
                            await window.MARSVET_isDesignatedAdmin(db, user));
                    } catch (e) { console.warn('[student-login] designated-admin check failed:', e); }
                    if (designatedAdmin) {
                        if (signInStarted) window.location.replace('teacher-login.html');
                        else showTeacherNotice(user.email || '');
                        return;
                    }
                    // Check whether the user is a student (not a teacher). Best-effort:
                    // the await needs a catch, or on a dead or blocked
                    // connection the rejection would kill the whole handler and a
                    // signed-in student would stay on the login form — silently,
                    // with a valid session. A FAILED read is ambiguous and
                    // fails OPEN as "not a teacher", the same rule the hub and
                    // index gates follow on the exact same read (the three gates
                    // are unit-tested for agreement); firestore.rules
                    // still denies every teacher-only write if the session
                    // really is a teacher's.
                    let teacherDoc = null;
                    try {
                        teacherDoc = await db.collection('teachers').doc(user.uid).get();
                    } catch (e) { console.warn('[student-login] teacher check failed:', e); }
                    if (teacherDoc && teacherDoc.exists && teacherDoc.data().activated) {
                        // A teacher session must NOT hijack the student login on a
                        // shared device. The old behaviour hard-redirected to the
                        // hub, so opening the STUDENT url while signed in as a
                        // teacher bounced you straight to hub.html and a student
                        // could never sign in. Show a notice with explicit choices
                        // and keep the student login visible instead.
                        showTeacherNotice(user.email || '');
                        return;
                    }

                    // A teacher removed the account (Students tab → Remove):
                    // a tombstone in deletedStudents/{uid} means the session
                    // must be signed out, not welcomed — and the upsert below
                    // must not run (firestore.rules refuses it anyway while
                    // the tombstone exists, which is what stops it silently
                    // resurrecting the deleted record). Students may read only
                    // their OWN tombstone. A network failure skips the check:
                    // rules still block the upsert, so nothing resurrects.
                    if (!user.isAnonymous) {
                        try {
                            const tomb = await db.collection('deletedStudents').doc(user.uid).get();
                            if (tomb.exists) {
                                await auth.signOut();
                                currentUser = null;
                                showScreen('login-screen');
                                showAlert(joinI18n('auth.err.accountRemoved', 'Your account has been removed by your teacher. If the removal was a mistake, ask your teacher to restore it.'), 'error');
                                return;
                            }
                        } catch (e) {
                            console.warn('[student-login] tombstone check failed:', e);
                        }
                    }

                    // Ensure a /students record exists for EVERY real (non-anonymous,
                    // emailed) sign-in — not only first-time registration / Google.
                    // handleLogin() (a RETURNING email+password student) and any
                    // persisted session resolve here without ever writing the doc,
                    // so a returning student was invisible in the teacher's
                    // "Logged-in students" roster (which lists the `students`
                    // collection). Upsert with merge so we never clobber an existing
                    // createdAt / progress, and refresh lastSeen so recency shows.
                    if (!user.isAnonymous && user.email) {
                        prefetchSetup();
                        // Claim the device for the account here too: a
                        // persisted session can reach the app without passing
                        // through goToApp()'s Welcome screen, and that path
                        // must still notice a change of student.
                        try { if (window.MARSVET_claimDeviceFor) window.MARSVET_claimDeviceFor(user); } catch (_) {}
                        // Before the page's own write below, which must not count.
                        workSent = waitForWork();
                        try {
                            const payload = {
                                email: user.email,
                                uid: user.uid,
                                role: 'student',
                                lastSeen: firebase.firestore.FieldValue.serverTimestamp()
                            };
                            // Only stamp a name we actually HAVE. The auth handler
                            // fires the instant createUserWithEmailAndPassword
                            // resolves — BEFORE the registration flow's
                            // updateProfile({displayName}) has run — so
                            // user.displayName is still null right after
                            // sign-up. Writing `displayName || ''` here raced
                            // the registration's own doc write (the upsert
                            // does two reads first, so it usually lands LAST)
                            // and merged '' over the real name: the teacher's
                            // roster showed "(no name)" for a student who had
                            // typed their name seconds earlier. With the field
                            // omitted, merge:true leaves whichever name the
                            // registration wrote untouched; for returning
                            // students displayName is populated and refreshes
                            // the doc as before.
                            if (user.displayName) payload.name = user.displayName;
                            // `teacherUids` must EXIST, as an empty array,
                            // on a student nobody has claimed yet.
                            //
                            // The scoped /students list rule forces the hub into
                            // two queries, and the one that finds unclaimed
                            // students is `where('teacherUids','==',[])`. Firestore
                            // matches an empty array there but NOT a document
                            // missing the field — and the only writer of the
                            // field is session-join.js's arrayUnion, which runs
                            // when a student JOINS a class. Teachers build teams
                            // before that happens, so without the seed the
                            // student a teacher is trying to place is invisible to
                            // them.
                            //
                            // The auth handler is the chokepoint, not the registration write:
                            // a Google-first sign-in never passes through that
                            // one, and the handler runs for every non-anonymous student
                            // on every auth resolution.
                            //
                            // Read first, and only initialise when there is
                            // nothing to lose. A blanket `teacherUids: []` in a
                            // merge would CLOBBER the stamp on every sign-in and
                            // silently un-claim every student — the roster hole
                            // the rule exists to close, opened from the other end.
                            let hasOwners = false;
                            try {
                                const existing = await db.collection('students').doc(user.uid).get();
                                // Without a connection the answer is the device's own
                                // copy, and that can be the write below, kept from an
                                // earlier visit to the page: no list in it says nothing
                                // about the server's.
                                hasOwners = !!((existing.metadata && existing.metadata.fromCache) ||
                                    (existing.exists && Array.isArray(existing.data().teacherUids)));
                            } catch (readErr) {
                                // Unknown state → assume there IS something to
                                // lose. A missing seed costs one unclaimed
                                // student until their next sign-in; a wrong
                                // overwrite costs a teacher their roster.
                                hasOwners = true;
                            }
                            if (!hasOwners) payload.teacherUids = [];
                            await withWriteDeadline(
                                db.collection('students').doc(user.uid).set(payload, { merge: true }),
                                'profile seed');
                        } catch (e) {
                            console.warn('[student-login] ensure students doc failed:', e);
                        }
                    }

                    // Show welcome screen — greet a brand-new account with
                    // "Welcome!" instead of "Welcome back!". A registration or
                    // first Google sign-in resolves here with creationTime ≈
                    // lastSignInTime (they can differ by a few ms). Also
                    // require the account itself to be freshly created:
                    // restoring a persisted session does NOT advance
                    // lastSignInTime, so without the recency gate a student
                    // who registered once would read "Welcome!" forever.
                    const createdMs = (user.metadata && user.metadata.creationTime)
                        ? new Date(user.metadata.creationTime).getTime() : 0;
                    const isNew = window.__marsvetIsNewUser === true ||
                        !!(createdMs && user.metadata.lastSignInTime &&
                           Math.abs(new Date(user.metadata.lastSignInTime).getTime() - createdMs) < 5000 &&
                           (Date.now() - createdMs) < 60000);
                    window.__marsvetIsNewUser = false;
                    showWelcome(user.displayName || user.email, isNew);
                }
            });
        } else if (!window.IS_FIREBASE_CONFIGURED) {
            showAlert(joinI18n('student.auth.err.guest', 'Sign-in has not been set up here. You can still use the app as a guest.'), 'info');
        }

        // UI Functions
        function showScreen(screenId) {
            clearTimeout(handlePasswordReset.returnTimer);
            document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
            const screen = document.getElementById(screenId);
            screen.classList.add('active');
            hideAlert();
            // Let the link finish navigating and the welcome text settle.
            requestAnimationFrame(() => {
                if (!screen.classList.contains('active')) return;
                const start = screen.querySelector('input, h2');
                if (start) start.focus();
            });
        }

        // First-time vs returning greeting. The EN/EL toggle re-stamps every
        // [data-i18n] element from its attribute, so the h2's data-i18n key
        // must be swapped too — not just its text.
        function showWelcome(name, isNew) {
            const h2 = document.querySelector('#welcome-screen h2');
            if (h2) {
                const key = isNew ? 'welcome' : 'welcomeBack';
                h2.setAttribute('data-i18n', key);
                h2.textContent = joinI18n(key, isNew ? 'Welcome!' : 'Welcome back!');
            }
            document.getElementById('welcome-name').textContent = name || '';
            showScreen('welcome-screen');
            renderVerifyNote();
        }

        // ── E-mail verification ─────────────────────────────────────────
        // Team access keys on the token's e-mail, and e-mail sign-up is open,
        // so firestore.rules (verifiedPerson) let only a PROVED address match
        // a team roster: Google proves it; for an e-mail/password account it
        // is the link sent below. Accounts made before the link existed are
        // grandfathered by the rules and never see the note.
        function needsVerification(user) {
            if (!user || user.isAnonymous || user.emailVerified) return false;
            return (user.providerData || []).some((p) => p && p.providerId === 'password');
        }

        async function sendVerificationLink(user) {
            try {
                if (auth) auth.languageCode = (window.LoginI18n && window.LoginI18n.getLanguage()) || 'en';
                await user.sendEmailVerification({ url: location.origin + '/student-login.html' });
                return true;
            } catch (e) {
                console.warn('[student-login] verification e-mail not sent:', e);
                return false;
            }
        }

        function renderVerifyNote() {
            const note = document.getElementById('verify-email-note');
            const user = auth && auth.currentUser;
            if (!note) return;
            if (!needsVerification(user)) { note.classList.remove('show'); return; }
            document.getElementById('verify-email-text').textContent = joinI18n('verify.note',
                'Confirm your e-mail to see your team. We sent a link to {email}: open it, then come back here.')
                .replace('{email}', user.email || '');
            note.classList.add('show');
        }

        // The token says email_verified only once refreshed: reload the user,
        // then mint a fresh token, so the rules see the confirmed address now
        // rather than within the hour.
        async function checkEmailVerified(quiet) {
            const user = auth && auth.currentUser;
            if (!user) return false;
            try {
                await user.reload();
                const fresh = auth.currentUser;
                if (fresh && fresh.emailVerified) {
                    await fresh.getIdToken(true);
                    renderVerifyNote();
                    if (!quiet) showAlert(joinI18n('verify.done', 'E-mail confirmed. Your team can find you now.'), 'success');
                    return true;
                }
                if (!quiet) showAlert(joinI18n('verify.notYet', 'Not confirmed yet. Open the link in the e-mail we sent, then try again.'), 'info');
            } catch (e) {
                if (!quiet) showAlert(joinI18n('verify.checkFailed', 'Could not check right now. Check your connection and try again.'), 'error');
            }
            return false;
        }

        async function resendVerification() {
            const user = auth && auth.currentUser;
            if (!user) return;
            const ok = await sendVerificationLink(user);
            showAlert(ok
                ? joinI18n('verify.sent', 'We sent the link again. Check your inbox and spam folder.')
                : joinI18n('verify.sendFailed', 'The link could not be sent just now. Wait a minute and try again.'),
                ok ? 'info' : 'error');
        }

        // Back from the e-mail tab: check without being asked.
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible') return;
            const note = document.getElementById('verify-email-note');
            if (note && note.classList.contains('show')) checkEmailVerified(true);
        });

        document.addEventListener('marsvet-language-changed', () => {
            const note = document.getElementById('verify-email-note');
            if (note && note.classList.contains('show')) renderVerifyNote();
            const alert = document.getElementById('alert');
            if (!alert || !alert.classList.contains('show')) return;
            if (document.getElementById('teacher-signout-link')) {
                showTeacherNotice(auth?.currentUser?.email || '');
                return;
            }
            const key = joinI18n.saidFrom?.get(alert.textContent);
            if (key) alert.textContent = joinI18n(key, alert.textContent);
        });

        function showAlert(message, type) {
            const alert = document.getElementById('alert');
            alert.textContent = message;
            alert.className = 'alert show alert-' + type;
        }

        function hideAlert() {
            document.getElementById('alert').className = 'alert';
        }

        // Match the hub's sign-out sweep. Student handovers keep these caches.
        function clearTeacherState() {
            try { sessionStorage.removeItem('marsvet-teacher-entered'); } catch (_) {}
            for (const key of ['marsvet-admin', 'marsvet-classes', 'marsvet-classes-owner-uid',
                'marsvet-selected-class', 'marsvet-condition-assignments', 'marsvet_teams']) {
                try { localStorage.removeItem(key); } catch (_) {}
            }
        }

        // A teacher is signed in on the browser. Instead of hijacking the
        // student login (no forced redirect to the hub), show a
        // dismissible notice: a student on a shared device can sign the teacher
        // out and log in, and the teacher can still reach their hub.
        function showTeacherNotice(email) {
            teacherOnDevice = true;
            const alertEl = document.getElementById('alert');
            if (!alertEl) return;
            const safeEmail = String(email || '').replace(/[<>&"']/g, '');
            alertEl.className = 'alert show alert-info';
            alertEl.innerHTML = joinI18n('studentLogin.teacherNotice', "You're signed in as a teacher") +
                (safeEmail ? ' (' + safeEmail + ')' : '') +
                '. <a href="teacher-login.html" style="font-weight:600;color:#0A4596;">' +
                joinI18n('studentLogin.goToHub', 'Go to your hub') + '</a>' +
                ' &middot; <a href="#" id="teacher-signout-link" style="font-weight:600;color:#0A4596;">' +
                joinI18n('studentLogin.signOutToStudent', 'Sign out to use the student app') + '</a>';
            const link = document.getElementById('teacher-signout-link');
            if (link) link.onclick = async function (e) {
                e.preventDefault();
                try { if (auth) await auth.signOut(); } catch (_) {}
                clearTeacherState();
                try { await window.MARSVET_clearFirestoreCache(); } catch (_) {}
                location.reload();
            };
        }

        // Resolve an i18n key from window.LoginI18n if loaded, otherwise
        // fall back to a hardcoded English default. Lets us show localized
        // status / error text without coupling session-join.js to the
        // i18n module.
        function joinI18n(key, fallback) {
            const lang = (window.LoginI18n && window.LoginI18n.getLanguage()) || 'en';
            const entry = window.LoginI18n && window.LoginI18n.map && window.LoginI18n.map[key];
            const words = (entry && entry[lang]) || fallback;
            // Keep the key of each message, as on the teacher sign-in page.
            if (!joinI18n.saidFrom) joinI18n.saidFrom = new Map();
            joinI18n.saidFrom.set(words, key);
            return words;
        }

        // (handleJoinSession was removed: the class-session-code entry path
        // no longer exists on the login page — its #join-code-input/#join-code-btn
        // markup is gone, so the handler was dead code referencing missing
        // DOM nodes.)

        function setLoading(btnId, loading) {
            const btn = document.getElementById(btnId);
            if (!btn) return;
            btn.disabled = loading;
            if (loading) {
                const wait = joinI18n('student.pleaseWait', 'Please wait…');
                btn.innerHTML = '<span class="spinner"></span>' + wait;
            } else {
                // The default labels mirror the data-i18n keys on each
                // button. We restore the LIVE i18n string so a Sign-In
                // button under EL reads "Σύνδεση" again after a failed
                // login attempt, not "Sign In".
                const i18nKeys = {
                    'login-btn': 'signInBtn',
                    'register-btn': 'createAccountBtn',
                    'reset-btn': 'sendResetLink',
                };
                const fallbacks = {
                    'login-btn': 'Sign In',
                    'register-btn': 'Create Account',
                    'reset-btn': 'Send Reset Link'
                };
                const key = i18nKeys[btnId];
                btn.textContent = key
                    ? joinI18n(key, fallbacks[btnId])
                    : (fallbacks[btnId] || 'Submit');
            }
        }

        // Handle Password Reset
        async function handlePasswordReset(event) {
            event.preventDefault();
            if (!auth) {
                showAlert(joinI18n('auth.err.connectionUnavailable', 'Cannot reach the sign-in service'), 'error');
                return;
            }

            const email = document.getElementById('reset-email').value.trim();

            clearTimeout(handlePasswordReset.returnTimer);
            setLoading('reset-btn', true);

            try {
                auth.languageCode = (window.LoginI18n && window.LoginI18n.getLanguage()) || 'en';
                await auth.sendPasswordResetEmail(email);
                if (!document.getElementById('reset-screen')?.classList.contains('active')) return;
                showAlert(joinI18n('auth.resetEmailSent', 'Password reset email sent! Check your inbox.'), 'success');
                handlePasswordReset.returnTimer = setTimeout(() => {
                    showScreen('login-screen');
                }, 3000);
            } catch (error) {
                console.error('Reset error:', error);
                showAlert(authErrorMessage(error.code, 'auth.err.resetGeneric', 'Failed to send reset email.'), 'error');
            } finally {
                setLoading('reset-btn', false);
            }
        }

        // Handle Login
        async function handleLogin(event) {
            event.preventDefault();
            if (!auth) {
                showAlert(joinI18n('auth.err.connectionUnavailable', 'Cannot reach the sign-in service'), 'error');
                return;
            }

            const email = document.getElementById('login-email').value.trim();
            const password = document.getElementById('login-password').value;

            setLoading('login-btn', true);

            try {
                signInStarted = true;
                await auth.signInWithEmailAndPassword(email, password);
                // Auth state change will handle the rest
            } catch (error) {
                signInStarted = false;
                console.error('Login error:', error);
                showAlert(authErrorMessage(error.code, 'student.auth.err.generic', 'Sign in failed. Please try again.'), 'error');
            } finally {
                setLoading('login-btn', false);
            }
        }

        // Map a Firebase auth error code to a translated message via the
        // i18n table. Falls back to the English default if i18n isn't
        // loaded or the code isn't in the map. Keeps the hardcoded
        // English strings out of the call sites and lets login-i18n.js
        // be the single source of truth.
        function authErrorMessage(code, genericKey, genericEn) {
            const codeMap = {
                'auth/user-not-found':           'auth.err.userNotFound',
                'auth/wrong-password':           'auth.err.wrongPassword',
                'auth/user-disabled':            'student.auth.err.userDisabled',
                'auth/invalid-email':            'auth.err.invalidEmail',
                'auth/too-many-requests':        'student.auth.err.tooManyRequests',
                'auth/email-already-in-use':     'auth.err.emailExists',
                'auth/weak-password':            'auth.err.weakPassword',
                'auth/invalid-credential':       'auth.err.invalidCredential',
                'auth/network-request-failed':   'student.auth.err.network',
            };
            const fallbackEn = {
                'auth/user-not-found':           'No account found with the email you entered.',
                'auth/wrong-password':           'Incorrect password.',
                'auth/user-disabled':            'Your account is switched off. Ask your teacher.',
                'auth/invalid-email':            'Invalid email address.',
                'auth/too-many-requests':        'Too many attempts. Try again later.',
                'auth/email-already-in-use':     'An account with the email you entered already exists.',
                'auth/weak-password':            'Password should be at least 6 characters.',
                'auth/invalid-credential':       'Invalid email or password.',
                'auth/network-request-failed':   'Network error. Check your connection.',
            };
            const key = codeMap[code] || genericKey;
            const en = fallbackEn[code] || genericEn;
            return joinI18n(key, en);
        }

        // Handle Registration
        async function handleRegister(event) {
            event.preventDefault();
            if (!auth) {
                showAlert(joinI18n('auth.err.connectionUnavailable', 'Cannot reach the sign-in service'), 'error');
                return;
            }

            const name = document.getElementById('register-name').value.trim();
            const email = document.getElementById('register-email').value.trim();
            const password = document.getElementById('register-password').value;

            // Minimum sanity checks before hitting Firebase: a real-looking
            // name (the roster and leaderboard display it) and an email with
            // an actual domain + TLD. The browser's type=email alone lets
            // single-letter throwaways through.
            // Enforce what the message says: at least 3 LETTERS (not just 3
            // characters with 2 adjacent letters — 'Jo!' passed, 'Α. Π.' failed).
            if ((name.match(/\p{L}/gu) || []).length < 3) {
                showAlert(joinI18n('auth.err.nameTooShort', 'Please enter your real full name (at least 3 letters) — your teacher uses it to find you.'), 'error');
                return;
            }
            if (!/^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(email)) {
                showAlert(joinI18n('auth.err.emailShape', 'That email address does not look complete. Use a real address like name@school.gr.'), 'error');
                return;
            }
            if (password.length < 6) {
                showAlert(joinI18n('auth.err.passwordShort', 'The password needs at least 6 characters.'), 'error');
                return;
            }

            setLoading('register-btn', true);

            try {
                const result = await auth.createUserWithEmailAndPassword(email, password);
                await result.user.updateProfile({ displayName: name });

                // Save student info. MERGE, not overwrite: the auth-state
                // handler races the write (it fires the moment the account is
                // created) and may already have seeded `teacherUids: []` — the
                // field the teacher roster's unclaimed-students query matches
                // on. A plain set() here wiped that seed whenever the registration write
                // landed second, leaving the brand-new student invisible in
                // "Logged-in students" until their next sign-in.
                await withWriteDeadline(db.collection('students').doc(result.user.uid).set({
                    name: name,
                    email: email,
                    uid: result.user.uid,
                    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                    role: 'student'
                }, { merge: true }), 'registration profile');

                // Prove the address: team access keys on it, and anyone can
                // sign up with a classmate's. Best effort: a failure here is
                // offered again on the welcome screen.
                await sendVerificationLink(result.user);

                currentUser = result.user;
                window.__marsvetIsNewUser = true;
                showWelcome(name, true);
            } catch (error) {
                console.error('Register error:', error);
                // "Email already registered" is a dead end on the sign-up screen
                // (no way back to a password they forgot). Carry the email over to
                // Sign in, where the "Forgot password?" link lives, and tell them.
                if (error.code === 'auth/email-already-in-use') {
                    const loginEmail = document.getElementById('login-email');
                    const resetEmail = document.getElementById('reset-email');
                    if (loginEmail) loginEmail.value = email;
                    if (resetEmail) resetEmail.value = email;
                    showScreen('login-screen');
                    showAlert(joinI18n('auth.err.emailExistsHint',
                        'The email you entered is already registered. Sign in below — or tap “Forgot password?” if you don’t remember it.'), 'error');
                } else {
                    showAlert(authErrorMessage(error.code, 'auth.err.registerGeneric', 'Failed to create account.'), 'error');
                }
            } finally {
                setLoading('register-btn', false);
            }
        }

        // Handle Google Login
        async function handleGoogleLogin() {
            if (!auth) {
                showAlert(joinI18n('auth.err.connectionUnavailable', 'Cannot reach the sign-in service'), 'error');
                return;
            }

            // Set once we've shown the "account removed" message, so the outer
            // catch doesn't overwrite it with a generic Google error. The
            // onAuthStateChanged listener ALSO checks the tombstone and may
            // sign us out first — in that case our own tombstone read below
            // runs unauthenticated and throws; we treat that as "removal
            // already handled" instead of a login failure.
            let removedHandled = false;

            // The button had no busy state. signInWithPopup can take a
            // second to put a window on screen, and a student who sees nothing
            // happen taps again; Firebase answers the second tap with
            // auth/cancelled-popup-request. The login page already swallows that
            // code, so the visible result was simply nothing at all, twice.
            const gBtn = document.getElementById('google-login-btn');
            const gLabel = gBtn ? gBtn.innerHTML : null;
            if (gBtn) {
                gBtn.disabled = true;
                gBtn.setAttribute('aria-busy', 'true');
                gBtn.textContent = joinI18n('auth.googleBusy', 'Opening Google…');
            }

            try {
                const provider = new firebase.auth.GoogleAuthProvider();
                signInStarted = true;
                const result = await auth.signInWithPopup(provider);
                if (result.additionalUserInfo && result.additionalUserInfo.isNewUser) {
                    window.__marsvetIsNewUser = true;
                }

                // The designated admin goes on to the teacher login and the
                // hub, with no students record (see the auth handler).
                let designatedAdmin = false;
                try {
                    designatedAdmin = !!(window.MARSVET_isDesignatedAdmin &&
                        await window.MARSVET_isDesignatedAdmin(db, result.user));
                } catch (e) { console.warn('[student-login] designated-admin check failed:', e); }
                if (designatedAdmin) {
                    window.location.replace('teacher-login.html');
                    return;
                }

                // Block teachers from signing in here
                const teacherDoc = await db.collection('teachers').doc(result.user.uid).get();
                if (teacherDoc.exists && teacherDoc.data().activated) {
                    await auth.signOut();
                    showAlert(joinI18n('auth.err.teacherForStudent', 'Your Google account is registered as a teacher. Use the Teacher Login instead.'), 'error');
                    return;
                }

                // Block teacher-removed accounts (see the onAuthStateChanged
                // tombstone check) — without the check the upsert below is denied
                // by rules and surfaces as a confusing generic Google error.
                let removed = false;
                try {
                    const tomb = await db.collection('deletedStudents').doc(result.user.uid).get();
                    removed = tomb.exists;
                } catch (readErr) {
                    // The concurrent listener may have already signed the
                    // removed account out, making the read unauthenticated →
                    // denied. If we're no longer signed in, it was removed.
                    if (!auth.currentUser) removed = true; else throw readErr;
                }
                if (removed) {
                    removedHandled = true;
                    try { if (auth.currentUser) await auth.signOut(); } catch (_) {}
                    showAlert(joinI18n('auth.err.accountRemoved', 'Your account has been removed by your teacher. If the removal was a mistake, ask your teacher to restore it.'), 'error');
                    return;
                }

                // Save/update student info (merge so re-logins don't overwrite
                // progress). Same rule as the auth-state upsert: never merge an
                // EMPTY name over one that exists — omit the field instead, so
                // a rare Google account without a display name cannot blank a
                // name some other write already stored.
                const gPayload = {
                    email: result.user.email,
                    uid: result.user.uid,
                    role: 'student',
                    createdAt: firebase.firestore.FieldValue.serverTimestamp()
                };
                if (result.user.displayName) gPayload.name = result.user.displayName;
                await withWriteDeadline(
                    db.collection('students').doc(result.user.uid).set(gPayload, { merge: true }),
                    'Google sign-in profile');

                // Auth state change will handle the rest
            } catch (error) {
                if (!auth.currentUser) signInStarted = false;
                console.error('Google login error:', error);
                if (!removedHandled &&
                    error.code !== 'auth/popup-closed-by-user' && error.code !== 'auth/cancelled-popup-request') {
                    const messages = {
                        'auth/popup-blocked': joinI18n('auth.err.popupBlocked', 'Popup blocked by browser. Please allow popups and retry.'),
                        'auth/account-exists-with-different-credential': joinI18n('auth.err.accountExistsDiffCred', 'An account with the same email already exists with a different sign-in method.')
                    };
                    showAlert(messages[error.code] || joinI18n('auth.err.googleGeneric', 'Google login failed.'), 'error');
                }
            } finally {
                // Always released. The success path navigates away, so
                // restoring a button that is about to be replaced costs
                // nothing; leaving it disabled on the failure path would
                // strand a student who just needs to allow popups and retry.
                if (gBtn) {
                    gBtn.disabled = false;
                    gBtn.removeAttribute('aria-busy');
                    if (gLabel !== null) gBtn.innerHTML = gLabel;
                }
            }
        }

        // (handleAnonymousName was removed: the anonymous+name entry path no
        // longer exists on the login page — its #anon-name-input/#anon-name-btn
        // markup is gone, so the handler was dead code referencing missing
        // DOM nodes. Guests use continueAsGuest below.)

        function showStorageError() {
            showAlert(joinI18n('studentLogin.storage',
                'Allow MARS-VET to save data and check that you have free space. Then try again.'), 'error');
            document.getElementById('alert').scrollIntoView({ block: 'nearest' });
        }

        // Continue as guest
        async function continueAsGuest() {
            // Clear any lingering account first, so "guest" is a true fresh
            // identity and not the previous occupant (teacher/student) still
            // signed in on a shared device — otherwise the app would auto-place
            // and log analytics under the wrong UID.
            try { if (auth) await auth.signOut(); } catch (_) {}
            if (auth && teacherOnDevice) clearTeacherState();
            // Same reason as handleLogout: the previous occupant's device-local
            // team/pseudonym/progress must not follow them into the guest
            // session. Sweep before recording the guest decision.
            try { if (window.MARSVET_clearStudentState) window.MARSVET_clearStudentState(); } catch (_) {}
            try {
                window.MARSVET_setGuestMode();
                sessionStorage.setItem('marsvet-entered', '1');
            } catch (_) { return showStorageError(); }
            // clearStudentState sweeps localStorage; Firestore's IndexedDB
            // cache is a different store and kept the previous occupant's team
            // drafts. Safe here because continueAsGuest() navigates away: the clear
            // terminates Firestore, so nothing may use it afterwards.
            try { await window.MARSVET_clearFirestoreCache(); } catch (_) {}
            // Replace, not push. Signing in is a door, not a stop on a
            // journey: with a push, one press of the device Back button from
            // inside the app dropped the student onto the login page's "Welcome
            // back! / Start Learning Experience" re-entry screen, mid lesson.
            // Changing account is what the app's Me panel is for.
            window.location.replace('index.html');
        }

        // Go to app
        function goToApp() {
            if (currentUser) {
                // Shared classroom device: if the last student to use the
                // browser was a DIFFERENT account, clear their device-local
                // team, S### pseudonym, completed weeks and drafts before the
                // app boots. Without the claim the next student inherits them and
                // their work is filed under the wrong participant.
                try { if (window.MARSVET_claimDeviceFor) window.MARSVET_claimDeviceFor(currentUser); } catch (_) {}
            }
            // The app identifies the student from firebase.auth().currentUser
            // and the marsvet-* localStorage state; only the entry flag is
            // handed over here.
            try {
                sessionStorage.setItem('marsvet-entered', '1');
            } catch (_) { return showStorageError(); }
            window.location.replace('index.html');   // see continueAsGuest
        }

        // Settles when the server has everything the signed-in student had
        // written on the device before the page opened.
        function waitForWork() {
            if (!db || typeof db.waitForPendingWrites !== 'function') return Promise.resolve();
            // A change of account cancels a wait: ask again for the new one.
            return db.waitForPendingWrites().catch(() => db.waitForPendingWrites()).catch(() => {});
        }

        // Does the database's limit for the day hold the work back? The connection
        // is fine then, and the work goes out after 10:00. One read asks: a used-up
        // read limit refuses the read itself, a used-up write limit the end of it.
        function atDailyLimit() {
            return new Promise((resolve) => {
                const answer = (err) => resolve(!!err && err.code === 'resource-exhausted');
                setTimeout(answer, 12000);
                try {
                    const me = db.collection('students').doc(currentUser.uid);
                    db.runTransaction((tx) => tx.get(me).catch((err) => { answer(err); throw err; })).then(() => answer(), answer);
                } catch (_) { answer(); }
            });
        }

        // Logout
        async function handleLogout() {
            if (handleLogout.busy) return;
            handleLogout.busy = true;
            // The cache cleared below holds what is still to be sent: a report
            // written without a connection on a phone handed to the next
            // student. It goes out first; when it cannot, the student decides,
            // as with the app's own Log out (js/pages/index/me-panel.js).
            let limit = false;
            const asks = setTimeout(() => { limit = atDailyLimit(); }, 1000);
            const sent = await Promise.race([
                workSent.then(() => true),
                new Promise((resolve) => setTimeout(() => resolve(false), 5000))
            ]);
            clearTimeout(asks);
            if (!sent && !(await mvConfirm(await limit
                ? joinI18n('studentLogin.unsentLimit', 'Your latest work has not been sent yet. If you log out now, it is lost. Do not log out: open the app here in the morning, after 10:00.')
                : joinI18n('studentLogin.unsent', 'Your latest work has not been sent yet. If you log out now, it is lost. Check your connection first.'),
                { title: joinI18n('studentLogin.unsentTitle', 'Log out now?'),
                  okText: joinI18n('studentLogin.unsentOk', 'Log out anyway'),
                  cancelText: joinI18n('studentLogin.unsentCancel', 'Cancel'), danger: true }))) {
                handleLogout.busy = false;
                return;
            }
            if (auth) {
                await auth.signOut();
            }
            currentUser = null;
            // Shared classroom device: drop the student's device-local team,
            // S### pseudonym, completed weeks and drafts on the way out.
            try { if (window.MARSVET_clearStudentState) window.MARSVET_clearStudentState(); } catch (_) {}
            // And Firestore's IndexedDB cache, which the sweep above does
            // not reach and which holds the drafts the student just typed.
            //
            // handleLogout() ending at showScreen('login-screen') would stay on the
            // page, and then the cache could not be cleared
            // here: clearPersistence() requires terminating Firestore, after
            // which the next login on a live page would have no database.
            // Reloading gets the same visible outcome (the login screen) with
            // genuinely fresh state, which is what a shared tablet needs.
            try { await window.MARSVET_clearFirestoreCache(); } catch (_) {}
            window.location.reload();
        }
