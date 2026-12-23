/**
 * AR-surface session guard.
 *
 * Opening the AR view is a FULL NAVIGATION: scene-viewer.html loads neither
 * app.js nor session-timer.js/session-lock.js, so the moment a student
 * entered the AR scene every session control died with the page they left.
 * The window could expire — or the teacher could press Lock / End — while
 * the student kept tapping hotspots, logging findings and submitting
 * decision votes, all recorded as in-session research data; only returning
 * to index.html ever surfaced the lock. Reopening scene-viewer.html from
 * history after an ejection worked too, because its boot checked nothing.
 *
 * ar-session-guard.js is the AR page's own miniature of index.html's gates:
 *
 *  1. CLOCK — on boot and every 5s, read the same persisted windows
 *     index.html's return path reads (marsvet-live-cache.endMs for a live
 *     session, marsvet-local-session-window for the per-device window,
 *     marsvet-live-session-ended for a lesson the teacher finished, which
 *     leaves no clock behind at all). When one says the lesson is over:
 *     a non-dismissable full-screen
 *     "Session Complete" overlay (scene-viewer.html does not load app-styles.css,
 *     so the styles ride along) and window.MARSVET_SESSION_OVER = true —
 *     which decision-system's _canSubmit and la-module's logEvent consult,
 *     so post-deadline actions neither submit nor pollute the research data.
 *     Where the app has not closed the lesson yet, as when its time runs out
 *     on the page, the page then goes back to index.html by itself, which
 *     hands in the report left unsent.
 *
 *  2. TEACHER LOCK/END — when the device holds a class-session linkage
 *     (marsvet-active-class-session) and Firebase is configured, follow the
 *     classSessions doc; on state 'locked'/'ended' WHILE the run is still
 *     on its clock, location.replace('index.html') so app.js lands the
 *     student in the standard waiting-room lockout. The clock bound is
 *     essential: revision mode deliberately keeps the linkage pointing at
 *     the previous lesson's permanently-'ended' doc, and an unconditional
 *     redirect would bounce legitimate revision students in a loop.
 *
 *  3. THE LESSON'S SCENARIO — during a live lesson the class works on the
 *     lesson's scenario (LESSON-SCENARIO-ONLY). The picker closes other
 *     weeks, but an AR page opened from an older link (a tab kept from last
 *     week, history, a bookmark) never passes the picker: its votes,
 *     suggestions, official answers and events were filed under the other
 *     week's scenario with the running lesson's classSessionId. When the
 *     lesson's clock is running and the class link names another scenario
 *     than the page's, the page closes for work before anything starts
 *     (window.MARSVET_NOT_THIS_LESSON, which la-module's startSession
 *     honours, and MARSVET_SESSION_OVER) and sends the student back to the
 *     app. The live classSessions doc answers the same question when it
 *     arrives. Outside a lesson (practice, guest, demo, revision) there is
 *     no running clock, so nothing changes there.
 *
 *  4. THE STUDENT'S ROLE — the page shows the role it opened with (the
 *     stored role, else the address's). One student with the app in two
 *     tabs could take another role in the second tab while the first sat in
 *     the AR view: the first kept the old role's private clue and answered
 *     the team's decision as that role (Codex QA on cbcdaba). The guard
 *     follows the weekly claim record the app names (marsvet-role-claim) and,
 *     when the record holds the student in another role or gives the page's
 *     role to a teammate, closes the page for work (window.MARSVET_ROLE_MOVED,
 *     MARSVET_SESSION_OVER) and sends the student back to the app. A record
 *     without the student's claim changes nothing.
 *
 * Best-effort by design: no Firebase, no linkage, storage/listener errors
 * all fail OPEN, matching the page's other guards. Solo/guest/sandbox
 * students have neither window nor linkage and are never touched.
 */
