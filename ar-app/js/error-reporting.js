/**
 * MARS-VET Client Error Reporting
 *
 * Captures uncaught errors and unhandled promise rejections, persists them
 * to the `client_errors` Firestore collection so researchers can triage
 * field crashes during alpha/beta. Silent in guest mode (no consent) to
 * avoid logging anything tied to a user who declined data collection.
 *
 * Loaded early — the module is intentionally self-contained and resilient
 * to Firebase being unavailable (e.g., offline). When Firebase is missing
 * it falls back to a rolling localStorage buffer, flushed on next online
 * load. Throttled per session to prevent runaway error loops from saturating
 * Firestore.
 */
(function () {
    'use strict';

    const SESSION_CAP = 25;            // max reports per page session
    const PAYLOAD_MAX = 7000;          // bytes; rules enforce 8192 hard cap
    const QUEUE_KEY = 'marsvet_error_queue';
    const QUEUE_MAX = 50;

    let reportedThisSession = 0;
    let installed = false;

    function isGuestMode() {
        try {
            // Mirror ConsentManager.isGuestMode logic without depending on it
            // (error-reporting.js loads before app.js).
            if (localStorage.getItem('marsvet_guest_mode') === 'true') return true;
            const stored = localStorage.getItem('marsvet_research_consent');
            if (!stored) return false; // no consent yet -> not guest, but also no logging until consented
            const c = JSON.parse(stored);
            return c.declined === true || c.dataCollection === false;
        } catch (_) {
            return false;
        }
    }

    /**
     * Has the student made a decision that EXCLUDES data collection?
     *
     * Deliberately narrower than isGuestMode() in one direction and wider in
     * another, and both differences matter:
     *
     *   - it does NOT include `marsvet_guest_mode`. Guest mode is a device
     *     state that can be turned off, and the documented design is that a
     *     buffer survives until the student decides — a guest who later signs
     *     in and consents should still get their reports flushed.
     *   - it DOES include `revoked`, which isGuestMode() misses. A revocation
     *     record written by ConsentManager also sets dataCollection:false, so
     *     that is defence in depth rather than a reachable gap today — but a
     *     record that flips only the flag must not read as "still undecided".
     *
     * An absent or unreadable record is NOT a decline: with no decision yet
     * the buffer must survive so a later consent can flush it, which is the
     * behaviour documented and deliberately kept.
     */
    function hasDeclinedDataCollection() {
        try {
            const stored = localStorage.getItem('marsvet_research_consent');
            if (!stored) return false;
            const c = JSON.parse(stored);
            return c.declined === true || c.revoked === true || c.dataCollection === false;
        } catch (_) {
            return false;
        }
    }

    /** Drop every buffered report. Device-local; nothing is transmitted. */
    function dropBufferedReports() {
        try { localStorage.removeItem(QUEUE_KEY); } catch (_) {}
    }

    function hasConsented() {
        try {
            const stored = localStorage.getItem('marsvet_research_consent');
            if (!stored) return false;
            const c = JSON.parse(stored);
            // `declined` / `revoked` are checked explicitly to match
            // ar-hotspots.js isGuestIdentity(). A revocation record written by
            // ConsentManager already sets dataCollection:false, so the check is
            // defence in depth rather than a currently-reachable gap — but a
            // record that flips only the flag must not read as consent.
            return c.dataCollection === true && !c.declined && !c.revoked;
        } catch (_) {
            return false;
        }
    }

    function getSessionId() {
        try {
            // The live analytics module holds the real session id in memory
            // (window.LA.sessionId); nothing writes the 'la-session-id'
            // storage keys, so reading only them would leave every crash report
            // with sessionId: null, unable to be joined to a session.
            // The storage reads stay as a fallback for pages where LA has
            // not booted (or was torn down) but a prior page stored one.
            if (window.LA && window.LA.sessionId) return window.LA.sessionId;
            return sessionStorage.getItem('la-session-id') ||
                   localStorage.getItem('la-session-id') || null;
        } catch (_) {
            return null;
        }
    }

    // The teacher whose class session this device joined (the link
    // js/session-join.js keeps, which firebase-service.js stamps on sessions
    // and events). firestore.rules let that teacher read the report, for the
    // attention rail's browser-permission card; with no link, only the admin.
    function getTeacherUid() {
        try {
            const link = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
            const uid = link && link.teacherUid;
            return (typeof uid === 'string' && uid.length > 0 && uid.length <= 128 &&
                uid !== 'unknown' && uid !== 'teacher') ? uid : null;
        } catch (_) {
            return null;
        }
    }

    // The page without its query string and fragment: scene-viewer.html
    // carries the student's role and study arm in its query (app.js), and a
    // fragment can hold anything.
    function pageAddress() {
        try {
            return String(location.href || '').split(/[?#]/)[0];
        } catch (_) {
            return '';
        }
    }

    // The build that scripts/bump-version.mjs stamps on the page.
    function getAppVersion() {
        try {
            return document.querySelector('meta[name="marsvet-build"]').content || 'unknown';
        } catch (_) {
            return 'unknown';
        }
    }

    function truncate(str, max) {
        if (!str) return '';
        const s = String(str);
        return s.length > max ? s.slice(0, max) + '…[truncated]' : s;
    }

    function buildPayload(errorType, message, stack) {
        const payload = {
            errorType: errorType,
            message: truncate(message, 1500),
            stack: truncate(stack, 4000),
            url: truncate(pageAddress(), 500),
            userAgent: truncate(navigator.userAgent, 400),
            timestamp: new Date().toISOString(),
            sessionId: getSessionId(),
            teacherUid: getTeacherUid(),
            language: document.documentElement.lang || 'en',
            appVersion: getAppVersion()
        };
        // Drop any fields that exceed the rule allowlist or are null
        Object.keys(payload).forEach(k => {
            if (payload[k] === null || payload[k] === undefined) delete payload[k];
        });
        // Final size guard
        if (JSON.stringify(payload).length > PAYLOAD_MAX) {
            payload.stack = truncate(payload.stack, 1000);
        }
        return payload;
    }

    function bufferOffline(payload) {
        try {
            // Nothing may be buffered for a student who has declined. send()
            // already gates on isGuestMode(), so the path is not reachable today —
            // but the guard belongs where the write happens, not only at the
            // one caller that currently exists.
            if (hasDeclinedDataCollection()) { dropBufferedReports(); return; }
            const queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
            queue.push(payload);
            // Keep newest QUEUE_MAX entries
            const trimmed = queue.slice(-QUEUE_MAX);
            localStorage.setItem(QUEUE_KEY, JSON.stringify(trimmed));
        } catch (_) {
            // localStorage may be full or disabled; give up silently
        }
    }

    // One flush at a time. See the guard inside flushOfflineQueue.
    let flushInFlight = false;

    function flushOfflineQueue() {
        // The flush is armed unconditionally (an `online` listener and a
        // 4s timer in install()), so without the checks below every payload
        // buffered BEFORE the consent screen uploaded itself a few seconds
        // after load — whatever the student went on to choose, including
        // declining. send() has always gated correctly; the flush path did
        // not, and it is the one that runs on its own.
        //
        // The buffer is deliberately left in place rather than dropped WHILE
        // THE STUDENT IS UNDECIDED: `hasConsented()` is false but they may
        // still consent, and the documented design is that those errors flush
        // once they do.
        //
        // A DECLINE is not undecided. The consent gate
        // stopped the buffered payloads uploading; it left them sitting in the
        // student's localStorage for ever, and a learner who said no should
        // not still have crash reports about their session on the device.
        //
        // Cleared HERE, at the chokepoint the flush already runs through,
        // rather than from the consent screen's decline handler. The flush is
        // armed unconditionally (an `online` listener and a 4s timer in
        // install()), so the clearing runs within seconds of the next load —
        // and it also cleans up every student who declined BEFORE the change
        // shipped, which a decline-time hook could never do.
        if (hasDeclinedDataCollection()) { dropBufferedReports(); return; }
        if (isGuestMode()) return;
        // Do Not Track. A crash report is passive telemetry about a
        // person's session, which is exactly what the signal asks us not to
        // collect. The buffer is LEFT in place rather than dropped: DNT can be
        // turned off again, and discarding a student's buffered reports is a
        // decision the signal did not ask for.
        if (window.MARSVET_doNotTrack && window.MARSVET_doNotTrack()) return;
        if (!hasConsented()) return;
        if (!window.firebase || !firebase.apps || !firebase.apps.length) return;
        // firestore.rules take a report only from a signed-in page (an
        // anonymous user will do). Until there is one the buffer waits, and
        // the sign-in itself triggers the flush (watchAuth).
        watchAuth();
        if (!hasUser()) return;
        let queue;
        try {
            queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
        } catch (_) { return; }
        if (!queue.length) return;

        // The duplicate half: nothing stopped two flushes overlapping. The
        // `online` listener and the 4s timer in install() can both fire, and
        // `online` fires again on every reconnect of a flaky classroom
        // network. Two concurrent flushes read the SAME queue and each upload
        // every payload in it, filing duplicate client_errors docs.
        if (flushInFlight) return;
        flushInFlight = true;

        let db;
        try {
            db = firebase.firestore();
        } catch (_) {
            flushInFlight = false;   // never leave the flush permanently wedged
            return;
        }

        const sent = [];
        let uploads;
        try {
            uploads = Promise.all(queue.map(payload =>
                db.collection('client_errors').add(payload)
                    .then(() => { sent.push(payload); })
                    .catch(() => { /* stays queued: it is simply not removed below */ })
            ));
        } catch (_) {
            // A SYNCHRONOUS throw from add() (a malformed payload, a broken
            // SDK handle) would otherwise escape with flushInFlight still
            // true, disabling error reporting for the rest of the session —
            // a worse outcome than the race the guard exists to prevent.
            flushInFlight = false;
            return;
        }

        uploads.then(() => {
            // The drop half: writing `remaining` straight over the key,
            //
            //     localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
            //
            // would lose errors, because `queue` was read BEFORE the uploads and
            // any error buffered while they were in flight (precisely when
            // errors are most likely, since the app is mid-failure) would be
            // overwritten. The window is a full network round-trip per payload.
            //
            // Re-read and remove only what was actually sent, so a concurrent
            // bufferOffline() survives. One removal per sent payload rather
            // than a filter: two byte-identical errors in the same millisecond
            // are two real reports, and a filter would drop both when only one
            // was uploaded.
            try {
                let current;
                try {
                    current = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
                } catch (_) { current = []; }
                if (!Array.isArray(current)) current = [];

                sent.forEach(function (payload) {
                    const needle = JSON.stringify(payload);
                    const i = current.findIndex(function (e) {
                        return JSON.stringify(e) === needle;
                    });
                    if (i !== -1) current.splice(i, 1);
                });

                localStorage.setItem(QUEUE_KEY, JSON.stringify(current.slice(-QUEUE_MAX)));
            } catch (_) { /* ignore */ }
            flushInFlight = false;
        });
    }

    function send(payload) {
        // Respect explicit guest mode opt-out. Errors before consent screen
        // are buffered locally and only flushed once the user consents.
        if (isGuestMode()) return;
        // Same reasoning as the flush path above.
        if (window.MARSVET_doNotTrack && window.MARSVET_doNotTrack()) return;

        if (!window.firebase || !firebase.apps || !firebase.apps.length) {
            bufferOffline(payload);
            return;
        }
        if (!hasConsented()) {
            bufferOffline(payload);
            return;
        }
        watchAuth();
        if (!hasUser()) {
            bufferOffline(payload);
            return;
        }
        try {
            firebase.firestore().collection('client_errors').add(payload)
                .catch(() => bufferOffline(payload));
        } catch (_) {
            bufferOffline(payload);
        }
    }

    function reportError(errorType, message, stack) {
        if (reportedThisSession >= SESSION_CAP) return;
        reportedThisSession++;
        send(buildPayload(errorType, message, stack));
    }

    // A Content-Security-Policy violation, already reduced by js/csp-report.js
    // to the directive, the blocked origin and the source file and line. It
    // needs neither the session id nor the teacher's, so it carries neither:
    // the report is the admin's alone (firestore.rules let a teacher read
    // only a report that names them).
    function reportCspViolation(message, stack) {
        if (reportedThisSession >= SESSION_CAP) return;
        reportedThisSession++;
        const payload = buildPayload('csp-violation', message, stack);
        delete payload.sessionId;
        delete payload.teacherUid;
        send(payload);
    }

    // Is a user signed in on this page? A page without the auth SDK has no
    // way to be, so its reports wait for the next page that does.
    function hasUser() {
        try {
            return !!(firebase.auth && firebase.auth().currentUser);
        } catch (_) {
            return false;
        }
    }

    // Flush once the page's sign-in lands (it restores asynchronously, so a
    // report from the first seconds of a page load would otherwise wait for
    // the next 'online' event or the next page).
    let authWatched = false;
    function watchAuth() {
        if (authWatched) return;
        try {
            if (!window.firebase || !firebase.apps || !firebase.apps.length || !firebase.auth) return;
            firebase.auth().onAuthStateChanged(function (user) {
                if (user) flushOfflineQueue();
            });
            authWatched = true;
        } catch (_) { /* try again on the next flush */ }
    }

    function install() {
        if (installed) return;
        installed = true;

        window.addEventListener('error', function (event) {
            const err = event.error;
            const message = (err && err.message) || event.message || 'unknown error';
            const stack = err && err.stack ? err.stack : `${event.filename}:${event.lineno}:${event.colno}`;
            reportError('window.error', message, stack);
        });

        window.addEventListener('unhandledrejection', function (event) {
            const reason = event.reason;
            const message = (reason && reason.message) || String(reason || 'unhandled rejection');
            const stack = reason && reason.stack ? reason.stack : '';
            reportError('unhandledrejection', message, stack);
        });

        // Try flushing any buffered errors when we come online or after a delay
        // (give Firebase init time on first paint).
        window.addEventListener('online', flushOfflineQueue);
        setTimeout(flushOfflineQueue, 4000);
    }

    // Public surface for explicit reporting from app code.
    window.MarsvetErrorReporting = {
        reportError: function (message, stack) {
            reportError('manual', message, stack || '');
        },
        reportCsp: function (message, stack) {
            reportCspViolation(message, stack || '');
        },
        flush: flushOfflineQueue
    };

    install();
})();
