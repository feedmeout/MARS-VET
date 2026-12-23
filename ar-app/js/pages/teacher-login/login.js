// Part of teacher-login.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        // ============================================
        // TEACHER ACTIVATION PIN
        // ============================================
        // The PIN is no longer hard-coded here. It lives in Firestore at
        // `secureSettings/teacherActivation` as `{ pinHash: <sha256-hex> }`.
        // Reads require authentication (rules), so the hash never leaks to
        // unauthenticated clients. Set the doc once via Firebase Console:
        //   1. Pick a PIN (8+ chars recommended).
        //   2. Compute its SHA-256 hex hash (e.g.
        //      `echo -n 'YOUR_PIN' | shasum -a 256`).
        //   3. Write to `secureSettings/teacherActivation` with field `pinHash`.
        // See README "Teacher activation PIN setup" for full instructions.
        // ============================================

        let auth = null;
        let db = null;
        let currentUser = null;

        // The single designated admin is whoever isDesignatedAdmin() in
        // firestore.rules says it is (the `admin` custom claim on the sign-in
        // token, which only the Admin SDK sets). Only that account can
        // self-activate; every other teacher's activation is granted by an
        // admin from the hub's Admin tab. The page asks the rules
        // (MARSVET_isDesignatedAdmin in firebase-config.js) instead of carrying
        // an address, and the answer only decides which client path to take.

        // Page-local bilingual strings for the teacher login's own alert/status
        // messages. The shared catalogue (login-i18n.js) holds the strings
        // common to both login surfaces; alerts specific to teacher
        // activation live here so the page stays fully bilingual on its
        // own, following the EN/EL toggle like the rest of the page. Declared before the init block
        // below, which can show an alert at script-evaluation time.
        const PAGE_I18N = {
            'teacher.alert.cloudNotConfigured': {
                en: 'Cloud sign-in is not configured for the current deployment. Contact the administrator.',
                el: 'Η σύνδεση με τον διακομιστή δεν έχει ρυθμιστεί σε αυτή την εγκατάσταση. Επικοινωνήστε με τον διαχειριστή.',
            },
            // Shown when the activation check itself could not run, so
            // the PIN screen the teacher is looking at may be wrong about them.
            'teacher.alert.activationCheckFailed': {
                en: 'We could not check your account just now — the cause may be a network problem rather than a missing activation. If you have already been activated, try again in a moment.',
                el: 'Δεν μπορέσαμε να ελέγξουμε τον λογαριασμό σας αυτή τη στιγμή — ίσως πρόκειται για πρόβλημα δικτύου και όχι για μη ενεργοποιημένο λογαριασμό. Αν έχετε ήδη ενεργοποιηθεί, δοκιμάστε ξανά σε λίγο.',
            },
            'teacher.alert.resetSent': {
                en: 'Password reset email sent! Check your inbox.',
                el: 'Το email επαναφοράς κωδικού στάλθηκε! Ελέγξτε τα εισερχόμενά σας.',
            },
            'teacher.alert.googleFailed': {
                en: 'Google login failed.',
                el: 'Η σύνδεση με Google απέτυχε.',
            },
            // The teacher page had NO error map: every failure except a
            // closed popup showed the generic line above. A blocked popup is
            // both the commonest Google-sign-in failure and the most fixable,
            // and "Google login failed." tells a teacher nothing they can act
            // on. student-login.html has carried the two alerts for a while; the
            // teacher deserves the same answer.
            'teacher.alert.popupBlocked': {
                en: 'Your browser blocked the Google sign-in window. Allow popups for the site and try again.',
                el: 'Ο browser σας απέκλεισε το παράθυρο σύνδεσης Google. Επιτρέψτε τα αναδυόμενα παράθυρα για αυτόν τον ιστότοπο και δοκιμάστε ξανά.',
            },
            'teacher.alert.accountExistsDiffCred': {
                en: 'An account with the same email already exists with a different sign-in method.',
                el: 'Υπάρχει ήδη λογαριασμός με αυτό το email μέσω άλλης μεθόδου σύνδεσης.',
            },
            'teacher.alert.networkFailed': {
                en: 'Could not reach Google. Check your connection and try again.',
                el: 'Δεν ήταν δυνατή η σύνδεση με την Google. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.',
            },
            'teacher.alert.googleBusy': {
                en: 'Opening Google…',
                el: 'Άνοιγμα Google…',
            },
            // The rules refused the activation request: a wrong PIN, or no PIN
            // set yet. They cannot say which without telling anyone whether a
            // PIN exists, so the message covers both and never blames the
            // connection (a dropped connection reads as "unconfirmed" instead).
            'teacher.alert.pinRejected': {
                en: 'That PIN was not accepted. Check it with your administrator, who also has to have set one.',
                el: 'Το PIN δεν έγινε δεκτό. Ελέγξτε το με τον διαχειριστή, ο οποίος πρέπει επίσης να το έχει ορίσει.',
            },
            'teacher.alert.studentAccount': {
                en: 'Your account is already registered as a student. Please use a different email to create a teacher account.',
                el: 'Αυτός ο λογαριασμός είναι ήδη καταχωρημένος ως μαθητής. Χρησιμοποιήστε διαφορετικό email για να δημιουργήσετε λογαριασμό εκπαιδευτικού.',
            },
            'teacher.alert.activated': {
                en: 'Account activated! Redirecting...',
                el: 'Ο λογαριασμός ενεργοποιήθηκε! Ανακατεύθυνση...',
            },
            'teacher.alert.approved': {
                en: 'Approved! Taking you in…',
                el: 'Εγκρίθηκε! Σας συνδέουμε…',
            },
            'teacher.alert.requestDismissed': {
                en: 'Your access request was not approved — check with your administrator. You can enter the PIN again to re-request.',
                el: 'Το αίτημα πρόσβασής σας δεν εγκρίθηκε — επικοινωνήστε με τον διαχειριστή σας. Μπορείτε να εισαγάγετε ξανά το PIN για νέο αίτημα.',
            },
            'teacher.alert.activationFailed': {
                en: 'Activation failed. Please try again.',
                el: 'Η ενεργοποίηση απέτυχε. Δοκιμάστε ξανά.',
            },
            'teacher.alert.activationError': {
                en: 'Error activating account.',
                el: 'Σφάλμα κατά την ενεργοποίηση του λογαριασμού.',
            },
            // An activation/request write that timed out offline is
            // queued, not failed; each PIN branch says which write it was.
            'teacher.alert.activationUnconfirmed': {
                en: 'Your connection dropped before we could confirm activation. Your PIN was correct — reconnect and try again.',
                el: 'Η σύνδεση διακόπηκε πριν επιβεβαιωθεί η ενεργοποίηση. Το PIN σας ήταν σωστό — επανασυνδεθείτε και δοκιμάστε ξανά.',
            },
            'teacher.alert.requestUnconfirmed': {
                en: 'Your connection dropped before we could send your request. Your PIN was correct — reconnect and try again.',
                el: 'Η σύνδεση διακόπηκε πριν σταλεί το αίτημά σας. Το PIN σας ήταν σωστό — επανασυνδεθείτε και δοκιμάστε ξανά.',
            },
            // The confirm-your-e-mail screen (an e-mail/password account).
            'teacher.verify.note': {
                en: 'Confirm your e-mail before you ask for access: the administrator approves teachers by their confirmed address. We sent a link to {email}: open it, then come back here.',
                el: 'Επιβεβαιώστε το e-mail σας πριν ζητήσετε πρόσβαση: ο διαχειριστής εγκρίνει τους εκπαιδευτικούς με βάση την επιβεβαιωμένη διεύθυνσή τους. Στείλαμε σύνδεσμο στο {email}: ανοίξτε τον και μετά επιστρέψτε εδώ.',
            },
            'teacher.verify.notYet': {
                en: 'Not confirmed yet. Open the link in the e-mail we sent, then try again.',
                el: 'Δεν έχει επιβεβαιωθεί ακόμη. Ανοίξτε τον σύνδεσμο στο e-mail που σας στείλαμε και δοκιμάστε ξανά.',
            },
            'teacher.verify.checkFailed': {
                en: 'Could not check right now. Check your connection and try again.',
                el: 'Δεν ήταν δυνατός ο έλεγχος αυτή τη στιγμή. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.',
            },
            'teacher.verify.sent': {
                en: 'We sent the link again. Check your inbox and spam folder.',
                el: 'Στείλαμε ξανά τον σύνδεσμο. Ελέγξτε τα εισερχόμενα και τα ανεπιθύμητα.',
            },
            'teacher.verify.sendFailed': {
                en: 'The link could not be sent just now. Wait a minute and try again.',
                el: 'Ο σύνδεσμος δεν στάλθηκε αυτή τη στιγμή. Περιμένετε ένα λεπτό και δοκιμάστε ξανά.',
            },
        };

        // Which key gave which words. A message still on screen when the teacher
        // switches language is said again from its key; looked up by its words it
        // could come from a students' entry, the same English over other Greek.
        const saidFrom = new Map();

        // Resolve an i18n key from window.LoginI18n if loaded (falling back
        // to the page-local map above), otherwise fall back to a hardcoded
        // English default — same shape as joinI18n in student-login.html.
        function tT(key, fallback) {
            const lang = (window.LoginI18n && window.LoginI18n.getLanguage()) || 'en';
            const entry = (window.LoginI18n && window.LoginI18n.map && window.LoginI18n.map[key]) ||
                PAGE_I18N[key];
            const words = (entry && (entry[lang] || entry.en)) || fallback;
            saidFrom.set(words, key);
            return words;
        }

        // SHA-256 hash helper (browser-native crypto.subtle).
        async function sha256Hex(text) {
            const buf = new TextEncoder().encode(text);
            const hash = await crypto.subtle.digest('SHA-256', buf);
            return Array.from(new Uint8Array(hash))
                .map(b => b.toString(16).padStart(2, '0'))
                .join('');
        }

        // The proof that goes with an activation request:
        // SHA-256(SHA-256(pin) + ':' + uid), lowercase hex. The PIN is checked
        // by the RULES, not here: the hash is never served to the
        // browser (any registered account could reverse a numeric PIN offline).
        // The teachers/{uid} rule recomputes this from the stored hash, which
        // only an admin can read, and the uid in it means a proof copied from
        // another account is worthless.
        async function activationProofFor(pin, uid) {
            return sha256Hex((await sha256Hex(pin)) + ':' + uid);
        }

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
                // pointer-events:none — informational strip; as a fixed top
                // overlay it would swallow every tap beneath it (on phone
                // widths it covers the language toggle).
                bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9999;'
                    + 'background:#FCF6F5;border-bottom:1px solid #F3D2CE;color:#96201A;'
                    + 'padding:12px 16px;text-align:center;line-height:1.5;'
                    + 'pointer-events:none;'
                    + 'font-family:system-ui,-apple-system,sans-serif;font-size:0.9rem;';
                const strong = document.createElement('strong');
                const span = document.createElement('span');
                const say = () => {
                    const el = (window.LoginI18n && typeof window.LoginI18n.getLanguage === 'function'
                        && window.LoginI18n.getLanguage() === 'el');
                    strong.textContent = el ? 'Δεν είναι δυνατή η σύνδεση αυτή τη στιγμή'
                                            : 'Cannot reach the sign-in service';
                    span.textContent = ' ' + (el
                        ? 'Η σελίδα δεν μπόρεσε να φορτώσει όσα χρειάζεται για τη σύνδεση. Ελέγξτε τη σύνδεσή σας ή το δίκτυο του σχολείου και ανανεώστε τη σελίδα.'
                        : 'The page could not load what it needs to sign you in. Check your connection or your school network, then refresh the page.');
                };
                say();
                // Said again when the teacher switches language.
                document.addEventListener('marsvet-language-changed', say);
                bar.appendChild(strong);
                bar.appendChild(span);
                document.body.appendChild(bar);
            } catch (e) { /* nothing further is possible here */ }
        }

        const SDK_READY = (typeof firebase !== 'undefined' && !!firebase && !!firebase.apps);
        if (window.IS_FIREBASE_CONFIGURED && !SDK_READY) {
            showConnectionUnavailable();
        }

        /**
         * An offline Firestore write NEVER SETTLES.
         *
         * It neither resolves nor rejects: the promise settles on SERVER ACK,
         * and offline there is no ack. `await`ing one is not "slow", it is
         * permanent, and no try/catch can see it — every line after the await,
         * INCLUDING the `finally`, simply never runs.
         *
         * On teacher-login.html that stranded a teacher four different ways: the PIN
         * screen never appeared after registering, the Register and Google
         * buttons stayed spinning forever because their `finally` never fired,
         * and entering the CORRECT PIN did nothing at all — activateTeacher()
         * and requestActivation() never returned, so neither the success nor
         * the failure branch ran and the teacher was told nothing.
         *
         * The write is NOT dropped by the deadline: Firestore queues it locally
         * and flushes it when the network returns. The deadline only stops the
         * UI waiting for an acknowledgement that may never come.
         *
         * Callers that gate a TRUST decision on the write (activation) must not
         * read "queued" as "confirmed", so withWriteDeadline() reports the two apart rather
         * than collapsing them into a plain success — and the PIN screen says
         * which one happened. MARS-VET's own recurring bug is a refusal
         * that misidentifies its own cause; "Activation failed. Please try
         * again." would be exactly that, for a write that has not failed.
         *
         * 10s matches hub.html's HUB_SAVE_TIMEOUT_MS and the questionnaire's
         * SAVE_TIMEOUT_MS: generous, so a slow-but-working school connection
         * finishes first.
         */
        const PROFILE_WRITE_TIMEOUT_MS = 10000;
        const WRITE_UNCONFIRMED = 'unconfirmed';

        function withWriteDeadline(promise, label) {
            let timer;
            return Promise.race([
                Promise.resolve(promise).finally(() => clearTimeout(timer)).then(() => 'ok'),
                new Promise((resolve) => {
                    timer = setTimeout(() => {
                        console.warn('[teacher-login] ' + label + ' was not acknowledged in '
                            + PROFILE_WRITE_TIMEOUT_MS + 'ms — continuing. Firestore will '
                            + 'flush the queued write when the network returns.');
                        resolve(WRITE_UNCONFIRMED);
                    }, PROFILE_WRITE_TIMEOUT_MS);
                })
            ]);
        }

        // Initialize Firebase
        if (window.IS_FIREBASE_CONFIGURED && SDK_READY) {
            // authPersistence 'local': keep the teacher signed in across
            // browser restarts so a returning teacher resolves to the SAME uid
            // (and the SAME teachers/{uid} record) instead of re-activating and
            // minting a duplicate row each session. (LOCAL is Firebase's
            // default, but it is set explicitly so a stricter cached config
            // can't silently drop to SESSION/NONE; a throw from it is
            // non-fatal.)
            const fb = MV.fb.ensure({ appCheck: true, authPersistence: 'local', onMissingConfig: 'throw' });
            auth = fb.auth;
            db = fb.db;

            // One-shot handoff bookkeeping for the read-failure branch
            // below. sessionStorage, not localStorage: a genuinely unactivated
            // teacher who opens a new tab tomorrow should get one more try.
            const _HANDOFF_KEY = 'marsvet-teacher-activation-handoff';
            function _handoffAlreadyTried() {
                try { return sessionStorage.getItem(_HANDOFF_KEY) === '1'; } catch (e) { return false; }
            }
            function _markHandoffTried() {
                try { sessionStorage.setItem(_HANDOFF_KEY, '1'); } catch (e) { /* private mode */ }
            }

            // Check auth state
            auth.onAuthStateChanged(async (user) => {
                // An anonymous session (a student's, on a shared device) is
                // no teacher account: it stays on the sign-in screen, where
                // signing in replaces it. The rules give it no teacher profile.
                if (user && !user.isAnonymous) {
                    currentUser = user;
                    // Read the teacher doc once: decide between hub (activated),
                    // the pending-approval screen (PIN already accepted, waiting
                    // on the admin), or the PIN screen (still needs to request).
                    // A failed read is not "never activated".
                    //
                    // A rejected read must not collapse into the same {} as "no
                    // teacher doc": that would route an already-activated
                    // teacher to the first-run PIN screen, the MOST restrictive
                    // outcome, in front of a teacher with a class waiting.
                    // There is no way through it on the same connection
                    // either: verifyTeacherPin returns 'error' from its own
                    // catch and the admin bypass fails its write, so both
                    // escape hatches are shut by the condition that caused the
                    // problem. The teacher login enables no offline
                    // persistence, so a blocked or flaky read simply rejects.
                    //
                    // The hub fails OPEN on the identical read. Hand the read
                    // failure to the hub, which has
                    // the explicit readFailed branch: if the teacher really is
                    // unactivated its own gate will say so, and if the network
                    // is the problem it degrades gracefully instead of showing
                    // activation copy to someone activated months ago.
                    let tdoc = null;
                    let readFailed = false;
                    try {
                        tdoc = await db.collection('teachers').doc(user.uid).get();
                    } catch (e) {
                        readFailed = true;
                        console.warn('[teacher-login] teachers doc read failed:', e);
                    }
                    const data = (tdoc && tdoc.exists) ? (tdoc.data() || {}) : {};
                    if (data.activated === true) {
                        // Every path into the hub REPLACES the login page,
                        // the mirror of the hub's own gate: the hub
                        // bounces an unauthorised visitor here with replace(),
                        // so signing in must not leave the login page behind
                        // for Back to land on. Sign out is how you come back.
                        window.location.replace('hub.html');
                    } else if (readFailed && !_handoffAlreadyTried()) {
                        // ONE-SHOT. If the hub's own read succeeds and finds
                        // the account genuinely unactivated it redirects
                        // straight back here — without the one-shot flag the two pages
                        // would bounce forever. On the second arrival we show
                        // the PIN screen, which is the honest fallback, plus a
                        // line saying the check could not be completed so the
                        // teacher knows the screen may be wrong about them.
                        _markHandoffTried();
                        window.location.replace('hub.html');
                    } else if (readFailed) {
                        showScreen('pin-screen');
                        showAlert(tT('teacher.alert.activationCheckFailed',
                            'We could not check your account just now — the cause may be a network problem rather than a missing activation. If you have already been activated, try again in a moment.'), 'error');
                    } else if (await enterAsDesignatedAdmin(user)) {
                        // On its way to the hub (see the function).
                    } else if (data.activationRequested === true) {
                        // Already entered the PIN; just awaiting admin approval.
                        showScreen('pending-screen');
                        watchActivation(user.uid);   // live-redirect on approval — no F5
                    } else if (needsVerification(user)) {
                        showVerifyScreen();
                    } else {
                        showScreen('pin-screen');
                    }
                }
            });
        } else {
            showAlert(tT('teacher.alert.cloudNotConfigured',
                'Cloud sign-in is not configured for the current deployment. Contact the administrator.'), 'error');
        }

        // Live-approve: while a teacher waits on the pending screen, watch
        // their OWN teacher doc so the instant an admin flips activated:true
        // they are taken straight into the hub — no manual refresh. The watch is a
        // single-document listen, which the teachers `get` rule permits for
        // one's own uid (the admin-only restriction is on `list`).
        let _activationUnsub = null;
        function watchActivation(uid) {
            if (!db || !uid) return;
            if (_activationUnsub) { try { _activationUnsub(); } catch (_) {} _activationUnsub = null; }
            _activationUnsub = db.collection('teachers').doc(uid).onSnapshot(
                (snap) => {
                    const data = (snap && snap.exists) ? (snap.data() || {}) : {};
                    if (data.activated === true) {
                        if (_activationUnsub) { try { _activationUnsub(); } catch (_) {} _activationUnsub = null; }
                        showAlert(tT('teacher.alert.approved', 'Approved! Taking you in…'), 'success');
                        setTimeout(() => { window.location.replace('hub.html'); }, 700);
                        return;
                    }
                    // The admin DISMISSED the request (activationRequested was
                    // cleared while the screen waited on it). The pending
                    // screen promises "you'll be able to log in as soon as
                    // they approve it" — reacting only to approval left the
                    // teacher staring at that promise indefinitely, through a
                    // class period or overnight, with no hint the request was
                    // gone. Say what happened and hand back the PIN screen so
                    // they can re-request. Skip cache-served snapshots: a
                    // stale replay must not read as a dismissal.
                    const fromCache = !!(snap && snap.metadata && snap.metadata.fromCache);
                    if (!fromCache && data.activationRequested !== true) {
                        if (_activationUnsub) { try { _activationUnsub(); } catch (_) {} _activationUnsub = null; }
                        showScreen('pin-screen');
                        showAlert(tT('teacher.alert.requestDismissed',
                            'Your access request was not approved — check with your administrator. You can enter the PIN again to re-request.'), 'error');
                    }
                },
                (err) => { console.warn('[teacher-login] activation watch failed:', err); }
            );
        }

        // ── E-mail confirmation ──────────────────────────────────────────
        // The administrator approves a teacher by their e-mail, so
        // firestore.rules (isVerifiedAccount) take a teacher profile and an
        // access request only from a confirmed address. Google confirms it;
        // an e-mail/password account is sent the link below. Teachers
        // activated before the check are not asked again.
        function needsVerification(user) {
            if (!user || user.isAnonymous || user.emailVerified) return false;
            return (user.providerData || []).some((p) => p && p.providerId === 'password');
        }

        async function sendVerificationLink(user) {
            try {
                if (auth) auth.languageCode = (window.LoginI18n && window.LoginI18n.getLanguage()) || 'en';
                await user.sendEmailVerification({ url: location.origin + '/teacher-login.html' });
                return true;
            } catch (e) {
                console.warn('[teacher-login] verification e-mail not sent:', e);
                return false;
            }
        }

        function renderVerifyNote() {
            const el = document.getElementById('verify-text');
            const user = auth && auth.currentUser;
            if (!el) return;
            el.textContent = tT('teacher.verify.note',
                'Confirm your e-mail before you ask for access: the administrator approves teachers by their confirmed address. We sent a link to {email}: open it, then come back here.')
                .replace('{email}', (user && user.email) || '');
        }

        // A teacher back from the link in another tab is let through without
        // pressing the button.
        function showVerifyScreen() {
            showScreen('verify-screen');
            renderVerifyNote();
            checkEmailVerified(true);
        }

        // The rules read the confirmation from the sign-in token, which keeps
        // the value it was minted with: reload the account, then mint a fresh
        // token, so the rules see the confirmed address now.
        async function checkEmailVerified(quiet) {
            const user = auth && auth.currentUser;
            if (!user) return false;
            try {
                await user.reload();
                const fresh = auth.currentUser;
                if (fresh && fresh.emailVerified) {
                    await fresh.getIdToken(true);
                    if (document.getElementById('verify-screen').classList.contains('active')) showScreen('pin-screen');
                    return true;
                }
                if (!quiet) showAlert(tT('teacher.verify.notYet', 'Not confirmed yet. Open the link in the e-mail we sent, then try again.'), 'info');
            } catch (e) {
                if (!quiet) showAlert(tT('teacher.verify.checkFailed', 'Could not check right now. Check your connection and try again.'), 'error');
            }
            return false;
        }

        // Does the sign-in token itself say the e-mail is confirmed? A token
        // minted before the confirmation says not, so it is refreshed once.
        async function tokenConfirmed(user) {
            try {
                const t = await user.getIdTokenResult();
                if (t && t.claims && t.claims.email_verified === true) return true;
                return await checkEmailVerified(true);
            } catch (e) {
                return false;
            }
        }

        async function resendVerification() {
            const user = auth && auth.currentUser;
            if (!user) return;
            const ok = await sendVerificationLink(user);
            showAlert(ok
                ? tT('teacher.verify.sent', 'We sent the link again. Check your inbox and spam folder.')
                : tT('teacher.verify.sendFailed', 'The link could not be sent just now. Wait a minute and try again.'),
                ok ? 'info' : 'error');
        }

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible') return;
            const screen = document.getElementById('verify-screen');
            if (screen && screen.classList.contains('active')) checkEmailVerified(true);
        });
        document.addEventListener('marsvet-language-changed', () => {
            const screen = document.getElementById('verify-screen');
            if (screen && screen.classList.contains('active')) renderVerifyNote();
            // The message on screen too: a teacher who cannot read it presses
            // the switch.
            const alert = document.getElementById('alert');
            const key = saidFrom.get(alert.textContent);
            if (key) alert.textContent = tT(key, alert.textContent);
        });

        // UI Functions
        function showScreen(screenId) {
            document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
            const screen = document.getElementById(screenId);
            screen.classList.add('active');
            hideAlert();
            // Let the link finish navigating and the welcome text settle.
            requestAnimationFrame(() => {
                if (!screen.classList.contains('active')) return;
                const start = screen.querySelector('input, h2, #verify-text');
                if (start) start.focus();
            });
        }

        function showAlert(message, type) {
            const alert = document.getElementById('alert');
            alert.textContent = message;
            alert.className = 'alert show alert-' + type;
        }

        function hideAlert() {
            document.getElementById('alert').className = 'alert';
        }

        // Translate a Firebase auth error code via the central i18n table
        // (login-i18n.js). EN fallbacks are kept inline so an error from a
        // code we haven't mapped still shows something sensible.
        function authErrorMessage(code, genericKey, genericEn) {
            const codeMap = {
                'auth/user-not-found':           'auth.err.userNotFound',
                'auth/wrong-password':           'auth.err.wrongPassword',
                'auth/invalid-email':            'auth.err.invalidEmail',
                'auth/too-many-requests':        'auth.err.tooManyRequests',
                'auth/email-already-in-use':     'auth.err.emailExists',
                'auth/weak-password':            'auth.err.weakPassword',
                'auth/invalid-credential':       'auth.err.invalidCredential',
                'auth/network-request-failed':   'auth.err.network',
            };
            const fallbackEn = {
                'auth/user-not-found':           'No account found with the email you entered.',
                'auth/wrong-password':           'Incorrect password.',
                'auth/invalid-email':            'Invalid email address.',
                'auth/too-many-requests':        'Too many attempts. Try again later.',
                'auth/email-already-in-use':     'An account with the email you entered already exists.',
                'auth/weak-password':            'Password should be at least 6 characters.',
                'auth/invalid-credential':       'Invalid email or password.',
                'auth/network-request-failed':   'Network error. Check your connection.',
            };
            const key = codeMap[code] || genericKey;
            const en = fallbackEn[code] || genericEn;
            return tT(key, en);
        }

        function setLoading(btnId, loading) {
            const btn = document.getElementById(btnId);
            btn.disabled = loading;
            if (loading) {
                const wait = tT('common.pleaseWait', 'Please wait…');
                btn.innerHTML = '<span class="spinner"></span>' + wait;
            } else {
                // Mirror the data-i18n keys on each button so the
                // restored label is in the active language. Without
                // the mapping, a failed login under EL flips the button
                // back to "Sign In" instead of "Σύνδεση".
                const i18nKeys = {
                    'login-btn': 'signInBtn',
                    'register-btn': 'createAccountBtn',
                    'pin-btn': 'activateAccount',
                    'reset-btn': 'sendResetLink',
                };
                const fallbacks = {
                    'login-btn': 'Sign In',
                    'register-btn': 'Create Account',
                    'pin-btn': 'Activate Account',
                    'reset-btn': 'Send Reset Link'
                };
                const key = i18nKeys[btnId];
                btn.textContent = key
                    ? tT(key, fallbacks[btnId])
                    : (fallbacks[btnId] || 'Submit');
            }
        }

        // Handle Password Reset
        async function handlePasswordReset(event) {
            event.preventDefault();
            if (!auth) return showAlert(tT('teacher.alert.cloudNotConfigured',
                'Cloud sign-in is not configured for the current deployment. Contact the administrator.'), 'error');

            const email = document.getElementById('reset-email').value.trim();

            setLoading('reset-btn', true);

            try {
                await auth.sendPasswordResetEmail(email);
                showAlert(tT('teacher.alert.resetSent',
                    'Password reset email sent! Check your inbox.'), 'success');
                setTimeout(() => {
                    showScreen('login-screen');
                }, 3000);
            } catch (error) {
                console.error('Reset error:', error);
                showAlert(authErrorMessage(error.code, 'auth.err.resetGeneric', 'Failed to send reset email.'), 'error');
            } finally {
                setLoading('reset-btn', false);
            }
        }

        // Self-activate the DESIGNATED ADMIN only. firestore.rules permits a
        // self-written `activated: true` only for isDesignatedAdmin() (the
        // verified auth-token email), so activateTeacher() is the admin bootstrap and fails
        // for anyone else. Every other teacher goes through requestActivation
        // + admin approval instead.
        //
        // admin is intentionally NOT granted here (the old "first teacher to
        // activate becomes admin" path was a privilege-escalation hole);
        // isAdmin is bootstrapped from the designated-admin email on the hub.
        async function activateTeacher(userId, userData) {
            if (!db) return false;
            try {
                const acked = await withWriteDeadline(db.collection('teachers').doc(userId).set({
                    ...userData,
                    activated: true,
                    activatedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    role: 'teacher'
                    // isAdmin omitted on purpose — granted out-of-band only.
                }, { merge: true }), 'activation');
                // Queued-but-unconfirmed is NOT activated: the rules run on the
                // server, so an unacknowledged write may still be rejected.
                return acked === WRITE_UNCONFIRMED ? WRITE_UNCONFIRMED : true;
            } catch (error) {
                console.error('Activate error:', error);
                return false;
            }
        }

        // The designated admin is admin from either door and is never a
        // student. A students record on the account (an earlier visit to the
        // student app) would put them in every teacher's roster and, before
        // this, made the PIN screen refuse them as a student. The rules let
        // an account delete its own record. Best-effort: a failure leaves the
        // record, which no longer blocks the admin.
        async function dropOwnStudentRecord(uid) {
            try {
                await withWriteDeadline(db.collection('students').doc(uid).delete(), 'student record removal');
            } catch (e) {
                console.warn('[teacher-login] could not remove the student record:', e);
            }
        }

        // An account holding the `admin` claim (MARSVET_isDesignatedAdmin
        // asks the rules) goes straight to the hub: it activates itself, as
        // the rules allow it, with no PIN and no approval, so after a wipe
        // of the database the admin signs in and is admin again. Returns
        // true only when the page is on its way to the hub; anything else
        // (no claim, offline, an unconfirmed write) takes the ordinary path,
        // where the PIN screen's admin branch can try again.
        async function enterAsDesignatedAdmin(user) {
            let designated = false;
            try {
                designated = !!(user && window.MARSVET_isDesignatedAdmin &&
                    await window.MARSVET_isDesignatedAdmin(db, user));
            } catch (e) {
                console.warn('[teacher-login] designated-admin check failed:', e);
            }
            if (!designated) return false;
            await dropOwnStudentRecord(user.uid);
            const activated = await activateTeacher(user.uid, {
                name: user.displayName || '',
                email: user.email
            });
            if (activated !== true) return false;
            window.location.replace('hub.html');
            return true;
        }

        // Record that a (non-admin) teacher entered the correct PIN and is
        // waiting for the administrator to approve them. requestActivation() writes only
        // non-privileged fields (activationRequested / name / email) — the
        // trust bit `activated` is deliberately NOT in the payload. An
        // ALREADY-ACTIVATED teacher does reach requestActivation(): the auth handler
        // treats a failed teachers-doc read as "no doc" and shows the PIN
        // screen, and the rules permit a self-write that LOWERS `activated`
        // (only raising it is admin-gated) — so stamping `activated: false`
        // here de-activated a real account over a network blip. With the
        // field omitted, merge leaves activation exactly as the admin left
        // it, and watchActivation below takes a still-activated teacher
        // straight back into the hub. A genuinely new request needs no
        // false of its own: registration writes it, and every reader —
        // rules, routing, the hub's pending list — treats an absent field
        // as not-activated. The admin sees the request in the hub's Admin
        // tab and approves it there.
        // Returns true (sent), WRITE_UNCONFIRMED, 'denied' (the rules refused
        // it: a wrong PIN, or no PIN set yet — the rules cannot tell the page
        // which, by design) or false (any other failure).
        async function requestActivation(userId, userData, activationProof) {
            if (!db) return false;
            try {
                const acked = await withWriteDeadline(db.collection('teachers').doc(userId).set({
                    ...userData,
                    activationRequested: true,
                    activationRequestedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    activationProof: activationProof,
                    role: 'teacher'
                }, { merge: true }), 'activation request');
                // Unconfirmed is not "requested": the admin's pending list is
                // built from what reached the server, so promising the teacher
                // it was sent would leave them waiting on nothing.
                return acked === WRITE_UNCONFIRMED ? WRITE_UNCONFIRMED : true;
            } catch (error) {
                console.error('Request activation error:', error);
                return error && error.code === 'permission-denied' ? 'denied' : false;
            }
        }

        // Handle Login
        async function handleLogin(event) {
            event.preventDefault();
            if (!auth) return showAlert(tT('teacher.alert.cloudNotConfigured',
                'Cloud sign-in is not configured for the current deployment. Contact the administrator.'), 'error');

            const email = document.getElementById('login-email').value.trim();
            const password = document.getElementById('login-password').value;

            setLoading('login-btn', true);

            try {
                await auth.signInWithEmailAndPassword(email, password);
                // Auth state change will handle redirect
            } catch (error) {
                console.error('Login error:', error);
                showAlert(authErrorMessage(error.code, 'auth.err.generic', 'Login failed. Please try again.'), 'error');
            } finally {
                setLoading('login-btn', false);
            }
        }

        // Handle Registration
        async function handleRegister(event) {
            event.preventDefault();
            if (!auth) return showAlert(tT('teacher.alert.cloudNotConfigured',
                'Cloud sign-in is not configured for the current deployment. Contact the administrator.'), 'error');

            const name = document.getElementById('register-name').value.trim();
            const email = document.getElementById('register-email').value.trim();
            const password = document.getElementById('register-password').value;

            setLoading('register-btn', true);

            try {
                const result = await auth.createUserWithEmailAndPassword(email, password);
                await result.user.updateProfile({ displayName: name });

                // No profile yet: the rules take one only from a confirmed
                // address. The access request after the PIN writes it, with
                // the name above (displayName) and the sign-in e-mail. A link
                // that fails to send is offered again on the screen.
                await sendVerificationLink(result.user);

                currentUser = result.user;
                showVerifyScreen();
            } catch (error) {
                console.error('Register error:', error);
                showAlert(authErrorMessage(error.code, 'auth.err.registerGeneric', 'Failed to create account.'), 'error');
            } finally {
                setLoading('register-btn', false);
            }
        }

        // Handle Google Login
        async function handleGoogleLogin() {
            if (!auth) return showAlert(tT('teacher.alert.cloudNotConfigured',
                'Cloud sign-in is not configured for the current deployment. Contact the administrator.'), 'error');

            // The button needs a busy state. signInWithPopup can take a
            // second to put a window on screen, and a teacher who sees
            // nothing happen taps again — which Firebase answers with
            // auth/cancelled-popup-request, and that must not surface as
            // "Google login failed."; the page would punish the second tap
            // it invited by looking dead.
            const gBtn = document.getElementById('google-login-btn');
            const gLabel = gBtn ? gBtn.innerHTML : null;
            if (gBtn) {
                gBtn.disabled = true;
                gBtn.setAttribute('aria-busy', 'true');
                gBtn.textContent = tT('teacher.alert.googleBusy', 'Opening Google…');
            }
            try {
                const provider = new firebase.auth.GoogleAuthProvider();
                const result = await auth.signInWithPopup(provider);

                // Save/update teacher info
                await withWriteDeadline(db.collection('teachers').doc(result.user.uid).set({
                    name: result.user.displayName || '',
                    email: result.user.email,
                    uid: result.user.uid,
                    createdAt: firebase.firestore.FieldValue.serverTimestamp()
                }, { merge: true }), 'Google sign-in profile');

                // Auth state change will handle the rest
            } catch (error) {
                console.error('Google login error:', error);
                // Say which failure it was, when knowing changes what the
                // teacher should do. A cancelled popup (their own second tap)
                // and a closed one (they changed their mind) are both silent:
                // neither is an error worth a red banner.
                const QUIET = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'];
                if (!QUIET.includes(error.code)) {
                    const messages = {
                        'auth/popup-blocked': tT('teacher.alert.popupBlocked',
                            'Your browser blocked the Google sign-in window. Allow popups for the site and try again.'),
                        'auth/account-exists-with-different-credential': tT('teacher.alert.accountExistsDiffCred',
                            'An account with the same email already exists with a different sign-in method.'),
                        'auth/network-request-failed': tT('teacher.alert.networkFailed',
                            'Could not reach Google. Check your connection and try again.'),
                    };
                    showAlert(messages[error.code] || tT('teacher.alert.googleFailed', 'Google login failed.'), 'error');
                }
            } finally {
                // Always released. The success path navigates away via
                // onAuthStateChanged, so restoring a button that is about to
                // be replaced costs nothing; leaving it disabled on the
                // failure path would strand a teacher who simply needs to
                // allow popups and press it again.
                if (gBtn) {
                    gBtn.disabled = false;
                    gBtn.removeAttribute('aria-busy');
                    if (gLabel !== null) gBtn.innerHTML = gLabel;
                }
            }
        }

        // Handle PIN Submit
        async function handlePinSubmit(event) {
            event.preventDefault();

            const pin = document.getElementById('teacher-pin').value.trim();

            setLoading('pin-btn', true);

            // The request is refused without a confirmed e-mail, and a PIN
            // error would be the wrong thing to say.
            if (currentUser && !(await tokenConfirmed(currentUser))) {
                setLoading('pin-btn', false);
                showVerifyScreen();
                return;
            }

            // The designated admin BOOTSTRAPS the deployment — they are the one
            // who sets the PIN for everyone else, so they must be able to
            // activate even when no PIN has been configured yet (a first-run
            // deployment, or right after a database wipe cleared
            // secureSettings/teacherActivation). Otherwise nobody can ever
            // activate: the admin can't get in without a PIN, and the PIN can
            // only be set by an admin. The rules authorise the admin's own
            // activation by the `admin` custom claim, so the PIN gate is
            // skipped for them; every other teacher still needs a valid PIN.
            // The predicate SKIPS THE PIN GATE, so it comes from the rules
            // (see MARSVET_isDesignatedAdmin), never from an address or a
            // field the account writes: a token without the claim always
            // reads as not-designated. A failed probe (offline) takes the
            // ordinary path: the admin can retry, and nobody else is offered
            // the bypass.
            let isDesignatedAdmin = false;
            try {
                isDesignatedAdmin = !!(currentUser && window.MARSVET_isDesignatedAdmin &&
                    await window.MARSVET_isDesignatedAdmin(db, currentUser));
            } catch (probeErr) {
                console.warn('[teacher-login] designated-admin check failed:', probeErr);
            }

            // The dual-role check runs before the PIN, and the order matters.
            //
            // secureSettings is narrowed to
            // `!exists(students/$(request.auth.uid))`, so for anyone holding a
            // students doc verifyTeacherPin's get() throws, the catch returns
            // 'error', and the teacher would be told "Could not check the
            // PIN. Check your connection and try again." Their connection is
            // fine and their PIN may well be right; the real reason has its
            // own sentence below, so the check must come first. Otherwise a
            // person who once opened the student app on the same account (a
            // teacher trying the pupil view, a colleague's shared laptop, a QR
            // code) would retry a connection error that is not one, forever.
            //
            // The refusal itself is deliberate: a dual-role account is a real
            // problem and "use a different email" is the real remedy. The PIN
            // is never read for an account that cannot proceed.
            //
            // The designated admin is the exception: admin from either door,
            // never refused as a student. Their account reads no PIN, and a
            // student record left on it is removed instead.
            if (isDesignatedAdmin) {
                await dropOwnStudentRecord(currentUser.uid);
            } else {
                try {
                    const sdoc = await db.collection('students').doc(currentUser.uid).get();
                    if (sdoc.exists) {
                        showAlert(tT('teacher.alert.studentAccount',
                            'Your account is already registered as a student. Please use a different email to create a teacher account.'), 'error');
                        setLoading('pin-btn', false);
                        return;
                    }
                } catch (e) { /* read failed — don't hard-block on a transient error */ }
            }

            // The PIN is no longer checked here: it travels with the
            // activation request as a proof, and the teachers/{uid} rule
            // accepts or refuses the request (see activationProofFor).

            try {
                // (The students/{uid} dual-role check runs above, before the
                // PIN — see the note there.
                // A Firebase account holding both a students and a teachers
                // doc has a teacher "name" that is really the student's name,
                // which confuses every who-is-logged-in check in the hub.
                // Already-activated teachers never reach handlePinSubmit() again,
                // so it only blocks NEW dual-role creation.)
                const profile = {
                    name: currentUser.displayName || '',
                    email: currentUser.email
                };

                if (isDesignatedAdmin) {
                    // The designated admin bootstraps themselves — rules allow
                    // their own activated:true write.
                    const success = await activateTeacher(currentUser.uid, profile);
                    if (success === WRITE_UNCONFIRMED) {
                        showAlert(tT('teacher.alert.activationUnconfirmed',
                            'Your connection dropped before we could confirm activation. '
                            + 'Your PIN was correct — reconnect and try again.'), 'error');
                    } else if (success) {
                        showAlert(tT('teacher.alert.activated', 'Account activated! Redirecting...'), 'success');
                        setTimeout(() => { window.location.replace('hub.html'); }, 1000);
                    } else {
                        showAlert(tT('teacher.alert.activationFailed', 'Activation failed. Please try again.'), 'error');
                    }
                } else {
                    // Everyone else: record the request and wait for the admin
                    // to approve. The server won't trust a self-set activation,
                    // and checks the PIN from the proof sent with the request.
                    const proof = await activationProofFor(pin, currentUser.uid);
                    const requested = await requestActivation(currentUser.uid, profile, proof);
                    if (requested === 'denied') {
                        // Either the PIN is wrong or no PIN has been set yet.
                        // The rules cannot say which without revealing whether
                        // a PIN exists, so the message names both.
                        showAlert(tT('teacher.alert.pinRejected',
                            'That PIN was not accepted. Check it with your administrator, who also has to have set one.'), 'error');
                    } else if (requested === WRITE_UNCONFIRMED) {
                        showAlert(tT('teacher.alert.requestUnconfirmed',
                            'Your connection dropped before we could send your request. '
                            + 'Your PIN was correct — reconnect and try again.'), 'error');
                    } else if (requested) {
                        showScreen('pending-screen');
                        watchActivation(currentUser.uid);   // live-redirect on approval — no F5
                    } else {
                        showAlert(tT('teacher.alert.activationFailed', 'Activation failed. Please try again.'), 'error');
                    }
                }
            } catch (error) {
                console.error('PIN error:', error);
                showAlert(tT('teacher.alert.activationError', 'Error activating account.'), 'error');
            } finally {
                setLoading('pin-btn', false);
            }
        }

        // Logout
        async function handleLogout() {
            if (_activationUnsub) { try { _activationUnsub(); } catch (_) {} _activationUnsub = null; }
            document.querySelectorAll('form').forEach(form => form.reset());
            const note = document.getElementById('verify-text');
            if (note) note.textContent = '';
            if (auth) {
                await auth.signOut();
            }
            currentUser = null;
            showScreen('login-screen');
        }
