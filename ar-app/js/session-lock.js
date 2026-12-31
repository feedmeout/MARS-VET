/**
 * MARS-VET Session Lock Module
 *
 * Student-side enforcement layer for research integrity:
 * - `canSubmit()` is the submit-time backstop app.js consults before any
 *   writing submission (app.js submitResponse); late attempts are logged
 *   (`logLateSubmissionAttempt`) and surfaced (`showLockedMessage`).
 * - The transactional pendingSubmissions window (Recorder submit → 30 s
 *   team-undo → commit) lives here too — see the section below.
 *
 * SESSION MODEL: the module FOLLOWS the hub/dashboard's `classSessions`
 * doc — the one session model students actually join (js/session-join.js
 * stores the linkage in localStorage `marsvet-active-class-session`).
 * The legacy `sessionControl` collection
 * (startSession/joinSession/lockSession + its 6-char codes) is retired:
 * nothing ever wrote it in production and nothing could join it, so that
 * whole surface has been removed. Entry/exit gating on the live session
 * (waiting room, drop-in, lock-out UX) is app.js's job
 * (_subscribeLiveSession/_onLiveSessionSnapshot); session-lock.js only tracks
 * the lock flag so the submit path stays blocked after lock-out.
 */

const SessionLock = {
    // State — currentSessionId is the joined classSessions doc id (from the
    // marsvet-active-class-session record), or null when the student never
    // joined by code (sandbox / roster-only entry).
    currentSessionId: null,
    isLocked: false,
    lockTime: null,
    isInitialized: false,

    // Firebase reference
    db: null,
    unsubscriber: null,
    // The onAuthStateChanged wait setupSessionListener may be parked
    // on, so a re-point (adoptSession) before the first auth tick cancels
    // it instead of letting two waits each attach a doc listener.
    _authUnsub: null,

    /**
     * Initialize the session lock module
     */
    async init() {
        // Try to get Firebase reference
        if (window.IS_FIREBASE_CONFIGURED && window.firebase) {
            try {
                this.db = MV.fb.ensure({ appCheck: true, onMissingConfig: 'throw' }).db;
            } catch (error) {
                console.warn('SessionLock: Firebase not available, using local mode');
            }
        }

        // Adopt the joined class session (if any)
        this.loadSessionState();

        // Follow the joined classSessions doc for lock/unlock state
        this.setupSessionListener();

        this.isInitialized = true;

        // A team listener app.js asked for before the database existed
        // (see initPendingSubmissionsListener) is armed now.
        const parked = this._pendingParkedCtx;
        if (parked) {
            this._pendingParkedCtx = null;
            if (this.db) this.initPendingSubmissionsListener(parked);
        }
    },

    /**
     * Check if submissions are allowed
     */
    canSubmit() {
        if (this.isLocked) {
            return {
                allowed: false,
                reason: 'Session has ended. Contact your teacher if you need to submit.',
                lockTime: this.lockTime
            };
        }

        return { allowed: true };
    },

    /**
     * Log late submission attempt (for research)
     */
    logLateSubmissionAttempt(submissionData) {
        const attemptData = {
            sessionId: this.currentSessionId,
            attemptTime: new Date().toISOString(),
            lockTime: this.lockTime,
            timeSinceLock: this.lockTime ? Date.now() - new Date(this.lockTime).getTime() : null,
            // The caller passes the fields below and they were dropped on the floor,
            // leaving a row that said "someone tried to submit late" without
            // saying to which location, in which scenario, or whether it was
            // the timer's own deadline capture rather than a student.
            locationIndex: (submissionData && typeof submissionData.locationIndex === 'number')
                ? submissionData.locationIndex : null,
            scenarioId: (submissionData && submissionData.scenarioId) || null,
            isAutoSubmit: !!(submissionData && submissionData.isAutoSubmit),
            dataPreview: submissionData ? {
                wordCount: submissionData.text?.split(/\s+/).length || 0,
                hasContent: !!submissionData.text?.trim()
            } : null
        };

        // Log to analytics
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('late_submission_attempt', attemptData);
        }

        // No separate localStorage copy. LA.logEvent already persists the
        // event and hands it to FirebaseService, whose offline queue is
        // restored on boot and drained on 'online'. The old
        // 'marsvet-late-attempts' array was write-only — nothing in the repo
        // ever read, drained or exported it — and its unguarded setItem could
        // throw QuotaExceededError out of the blocked-submit path, swallowing
        // the showLockedMessage() that tells the student what happened.
        // Devices that already accumulated one are cleared in loadSessionState.

        console.warn('Late submission attempt logged:', attemptData);
    },

    /**
     * Show session locked message to student
     */
    showLockedMessage() {
        if (document.getElementById('session-expired-modal')) return;

        const _t = (k, f) => (window.i18nT ? window.i18nT(k, f) : f);
        const modal = document.createElement('main');
        modal.id = 'session-locked-modal';
        modal.innerHTML = `
            <div class="session-locked-content">
                <h2 id="session-screen-heading"><span class="micon micon-lock" aria-hidden="true"></span> ${_t('sessionLock.title', 'Submissions unavailable')}</h2>
                <p>${_t('sessionLock.lockedBy', 'Your teacher has locked the session or the session has ended.')}</p>
                <p>${_t('sessionLock.noSubmissions', 'You cannot send a report right now.')}</p>
                ${this.lockTime ? `<p style="font-size: 0.85em; color: #3E4A57;">${_t('sessionLock.lockedAt', 'Locked at:')} ${new Date(this.lockTime).toLocaleTimeString(window.LoginI18n?.getLanguage?.() === 'el' ? 'el-GR' : 'en-GB', { hourCycle: 'h23' })}</p>` : ''}
                <p style="margin-top: 20px;"><strong>${_t('sessionLock.contactTeacher', 'If you need to submit, please contact your teacher.')}</strong></p>
                <button class="primary-btn" style="margin-top: 20px;" type="button">
                    ${_t('sessionLock.understood', 'Understood')}
                </button>
            </div>
        `;
        const restore = window.mvSessionScreen(modal);
        modal.querySelector('button').addEventListener('click', restore);
    },

    /**
     * Follow the joined `classSessions` doc (the hub/dashboard's one session
     * model) so a teacher-side Lock/Unlock/End reaches the submit-time
     * backstop here without a reload.
     *
     * Reads require request.auth != null (firestore.rules), and the module
     * initialises at DOMContentLoaded — often before any sign-in. Attach
     * once an auth user exists (never sign in from here: an anonymous
     * sign-in at boot could downgrade a real session). If no
     * user ever appears (sandbox / local mode) we simply never attach and
     * canSubmit stays permissive, same as before.
     *
     * No modal is shown on a lock flip on purpose: app.js's live-session
     * gate (_onLiveSessionSnapshot → _lockOutLiveSession) owns the
     * "session over" UX; the submit path shows showLockedMessage() itself
     * when a blocked submission is attempted.
     */
    setupSessionListener() {
        if (!this.db || !this.currentSessionId) return;

        // Clean up previous listener — and a previous call's pending auth
        // wait. init() runs at DOMContentLoaded, usually before sign-in, so
        // its subscribe is parked on the first auth tick; adoptSession()
        // arriving before that tick would park a SECOND one, and both
        // would fire together: the later assignment to this.unsubscriber
        // would overwrite the earlier without calling it, leaving a duplicate
        // classSessions listener nothing could ever detach.
        if (this.unsubscriber) {
            this.unsubscriber();
        }
        if (this._authUnsub) {
            this._authUnsub();
            this._authUnsub = null;
        }

        const subscribe = () => {
            this.unsubscriber = this.db.collection('classSessions')
                .doc(this.currentSessionId)
                .onSnapshot(doc => {
                    if (doc.exists) {
                        const data = doc.data();
                        // 'locked' and 'ended' both close submissions;
                        // 'active' (teacher unlock) reopens them.
                        this.isLocked = data.state === 'locked' || data.state === 'ended';
                        this.lockTime = data.lockedAt || data.endTime || null;
                        // Team Setup goes on with the class's week, not the lesson's.
                        if (data.state === 'ended') window.app?._onLinkedLessonEnded?.(doc.id);
                    }
                }, error => {
                    console.error('Session listener error:', error);
                });
        };

        if (window.firebase && firebase.auth) {
            const auth = firebase.auth();
            if (auth.currentUser) {
                subscribe();
            } else {
                const unsubAuth = auth.onAuthStateChanged(user => {
                    if (user) {
                        unsubAuth();
                        if (this._authUnsub === unsubAuth) this._authUnsub = null;
                        subscribe();
                    }
                });
                this._authUnsub = unsubAuth;
            }
        } else {
            subscribe();
        }
    },

    /**
     * Re-point the backstop at a newly admitted session, mid-page.
     *
     * init() reads the linkage record once, at DOMContentLoaded — which for
     * a fresh lesson is still the PREVIOUS session's record (nothing clears
     * it between lessons; the hub mints a NEW classSessions doc per Start,
     * so the old doc sits in state 'ended' forever). Left alone, the
     * module's listener stayed on that ended doc, isLocked stayed true, and
     * canSubmit() blocked every submission of the live lesson the student
     * had just been admitted to. app.js's admission path calls adoptSession right
     * after SessionJoin.linkFromLiveSession rewrites the record.
     *
     * The lock flags reset here rather than waiting for the new doc's
     * snapshot: the caller only announces a session it has just seen
     * ACTIVE, and a stale 'ended' flag surviving into the first submission
     * of the lesson is exactly the failure adoptSession exists to prevent.
     */
    adoptSession(sessionId) {
        if (!sessionId || sessionId === this.currentSessionId) return;
        this.currentSessionId = sessionId;
        this.isLocked = false;
        this.lockTime = null;
        this.setupSessionListener();
    },

    /**
     * Adopt the class session the student joined (session-join.js stores
     * the linkage in localStorage `marsvet-active-class-session`), the
     * REAL session identity — the listener above scopes to it. Lock
     * state is never restored from storage: it always
     * comes live from the classSessions doc, so a stale flag can't wedge a
     * device into a permanently locked state.
     */
    loadSessionState() {
        // One-time hygiene: drop the retired sessionControl-era record, and the
        // write-only late-attempt array deployed devices may have accumulated
        // (see logLateSubmissionAttempt).
        try { localStorage.removeItem('marsvet-session-lock'); } catch (e) { /* noop */ }
        try { localStorage.removeItem('marsvet-late-attempts'); } catch (e) { /* noop */ }
        try {
            const saved = localStorage.getItem('marsvet-active-class-session');
            if (saved) {
                const data = JSON.parse(saved);
                this.currentSessionId = data.sessionId || null;
            }
        } catch (e) {
            console.warn('Error loading session state:', e);
        }
    },

    // ====================================================================
    // TRANSACTIONAL PENDING SUBMIT (multi-device aware)
    // ====================================================================
    //
    // Replaces the immediate-commit-with-local-undo flow with a Firestore-
    // backed pending window. The Recorder confirms the .ms-submit-review
    // modal → we write a doc to `pendingSubmissions/{teamId__scenarioId__locN}`
    // with `status: "pending"` and `pendingUntilMs: Date.now() + 30000`.
    // All four teammates' devices receive the doc via the listener
    // initialised in `initPendingSubmissionsListener` and render the
    // .ms-review-undo strip via MarsStates.renderUndoStrip. Any teammate's
    // Undo runs a delete transaction (idempotent; loses race silently to
    // a concurrent commit). When the deadline passes, the first device
    // to notice runs a commit transaction that flips status to "final" —
    // the team-level analytics commit fires from that transaction winner.
    //
    // On listener start, rescue reports left pending when every tab closed.

    PENDING_WINDOW_MS: 30000,
    PENDING_COLLECTION: 'pendingSubmissions',
    _pendingListenerUnsub: null,
    _pendingListenerCtx: null,
    _pendingAuthUnsub: null,
    _pendingParkedCtx: null,

    /**
     * Build the deterministic doc id so resubmits to the same location
     * land on the same row (idempotent).
     */
    _pendingDocIdFor(teamId, scenarioId, locationIndex) {
        return `${teamId}__${scenarioId}__loc${locationIndex}`;
    },

    /**
     * Has the device's student withdrawn (or declined)?
     *
     * Reads the same two sources ConsentManager.isGuestMode() reads, directly,
     * because scene-viewer.html loads session-lock.js and NOT app.js — so asking
     * window.ConsentManager would answer "no objection" on the very surface
     * where most of a lesson happens.
     *
     * True only on a POSITIVE record of refusal. Absent or unreadable storage
     * is not a withdrawal, and must not be treated as one.
     * @private
     */
    _consentWithdrawn() {
        try {
            if (window.ConsentManager && typeof window.ConsentManager.isGuestMode === 'function') {
                return window.ConsentManager.isGuestMode() === true;
            }
            if (localStorage.getItem('marsvet_guest_mode') === 'true') return true;
            const raw = localStorage.getItem('marsvet_research_consent');
            if (!raw) return false;
            const c = JSON.parse(raw);
            return !!c && (c.declined === true || c.dataCollection === false);
        } catch (e) {
            return false;   // unknown is not refused
        }
    },

    /**
     * Recorder writes the pending submission doc on modal confirm.
     *
     * Resolves the docId on success. Resolves NULL — it never rejects — when
     * there is no Firestore handle, the student has withdrawn consent, a
     * required field is missing, or the set() itself fails. No pending doc
     * exists on any of those paths, so no listener echo will ever unlock the
     * Submit button: the caller (app.js submit path) treats a null
     * resolution exactly like a rejection and falls back to the local-only
     * undo strip.
     */
    async writePendingSubmission(data) {
        if (!this.db) return null;
        // The one writer that asked nobody.
        //
        // The writer holds a raw firestore handle taken in init() and consults
        // neither ConsentManager nor FirebaseService's guest gate, and the
        // caller in app.js guards only on teamId && studentId &&
        // currentScenario — none of which a withdrawal clears, because
        // withdrawal repaints the landing screen rather than reloading the
        // page. So a student who withdrew MID-LESSON kept writing their own
        // report text, their word counts and their S### to Firestore, and the
        // pendingSubmissions rule (create on shape alone, no auth) did not
        // stop it either. Six-week protocols have to survive a withdrawal in
        // week three; the pending-submission path did not.
        //
        // Fails CLOSED on consent and OPEN on not knowing: on a page where
        // ConsentManager is absent the check cannot tell a withdrawal from a
        // normal lesson, and refusing there would break the team's undo
        // window for students who never withdrew anything.
        if (this._consentWithdrawn()) {
            console.warn('[SessionLock] pending submission refused — consent withdrawn');
            return null;
        }
        if (!data || !data.teamId || !data.scenarioId || data.locationIndex == null) {
            console.warn('[SessionLock] writePendingSubmission: missing required fields');
            return null;
        }
        const id = this._pendingDocIdFor(data.teamId, data.scenarioId, data.locationIndex);
        const now = Date.now();
        const doc = {
            teamId: data.teamId,
            recorderStudentId: data.recorderStudentId || null,
            // Which role actually pressed Submit.
            //
            // The doc carried who (recorderStudentId) but never what seat
            // they were in, so the undo strip on every teammate's device —
            // and on the submitter's own — had nothing to read and labelled
            // itself from the LOCAL role instead. A team using the
            // no-Recorder fallback was told "Recorder submitted" by a
            // Recorder who is absent by construction.
            //
            // The name is deliberately not `recorderRole`: the whole point is
            // that the submitter is not always the Recorder.
            submittedByRole: (data.submittedByRole || '').toString().toLowerCase().slice(0, 40) || null,
            scenarioId: data.scenarioId,
            locationIndex: data.locationIndex,
            responseText: data.responseText || '',
            // Student-typed content only (no template prose) — the finalize
            // winner feeds userText to the analytics so vocabulary/word metrics
            // reflect what the team actually wrote.
            userText: data.userText || '',
            wordCount: data.wordCount || 0,
            timeSpentSec: data.timeSpentSec || 0,
            vocabUsed: data.vocabUsed || [],
            recordedAt: firebase.firestore.FieldValue.serverTimestamp(),
            // The writer's local deadline before the server confirms.
            pendingUntilMs: now + this.PENDING_WINDOW_MS,
            status: 'pending',
            version: data.version ?? now
        };
        // The lesson whose seat record names the writer (firestore.rules, currentReportWriter).
        if (data.sessionId) doc.sessionId = data.sessionId;
        try {
            await this.db.collection(this.PENDING_COLLECTION).doc(id).set(doc);
            return id;
        } catch (err) {
            console.error('[SessionLock] writePendingSubmission failed:', err);
            return null;
        }
    },

    /**
     * Any teammate (any role) taps Undo. Transaction-guarded so a race
     * with the commit transaction can't double-process. Logs undoneByRole
     * for research analytics even though the doc itself is deleted.
     */
    async undoSubmission(docId, undoneByRole, expectedVersion, again = false) {
        if (!this.db || !docId) return { undone: false, reason: 'no-db' };
        const ref = this.db.collection(this.PENDING_COLLECTION).doc(docId);
        try {
            const result = await this.db.runTransaction(async (tx) => {
                const snap = await tx.get(ref);
                if (!snap.exists) return { undone: false, reason: 'already-deleted' };
                const data = snap.data();
                if (data.status !== 'pending') return { undone: false, reason: 'already-final' };
                if (data.version !== expectedVersion) return { undone: false, reason: 'replaced' };
                tx.delete(ref);
                return { undone: true, data };
            });
            // One Undo is one event, also where the same version had come back.
            if (result.undone && !again && window.LA && typeof window.LA.logEvent === 'function') {
                window.LA.logEvent('writing_submission_undone_by_team', {
                    pendingSubmissionId: docId,
                    undoneByRole: undoneByRole || 'unknown',
                    locationIndex: result.data ? result.data.locationIndex : null,
                    scenarioId: result.data ? result.data.scenarioId : null,
                    recorderStudentId: result.data ? result.data.recorderStudentId : null,
                    timestamp: new Date().toISOString()
                });
            }
            return result;
        } catch (err) {
            console.error('[SessionLock] undoSubmission failed:', err);
            return { undone: false, reason: 'error', error: err };
        }
    },

    /**
     * Commit transaction: the first device to notice pendingUntilMs has
     * passed runs the commit. Re-reads inside the txn so two devices can't both
     * flip; only the winner's transaction commits.
     */
    async commitSubmission(docId, expectedVersion) {
        if (!this.db || !docId) return { committed: false, reason: 'no-db' };
        // A device whose student has withdrawn (or declined) does not commit.
        // The winner is the one device that records the report
        // (app.js _onPendingSubmissionFinalized), and this device cannot
        // record, so a win here would leave the report final and recorded
        // nowhere. Refused, the report stays pending for a consenting
        // teammate's timer, or for the rescue on the next load of a team
        // device, which commits and records it. Covers both callers: the
        // timer in app.js and the rescue in the listener below.
        if (this._consentWithdrawn()) return { committed: false, reason: 'consent-withdrawn' };
        const ref = this.db.collection(this.PENDING_COLLECTION).doc(docId);
        const owner = this._pendingListenerCtx;
        const myStudentId = this._pendingListenerCtx ? this._pendingListenerCtx.studentId : 'unknown';
        this._noteFinalizing(docId, expectedVersion);
        try {
            return await this.db.runTransaction(async (tx) => {
                const snap = await tx.get(ref);
                if (!snap.exists) return { committed: false, reason: 'already-deleted' };
                const data = snap.data();
                if (data.status !== 'pending') return { committed: false, reason: 'already-final' };
                if (data.version !== expectedVersion) return { committed: false, reason: 'replaced' };
                tx.update(ref, {
                    status: 'final',
                    finalizedAt: firebase.firestore.FieldValue.serverTimestamp(),
                    finalizedBy: myStudentId
                });
                return { committed: true, data };
            });
        } catch (err) {
            console.error('[SessionLock] commitSubmission failed:', err);
            if (err?.code === 'resource-exhausted') window.OfflineManager?.limitReached?.();
            if (owner && this._pendingListenerCtx === owner &&
                ['unavailable', 'deadline-exceeded', 'aborted', 'resource-exhausted'].includes(err?.code)) {
                this._retryCommit(docId, expectedVersion, err.code === 'resource-exhausted' ? 120000 : 10000);
            }
            return { committed: false, reason: 'error', error: err };
        }
    },

    // Transactions do not queue offline. Retry the same version on return.
    // At the database's daily limit the wait is longer: each try also reads.
    _retryCommit(docId, version, wait) {
        const waiting = this._commitRetries || (this._commitRetries = new Map());
        waiting.get(docId)?.();
        let timer;
        const cancel = () => {
            clearTimeout(timer);
            window.removeEventListener('online', retry);
            waiting.delete(docId);
        };
        const retry = () => {
            cancel();
            this.commitSubmission(docId, version);
        };
        waiting.set(docId, cancel);
        if (navigator.onLine === false) window.addEventListener('online', retry);
        else timer = setTimeout(retry, wait);
    },

    /**
     * Did this device make the report final? `finalizedBy` names the student,
     * who may be on another device today; the one device that tried and won
     * records the report (app.js _onPendingSubmissionFinalized). Kept on the
     * device before the transaction starts, so that a tab closed right after
     * it still records the report on its next load.
     */
    finalizedHere(docId, version) {
        return this._finalizing().includes(docId + '@' + version);
    },

    _finalizing() {
        let kept = [];
        try { kept = JSON.parse(localStorage.getItem('marsvet-finalizing') || '[]'); } catch (_) { /* the memory copy serves */ }
        return (Array.isArray(kept) ? kept : []).concat(this._finalizingNow || []);
    },

    _noteFinalizing(docId, version) {
        const all = [...new Set(this._finalizing().concat(docId + '@' + version))].slice(-100);
        this._finalizingNow = all;
        try { localStorage.setItem('marsvet-finalizing', JSON.stringify(all)); } catch (_) { /* quota */ }
    },

    // Measure a reload from this phone's first sight of this version.
    // Allow five minutes of clock drift before rescuing an unseen report.
    _undoRemaining(docId, data, live) {
        const now = Date.now();
        const key = 'marsvet-undo-' + docId;
        const span = this.PENDING_WINDOW_MS;
        try {
            const seen = JSON.parse(localStorage.getItem(key) || 'null');
            // A jump of several minutes can be a phone correcting its clock.
            if (seen && seen.version === data.version && Math.abs(seen.until - now) <= span) {
                return Math.max(0, seen.until - now);
            }
        } catch (e) { /* first sight */ }
        let left = span;
        if (!live) {
            const recorded = data.recordedAt?.toMillis?.();
            if (recorded) {
                if (now - recorded >= span + 5 * 60000) return 0;
            } else if (typeof data.pendingUntilMs === 'number') {
                left = Math.max(0, Math.min(span, data.pendingUntilMs - now));
            }
        }
        try { localStorage.setItem(key, JSON.stringify({ version: data.version, until: now + left })); }
        catch (e) { /* this page still has its timer */ }
        return left;
    },

    /**
     * Per-team listener. Reacts to all pending submission docs for the
     * student's team. Callbacks:
     *   - onPending(docId, data)  — doc with status='pending' appeared/updated
     *   - onFinal(docId, data)    — status flipped to 'final' (commit winner's txn)
     *   - onRemoved(docId, last)  — doc deleted (Undo by anyone)
     *
     * Also recovers pending reports when all tabs close during Undo.
     */
    initPendingSubmissionsListener(ctx) {
        if (!ctx || !ctx.teamId) return false;
        this.teardownPendingListener();
        this._pendingListenerCtx = ctx;
        this._pendingRead = false;
        // Armed late rather than skipped. app.js boots at readyState
        // 'interactive', before this module's DOMContentLoaded init() has its
        // database, so a returning student (every reload, every return from
        // AR View) asked for the listener while this.db was still null and
        // the old guard dropped the request: no teammate undo strip, the
        // Submit button stayed grey, and a report stayed 'pending' instead
        // of turning final after 30 s. The request is kept and init() arms
        // it. With no database at all (local mode) nothing is armed, as before.
        if (!this.db) {
            if (this.isInitialized) { this._pendingListenerCtx = null; return false; }
            this._pendingParkedCtx = ctx;
            return true;
        }
        // The query needs the restored user (firestore.rules: list on
        // pendingSubmissions is for the team's roster), and Firestore cancels
        // a refused listener for good, so wait for the user as
        // setupSessionListener does. Never sign in from here.
        if (window.firebase && typeof firebase.auth === 'function' && !firebase.auth().currentUser) {
            let stop = null;
            stop = firebase.auth().onAuthStateChanged((user) => {
                if (!user || !stop || this._pendingAuthUnsub !== stop) return;
                this._pendingAuthUnsub = null;
                try { stop(); } catch (_) { /* noop */ }
                if (this._pendingListenerCtx === ctx) this.initPendingSubmissionsListener(ctx);
            });
            this._pendingAuthUnsub = stop;
            return true;
        }
        const cb = (ctx.callbacks || {});
        // Only the first snapshot rescues abandoned reports.
        let initialSnapshotDone = false;
        // Team-wide on purpose, with no time bound. The initial snapshot is
        // not just the live 30 s window: it is the rescue of a doc left
        // 'pending' by a lesson whose tabs all closed inside the window
        // (found on the team's next load, often a week later — the commit is
        // what records the writing_submission), and its 'final' replay
        // re-stashes the team's text for a device that missed the finalize
        // and retries an unrecorded submission event. A bound on recency
        // would drop all three. The set is small and bounded anyway: doc ids
        // are deterministic (_pendingDocIdFor), one per team x scenario x
        // location, and the query is identical on every arm, which lets the
        // SDK resume a re-arm from its persisted resume token instead of
        // starting a fresh query.
        this._pendingListenerUnsub = this.db.collection(this.PENDING_COLLECTION)
            .where('teamId', '==', ctx.teamId)
            .onSnapshot(
                (snap) => {
                    const isInitial = !initialSnapshotDone;
                    initialSnapshotDone = true;
                    snap.docChanges().forEach((change) => {
                        const data = change.doc.data();
                        const docId = change.doc.id;
                        if (change.type === 'removed' || data.status === 'final') this._commitRetries?.get(docId)?.();
                        if (change.type === 'added' || change.type === 'modified') {
                            if (data.status === 'pending') {
                                const remainingMs = this._undoRemaining(docId, data, !isInitial);
                                if (typeof cb.onPending === 'function') cb.onPending(docId, data, { isLive: !isInitial, remainingMs });
                                if (isInitial && remainingMs === 0) {
                                    this.commitSubmission(docId, data.version).catch(() => { /* noop */ });
                                }
                            } else if (data.status === 'final') {
                                if (typeof cb.onFinal === 'function') cb.onFinal(docId, data);
                            }
                        } else if (change.type === 'removed') {
                            if (typeof cb.onRemoved === 'function') cb.onRemoved(docId, data);
                        }
                    });
                    if (isInitial) this._notePendingRead();
                },
                (err) => {
                    console.warn('[SessionLock] pending listener error:', err);
                    this._notePendingRead();
                }
            );
        return true;
    },

    /**
     * The first snapshot tells the app which reports the team sent itself. Has
     * it still to come? False too where no listener was asked for.
     */
    pendingUnread() {
        return !!this._pendingListenerCtx && !this._pendingRead;
    },

    /** Resolves when it has come, or after `wait` ms without it. */
    whenPendingRead(wait) {
        if (!this.pendingUnread()) return Promise.resolve();
        return new Promise((done) => {
            this._pendingWaiting = (this._pendingWaiting || []).concat(done);
            setTimeout(done, wait);
        });
    },

    _notePendingRead() {
        this._pendingRead = true;
        (this._pendingWaiting || []).splice(0).forEach((done) => done());
    },

    teardownPendingListener() {
        this._commitRetries?.forEach(cancel => cancel());
        if (typeof this._pendingListenerUnsub === 'function') {
            try { this._pendingListenerUnsub(); } catch (_) { /* noop */ }
        }
        if (typeof this._pendingAuthUnsub === 'function') {
            try { this._pendingAuthUnsub(); } catch (_) { /* noop */ }
        }
        this._pendingListenerUnsub = null;
        this._pendingAuthUnsub = null;
        this._pendingParkedCtx = null;
        this._pendingListenerCtx = null;
    }
};

// Initialize on load
document.addEventListener('DOMContentLoaded', () => {
    SessionLock.init();
});

// Export for use
window.SessionLock = SessionLock;