(function () {
    'use strict';

    var POLL_MS = 5000;
    var overlayShown = false;
    var pollId = null;
    var unsub = null;

    function lang() {
        try {
            var l = localStorage.getItem('marsvet_language');
            if (l === 'el' || l === 'en') return l;
        } catch (e) { /* default */ }
        return 'en';
    }

    var STRINGS = {
        en: {
            title: 'Session Complete',
            body: 'Your session time is up. Thank you for your work — your submitted answers are saved.',
            back: 'Return to the app'
        },
        el: {
            title: 'Η συνεδρία ολοκληρώθηκε',
            body: 'Ο χρόνος του μαθήματος τελείωσε. Ευχαριστούμε για τη δουλειά σου — οι απαντήσεις που έστειλες έχουν αποθηκευτεί.',
            back: 'Επιστροφή στην εφαρμογή'
        }
    };

    // A teacher's pause (app.js _isPausedLock, recorded on the marker): the
    // class goes on after Unlock.
    var PAUSED = {
        en: {
            title: 'Class paused',
            body: 'Your teacher has paused the class. Go back to the app and wait there: the class goes on when your teacher unlocks it.',
            back: 'Return to the app'
        },
        el: {
            title: 'Το μάθημα σταμάτησε προσωρινά',
            body: 'Ο/Η εκπαιδευτικός σου σταμάτησε προσωρινά το μάθημα. Γύρνα στην εφαρμογή και περίμενε εκεί: το μάθημα συνεχίζει όταν ο/η εκπαιδευτικός σου το ξεκλειδώσει.',
            back: 'Επιστροφή στην εφαρμογή'
        }
    };

    var NOT_THIS_LESSON = {
        en: {
            title: 'Your class is in another scenario',
            body: 'Your class is working on another scenario in the lesson now. Go back to the app to join your team there.',
            back: 'Return to the app'
        },
        el: {
            title: 'Η τάξη σου είναι σε άλλο σενάριο',
            body: 'Η τάξη σου δουλεύει τώρα σε άλλο σενάριο στο μάθημα. Γύρνα στην εφαρμογή για να συνεχίσεις με την ομάδα σου εκεί.',
            back: 'Επιστροφή στην εφαρμογή'
        }
    };

    // ── the persisted windows (same keys index.html's gates read) ──

    function liveWindowSpent() {
        try {
            var c = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            if (!c || typeof c.endMs !== 'number' || c.endMs <= 0) return false;
            return Date.now() >= c.endMs;
        } catch (e) { return false; }
    }

    // The teacher's Lock/End, as recorded by index.html. Neither window above
    // can see it: app.js deletes marsvet-live-cache when it locks out, and a
    // shared clock is never mirrored to marsvet-local-session-window — so
    // after the lock the AR page's clock check went quiet and reopening
    // scene-viewer.html from history was, once again, a scene with no guard
    // on it. Age-bounded by app.js's own MV_LIVE_ENDED_MAX_AGE_MS, and app.js
    // retires the key on entry to revision mode, so the failure the guard
    // caused before — locking the AR page for the whole revision phase
    // — cannot come back through it.
    var LIVE_ENDED_MAX_AGE_MS = 6 * 60 * 60 * 1000;

    function liveSessionEnded() {
        try {
            var m = JSON.parse(localStorage.getItem('marsvet-live-session-ended') || 'null');
            var at = m && Number(m.endedAt);
            if (!isFinite(at) || at <= 0) return false;
            if (liveClockStillRunning()) return false;   // a new lesson outranks it
            return (Date.now() - at) < LIVE_ENDED_MAX_AGE_MS;
        } catch (e) { return false; }
    }

    // Was the lock a teacher's pause? Read off the same marker.
    function liveSessionPaused() {
        try {
            var m = JSON.parse(localStorage.getItem('marsvet-live-session-ended') || 'null');
            return !!(m && m.midLesson === true);
        } catch (e) { return false; }
    }

    function localWindowSpent() {
        try {
            var w = JSON.parse(localStorage.getItem('marsvet-local-session-window') || 'null');
            if (!w) return false;
            var start = Number(w.startTime);
            var dur = Number(w.durationMs);
            if (!isFinite(start) || !isFinite(dur) || start <= 0 || dur <= 0) return false;
            return Date.now() >= (start + dur);
        } catch (e) { return false; }
    }

    function liveClockStillRunning() {
        try {
            var c = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            return !!c && typeof c.endMs === 'number' && c.endMs > Date.now();
        } catch (e) { return false; }
    }

    // ── the lesson's scenario ──

    // The scenario the page shows; the same default the controller takes.
    function pageScenarioId() {
        try {
            return new URLSearchParams(window.location.search).get('scenario') || 'hvac-refrigeration-01';
        } catch (e) { return null; }
    }

    // The running lesson's scenario, from the class link the admission wrote
    // next to the live cache; null outside a lesson, or when the two name
    // different sessions (then nothing here can tell which is current).
    function lessonScenarioId() {
        try {
            if (!liveClockStillRunning()) return null;
            var link = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
            if (!link || !link.scenarioId) return null;
            var c = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            if (c && c.sessionId && link.sessionId && c.sessionId !== link.sessionId) return null;
            return link.scenarioId;
        } catch (e) { return null; }
    }

    function notThisLesson(lessonId) {
        var page = pageScenarioId();
        return !!lessonId && !!page && page !== lessonId;
    }

    function closeForAnotherLesson() {
        window.MARSVET_NOT_THIS_LESSON = true;
        showOverlay(NOT_THIS_LESSON);
    }

    // ── the student's role ──

    var ROLE_MOVED = {
        en: {
            title: 'Your role changed',
            body: 'Your role changed in another window or on another device, so the AR view closed here. Go back to the app to carry on as the role you hold now.',
            back: 'Return to the app'
        },
        el: {
            title: 'Ο ρόλος σου άλλαξε',
            body: 'Ο ρόλος σου άλλαξε σε άλλο παράθυρο ή σε άλλη συσκευή, γι\' αυτό η προβολή AR έκλεισε εδώ. Γύρνα στην εφαρμογή για να συνεχίσεις με τον ρόλο που έχεις τώρα.',
            back: 'Επιστροφή στην εφαρμογή'
        },
        // The page held another role's private clue: nothing of it shows
        // through.
        opaque: true
    };

    // The role the page shows, as the controller reads it: the stored role,
    // else the address's. Read once, at load: the page keeps it.
    var PAGE_ROLE = (function () {
        try {
            var stored = (JSON.parse(localStorage.getItem('marsvet-team') || 'null') || {}).role;
            if (stored) return stored;
        } catch (e) { /* no stored role */ }
        try { return new URLSearchParams(window.location.search).get('role') || 'navigator'; } catch (e) { return null; }
    })();

    // Every id the device knows the student by: the id the app claims under,
    // and its final and provisional ids (PseudonymisedIds), so a record held
    // under the other one never reads as a teammate's.
    function myIds(id) {
        var ids = [id];
        try {
            var P = window.PseudonymisedIds;
            var prov = P && typeof P.ownProvisionalFor === 'function' ? P.ownProvisionalFor(id) : null;
            if (prov) ids.push(prov);
            var m = P && typeof P._getStoredMappings === 'function' ? P._getStoredMappings() : null;
            if (m && m.reservedStudentId && ids.indexOf(m.reservedStudentId) === -1) ids.push(m.reservedStudentId);
        } catch (e) { /* the id the app claims under */ }
        return ids;
    }

    // Does the claim record take the page's role from the student?
    function roleMovedAway(roles, me) {
        if (!PAGE_ROLE || !me || !roles) return false;
        var mine = myIds(me);
        var held = null;
        for (var r in roles) {
            if (Object.prototype.hasOwnProperty.call(roles, r) && mine.indexOf(roles[r]) !== -1) held = r;
        }
        if (held && held !== PAGE_ROLE) return true;
        return !!roles[PAGE_ROLE] && mine.indexOf(roles[PAGE_ROLE]) === -1;
    }

    var roleUnsub = null;

    function closeForMovedRole() {
        window.MARSVET_ROLE_MOVED = true;
        try {
            if (window.MARSVET_RecorderSeat && typeof window.MARSVET_RecorderSeat.leave === 'function') {
                window.MARSVET_RecorderSeat.leave();
            }
        } catch (e) { /* no seat to leave */ }
        if (typeof roleUnsub === 'function') { try { roleUnsub(); } catch (e) {} roleUnsub = null; }
        showOverlay(ROLE_MOVED);
    }

    // The decision page calls it when its own write finds the role moved.
    window.MARSVET_closeForMovedRole = closeForMovedRole;

    function armRoleWatch() {
        // A class lesson only, as the lesson's-scenario check: the demo, practice
        // and revision open any role from the address and have no lesson clock.
        if (!liveClockStillRunning()) return;
        try { if (sessionStorage.getItem('marsvet-demo-mode') === '1') return; } catch (e) { /* no session storage */ }
        var claim = null;
        try { claim = JSON.parse(localStorage.getItem('marsvet-role-claim') || 'null'); } catch (e) { claim = null; }
        if (!claim || !claim.docId || !claim.studentId) return;
        if (typeof firebase === 'undefined' || !window.IS_FIREBASE_CONFIGURED) return;
        try {
            var fb = window.MV.fb.ensure({ appCheck: true, onMissingConfig: 'throw' });
            fb.auth.onAuthStateChanged(function (user) {
                if (!user || roleUnsub || overlayShown) return;
                var tries = 0;
                // After FirebaseService's own start, as the session watch
                // above waits for it (enablePersistence goes first).
                (function attachWhenReady() {
                    if (roleUnsub || overlayShown) return;
                    var fs = window.FirebaseService;
                    if ((!fs || !fs.isInitialized) && tries++ < 100) {
                        setTimeout(attachWhenReady, 100);
                        return;
                    }
                    try {
                        roleUnsub = firebase.firestore().collection('roleRotationHistory').doc(claim.docId)
                            .onSnapshot(function (snap) {
                                var data = (snap && snap.exists && snap.data()) || {};
                                if (roleMovedAway(data.roles || {}, claim.studentId)) closeForMovedRole();
                            }, function () { /* listener error — fail open */ });
                    } catch (e) { /* fail open */ }
                })();
            });
        } catch (e) { /* fail open */ }
    }

    // ── the lock ──

    function showOverlay(strings) {
        if (overlayShown) return;
        overlayShown = true;
        window.MARSVET_SESSION_OVER = true;
        if (pollId) { clearInterval(pollId); pollId = null; }
        if (typeof unsub === 'function') { try { unsub(); } catch (e) {} unsub = null; }
        if (typeof roleUnsub === 'function') { try { roleUnsub(); } catch (e) {} roleUnsub = null; }

        var t = (strings || STRINGS)[lang()];
        var overlay = document.createElement('div');
        overlay.id = 'ar-session-over-overlay';
        overlay.setAttribute('role', 'alertdialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', t.title);
        overlay.style.cssText =
            'position: fixed; inset: 0; z-index: 10005; display: flex;' +
            'align-items: center; justify-content: center; padding: 24px;' +
            'background: ' + ((strings && strings.opaque) ? '#0D141C' : 'rgba(13, 20, 28, 0.94)') + '; text-align: center;';
        var card = document.createElement('div');
        card.style.cssText =
            'max-width: 420px; background: #FFFFFF; border-radius: 16px;' +
            'padding: 32px 24px; font-family: inherit; color: #121A24;';
        var h = document.createElement('h2');
        h.textContent = t.title;
        h.style.cssText = 'margin: 0 0 12px; font-size: 1.4rem;';
        var p = document.createElement('p');
        p.textContent = t.body;
        p.style.cssText = 'margin: 0 0 20px; font-size: 1rem; line-height: 1.5; color: #3E4A57;';
        var a = document.createElement('a');
        a.textContent = t.back;
        a.href = 'index.html';
        a.style.cssText =
            'display: inline-block; padding: 12px 28px; border-radius: 10px;' +
            'background: #0D5DC1; color: #FFFFFF; text-decoration: none;' +
            'font-weight: 600; font-size: 1rem;';
        card.appendChild(h); card.appendChild(p); card.appendChild(a);
        overlay.appendChild(card);
        var attach = function () { document.body.appendChild(overlay); };
        if (document.body) attach();
        else document.addEventListener('DOMContentLoaded', attach);
    }

    // When the lesson's time runs out the student goes back to the app, as at
    // the teacher's Lock and End (armSessionDocWatch): it hands in the report
    // they had written and not sent, and behind the overlay here nothing was
    // handed in. So does a page loaded again after the time. The app takes the
    // live cache away as it closes the lesson, so where a spent one is left it
    // has not, for two hours as there (app.js _lessonEndMissed). A page opened
    // later, or once the app has closed the lesson, stays on the overlay.
    function appOwesTheEnd() {
        try {
            var c = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            return liveWindowSpent() && !!c.sessionId && Date.now() - c.endMs < 2 * 60 * 60 * 1000;
        } catch (e) { return false; }
    }

    function checkClock() {
        if (liveWindowSpent() || localWindowSpent()) {
            showOverlay();
            if (appOwesTheEnd()) window.location.replace('index.html');
            return;
        }
        if (liveSessionEnded()) showOverlay(liveSessionPaused() ? PAUSED : STRINGS);
    }

    // ── the teacher's Lock / End, live ──

    function armSessionDocWatch() {
        var sessionId = null;
        try {
            var link = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
            sessionId = (link && link.sessionId) || null;
        } catch (e) { /* no linkage — nothing to watch */ }
        if (!sessionId) return;
        if (typeof firebase === 'undefined' || !window.IS_FIREBASE_CONFIGURED) return;
        try {
            var fb = window.MV.fb.ensure({ appCheck: true, onMissingConfig: 'throw' });
            // classSessions reads require auth (rules); wait for the persisted
            // session to restore rather than racing it.
            fb.auth.onAuthStateChanged(function (user) {
                if (!user || unsub || overlayShown) return;
                // Do not be the FIRST Firestore call on the AR page.
                // enablePersistence (FirebaseService init) must run before
                // any other use of the instance; when the auth listener's
                // attach won that race, persistence rejected with
                // failed-precondition and the AR page — the surface most
                // likely to be on flaky school wifi — silently lost its
                // offline cache, logged as if a second tab were open.
                // Bounded and fail-open: after ~10s we attach anyway, since
                // a missing teacher-lock follow is the worse failure.
                var tries = 0;
                (function attachWhenReady() {
                    if (unsub || overlayShown) return;
                    // An UNDEFINED service is the dangerous window, not a
                    // safe one: firebase-service.js invokes enablePersistence
                    // synchronously in its constructor and assigns the global
                    // only afterwards — so "no FirebaseService yet" means
                    // enablePersistence has not had its turn. Wait for that
                    // too; the AR page always loads the service script, and the
                    // 10s bound still guarantees the attach.
                    var fs = window.FirebaseService;
                    if ((!fs || !fs.isInitialized) && tries++ < 100) {
                        setTimeout(attachWhenReady, 100);
                        return;
                    }
                    try {
                        unsub = firebase.firestore().collection('classSessions').doc(sessionId)
                            .onSnapshot(function (snap) {
                                if (!snap || !snap.exists) return;
                                var s = snap.data() || {};
                                // The teacher's pauses this page has seen
                                // (decision-system.js, a missed pause).
                                window.MARSVET_LESSON_PAUSES = Math.max(Number(window.MARSVET_LESSON_PAUSES) || 0, Number(s.pausedCount) || 0);
                                if (s.state === 'active' && liveClockStillRunning() &&
                                    notThisLesson(s.scenarioId || null)) {
                                    closeForAnotherLesson();
                                    return;
                                }
                                if ((s.state === 'locked' || s.state === 'ended') &&
                                    liveClockStillRunning()) {
                                    // Mid-lesson Lock/End: hand the student to
                                    // index.html's standard lockout UX.
                                    window.location.replace('index.html');
                                }
                            }, function () { /* listener error — fail open */ });
                    } catch (e) { /* fail open */ }
                })();
            });
        } catch (e) { /* fail open */ }
    }

    // Before anything else on the page: la-module and the controller load
    // after the guard, so the flags are up before a session can start.
    if (notThisLesson(lessonScenarioId())) {
        closeForAnotherLesson();
        return;
    }
    checkClock();
    pollId = setInterval(checkClock, POLL_MS);
    armSessionDocWatch();
    armRoleWatch();
})();
