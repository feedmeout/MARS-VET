/**
 * MARS-VET Writing Task Timer Module
 *
 * Enforces time limits on writing tasks (Phase 3: Integrated Output):
 * - Shows countdown during writing phase
 * - Warnings at 1 minute and 30 seconds remaining (the `_twoMinWarningShown`
 *   flag name is a leftover from when the first warning was at 2 minutes; the
 *   threshold has been 60s for a while and the header said otherwise)
 * - Auto-saves and advances when time expires
 *
 * Station timing (20 min per station):
 *   - Phase 1: Individual Discovery = 4 min
 *   - Phase 2: Collaborative Sharing = 11 min
 *   - Phase 3: Integrated Output = 5 min (WritingTaskTimer)
 *
 * Not started since 7 Dec 2026 (owner's test, second round: "let them take
 * as much time as they want"). The report is untimed and the lesson clock
 * ends the lesson (session-timer.js). app.js only calls stop() as the writing
 * screen opens, which drops a deadline a tab parked before the change, and
 * suspend() on the way off it, which does nothing with no clock running.
 */

const WritingTaskTimer = {
    // Configuration
    defaultTimeLimit: 5 * 60 * 1000, // 5 minutes default (Phase 3: Integrated Output)

    // State
    currentTimerId: null,
    startTime: null,
    timeLimit: null,
    locationIndex: null,
    isRunning: false,
    timerElement: null,

    // The deadline is ABSOLUTE and survives leaving the writing screen,
    // so a round trip to the location costs exactly the time it took. Cleared
    // only by stop(), i.e. when the task is genuinely over.
    // Keyed by scenario AND location: a location index alone is shared
    // by every scenario, so the parked deadline of one scenario's station
    // resumed as another's (practice mission → live drop-in at location 0).
    deadlineAt: null,
    deadlineLocation: null,
    deadlineScenario: null,
    scenarioId: null,

    // Callbacks
    onExpire: null,

    /**
     * Initialize the writing task timer
     */
    init() {
        console.log('Writing Task Timer initialized');
    },

    /**
     * Start the timer for a writing task
     */
    start(options = {}) {
        // Tear down the interval and UI, but keep any parked deadline — the
        // resume check below is the whole point of the absolute deadline.
        this.suspend();

        this.timeLimit = options.timeLimit || this.defaultTimeLimit;
        this.locationIndex = options.locationIndex;
        this.scenarioId = options.scenarioId || null;
        this.onExpire = options.onExpire || this.defaultOnExpire.bind(this);

        // RESUME the same location's deadline instead of restarting it.
        //
        // "Back to Location" is a bare showScreen('ar-screen'), so nothing
        // ended the writing task. Coming back called start() again, which
        // reset startTime to now and handed the student a FULL fresh limit.
        // A student could farm unlimited writing time by tapping Back and
        // returning — the same shape as the shared clock resetting on every
        // AR round-trip, and just as invisible.
        //
        // The deadline is absolute, so a round trip costs exactly the time it
        // took. Only a DIFFERENT location, or a deadline already spent, starts
        // a new one.
        // And RESUME it across a page load too.
        //
        // That fix lived in memory, so it only ever survived an in-page
        // showScreen. Every full page load rebooted the module with
        // deadlineAt null, took the reset branch, and handed out a second full
        // window for the SAME location. The route is ordinary: writing screen
        // -> Back to Station -> AR View (a real navigation) -> "Begin
        // inspection report" -> back to the writing screen. A sticky-URL F5, a
        // crash or a tab restore does the same. The deadline is the study's
        // fixed time-on-task, so the reset changes the manipulation rather than
        // just a number — and both sibling clocks were already hardened
        // against exactly the same navigation, SessionTimer through the live cache
        // and PhaseTimer through its sessionStorage snapshot. The writing timer was
        // left in memory.
        // And only the same SCENARIO's location. Location indices are
        // shared by every scenario, and nothing stops the timer on a scenario
        // switch (showScreen only suspends; startScenario, loadScenarioById
        // and the live drop-in never call stop()), so a deadline parked on
        // the Week-0 practice mission's location 0 was resumed as the live
        // station's, shortening the study's fixed time-on-task by whatever
        // the practice screen had already used — in the worst case to
        // seconds. PhaseTimer's snapshot refuses a scenario mismatch; the
        // sameScenario check below is the same guard.
        this._restoreDeadline();
        const sameLocation = this.deadlineLocation === this.locationIndex;
        const sameScenario = this.deadlineScenario === this.scenarioId;
        const stillPending = typeof this.deadlineAt === 'number' && this.deadlineAt > Date.now();
        if (!(sameLocation && sameScenario && stillPending)) {
            this.deadlineAt = Date.now() + this.timeLimit;
            this.deadlineLocation = this.locationIndex;
            this.deadlineScenario = this.scenarioId;
        }
        this._persistDeadline();
        // startTime stays derived from the deadline so every existing reader
        // (tick, getRemaining, the progress bar) keeps working unchanged.
        this.startTime = this.deadlineAt - this.timeLimit;
        this.isRunning = true;

        // Create timer UI
        this.createTimerUI(options.container);

        // Start the interval
        this.currentTimerId = setInterval(() => this.tick(), 1000);

        // Log start
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('writing_timer_started', {
                locationIndex: this.locationIndex,
                timeLimit: this.timeLimit,
                timestamp: new Date().toISOString()
            });
        }

        console.log(`Writing timer started: ${this.timeLimit / 60000} minutes`);
    },

    /**
     * Create the timer UI
     */
    createTimerUI(containerSelector) {
        // Remove existing timer
        const existing = document.querySelector('.writing-task-timer');
        if (existing) existing.remove();

        // Find container
        const container = containerSelector
            ? document.querySelector(containerSelector)
            : document.getElementById('writing-task-content');

        if (!container) {
            console.warn('Writing timer container not found');
            return;
        }

        // Create timer element
        this.timerElement = document.createElement('div');
        this.timerElement.className = 'writing-task-timer';
        this.timerElement.innerHTML = `
            <span class="writing-timer-icon">⏱️</span>
            <span class="writing-timer-label" data-i18n="writing.timer.remaining">${window.i18nT ? window.i18nT('writing.timer.remaining', 'Report time') : 'Report time'}</span>
            <span class="writing-timer-display">${this.formatTime(this.timeLimit)}</span>
            <div class="writing-task-timer-bar">
                <div class="writing-task-timer-progress" style="width: 100%"></div>
            </div>
            <span class="writing-timer-live sr-only" role="status" aria-live="polite" aria-atomic="true"></span>
        `;
        // The live region is written ONLY by showWarning, never by the
        // per-second updateDisplay. A region that re-reads the clock every
        // second is worse than silence: it talks over everything else the
        // student is trying to hear while they write.

        // Insert at beginning of container
        container.insertBefore(this.timerElement, container.firstChild);
    },

    /**
     * Timer tick - called every second
     */
    tick() {
        if (!this.isRunning || !this.startTime) return;

        const elapsed = Date.now() - this.startTime;
        const remaining = Math.max(0, this.timeLimit - elapsed);

        this.updateDisplay(remaining);
        this.checkWarnings(remaining);

        // Check for expiration
        if (remaining <= 0) {
            this.handleExpiration();
        }
    },

    /**
     * Update the timer display
     */
    updateDisplay(remaining) {
        if (!this.timerElement) return;

        const display = this.timerElement.querySelector('.writing-timer-display');
        const progress = this.timerElement.querySelector('.writing-task-timer-progress');

        if (display) {
            display.textContent = this.formatTime(remaining);
        }

        if (progress) {
            const percentage = (remaining / this.timeLimit) * 100;
            progress.style.width = `${percentage}%`;
        }

        // Update styling based on time remaining
        this.timerElement.classList.remove('warning', 'critical');

        if (remaining <= 30000) { // 30 seconds or less
            this.timerElement.classList.add('critical');
        } else if (remaining <= 60000) { // 1 minute or less
            this.timerElement.classList.add('warning');
        }
    },

    /**
     * Check and show warnings
     */
    checkWarnings(remaining) {
        // The warnings used to require a tick to land inside a 1000ms WINDOW:
        //
        //     if (remaining <= 60000 && remaining > 59000 && !shown)
        //     if (remaining <= 30000 && remaining > 29000 && !shown)
        //
        // tick() runs on a 1000ms setInterval, so the window is exactly one
        // tick wide and any drift misses it entirely. Browsers throttle timers
        // in a background or hidden tab to one second at best and far less
        // often in practice, and a busy device delays them too — so `remaining`
        // steps from 61200 straight to 58900 and the window is skipped. The
        // `_shown` flag then guarantees the warning NEVER fires: a student who
        // switched tabs for a moment got no wrap-up warning at all before their
        // work was auto-submitted.
        //
        // Dropping the lower bound fires on the first tick at or below the
        // threshold, however late it arrives. Once-only is already guaranteed
        // by the flag, which is what the lower bound was mistakenly doing.
        //
        // A timer that resumes with under 30s left would otherwise fire both
        // warnings back-to-back, so the one-minute mark is marked spent when
        // it is already moot.
        if (remaining <= 30000) this._twoMinWarningShown = true;

        // 1 minute warning (suitable for 5-minute timer)
        if (remaining <= 60000 && !this._twoMinWarningShown) {
            this._twoMinWarningShown = true;
            this.showWarning('1 minute remaining', 'Please wrap up your writing.', 'warn60');
        }

        // 30 second warning
        if (remaining <= 30000 && !this._thirtySecWarningShown) {
            this._thirtySecWarningShown = true;
            this.showWarning('30 seconds remaining!', 'Your work will be saved automatically.', 'warn30');
        }
    },

    /**
     * Show a warning notification.
     *
     * `message` used to be accepted and then silently DROPPED. The
     * warning was a beep plus a 200ms scale pulse on the timer chip and
     * nothing else, so "Please wrap up your writing" and its sibling reached
     * nobody: not a student with sound off, not a student looking at their
     * own textarea rather than the chip, and not a screen-reader user, for
     * whom the whole warning did not exist. The English literals stay as they
     * are — the analytics event and its test read `title` — and the copy the
     * student actually receives is localized below.
     *
     * @param {string} title   English label, for the LA event
     * @param {string} message English detail, for the LA event
     * @param {string} [kind]  'warn60' | 'warn30' — which localized string
     */
    showWarning(title, message, kind) {
        // Play sound
        this.playWarningSound();

        // Brief visual highlight
        if (this.timerElement) {
            this.timerElement.style.transform = 'scale(1.1)';
            setTimeout(() => {
                this.timerElement.style.transform = 'scale(1)';
            }, 200);
        }

        // Announce it. Guarded for the stub DOMs the unit tests build.
        const T = (k, d) => ((typeof window !== 'undefined' && window.i18nT) ? window.i18nT(k, d) : d);
        const live = this.timerElement && typeof this.timerElement.querySelector === 'function'
            ? this.timerElement.querySelector('.writing-timer-live')
            : null;
        if (live) {
            // NOTE the warn30 wording. The dead literal above says the work
            // "will be saved automatically", which is the exact claim
            // removed from the expiry overlay for being untrue at that moment.
            // Since the announcement is the first time the string ever reaches a user,
            // use the honest future tense instead of reviving the old copy.
            live.textContent = (kind === 'warn30')
                ? T('writing.timer.warn30',
                    'Thirty seconds remaining. Your work will be sent automatically when the time is up.')
                : T('writing.timer.warn60',
                    'One minute remaining. Please wrap up your writing.');
        }

        // Log warning
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('writing_timer_warning', {
                title: title,
                locationIndex: this.locationIndex,
                timestamp: new Date().toISOString()
            });
        }
    },

    /**
     * Play warning sound
     */
    playWarningSound() {
        try {
            const audioContext = new (window.AudioContext || window.webkitAudioContext)();
            const oscillator = audioContext.createOscillator();
            const gainNode = audioContext.createGain();

            oscillator.connect(gainNode);
            gainNode.connect(audioContext.destination);

            oscillator.frequency.value = 660;
            oscillator.type = 'sine';
            gainNode.gain.value = 0.2;

            oscillator.start();
            oscillator.stop(audioContext.currentTime + 0.15);
        } catch (e) {
            // Audio not available
        }
    },

    /**
     * Handle timer expiration
     */
    handleExpiration() {
        this.stop();

        // Log expiration
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('writing_timer_expired', {
                locationIndex: this.locationIndex,
                timestamp: new Date().toISOString()
            });
        }

        // Show expiration notification
        this.showExpirationNotification();

        // Call onExpire callback
        if (typeof this.onExpire === 'function') {
            this.onExpire(this.locationIndex);
        }
    },

    /**
     * Show the deadline, and then tell the truth about it.
     *
     * The overlay used to assert "Your work has been saved automatically."
     * and fade out after 2 seconds. Both halves were wrong, and they are one
     * defect: handleExpiration() calls the method BEFORE onExpire, and onExpire is
     * where the submit actually happens. So the claim was made before the work
     * had been attempted, let alone succeeded — and it was gone from the
     * screen before the outcome existed.
     *
     * Worse, onExpire has two guards that make it do nothing at all: a submit
     * already in flight, and a student who is not on the writing screen (a check
     * which fails closed on purpose). In both cases the student had already
     * been told their work was saved by the deadline, and it had not been.
     *
     * ON "no undo": deliberately NOT added. The deadline is the study's
     * fixed time-on-task, so an undo that let a student keep writing past it
     * would change the manipulation, not fix a bug. What was actually broken
     * is that a 2-second overlay vanished before anyone could read it and
     * before the result was known. It now stays until the outcome is in, and a
     * FAILURE stays until it is dismissed — a student whose report did not
     * make it needs to be able to tell their teacher, which is the recoverable
     * action that actually exists here.
     */
    showExpirationNotification() {
        const notification = document.createElement('div');
        notification.className = 'writing-timer-expired-notification';
        const T = (k, d) => (window.i18nT ? window.i18nT(k, d) : d);
        // Dialog semantics live in the markup, not in setAttribute
        // calls: the deadline-status-accurate unit test builds a stub element
        // that has no setAttribute. The notification is a BLOCKING full-screen overlay
        // that decides whether the student's report reached the study, and it
        // had no role, no name, took no focus, and rewrote its outcome line
        // ("Sending…" → sent or failed) with no live region — so the one
        // thing the student needed to know was never announced.
        notification.innerHTML = `
            <div id="writing-timer-card" role="alertdialog" aria-modal="true" tabindex="-1"
                 aria-labelledby="writing-timer-title" aria-describedby="writing-timer-status"
                 style="background: white; padding: 20px 30px; border-radius: 6px; text-align: center; box-shadow: 0 4px 16px rgba(11,16,24,0.14); max-width: 420px;">
                <div style="font-size: 2rem; margin-bottom: 10px;" aria-hidden="true">⏰</div>
                <h3 id="writing-timer-title" style="margin: 0 0 10px 0; color: #B3261E;">${T('writing.timer.expired', "Time's Up!")}</h3>
                <p style="margin: 0; color: #3E4A57;" id="writing-timer-status"
                   aria-live="assertive" aria-atomic="true">${
                    T('writing.timer.submitting', "Sending your team's response…")}</p>
                <button type="button" id="writing-timer-dismiss" class="primary-btn"
                        style="margin-top: 16px; display: none;">${T('writing.timer.dismiss', 'OK')}</button>
            </div>
        `;
        notification.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(0, 0, 0, 0.7);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 10000;
        `;

        document.body.appendChild(notification);

        // Move focus into the overlay so a keyboard or screen-reader student
        // is actually inside the thing that is blocking them, and so the
        // Dismiss button — revealed later by settleExpiry — is one Tab away
        // rather than somewhere behind the scrim. Guarded for the stub DOMs.
        const card = typeof notification.querySelector === 'function'
            ? notification.querySelector('#writing-timer-card')
            : null;
        if (card && typeof card.focus === 'function') {
            try { card.focus(); } catch (e) { /* non-fatal */ }
        }

        // Remove after 2 seconds
        // No timer here any more. The overlay stays up until
        // settleExpiry() says what happened. If nothing ever calls it (a
        // handler that neither resolves nor throws — which should be
        // impossible, but a student stuck under a permanent modal is the worst
        // outcome available) the backstop below reports the honest thing and lets
        // them out.
        this._expiryNotice = notification;
        this._expiryBackstop = setTimeout(() => {
            this.settleExpiry(false, 'unknown');
        }, 20000);
    },

    /**
     * Record what the deadline actually did.
     *
     * @param {boolean} ok           did the work reach the study?
     * @param {string}  [reason]     'submitted' | 'inflight' | 'draft' |
     *                               'failed' | 'unknown'
     */
    settleExpiry(ok, reason) {
        const notification = this._expiryNotice;
        if (!notification) return;              // nothing open, or already settled
        this._expiryNotice = null;
        if (this._expiryBackstop) {
            clearTimeout(this._expiryBackstop);
            this._expiryBackstop = null;
        }
        const T = (k, d) => (window.i18nT ? window.i18nT(k, d) : d);
        const status = notification.querySelector('#writing-timer-status');
        const dismiss = notification.querySelector('#writing-timer-dismiss');
        const MESSAGES = {
            submitted: ['writing.timer.submitted', "Your team's response was sent."],
            inflight:  ['writing.timer.inflight', "Your team's response is being sent."],
            // The autosave DID happen here; what did not happen is the submit.
            draft:     ['writing.timer.draftOnly',
                        'Your work is saved on the device, but it was not sent as your team response.'],
            failed:    ['writing.timer.failed',
                        'Your response could NOT be sent. Tell your teacher before you continue.'],
            unknown:   ['writing.timer.unknown',
                        'We could not confirm your response was sent. Tell your teacher before you continue.'],
        };
        const key = MESSAGES[reason] ? reason : (ok ? 'submitted' : 'failed');
        if (status) status.textContent = T(MESSAGES[key][0], MESSAGES[key][1]);

        if (ok) {
            // Long enough to read, unlike the 2s it replaced.
            setTimeout(() => {
                notification.style.opacity = '0';
                notification.style.transition = 'opacity 0.3s';
                setTimeout(() => notification.remove(), 300);
            }, 4000);
            return;
        }
        // A failure does not disappear on its own. The student has to see it,
        // and dismissing is their acknowledgement.
        if (status) status.style.color = '#B3261E';
        if (dismiss) {
            dismiss.style.display = '';
            dismiss.addEventListener('click', () => notification.remove());
        } else {
            notification.remove();              // no button to offer: don't trap them
        }
    },

    /**
     * Default onExpire handler
     */
    defaultOnExpire(locationIndex) {
        // Auto-save draft
        if (window.app && typeof window.app.saveDraft === 'function') {
            window.app.saveDraft();
        }

        // Auto-advance to next location (or completion on the final one).
        if (window.app && typeof window.app.proceedAfterWriting === 'function') {
            setTimeout(() => {
                window.app.proceedAfterWriting();
            }, 2500); // Wait for notification to show
        }
    },

    /**
     * Stop the timer
     */
    /**
     * The writing task is OVER — submitted, or the student has moved on.
     * Drops the deadline, so the next visit to the same location starts fresh.
     */
    stop() {
        this.suspend();
        this.deadlineAt = null;
        this.deadlineLocation = null;
        this.deadlineScenario = null;
        this._clearDeadline();
    },

    /**
     * The deadline, kept where a page load can find it again.
     *
     * sessionStorage, not localStorage, and deliberately: a deadline belongs
     * to the current tab's lesson. Closing the tab ends the attempt, and the next
     * student on a shared classroom tablet must not inherit a countdown.
     * PhaseTimer's snapshot makes the same choice for the same reason.
     * @private
     */
    DEADLINE_KEY: 'marsvet-writing-deadline',

    /** @private */
    _persistDeadline() {
        try {
            sessionStorage.setItem(this.DEADLINE_KEY, JSON.stringify({
                deadlineAt: this.deadlineAt, locationIndex: this.deadlineLocation,
                scenarioId: this.deadlineScenario,
            }));
        } catch (e) { /* storage blocked — the deadline just won't survive a reload */ }
    },

    /** @private */
    _restoreDeadline() {
        if (typeof this.deadlineAt === 'number') return;   // memory wins; it is fresher
        try {
            const raw = sessionStorage.getItem(this.DEADLINE_KEY);
            if (!raw) return;
            const d = JSON.parse(raw);
            if (!d || typeof d.deadlineAt !== 'number') return;
            // Only a deadline still in the future is worth restoring: a spent
            // one would start the new task already expired.
            if (d.deadlineAt <= Date.now()) return;
            this.deadlineAt = d.deadlineAt;
            this.deadlineLocation = d.locationIndex;
            // A record written before the scenario key existed restores as
            // null, which start() then treats as a different scenario.
            this.deadlineScenario = d.scenarioId || null;
        } catch (e) { /* unreadable — start a fresh window */ }
    },

    /** @private */
    _clearDeadline() {
        try { sessionStorage.removeItem(this.DEADLINE_KEY); } catch (e) { /* nothing to do */ }
    },

    /**
     * The student has LEFT the writing screen but not finished the task.
     *
     * Tears down the interval and the UI (an interval ticking against a hidden
     * screen is a leak, and it kept firing warnings at nobody), while KEEPING
     * the deadline so returning resumes the same countdown rather than
     * restarting it.
     *
     * Separate from stop() on purpose: they answer different questions, and
     * collapsing them is what let "Back to Location" hand out a fresh limit.
     */
    suspend() {
        this.isRunning = false;
        this._twoMinWarningShown = false;
        this._thirtySecWarningShown = false;

        if (this.currentTimerId) {
            clearInterval(this.currentTimerId);
            this.currentTimerId = null;
        }

        // Remove timer UI
        if (this.timerElement && this.timerElement.parentElement) {
            this.timerElement.remove();
        }
        this.timerElement = null;
    },

    /**
     * Pause the timer
     */
    pause() {
        this.isRunning = false;
        if (this.timerElement) {
            this.timerElement.style.opacity = '0.5';
        }
    },

    /**
     * Resume the timer
     */
    resume() {
        this.isRunning = true;
        if (this.timerElement) {
            this.timerElement.style.opacity = '1';
        }
    },

    /**
     * Get remaining time
     */
    getRemaining() {
        if (!this.startTime || !this.timeLimit) return 0;
        return Math.max(0, this.timeLimit - (Date.now() - this.startTime));
    },

    /**
     * Format time for display
     */
    formatTime(ms) {
        const totalSeconds = Math.ceil(ms / 1000);
        const minutes = Math.floor(totalSeconds / 60);
        const seconds = totalSeconds % 60;
        return `${minutes}:${seconds.toString().padStart(2, '0')}`;
    },

    /**
     * Get time limit from scenario data
     */
    getTimeLimitForLocation(scenario, locationIndex) {
        if (!scenario || !scenario.locations) return this.defaultTimeLimit;

        const location = scenario.locations[locationIndex];
        if (!location || !location.writingTask) return this.defaultTimeLimit;

        // Convert minutes to milliseconds if specified
        const timeLimit = location.writingTask.timeLimit;
        if (timeLimit) {
            return timeLimit * 60 * 1000; // Assume timeLimit is in minutes
        }

        return this.defaultTimeLimit;
    }
};

// Initialize on load
document.addEventListener('DOMContentLoaded', () => {
    WritingTaskTimer.init();
});

// Export for use
window.WritingTaskTimer = WritingTaskTimer;
