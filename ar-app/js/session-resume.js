/**
 * Student session resume
 * ----------------------
 * Closes the gap where student reconnect-resume wrote to localStorage
 * only: if a student reopened the browser, they did not rejoin the live
 * session automatically. Builds on `session-join.js`, which writes
 * the linkage to `localStorage marsvet-active-class-session` when a
 * student types the MARS-XXXX code on student-login.html.
 *
 * On every load of a page that includes the module:
 *   1. Read the localStorage record (if any).
 *   2. Render a top-of-page "Class: <name> · [Leave]" banner immediately,
 *      so the student sees they're connected before the network
 *      round-trip completes.
 *   3. Subscribe to the corresponding classSessions/{id} doc via
 *      onSnapshot. When the teacher locks or ends the session, the
 *      banner updates to reflect that and offer a "Continue
 *      independently" action.
 *   4. If the doc is gone or never existed, clear the localStorage
 *      record and hide the banner.
 *
 * The banner is the first thing in <body>, ~40px tall, mobile-safe. It
 * stays in the page and scrolls away with it: it stuck to the top of the
 * screen with every page sliding under it.
 * i18n strings are pulled from `LoginI18n.map` if loaded; otherwise
 * fall back to English defaults.
 */
(function () {
    'use strict';

    const STORAGE_KEY = 'marsvet-active-class-session';
    const BANNER_ID = 'session-resume-banner';
    const STYLE_ID = 'session-resume-style';

    let _unsubSnapshot = null;
    // Which session doc the banner is currently bound to, so adopt()
    // below can tell "already watching the doc" from "still on the old one".
    let _watchedSessionId = null;
    // The class's next lesson, looked for once the linked one has ended.
    let _unsubNext = null;
    let _nextIsLive = false;

    function getActive() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    }

    function clearActive() {
        localStorage.removeItem(STORAGE_KEY);
    }

    // Is a live session's shared clock still open on the device? Read from
    // the same clock-bounded cache the app's own gates trust
    // (app.js _wasClassCachedActive), so the two can't disagree about
    // whether a lesson is running.
    function liveClockOpen() {
        try {
            const c = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            return !!c && typeof c.endMs === 'number' && c.endMs > Date.now();
        } catch {
            return false;
        }
    }

    // Did this device just see its lesson end? app.js records it
    // (marsvet-live-session-ended, kept six hours, MV_LIVE_ENDED_MAX_AGE_MS)
    // when it puts up the Session Complete page, which then holds the
    // student's next step.
    function lessonJustEnded() {
        try {
            const m = JSON.parse(localStorage.getItem('marsvet-live-session-ended') || 'null');
            const at = m && Number(m.endedAt);
            return isFinite(at) && at > 0 && (Date.now() - at) < 6 * 60 * 60 * 1000;
        } catch {
            return false;
        }
    }

    // The LoginI18n lookup: MV.i18n.loginT (js/shared/mv-core.js).
    function t(key, fallback) {
        return MV.i18n.loginT(key, fallback);
    }

    function ensureStyles() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            #${BANNER_ID} {
                position: relative;
                background: #0C4759;
                color: white;
                padding: 8px 14px;
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI',
                    Roboto, sans-serif;
                font-size: 0.9rem;
                display: flex;
                align-items: center;
                gap: 10px;
                box-shadow: 0 2px 8px rgba(0,0,0,0.15);
            }
            #${BANNER_ID}.ended {
                background: #73430C;
            }
            #${BANNER_ID} .srb-icon { font-size: 1.1rem; line-height: 1; }
            #${BANNER_ID} .srb-text {
                flex: 1;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            #${BANNER_ID} .srb-class {
                font-weight: 700;
            }
            #${BANNER_ID} .srb-action {
                background: rgba(255,255,255,0.2);
                color: white;
                border: 1px solid rgba(255,255,255,0.4);
                padding: 4px 12px;
                border-radius: 6px;
                font-size: 0.85rem;
                cursor: pointer;
                white-space: nowrap;
            }
            #${BANNER_ID} .srb-action:hover {
                background: rgba(255,255,255,0.3);
            }
            @media (max-width: 480px) {
                #${BANNER_ID} { font-size: 0.82rem; }
                #${BANNER_ID} .srb-action { font-size: 0.78rem; padding: 3px 8px; }
            }
        `;
        document.head.appendChild(style);
    }

    let _shown = null;   // what the banner says, for the EN/EL toggle

    function renderBanner(state) {
        ensureStyles();
        _shown = state;
        let banner = document.getElementById(BANNER_ID);
        if (!banner) {
            banner = document.createElement('div');
            banner.id = BANNER_ID;
            banner.setAttribute('role', 'status');
            banner.setAttribute('aria-live', 'polite');
            document.body.insertBefore(banner, document.body.firstChild);
        }

        const className = state.className || state.classCode || '';
        const isActive = state.status === 'active';
        const isEnded = state.status === 'ended' || state.status === 'locked';
        // Is the lesson's clock still running? The app's cache, or the session
        // record itself (lessonClockOpen, from its own start and length). The
        // record matters after an Unlock: its snapshot reaches the banner
        // before app.js has re-written the cache, and Leave was offered in a
        // running lesson, where it hid the banner and left the student in the
        // class (Codex QA, 18 Dec 2026).
        const lessonClock = liveClockOpen() || state.lessonClockOpen === true;
        // A teacher's Lock while the clock runs is a pause (app.js
        // _isPausedLock): the class goes on after Unlock, so the banner says
        // so and offers nothing to leave by.
        const isPaused = state.status === 'locked' && lessonClock;

        banner.classList.toggle('ended', isEnded);

        const labelKey = isActive ? 'sessionResumeActive' : (isPaused ? 'sessionResumePaused' : 'sessionResumeEnded');
        const labelFallback = isActive
            ? 'In class:'
            : (isPaused ? 'Your teacher has paused the class.' : 'Your class session has ended.');
        const actionKey = isActive ? 'sessionResumeLeave' : 'sessionResumeContinue';
        const actionFallback = isActive ? 'Leave' : 'Continue independently';

        // "Leave" cannot hold while the class is LIVE on the device: the
        // admission path (app.js → SessionJoin.linkFromLiveSession) rewrites
        // the linkage record on every session snapshot, because research
        // attribution reads it at write time — so the cleared record comes
        // straight back. Withhold the button rather than offer a leave that
        // un-does itself; it returns once the session's clock has run out.
        // The ended state's "Continue independently" is unaffected.
        // Nor right after an end: the Session Complete page is the student's
        // screen then, with its own next step (wait for the teacher, see the
        // work), and the banner's button sat above it out of reach, clearing
        // only the class link (Codex QA, 18 Dec 2026). Later it is offered
        // as before.
        // The device's marker, or the session record's own end time (End's
        // endTime, the deadline lock's lockedAt): the banner's snapshot can
        // arrive before app.js writes the marker, and it was drawn with the
        // button then and kept it (Codex QA on ff6500c, after Lock, Unlock
        // and End, on both devices that had opened AR).
        const withholdAction = (isActive && lessonClock) || isPaused ||
            (isEnded && (lessonJustEnded() || state.endedRecently === true));
        banner.innerHTML = `
            <span class="srb-icon" aria-hidden="true">${isActive ? '●' : '■'}</span>
            <span class="srb-text">
                ${escapeHtml(t(labelKey, labelFallback))}
                <span class="srb-class">${escapeHtml(className)}</span>
            </span>
            ${withholdAction ? '' : `<button type="button" class="srb-action" data-srb-action>
                ${escapeHtml(t(actionKey, actionFallback))}
            </button>`}
        `;
        const actionBtn = banner.querySelector('[data-srb-action]');
        if (actionBtn) actionBtn.onclick = handleAction;
    }

    function hideBanner() {
        _shown = null;
        const el = document.getElementById(BANNER_ID);
        if (el) el.remove();
    }

    // MV.html.escape with null written as "null", as this copy always has.
    function escapeHtml(s) {
        return MV.html.escape(s, { nullText: true });
    }

    // From the second week on a phone comes to the lesson with last week's
    // link, and the Role screen said "Your class session has ended." over a
    // lesson that was running, until Start admitted the student and re-pointed
    // the link. An ended lesson's banner goes once the same teacher's class
    // has a new one on its clock; adoptSession puts up the new lesson's.
    function watchForNext(db, data) {
        // The class of today's team: a new term may have put the student in another.
        let classId = data.classId;
        try { classId = JSON.parse(localStorage.getItem('marsvet-team')).classId || classId; } catch { /* no team yet */ }
        if (_unsubNext || !classId || !data.teacherId) return;
        try {
            _unsubNext = db.collection('classSessions').where('classId', '==', classId)
                .where('teacherId', '==', data.teacherId).where('state', '==', 'active')
                .onSnapshot((snap) => {
                    snap.forEach((d) => {
                        const s = d.data() || {};
                        if (Number(s.liveStartTimeMs) + Number(s.durationMs) > Date.now()) _nextIsLive = true;
                    });
                    if (_nextIsLive) hideBanner();
                }, (err) => { console.warn('[SessionResume] next lesson:', err); });
        } catch (err) { console.warn('[SessionResume] next lesson:', err); }
    }

    function stopLookingForNext() {
        if (typeof _unsubNext === 'function') { try { _unsubNext(); } catch { /* ignore */ } }
        _unsubNext = null;
        _nextIsLive = false;
    }

    function handleAction() {
        clearActive();
        stopLookingForNext();
        if (typeof _unsubSnapshot === 'function') {
            try { _unsubSnapshot(); } catch { /* ignore */ }
            _unsubSnapshot = null;
        }
        // Release the watched ID too, or the banner never comes back.
        //
        // adoptSession() below early-returns when the incoming session id
        // equals _watchedSessionId. Leaving it set here meant: teacher locks
        // the class, the student taps "Continue independently" (which is what
        // that button is for), the teacher then presses Unlock — app.js
        // re-admits them and calls adoptSession with the SAME id, which
        // returns immediately. The student spends the rest of the lesson in a
        // live class with no sign of it.
        //
        // Reproduced against the emulator, driving the module's own button and
        // its own export: banner up, action taken, same-id re-admission —
        // banner absent. (And absent only WITH Firestore live: without it
        // watchSession bails before setting the id, so a probe that skips the
        // emulator cannot see the bug at all.)
        //
        // The mirror of the case where the banner announces the class
        // has ended above a running clock; here it announces nothing.
        _watchedSessionId = null;
        hideBanner();
    }

    function watchSession(state) {
        if (!window.firebase || !window.firebase.firestore) return;
        try {
            const db = window.firebase.firestore();
            const ref = db.collection('classSessions').doc(state.sessionId);
            // Claimed only once the subscription that justifies it
            // exists. Set before onSnapshot, a throw below would leave the id
            // recorded with no listener behind it, and adoptSession's
            // early-return would then refuse to retry that session forever.
            _unsubSnapshot = ref.onSnapshot((doc) => {
                if (!doc.exists) {
                    // Session was deleted entirely. Clear and hide.
                    clearActive();
                    hideBanner();
                    return;
                }
                const data = doc.data() || {};
                const status = (data.state || 'active').toLowerCase();
                const ends = Number(data.liveStartTimeMs) + Number(data.durationMs);
                const endedAt = Date.parse(data.endTime || data.lockedAt || '');
                const open = isFinite(ends) && ends > Date.now();
                if (status === 'ended' || (status === 'locked' && !open)) watchForNext(db, data);
                else stopLookingForNext();      // an Unlock: the linked lesson itself runs again
                if (_nextIsLive) return;
                renderBanner({
                    ...state,
                    className: data.className || state.className,
                    status: status === 'active' ? 'active' : status,
                    lessonClockOpen: open,
                    endedRecently: isFinite(endedAt) && (Date.now() - endedAt) < 6 * 60 * 60 * 1000,
                });
            }, (err) => {
                console.warn('[SessionResume] snapshot error:', err);
            });
            _watchedSessionId = state.sessionId;
        } catch (err) {
            console.warn('[SessionResume] failed to attach snapshot:', err);
            _watchedSessionId = null;
            _unsubSnapshot = null;
        }
    }

    function init() {
        const state = getActive();
        if (!state || !state.sessionId) return;

        // Render immediately with what we have so the banner appears
        // before the Firestore round-trip completes.
        renderBanner({ ...state, status: 'active' });

        // Watch for live updates (lock / end / className edit).
        watchSession(state);
    }

    /**
     * Re-point the banner at the session the student was just admitted
     * to. The same gap session-lock.js adoptSession() closes, for the same
     * reason: init() reads the linkage record ONCE at DOMContentLoaded, and
     * for a fresh lesson that record still names the PREVIOUS session — the
     * doc the hub left 'locked' or 'ended' forever. Left alone, the banner
     * spent the entire live lesson announcing that the class session had
     * ended, sitting above a running clock.
     *
     * app.js's admission path calls adoptSession straight after
     * SessionJoin.linkFromLiveSession rewrites the record. Idempotent: a
     * second call for the same id does nothing.
     */
    function adoptSession() {
        const next = getActive();
        if (!next || !next.sessionId || next.sessionId === _watchedSessionId) return;
        if (typeof _unsubSnapshot === 'function') {
            try { _unsubSnapshot(); } catch (e) { /* ignore */ }
            _unsubSnapshot = null;
        }
        _watchedSessionId = null;
        stopLookingForNext();
        renderBanner({ ...next, status: 'active' });
        watchSession(next);
    }

    document.addEventListener('marsvet-language-changed', () => { if (_shown) renderBanner(_shown); });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.SessionResume = { getActive, clearActive, adoptSession };
})();
