/**
 * MARS-VET Session Timer Module
 *
 * The header and the student-facing copy below it derive their numbers
 * from `config` and do not restate them: a restated number can drift, and a
 * student told the session was 40 minutes who watches the clock pass 40 has
 * no idea whether the app is broken or they are.
 *
 * Manages the session countdown. Durations come from `config` below:
 * - warningAt   — the 5-minute warning
 * - criticalAt  — the 1-minute warning
 * - autoSubmitAt — auto-submit and lock
 *
 * A live session overrides totalDuration with the teacher's chosen length
 * (startShared), so any number written here would be wrong for those anyway.
 *
 * Session Structure (2 stations × 20 min each = 40 min total):
 * Per station:
 *   - Phase 1: Individual Discovery = 4 min
 *   - Phase 2: Collaborative Sharing = 11 min
 *   - Phase 3: Integrated Output = 5 min
 */

const SessionTimer = {
    // Configuration
    config: {
        totalDuration: 45 * 60 * 1000,      // 45 minutes in ms (the session default)
        warningAt: 40 * 60 * 1000,          // 5 min warning at 40 min
        criticalAt: 44 * 60 * 1000,         // 1 min warning at 44 min
        autoSubmitAt: 45 * 60 * 1000,       // Auto-submit at 45 min
        // Station timing constants
        stationsPerSession: 2,
        stationDuration: 20 * 60 * 1000,    // 20 minutes per station (1200 seconds)
        phaseDurations: {
            discovery: 4 * 60 * 1000,       // 4 minutes (240 seconds)
            sharing: 11 * 60 * 1000,        // 11 minutes (660 seconds)
            output: 5 * 60 * 1000           // 5 minutes (300 seconds)
        }
    },

    // State
    startTime: null,
    intervalId: null,
    isRunning: false,
    shared: false,          // true when driven by a teacher-synchronised session clock
    // Correction applied to the device's clock when it plainly
    // disagrees with the teacher's Go-Live instant. 0 on every healthy device
    // and on every local (non-shared) timer. See startShared.
    clockSkewMs: 0,
    warnings: {
        fiveMinuteShown: false,
        oneMinuteShown: false,
        expiredShown: false
    },

    // UI element reference
    timerElement: null,

    /**
     * Initialize the timer (doesn't start it yet)
     */
    init() {
        this.createTimerUI();
        this.loadSavedState();

        // Listen for visibility changes to keep timer accurate
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && this.isRunning) {
                this.updateDisplay();
            }
        });

    },

    /**
     * Create the timer UI element
     */
    createTimerUI() {
        // Check if already exists
        if (document.getElementById('session-timer-container')) {
            this.timerElement = document.getElementById('session-timer-container');
            return;
        }

        // Neutral placeholder — a restated number here drifted from the
        // configured duration ('40:00' flashing at the start of a 45-minute
        // session); start()/startShared tick immediately, replacing it on
        // the first paint.
        // "Lesson": the clock says what it counts down. On the writing screen
        // it stood unlabelled beside the report's own countdown, two clocks
        // with nothing to tell them apart. The label follows the language switch (data-i18n).
        const label = (window.i18nT ? window.i18nT('sessionTimer.label', 'Lesson') : 'Lesson');
        const timerHTML = `
            <div id="session-timer-container" class="session-timer-container" style="display: none;">
                <span class="session-timer-icon">⏱️</span>
                <span class="session-timer-label" data-i18n="sessionTimer.label">${label}</span>
                <span id="session-timer-display" class="session-timer-display">--:--</span>
            </div>
        `;

        document.body.insertAdjacentHTML('afterbegin', timerHTML);
        this.timerElement = document.getElementById('session-timer-container');
    },

    /**
     * Start the session timer
     */
    start() {
        if (this.isRunning) {
            return;
        }

        this.startTime = Date.now();
        // A local timer is anchored to the device's own clock, so there
        // is nothing to correct. Cleared explicitly because a shared session
        // may have set it earlier in the same page life.
        this.clockSkewMs = 0;
        // …and the same shared session may have changed totalDuration, so the
        // deadlines must be re-derived here too.
        this._deriveDeadlines();
        this.isRunning = true;
        this.warnings = {
            fiveMinuteShown: false,
            oneMinuteShown: false,
            expiredShown: false
        };

        // Save state to localStorage
        this.saveState();

        // Show timer UI
        if (this.timerElement) {
            this.timerElement.style.display = 'flex';
        }

        // Start the interval — and paint NOW (mirrors startShared), so the
        // placeholder never shows for the first second.
        this.intervalId = setInterval(() => this.tick(), 1000);
        this.tick();

        // Log the start
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('session_timer_started', {
                timestamp: new Date().toISOString(),
                duration: this.config.totalDuration
            });
        }

    },

    /**
     * Start the timer against a SHARED session clock instead of the device's
     * own Date.now(). Every student in a live session calls startShared with the SAME
     * liveStartTimeMs (the teacher's Go-Live instant, read from the session
     * doc), so all devices count down together rather than each from its own
     * page load — no "one student at 12:00 while another's at 38:00".
     *
     * This is not an unqualified "lockstep… no per-device
     * drift" guarantee. The epoch is the TEACHER's wall
     * clock and every tick measures it against the STUDENT's, so the promise
     * only held while the two clocks agreed. On a phone whose clock was wrong
     * — common on cheap and kiosk Android — a device behind counts down from
     * MORE than the full duration and expires late, and a device ahead by more
     * than the session length computes elapsed >= autoSubmitAt on the
     * immediate tick below: the student would be force-submitted and shown the
     * "Session Complete" lock the moment they joined a live session, with no
     * recourse.
     *
     * The skew correction below removes both failures. It does NOT make the
     * countdown lockstep: that needs a trusted clock the app does not have
     * (a server-timestamp round-trip per device, or a Cloud Function), which
     * is a cost decision rather than a bug fix. What it does is bound the
     * damage a wrong clock can do to the SIGN of the error, so nobody is
     * locked out of a lesson they just joined.
     *
     * Reload-safe by construction: `remaining` is always
     * (liveStartTimeMs + duration) − now, so a refresh resumes the same clock
     * and a student returning after expiry locks immediately. The session doc
     * is the single source of truth, so we deliberately do NOT persist a
     * per-device copy (that is what caused stale fresh-40:00 clocks before).
     *
     * @param {number} liveStartTimeMs  shared epoch (ms) when the teacher went live
     * @param {number} [durationMs]     session length; defaults to the 40-min config
     */
    startShared(liveStartTimeMs, durationMs) {
        if (!liveStartTimeMs) return;
        if (typeof durationMs === 'number' && durationMs > 0) {
            this.config.totalDuration = durationMs;
        }
        // The deadlines are functions of the duration, not constants — see
        // _deriveDeadlines. Without the call, a 60- or 90-minute session kept the
        // 45-minute defaults: every device force-submitted and locked at
        // 45:00 while the countdown showed time remaining, and a mid-session
        // reload past minute 45 was misread as clock skew (_detectClockSkew
        // compares against autoSubmitAt).
        this._deriveDeadlines();
        // Re-arming with the same shared start is a no-op (e.g. a re-render or a
        // duplicate session snapshot) — never restart the interval underneath
        // a running shared clock.
        if (this.isRunning && this.shared && this.startTime === liveStartTimeMs) return;

        this.shared = true;
        this.startTime = liveStartTimeMs;       // the shared instant — NOT Date.now()
        this.clockSkewMs = this._detectClockSkew(liveStartTimeMs);
        this.isRunning = true;
        this.warnings = { fiveMinuteShown: false, oneMinuteShown: false, expiredShown: false };

        // Never persist a shared clock: on reload we recompute from the live
        // session doc, so a leftover localStorage timer must not resurrect.
        this.clearSavedState();

        if (this.timerElement) this.timerElement.style.display = 'flex';

        if (this.intervalId) { clearInterval(this.intervalId); this.intervalId = null; }
        this.intervalId = setInterval(() => this.tick(), 1000);
        this.tick();   // immediate paint; expires now if the shared window already elapsed

        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('session_timer_started_shared', {
                liveStartTimeMs: liveStartTimeMs,
                duration: this.config.totalDuration,
                timestamp: new Date().toISOString()
            });
        }
    },

    /**
     * Re-derive the warning/auto-submit deadlines from the current duration.
     *
     * config ships with the 45-minute defaults (40/44/45), which were
     * CONSTANTS while totalDuration was overridable — so any session longer
     * than 45 minutes expired at 45:00 anyway. The deadlines keep their
     * meaning at every length: warn at 5-to-go, critical at 1-to-go,
     * auto-submit when time is up.
     * @private
     */
    _deriveDeadlines() {
        const total = this.config.totalDuration;
        this.config.autoSubmitAt = total;
        this.config.warningAt = Math.max(0, total - 5 * 60 * 1000);
        this.config.criticalAt = Math.max(0, total - 60 * 1000);
    },

    /**
     * How far the device's clock has to be corrected to agree with the
     * teacher's Go-Live instant. Positive = the device is ahead.
     *
     * Measured ONCE, when the shared clock is adopted, so the countdown stays
     * monotonic afterwards — re-measuring each tick would let a device that
     * drifts mid-session jump backwards. The one exception is a clock that is
     * put right in the middle of the lesson (_noticeClockSet).
     *
     * Two corrections, for the two ways a wrong clock breaks the session:
     *
     *   BEHIND the epoch (elapsed < 0). Impossible for a session that has
     *   already started, so it is skew by definition: the whole difference is
     *   removed and the student starts at the full duration.
     *
     *   AHEAD by at least the whole session (elapsed >= autoSubmitAt). The
     *   device is claiming the lesson it was just admitted to is already over.
     *
     *   Treating the case as skew and re-basing to a full fresh
     *   countdown would assume that "a genuinely finished session is
     *   refused at the join gate". That assumption fails inside the gate's
     *   grace window, which is exactly the window where this branch fires. On a HEALTHY
     *   device a session that really ended looks identical to a clock a whole
     *   session fast — and the "skew" reading is the dangerous one, because it
     *   hands a student who opened the app after the bell a fresh 45:00 whose
     *   activity is logged against the finished lesson.
     *
     *   app.js refuses any session more than ON_CLOCK_TOLERANCE_MS past its
     *   clock, so only that narrow band reaches here — and inside it the
     *   session really did just end. Expire; do not re-base.
     *
     * A modest skew — minutes, less than a session — is left ALONE and shows
     * up as ordinary drift. There is no way to tell it apart from having
     * joined late, and a late joiner losing the time they missed is correct.
     * @private
     */
    _detectClockSkew(liveStartTimeMs) {
        const raw = Date.now() - liveStartTimeMs;
        if (!isFinite(raw)) return 0;
        if (raw < 0) {
            console.warn('[SessionTimer] This device\'s clock is ' + Math.round(-raw / 1000) +
                's BEHIND the session start — correcting.');
            return raw;
        }
        if (raw >= this.config.autoSubmitAt) {
            // No correction: 0 skew means tick() sees the true elapsed time and
            // expires immediately, which is the honest outcome for a session
            // that is over. Re-basing here is what handed a post-lesson arrival
            // a fresh full-length clock.
            console.warn('[SessionTimer] Session is ' +
                Math.round((raw - this.config.autoSubmitAt) / 1000) +
                's past its end on arrival — expiring, not re-basing.');
            return 0;
        }
        return 0;
    },

    /**
     * Check if timer is currently running
     */
    isTimerRunning() {
        return this.isRunning;
    },

    /**
     * Timer tick - called every second
     */
    tick() {
        if (!this.isRunning || !this.startTime) return;

        this._noticeClockSet();
        const elapsed = this.getElapsed();
        const remaining = Math.max(0, this.config.totalDuration - elapsed);

        this.updateDisplay(remaining);
        this.checkWarnings(elapsed, remaining);

        // Auto-submit at 45 minutes
        if (elapsed >= this.config.autoSubmitAt && !this.warnings.expiredShown) {
            this.handleExpiration();
        }
    },

    /**
     * A phone that was behind at the start (clockSkewMs below 0) can get the
     * right time in the middle of the lesson, from the network or from its
     * student. The correction on top of the right time read as hours of
     * lesson: the report went out half written and the lesson closed on that
     * phone while the class went on. A jump between two ticks as long as the
     * correction itself says the clock is right now, and it is measured anew.
     * (A phone asleep for that long looks the same; it then ends later by its
     * own error at most, or with the teacher's lock.)
     * @private
     */
    _noticeClockSet() {
        const now = Date.now();
        const jump = now - this._lastTickAt;    // NaN on the first tick
        this._lastTickAt = now;
        if (this.clockSkewMs < 0 && jump > 60000 && jump >= -this.clockSkewMs - 60000) {
            this.clockSkewMs = this._detectClockSkew(this.startTime);
        }
    },

    /**
     * Update the timer display
     */
    updateDisplay(remaining = null) {
        if (remaining === null && this.startTime) {
            remaining = Math.max(0, this.config.totalDuration - this.getElapsed());
        }

        const minutes = Math.floor(remaining / 60000);
        const seconds = Math.floor((remaining % 60000) / 1000);

        const display = document.getElementById('session-timer-display');
        if (display) {
            display.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
        }

        // Update styling based on time remaining
        if (this.timerElement) {
            this.timerElement.classList.remove('warning', 'critical', 'expired');

            if (remaining <= 60000) { // 1 minute or less
                this.timerElement.classList.add('critical');
            } else if (remaining <= 5 * 60000) { // 5 minutes or less
                this.timerElement.classList.add('warning');
            }

            if (remaining <= 0) {
                this.timerElement.classList.add('expired');
            }
        }
    },

    /**
     * Check and show warnings
     */
    checkWarnings(elapsed, remaining) {
        const _t = (k, f) => (window.i18nT ? window.i18nT(k, f) : f);
        // 5-minute warning (config.warningAt)
        if (elapsed >= this.config.warningAt && !this.warnings.fiveMinuteShown) {
            this.warnings.fiveMinuteShown = true;
            this.showWarning(_t('sessionTimer.warn5.title', '5 minutes remaining'),
                _t('sessionTimer.warn5.body', 'Finish your current station and prepare to wrap up.'), 'warning');

            if (window.LA && window.LA.isActive) {
                window.LA.logEvent('session_warning_5min', {
                    elapsed: elapsed,
                    remaining: remaining
                });
            }
        }

        // 1 minute warning (at 44 minutes elapsed)
        if (elapsed >= this.config.criticalAt && !this.warnings.oneMinuteShown) {
            this.warnings.oneMinuteShown = true;
            this.showWarning(_t('sessionTimer.warn1.title', '1 minute remaining!'),
                _t('sessionTimer.warn1.body', 'Complete your writing now. Responses will be auto-saved.'), 'critical');

            if (window.LA && window.LA.isActive) {
                window.LA.logEvent('session_warning_1min', {
                    elapsed: elapsed,
                    remaining: remaining
                });
            }
        }
    },

    showWarning(title, message, severity = 'warning') {
        const modal = document.createElement('div');
        modal.className = 'session-warning-card';
        modal.setAttribute('aria-labelledby', 'session-warning-title');
        modal.setAttribute('role', 'alert');
        modal.setAttribute('aria-live', 'assertive');
        modal.setAttribute('aria-atomic', 'true');
        modal.innerHTML = `
            <div class="session-warning-content ${severity}">
                <div class="session-warning-icon">${severity === 'critical' ? '<span class="micon micon-triangle-alert" aria-hidden="true"></span>' : '<span class="micon micon-clock" aria-hidden="true"></span>'}</div>
                <h3 id="session-warning-title">${title}</h3>
                <p>${message}</p>
                <button class="primary-btn" type="button">
                    ${(window.i18nT ? window.i18nT('sessionTimer.gotIt', 'Got it') : 'Got it')}
                </button>
            </div>
        `;
        const button = modal.querySelector('button');
        // A short notice (owner, 16 Dec 2026): it floats and takes no focus, so typing goes on.
        document.body.appendChild(modal);
        const close = () => modal.remove();
        button.addEventListener('click', close);
        this.playWarningSound(severity);
        setTimeout(close, 10000);
    },

    /**
     * Play warning sound
     */
    playWarningSound(severity) {
        try {
            // Use Web Audio API for a simple beep
            const audioContext = new (window.AudioContext || window.webkitAudioContext)();
            const oscillator = audioContext.createOscillator();
            const gainNode = audioContext.createGain();

            oscillator.connect(gainNode);
            gainNode.connect(audioContext.destination);

            oscillator.frequency.value = severity === 'critical' ? 880 : 440;
            oscillator.type = 'sine';
            gainNode.gain.value = 0.3;

            oscillator.start();
            oscillator.stop(audioContext.currentTime + 0.3);
        } catch (e) {
            // Audio not available
        }
    },

    /**
     * Handle session expiration: the clock ran out, or the teacher pressed End
     * (reason 'teacher-end', passed by app.js _lockOutLiveSession)
     */
    handleExpiration(reason) {
        this.warnings.expiredShown = true;
        this.stop();

        // Auto-submit any current writing, and what was written and left
        // unsent at another station (app.js _handInAtTheEnd).
        const app = window.app;
        const capture = () => this.autoSubmitWriting();
        let asking;
        if (app && typeof app._handInAtTheEnd === 'function') asking = app._handInAtTheEnd(capture);
        else capture();

        // Close the phase log for the station the team was on when the
        // clock ran out. Nothing else does: PhaseTimer.endLocation() is
        // reached only when a student moves to the next location or finishes
        // the scenario, so a team that ran out of time emitted no
        // phase_complete and no location_phase_summary for the station they
        // were actually working. AFTER autoSubmitWriting, so the phase log
        // covers the auto-submitted work rather than stopping just before it.
        if (window.app && typeof window.app._endPhaseLog === 'function') {
            window.app._endPhaseLog('session expired');
        }

        // Log expiration. An End before the deadline carries its reason, so
        // the data can tell it from the clock running out. On a page that has
        // only just opened (back from the AR view, a reload) the hand-in
        // starts the log, once the team's record has answered; on one opened
        // long after the lesson, for the report alone.
        const data = { timestamp: new Date().toISOString() };
        if (reason) data.reason = reason;
        const logs = () => !!(window.LA && window.LA.isActive);
        const late = !!app && typeof app._openedAfterTheLesson === 'function' && app._openedAfterTheLesson();
        const log = () => { if (logs() && !late) window.LA.logEvent('session_expired', data); };
        if (asking && !logs()) asking.then(log);
        else log();

        this.showExpirationModal();
    },

    /**
     * Auto-submit any writing in progress
     */
    autoSubmitWriting() {
        // Capture whatever the team has written so far. The student app has two
        // writing surfaces depending on scaffolding level: the free-text
        // #team-response textarea (LOW/MED scaffolding) and the structured
        // template under #structured-response (HIGH scaffolding, where
        // #team-response stays empty). Checking only the textarea would
        // silently drop every HIGH-scaffolding team's work
        // at the auto-submit mark.
        //
        // _getWritingResponseStats() reads the LIVE inputs of whichever surface
        // is active, so it is the single source of truth for "did the team put
        // anything in?". collectWritingResponse() (called downstream by
        // submitWritingTask) then serializes whichever surface is active.
        const app = window.app;
        if (!app || typeof app.submitWritingTask !== 'function') {
            return;
        }

        // The writing surfaces are only reset inside showWritingTask, so
        // a team that submitted location N and then explored location N+1 in
        // AR WITHOUT opening its writing task still has N's text sitting in
        // #team-response / #structured-response. autoSubmitWriting had no
        // active-screen check: it read those stale inputs, saw filledFields >
        // 0, and filed them under app.currentLocationIndex — which is now N+1.
        // A location the team never wrote for got a submission carrying a
        // completely different location's report, and the teacher's Grading
        // tab and the research export both recorded content under the wrong
        // id, with an inflated "submitted" count on top.
        //
        // The writing screen being ACTIVE is what makes the DOM current: it is
        // the only state showWritingTask leaves behind, and it is per-location
        // by construction.
        const writingScreen = document.getElementById('writing-screen');
        let onWritingScreen = !!(writingScreen &&
            writingScreen.classList && writingScreen.classList.contains('active'));
        // Off the writing page, the station's OWN saved draft still counts:
        // after a pause and Unlock the team is back on the station page, and
        // a drafted report was left unsent at End (Codex QA on ff6500c).
        // app._openSavedReportForCapture reopens the page on that draft only
        // (never another station's text, only on the writing device, only if
        // nothing for the station was sent), which makes the DOM current.
        // Another tab of this browser on this station's writing page hands
        // the report in, or says nothing was written: this one logs nothing
        // (Codex QA on 9a5aa64, two tabs of one Recorder).
        if (!onWritingScreen && typeof app._otherTabWritingHere === 'function' && app._otherTabWritingHere()) {
            return;
        }
        if (!onWritingScreen && typeof app._openSavedReportForCapture === 'function') {
            onWritingScreen = app._openSavedReportForCapture() === true;
        }

        let hasContent = false;
        if (!onWritingScreen) {
            // Treated as "nothing written", which is true OF THE CURRENT LOCATION —
            // the no-content research event below is exactly the right record,
            // and the previous location's real submission is untouched.
            hasContent = false;
        } else if (typeof app._getWritingResponseStats === 'function') {
            const stats = app._getWritingResponseStats();
            hasContent = stats.filledFields > 0 || stats.checkedChecks > 0;
        } else {
            // Legacy fallback if the stats helper isn't present for some reason.
            const textarea = document.getElementById('team-response');
            hasContent = !!(textarea && textarea.value.trim());
        }

        // On a teammate's writing page stands the Recorder's text, theirs to
        // hand in. The end leaves the page as it is: it used to save that text
        // as the teammate's own and move the device on to the next station, or
        // at the last one say "One report left" over Session Complete, and the
        // class's next lesson found the team at two stations.
        if (hasContent && typeof app._isDesignatedWriter === 'function' && !app._isDesignatedWriter()) {
            return;
        }

        // Another tab took this station's end capture in this lesson: one
        // report, and one research outcome, per station.
        if (typeof app._endCaptureTakenElsewhere === 'function' && app._endCaptureTakenElsewhere()) {
            return;
        }

        // The team's record holds this very report as sent, by an earlier
        // lesson's end or by the writer before a reload: a second one would
        // stand beside it in the teacher's Grading and in the research data.
        if (hasContent && typeof app._teamHasTheReport === 'function' && app._teamHasTheReport()) {
            return;
        }

        if (!hasContent) {
            // Genuinely empty (no textarea text, no filled template fields).
            // Don't create an empty graded submission row (it would pollute the
            // submissions dataset and mislead the scorer), but DO record an
            // explicit research event so "the team reached the 40-min limit
            // having written nothing" is a countable data point rather than
            // something analysts must infer from a missing submission row.
            try {
                if (window.LA && window.LA.isActive) {
                    const a = window.app || {};
                    window.LA.logEvent('session_expired_no_submission', {
                        scenarioId: (a.currentScenario && a.currentScenario.id) || null,
                        locationIndex: (typeof a.currentLocationIndex === 'number') ? a.currentLocationIndex : null,
                        role: a.currentRole || null,
                        teamId: a.teamId || null,
                        timestamp: new Date().toISOString()
                    });
                }
            } catch (e) { /* analytics must never break expiry handling */ }
            return;
        }

        // This tab hands the station's report in; a second tab now sends nothing.
        if (typeof app._takeEndCapture === 'function' && !app._takeEndCapture()) {
            return;
        }

        // Save the draft first (silent — a blocking "Draft saved!" alert here
        // would stack on top of the Session Complete modal).
        if (typeof app.saveDraft === 'function') {
            app.saveDraft(true);
        }

        // Auto-submit. The true flag bypasses the hotspot + empty-submission
        // gates and serializes the structured template when that surface is
        // active.
        // submitWritingTask is async, so a failure here is a REJECTED
        // PROMISE, not a throw. Un-awaited it became an unhandled rejection.
        // No data is at risk here (saveDraft above already ran, which is why
        // autoSubmitWriting is the milder sibling of the app.js expiry), but a
        // silent unhandled rejection is still how a broken submit goes
        // unnoticed for a whole class.
        Promise.resolve(app.submitWritingTask(true)).catch((e) => {
            console.warn('[SessionTimer] Auto-submit failed on session expiry ' +
                         '(the draft was already saved above):', e);
        });

    },

    /**
     * Pick EN/EL copy by the app's current language. The lock/expiry screens
     * were English-only; _lang() keeps them bilingual. We read the app's runtime
     * language (reliable in index.html) rather than a localStorage key, so it
     * is unaffected by the language-key cleanup elsewhere.
     */
    _lang() {
        try {
            // The persisted choice sits between the runtime value and the
            // static attribute: the cold-return modal is built inside
            // the module's DOMContentLoaded handler, which can run BEFORE
            // login-i18n stamps the html lang attribute — so a Greek
            // student's "Session ended" screen rendered in English.
            return (window.app && window.app.currentLanguage)
                || localStorage.getItem('marsvet_language')
                || document.documentElement.getAttribute('lang')
                || 'en';
        } catch (e) { return 'en'; }
    },
    _t(en, el) {
        return (this._lang() === 'el' && el) ? el : en;
    },

    /**
     * A saved session whose window had already elapsed while the tab
     * was closed (a "cold return"). Unlike a live expiry there is nothing to
     * auto-submit — the writing surface reloaded empty — and stranding the
     * student behind an unrecoverable lock ("I closed the tab, came back
     * later, and can't get past Session Complete") must not happen. Clear the stale state, drop the in-progress-scene pointer,
     * and show a RECOVERABLE screen. A genuine in-session expiry still routes
     * through handleExpiration() → the firm "wait for your teacher" lock.
     */
    handleStaleSessionOnLoad() {
        this.warnings.expiredShown = true;
        this.stop();                       // clears the saved timer key
        this._clearActiveScenarioPointer();

        if (window.LA && window.LA.isActive) {
            try {
                window.LA.logEvent('session_expired_cold_return', {
                    timestamp: new Date().toISOString()
                });
            } catch (e) { /* analytics must never block recovery */ }
        }

        this.showExpirationModal({ recoverable: true });
    },

    /**
     * Recovery action from the cold-return screen: wipe the residual session
     * state and reload into a clean landing / team-setup. A full reload is the
     * most robust reset (no half-cleared in-memory app state to trip over).
     */
    startNewSession() {
        this.clearSavedState();
        this._clearActiveScenarioPointer();
        try {
            window.location.reload();
        } catch (e) {
            this.clearExpirationModal();
            if (window.app && typeof window.app.showScreen === 'function') {
                window.app.showScreen('landing-screen');
            }
        }
    },

    _clearActiveScenarioPointer() {
        try {
            if (window.app && typeof window.app._clearActiveScenario === 'function') {
                window.app._clearActiveScenario();
            } else {
                localStorage.removeItem('marsvet-active-scenario');
            }
        } catch (e) { /* ignore */ }
    },

    /**
     * Show the session end screen.
     * @param {{recoverable?: boolean}} [opts] When recoverable (a cold return,
     *   not a live 40-min expiry), the screen offers a "Start a new session"
     *   escape instead of a dead-end lock.
     */
    showExpirationModal(opts = {}) {
        const recoverable = !!opts.recoverable;
        // A teacher's pause (app.js _isPausedLock): the class goes on after
        // Unlock, so the screen says so, not "Session Complete".
        const paused = !recoverable && !!opts.midLesson;
        const kind = recoverable ? 'recoverable' : (paused ? 'paused' : 'ended');
        const prior = document.getElementById('session-expired-modal');
        if (prior) {
            if (prior.getAttribute('data-kind') === kind) return; // idempotent
            // A pause the teacher then ends: the screen moves on to the end.
            this.clearExpirationModal();
            if (document.getElementById('session-expired-modal')) return;
        }

        const modal = document.createElement('main');
        modal.id = 'session-expired-modal';
        modal.setAttribute('data-kind', kind);

        if (paused) {
            modal.innerHTML = `
                <div class="session-locked-content">
                    <h2 id="session-screen-heading">⏸ ${this._t('Class paused', 'Το μάθημα σταμάτησε προσωρινά')}</h2>
                    <p>${this._t('Your teacher has paused the class.', 'Ο/Η εκπαιδευτικός σου σταμάτησε προσωρινά το μάθημα.')}</p>
                    <p style="margin-top: 20px; font-weight: 500;">${this._t('Wait here: the class goes on when your teacher unlocks it.', 'Περίμενε εδώ: το μάθημα συνεχίζει όταν ο/η εκπαιδευτικός σου το ξεκλειδώσει.')}</p>
                </div>
            `;
        } else if (recoverable) {
            modal.innerHTML = `
                <div class="session-locked-content">
                    <h2 id="session-screen-heading">⏰ ${this._t('Session ended', 'Το μάθημα έληξε')}</h2>
                    <p>${this._t('Your previous session has already ended.', 'Το προηγούμενο μάθημά σου έχει ήδη τελειώσει.')}</p>
                    <p>${this._t('Any saved work is kept.', 'Ό,τι έχει αποθηκευτεί διατηρείται.')}</p>
                    <button class="primary-btn" style="margin-top: 20px;" data-on-click="window.SessionTimer.startNewSession()">
                        ${this._t('Start a new session', 'Έναρξη νέου μαθήματος')}
                    </button>
                </div>
            `;
        } else {
            modal.innerHTML = `
                <div class="session-locked-content">
                    <h2 id="session-screen-heading">⏰ ${this._t('Session Complete', 'Το μάθημα ολοκληρώθηκε')}</h2>
                    <p>${this._t('Your session has ended.', 'Το μάθημά σου τελείωσε.')}</p>
                    <p>${this._t('Choose “See my work” to check which reports were saved. If a report is missing, tell your teacher.', 'Πάτησε «Δες την εργασία μου» για να ελέγξεις ποιες αναφορές αποθηκεύτηκαν. Αν λείπει κάποια, ενημέρωσε τον εκπαιδευτικό σου.')}</p>
                    <p style="margin-top: 20px; font-weight: 500;">${this._t("Please wait for your teacher's instructions.", 'Περίμενε τις οδηγίες του/της εκπαιδευτικού σου.')}</p>
                    <button class="secondary-btn" style="margin-top: 18px;"
                        data-on-click="window.open('student-progress.html?tab=journey','_blank')">
                        ${this._t('See my work', 'Δες την εργασία μου')}
                    </button>
                </div>
            `;
        }
        this._restoreScreen = window.mvSessionScreen(modal);
    },

    clearExpirationModal() {
        if (this._restoreScreen) this._restoreScreen();
        this._restoreScreen = null;
    },

    /**
     * Stop the timer
     */
    stop() {
        this.isRunning = false;

        if (this.intervalId) {
            clearInterval(this.intervalId);
            this.intervalId = null;
        }

        this.clearSavedState();
    },

    /**
     * Get elapsed time in milliseconds.
     *
     * Corrected by clockSkewMs (0 on a healthy device and on every local
     * timer) and floored at 0. The floor matters on its own: a device behind
     * the teacher's epoch produced a NEGATIVE elapsed, so the countdown
     * displayed more than the full session length and every warning threshold
     * moved with it.
     */
    getElapsed() {
        if (!this.startTime) return 0;
        return Math.max(0, Date.now() - this.startTime - (this.clockSkewMs || 0));
    },

    /**
     * Get remaining time in milliseconds
     */
    getRemaining() {
        return Math.max(0, this.config.totalDuration - this.getElapsed());
    },

    /**
     * Save timer state to localStorage
     */
    saveState() {
        localStorage.setItem('marsvet-session-timer', JSON.stringify({
            startTime: this.startTime,
            warnings: this.warnings
        }));
    },

    /**
     * Load saved timer state
     */
    loadSavedState() {
        // The app may have read it already (_startSessionClock): a second read
        // would leave a second interval running, which stop() cannot clear.
        if (this.isRunning) return;
        const saved = localStorage.getItem('marsvet-session-timer');
        if (saved) {
            try {
                const state = JSON.parse(saved);
                const elapsed = Date.now() - state.startTime;

                // Only restore if within session duration
                if (elapsed < this.config.totalDuration) {
                    this.startTime = state.startTime;
                    this.warnings = state.warnings;
                    // A restored timer is always a LOCAL one (shared
                    // clocks call clearSavedState and are never persisted), so
                    // its epoch came from the same device and needs no
                    // correction. Cleared rather than assumed.
                    this.clockSkewMs = 0;
                    this.isRunning = true;

                    // Reveal only if the current screen actually hosts the
                    // timer. Otherwise leave hidden — app.js's
                    // _relocateChromeIntoScreen shows it as soon as we land
                    // on a screen with a session-timer-slot. Without the
                    // check, the timer hovered over the consent / team-setup
                    // screens after a previous session left state in
                    // localStorage.
                    if (this.timerElement) {
                        const activeScreen = document.querySelector('.screen.active');
                        const slot = activeScreen && activeScreen.querySelector('.session-timer-slot');
                        if (slot) {
                            if (this.timerElement.parentElement !== slot) slot.appendChild(this.timerElement);
                            this.timerElement.style.display = 'flex';
                        } else {
                            this.timerElement.style.display = 'none';
                        }
                    }

                    // Restart the interval
                    this.intervalId = setInterval(() => this.tick(), 1000);
                    this.tick(); // Immediate update

                } else {
                    // Saved window already elapsed while the tab was closed
                    // (cold return). Offer a recoverable restart instead of a
                    // dead-end lock — see handleStaleSessionOnLoad().
                    this.handleStaleSessionOnLoad();
                }
            } catch (e) {
                this.clearSavedState();
            }
        }
    },

    /**
     * Clear saved timer state
     */
    clearSavedState() {
        localStorage.removeItem('marsvet-session-timer');
    }
};

// Initialize on load
document.addEventListener('DOMContentLoaded', () => {
    SessionTimer.init();
});

// Export for use
window.SessionTimer = SessionTimer;

// The handlers of the markup this file writes (js/event-actions.js): each
// key is the text of one of its data-on-<event> attributes, and the function
// under it runs that text, with `this` the element and `event` the event.
if (typeof window !== 'undefined' && window.MVActions) window.MVActions.define({
    "window.SessionTimer.startNewSession()": function (event) {
        window.SessionTimer.startNewSession()
    },
    "window.open('student-progress.html?tab=journey','_blank')": function (event) {
        window.open('student-progress.html?tab=journey','_blank')
    },
});
