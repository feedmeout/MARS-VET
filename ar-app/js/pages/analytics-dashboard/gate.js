// Part of analytics/teacher-dashboard.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        (function () {
            if (!window.IS_FIREBASE_CONFIGURED) return; // local dev — no gate
            // Public read-only DEMO: ?demo=1 renders the dashboard from the
            // built-in SAMPLE-data generator (localStorage only — no student
            // data, no Firestore reads) so the analytics view can be shared
            // as a live link with manuscript readers. The Demo badge stays
            // visible so nobody mistakes sample numbers for study data; all
            // teacher-only actions still require the normal signed-in gate.
            try {
                if (new URLSearchParams(window.location.search).has('demo')) {
                    // Signed out, so it shows the SAMPLE sessions only (see
                    // visibleLocalSessionIds): on a shared computer the device
                    // may also hold a teacher's cached real sessions.
                    window.__LA_PUBLIC_DEMO = true;
                    return;
                }
            } catch (e) { /* no URLSearchParams — normal gate applies */ }
            // Session marker, same design as the student login gate on
            // index.html: once a signed-in teacher has passed the gate in
            // the tab, same-origin navigations (hub iframe reloads, tab
            // switches) skip the async auth round-trip and its redirect race.
            //
            // The page is shown at once, and the account is still checked: a
            // student who had logged in on the teacher's PC read the class's
            // cached lessons on a reload of the tab. After the page's own
            // scripts, so the read below does not come before FirebaseService
            // asks for its offline cache.
            var entered = false;
            try {
                entered = sessionStorage.getItem('marsvet-teacher-entered') === '1';
            } catch (e) { /* storage unavailable — fall through to auth */ }
            if (entered) {
                document.addEventListener('DOMContentLoaded', checkAccount);
                return;
            }
            document.documentElement.style.visibility = 'hidden';
            checkAccount();
            function checkAccount() {
            try {
                var fb = MV.fb.ensure({ appCheck: true, onMissingConfig: 'throw' });
                var opened = null;
                fb.auth.onAuthStateChanged(function (user) {
                    // Signed out, or another account signed in in another tab.
                    if (!user || user.isAnonymous || (opened && opened !== user.uid)) {
                        // Drop the marker too: with no signed-in
                        // teacher it must not keep skipping the gate for
                        // the tab's next navigation.
                        try { sessionStorage.removeItem('marsvet-teacher-entered'); } catch (e) {}
                        console.warn('[LA Dashboard] No teacher session — redirecting to login.');
                        // A gate replaces — see hub.html and dashboard.js.
                        window.location.replace('../teacher-login.html');
                        return;
                    }
                    opened = user.uid;
                    // Require an ACTIVATED (or admin) teacher, matching the hub
                    // gate: a registered-but-not-yet-approved teacher who lands
                    // here directly would otherwise hit silent permission errors
                    // on every write. Fail OPEN on a read error so a slow network
                    // never bricks a real teacher's dashboard.
                    var reveal = function () {
                        try { sessionStorage.setItem('marsvet-teacher-entered', '1'); } catch (e) {}
                        document.documentElement.style.visibility = 'visible';
                    };
                    try {
                        firebase.firestore().collection('teachers').doc(user.uid).get()
                            .then(function (d) {
                                var t = (d && d.exists) ? (d.data() || {}) : {};
                                if (t.activated === true || t.isAdmin === true) { reveal(); }
                                else {
                                    try { sessionStorage.removeItem('marsvet-teacher-entered'); } catch (e) {}
                                    window.location.replace('../teacher-login.html');
                                }
                            })
                            .catch(function () { reveal(); });
                    } catch (e) { reveal(); }
                });
            } catch (e) {
                // A gate crash must not brick the page for a signed-in teacher.
                console.error('[LA Dashboard] Auth gate error:', e);
                document.documentElement.style.visibility = 'visible';
            }
            }
        })();
