/**
 * MARS-VET — a student's research consent choice, kept with their account.
 *
 * The paper consent of a parent or guardian, with the student's own assent,
 * is the consent of record. The choice a student makes on the consent screen
 * is their own and is stored on the device (ConsentManager in app.js,
 * js/guest-mode.js). For a signed-in student it is also stored in
 * consentRecords/{uid}, so that a refusal made on one device stops collection
 * on every other device the student signs in on.
 *
 * Only a refusal travels from the account to a device. Consent itself is
 * given on each device, on the consent screen, because giving it also mints
 * and stores the device's pseudonymised id (acceptConsent in app.js); a
 * device that adopted consent from the account would skip that step.
 *
 * A change made on the device is marked pending (SYNC_KEY, with the uid it
 * belongs to) until the account holds it, so a change made offline is pushed
 * later and is never overwritten by the older account record.
 *
 * Guests sign out ("Continue as guest" on student-login.html), and an
 * anonymous session has no account to carry a choice, so nothing is synced
 * for them.
 */
(function (global) {
    'use strict';

    var CONSENT_KEY = 'marsvet_research_consent';
    var GUEST_MODE_KEY = 'marsvet_guest_mode';
    var SYNC_KEY = 'marsvet_consent_sync';
    var COLLECTION = 'consentRecords';
    // The version of the notice on the consent screen (index.html, the
    // consent.* keys in js/login-i18n.js). Raise it when the notice changes.
    var NOTICE_VERSION = 2;
    var REFUSALS = { declined: true, withdrawn: true };

    function storage() {
        try { return global.localStorage || null; } catch (e) { return null; }
    }

    function readJson(key) {
        var ls = storage();
        if (!ls) return null;
        try {
            var raw = ls.getItem(key);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }

    /**
     * The status a stored consent record stands for, in the account's terms.
     * @returns {'consented'|'declined'|'withdrawn'|null}
     */
    function statusOf(consent) {
        if (!consent || typeof consent !== 'object') return null;
        if (consent.revoked === true) return 'withdrawn';
        if (consent.declined === true || consent.dataCollection === false) return 'declined';
        if (consent.dataCollection === true) return 'consented';
        return null;
    }

    /**
     * What to do with the device's record and the account's.
     *
     *   'push'  the device holds a choice the account lacks or has not
     *           confirmed: write it to the account.
     *   'adopt' the account holds a refusal the device does not: take it.
     *   'none'  nothing to do.
     *
     * @param {object|null} local   the stored consent record on the device
     * @param {object|null} remote  consentRecords/{uid}, or null
     * @param {boolean} pending     the device's last change is not confirmed
     */
    function decide(local, remote, pending) {
        var mine = statusOf(local);
        var theirs = remote && typeof remote.status === 'string' ? remote.status : null;
        if (mine && (pending || !theirs)) return 'push';
        if (theirs && REFUSALS[theirs] && !REFUSALS[mine]) return 'adopt';
        return 'none';
    }

    /** The account document a stored consent record becomes. */
    function recordFor(consent) {
        var status = statusOf(consent);
        var version = consent && typeof consent.noticeVersion === 'number' ? consent.noticeVersion : null;
        return {
            status: status,
            dataCollection: status === 'consented',
            publication: status === 'consented' && consent.anonymizedPublication === true,
            noticeVersion: version,
        };
    }

    function currentUser() {
        try {
            var fb = global.firebase;
            if (!fb || !fb.apps || !fb.apps.length || typeof fb.auth !== 'function') return null;
            return fb.auth().currentUser || null;
        } catch (e) { return null; }
    }

    // A student account that can carry a choice: signed in with an e-mail
    // (Google or e-mail and password), the same test as isSignedInPerson()
    // in firestore.rules.
    function isPerson(user) {
        return !!(user && !user.isAnonymous && typeof user.email === 'string' && user.email);
    }

    // The device's stored choice. The guest flag alone, with no record, is a
    // decline made on this device (js/guest-mode.js reads it the same way).
    function deviceConsent() {
        var local = readJson(CONSENT_KEY);
        if (local) return local;
        var ls = storage();
        try {
            if (ls && ls.getItem(GUEST_MODE_KEY) === 'true') return { dataCollection: false, declined: true };
        } catch (e) { /* unreadable is undecided */ }
        return null;
    }

    function readPending() {
        var p = readJson(SYNC_KEY);
        return p && typeof p === 'object' ? p : null;
    }

    function writePending(uid) {
        var ls = storage();
        if (!ls) return;
        try { ls.setItem(SYNC_KEY, JSON.stringify({ uid: uid || null, at: new Date().toISOString() })); } catch (e) { /* best effort */ }
    }

    function clearPending() {
        var ls = storage();
        if (!ls) return;
        try { ls.removeItem(SYNC_KEY); } catch (e) { /* best effort */ }
    }

    // A pending change belongs to the account that was signed in when it was
    // made. A change made before sign-in resolved (uid null) belongs to the
    // next account to sign in on the device: the device-handover sweep in
    // firebase-config.js clears this key between students.
    function pendingFor(uid) {
        var p = readPending();
        if (!p) return false;
        if (p.uid && p.uid !== uid) {
            clearPending();
            return false;
        }
        return true;
    }

    /**
     * Take a refusal from the account: the same stored state a decline or a
     * withdrawal on this device leaves, and the same switches off.
     */
    function adopt(remote) {
        var ls = storage();
        if (!ls) return false;
        var now = new Date().toISOString();
        var rec = {
            dataCollection: false,
            anonymizedPublication: false,
            declined: true,
            timestamp: now,
            version: '1.0',
            fromAccount: true,
        };
        if (remote && remote.status === 'withdrawn') {
            rec.revoked = true;
            rec.revokedAt = now;
        }
        try {
            ls.setItem(GUEST_MODE_KEY, 'true');
            ls.setItem(CONSENT_KEY, JSON.stringify(rec));
        } catch (e) { return false; }
        if (global.LA) global.LA.isActive = false;
        if (global.FirebaseService) global.FirebaseService.guestMode = true;
        try {
            if (typeof global.CustomEvent === 'function' && typeof global.dispatchEvent === 'function') {
                global.dispatchEvent(new global.CustomEvent('marsvet:consent-adopted', { detail: { status: remote.status } }));
            }
        } catch (e) { /* the stored state above is what stops collection */ }
        return true;
    }

    function serverTime() {
        try { return global.firebase.firestore.FieldValue.serverTimestamp(); } catch (e) { return null; }
    }

    /**
     * Bring the device and the account into line for the signed-in student.
     * Resolves to the action taken ('push', 'adopt', 'none'), or 'skipped'
     * when there is no account to sync with or the account cannot be read.
     */
    function sync() {
        var user = currentUser();
        if (!isPerson(user)) return Promise.resolve('skipped');
        var uid = user.uid;
        var db;
        try { db = global.firebase.firestore(); } catch (e) { return Promise.resolve('skipped'); }
        var ref = db.collection(COLLECTION).doc(uid);
        return ref.get().then(function (snap) {
            var remote = snap && snap.exists ? snap.data() : null;
            var action = decide(deviceConsent(), remote, pendingFor(uid));
            if (action === 'adopt') {
                adopt(remote);
                return 'adopt';
            }
            if (action === 'push') {
                var doc = recordFor(deviceConsent());
                doc.updatedAt = serverTime();
                return ref.set(doc).then(function () {
                    // Cleared only if the device has not changed its choice
                    // again while this write was in flight.
                    if (statusOf(deviceConsent()) === doc.status) clearPending();
                    return 'push';
                });
            }
            return 'none';
        }).catch(function () { return 'skipped'; });
    }

    /**
     * The device's choice changed (consent given, declined or withdrawn):
     * mark it pending for the signed-in account and try to push it now.
     */
    function noteLocalChange() {
        var user = currentUser();
        writePending(isPerson(user) ? user.uid : null);
        return sync();
    }

    var watching = false;
    /** Sync whenever a student signs in on this page. */
    function watch() {
        if (watching) return;
        try {
            var fb = global.firebase;
            if (!fb || !fb.apps || !fb.apps.length || typeof fb.auth !== 'function') return;
            watching = true;
            fb.auth().onAuthStateChanged(function (user) {
                if (isPerson(user)) sync();
            });
        } catch (e) { watching = false; }
    }

    global.ConsentRecord = {
        NOTICE_VERSION: NOTICE_VERSION,
        SYNC_KEY: SYNC_KEY,
        COLLECTION: COLLECTION,
        statusOf: statusOf,
        decide: decide,
        recordFor: recordFor,
        adopt: adopt,
        sync: sync,
        noteLocalChange: noteLocalChange,
        watch: watch,
    };
})(typeof window !== 'undefined' ? window : this);
