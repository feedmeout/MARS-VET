/**
 * kiosk-auth.js — an anonymous Firebase sign-in for the two pages that write
 * research answers with no other sign-in: research-questionnaire.html (the
 * T1/T2/T3 waves, both arms) and paper-survey.html (the paper arm's micro
 * surveys, on unattended classroom kiosks).
 *
 * Neither page loaded the auth SDK, so every write they made reached
 * Firestore unauthenticated. That cost three things:
 *   - the kiosk's pseudonym mapping (pseudonymised_ids/student_P_<hex8>) was
 *     refused outright, because that create needs a signed-in caller, and the
 *     failure is a console warning on a device no teacher watches;
 *   - `questionnaires` and `paper_micro_surveys` had to keep accepting writes
 *     from anyone at all, sign-in or not;
 *   - none of their writes carried an account the rules could check.
 *
 * MARSVET_ensureKioskAuth() resolves with the signed-in user: the one the SDK
 * restores (a teacher or student already signed in on this device keeps
 * their account), or else a new anonymous one. It never rejects and never
 * waits long: offline, or with sign-in failing, it resolves null within the
 * timeout and the page's own queue keeps the answer, exactly as before.
 * Concurrent callers share one sign-in.
 *
 * Loaded after the Firebase app and auth SDKs, before the page's own script.
 * The pages call it once at start-up, so the user is usually there before the
 * first answer is saved, and again before each write.
 */
(function () {
    'use strict';

    var SIGN_IN_TIMEOUT_MS = 6000;
    var pending = null;

    function getAuth() {
        try {
            if (!window.firebase || !firebase.apps || !firebase.apps.length || typeof firebase.auth !== 'function') {
                return null;
            }
            return firebase.auth();
        } catch (_) {
            return null;
        }
    }

    function within(promise, ms) {
        return Promise.race([
            promise,
            new Promise(function (resolve) { setTimeout(function () { resolve(null); }, ms); }),
        ]);
    }

    // The SDK restores a persisted user asynchronously; the first
    // onAuthStateChanged call says it has finished (with the user or null).
    function restored(auth) {
        return within(new Promise(function (resolve) {
            var unsub = null, settled = false;
            try {
                unsub = auth.onAuthStateChanged(function () {
                    if (settled) return;
                    settled = true;
                    if (typeof unsub === 'function') { try { unsub(); } catch (_) { /* gone */ } }
                    resolve();
                });
                if (settled && typeof unsub === 'function') { try { unsub(); } catch (_) { /* gone */ } }
            } catch (_) {
                resolve();
            }
        }), SIGN_IN_TIMEOUT_MS);
    }

    window.MARSVET_ensureKioskAuth = function () {
        var auth = getAuth();
        if (!auth) return Promise.resolve(null);
        if (auth.currentUser) return Promise.resolve(auth.currentUser);
        if (pending) return pending;
        pending = restored(auth)
            .then(function () {
                if (auth.currentUser) return auth.currentUser;
                return within(auth.signInAnonymously().then(function (cred) {
                    return (cred && cred.user) || auth.currentUser || null;
                }), SIGN_IN_TIMEOUT_MS);
            })
            .catch(function () { return null; })
            .then(function (user) {
                pending = null;
                return user || auth.currentUser || null;
            });
        return pending;
    };
})();
