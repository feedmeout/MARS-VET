/**
 * MARS-VET AR Learning App
 * Mobile Augmented Reality for Storytelling in Vocational Education
 */

// "several classes claim the student", as distinct from "no class does".
// A unique object rather than null or false: the two cases need OPPOSITE
// handling ("no match" waits quietly, "several matches" must speak up), and
// collapsing them into one falsy value is how an arbitrary placement stayed
// silent.
const AMBIGUOUS = Object.freeze({ rosterPlacement: 'ambiguous' });

// ==========================================
// RESEARCH CONSENT MANAGEMENT
// ==========================================

const ConsentManager = {
    STORAGE_KEY: 'marsvet_research_consent',
    GUEST_MODE_KEY: 'marsvet_guest_mode',

    /**
     * Check if user has already given consent
     */
    hasConsent() {
        const consent = this.getStoredConsent();
        return consent && consent.dataCollection === true;
    },

    /**
     * Check if the current user is in guest mode (declined consent).
     * The method is the single source of truth for guest mode across all modules.
     * @returns {boolean} true if user is a guest (no data collection)
     */
    isGuestMode() {
        // js/guest-mode.js holds the rule, so the pages that do not load
        // app.js can ask the same question and get the same answer. The
        // inline copy stays only as a load-order floor.
        if (typeof window.MARSVET_isGuestMode === 'function') {
            return window.MARSVET_isGuestMode();
        }
        // Check dedicated guest mode flag first (fast path)
        if (localStorage.getItem(this.GUEST_MODE_KEY) === 'true') {
            return true;
        }
        // Fall back to checking stored consent
        const consent = this.getStoredConsent();
        if (consent && (consent.declined === true || consent.dataCollection === false)) {
            return true;
        }
        return false;
    },

    /**
     * Get stored consent data
     */
    getStoredConsent() {
        try {
            const stored = localStorage.getItem(this.STORAGE_KEY);
            return stored ? JSON.parse(stored) : null;
        } catch (e) {
            return null;
        }
    },

    /**
     * Store consent choices
     */
    storeConsent(consentData) {
        const data = {
            ...consentData,
            timestamp: new Date().toISOString(),
            version: '1.0',
            noticeVersion: (window.ConsentRecord && window.ConsentRecord.NOTICE_VERSION) || null
        };
        localStorage.setItem(this.STORAGE_KEY, JSON.stringify(data));

        // Set or clear guest mode flag
        if (data.declined || !data.dataCollection) {
            localStorage.setItem(this.GUEST_MODE_KEY, 'true');
        } else {
            localStorage.removeItem(this.GUEST_MODE_KEY);
        }

        // The account keeps the choice too, so a refusal reaches the
        // student's other devices (js/consent-record.js).
        if (window.ConsentRecord) window.ConsentRecord.noteLocalChange();

        return data;
    },

    /**
     * Every id the CURRENT DEVICE has stamped onto research data, as a Set.
     *
     * Exactly the id space revokeConsent already files erasure requests for
     * (PseudonymisedIds.getDeviceStudentIds — deliberately narrow, see its
     * header: it excludes other students who have used the same kiosk), plus
     * the forward mapping each of those ids resolves to.
     *
     * The forward hop covers mapping stores written by builds before
     * adoptStudentId kept the identity mapping: there the two shared queues
     * stamped DIFFERENT codes for the same person. research-questionnaire.html
     * writes `studentId = marsvet-participant-id` (the S###) directly, while
     * paper-micro-survey.js writes
     * `getStudentPseudoId(marsvet-participant-id)` — and with no identity
     * entry for a roster-adopted S###, that minted a device-local second
     * code. The live module returns a final S### (or a provisional) unchanged,
     * so on a store written since the fix the hop resolves an id to itself;
     * on an older store it is what keeps the paper micro-survey rows filed
     * under the second code from being left behind.
     *
     * Read out of the stored map rather than through getStudentPseudoId(),
     * which MINTS a new id when the mapping is absent — allocating a fresh
     * research code in the middle of a withdrawal is the opposite of what
     * the method is for.
     * @private
     */
    _deviceResearchIds() {
        const ids = new Set();
        const add = (v) => { if (typeof v === 'string' && v.trim()) ids.add(v.trim()); };
        const seeds = [];
        try {
            seeds.push(localStorage.getItem('marsvet-participant-id'));
            seeds.push(localStorage.getItem('marsvet-student-id'));
            seeds.push((window.LA && window.LA.participantId) || null);
        } catch (e) { /* storage unavailable — the seeds stay empty */ }
        try {
            if (window.PseudonymisedIds &&
                typeof window.PseudonymisedIds.getDeviceStudentIds === 'function') {
                window.PseudonymisedIds.getDeviceStudentIds(seeds).forEach(add);
            }
        } catch (e) { /* fall back to the raw seeds below */ }
        // getDeviceStudentIds shape-guards its output, so a device whose
        // mapping store is unreadable would return nothing at all. The raw
        // participant id is still the current student's, and still better than
        // matching nobody.
        seeds.forEach(add);
        if (ids.size === 0) return ids;

        try {
            const raw = localStorage.getItem('marsvet_pseudonymised_ids');
            const map = raw ? JSON.parse(raw) : null;
            const students = (map && map.students) || null;
            if (students) {
                Array.from(ids).forEach((id) => add(students[id]));
            }
        } catch (e) { /* no forward map — the direct ids still apply */ }
        return ids;
    },

    /**
     * Remove the CURRENT student's entries from the two shared offline buffers,
     * leaving their classmates' alone. Called by revokeConsent BEFORE the
     * sweep (which now preserves both keys wholesale) and before the sweep
     * deletes marsvet-participant-id, which is what the ownership test reads.
     * @private
     */
    _dropOwnEntriesFromSharedQueues() {
        const mine = this._deviceResearchIds();
        // Nothing to match on. Dropping the queues anyway would take the
        // classmates' answers with them, which the method exists to prevent.
        if (mine.size === 0) return;
        const owns = (entry) => !!entry && typeof entry === 'object' &&
            mine.has(entry.studentId);
        const filter = (key) => {
            try {
                const raw = localStorage.getItem(key);
                if (!raw) return;
                const arr = JSON.parse(raw);
                if (!Array.isArray(arr)) return;
                const kept = arr.filter((entry) => !owns(entry));
                if (kept.length === arr.length) return;
                localStorage.setItem(key, JSON.stringify(kept));
            } catch (e) { /* a queue we cannot parse is one we must not destroy */ }
        };
        // Both queues name the field `studentId`; see _deviceResearchIds for
        // why the VALUES differ between them.
        filter('marsvet_questionnaire_queue');
        filter('marsvet-paper-micro-surveys');
    },

    /**
     * Revoke consent and transition to guest mode.
     * Stops all data collection going forward and optionally deletes previously collected data.
     * @param {boolean} clearData - If true, delete all previously collected analytics data
     */
    async revokeConsent(clearData = false) {
        // Set guest mode flag FIRST to immediately block all analytics.
        // Kept first deliberately: moving it after the awaited filing
        // below would leave a window where analytics still run. DataErasure
        // signs in on its own rather than via FirebaseService.ensureAuth(),
        // which returns null once the flag is set.
        try { localStorage.setItem(this.GUEST_MODE_KEY, 'true'); } catch (_) {
            if (window.FirebaseService) window.FirebaseService.guestMode = true;
        }

        // Update stored consent to reflect revocation
        const previousConsent = this.getStoredConsent();
        const revocationRecord = {
            dataCollection: false,
            anonymizedPublication: false,
            declined: true,
            revoked: true,
            revokedAt: new Date().toISOString(),
            previousConsentTimestamp: previousConsent ? previousConsent.timestamp : null,
            timestamp: new Date().toISOString(),
            version: '1.0'
        };
        try { localStorage.setItem(this.STORAGE_KEY, JSON.stringify(revocationRecord)); } catch (_) {
            try { localStorage.setItem(this.STORAGE_KEY, '{"dataCollection":false,"declined":true,"revoked":true}'); } catch (_) {}
        }

        // Immediately disable all analytics modules
        if (window.LA) {
            window.LA.isActive = false;
        }

        if (clearData) {
            // File the server-side deletion request FIRST — before the local wipe
            // below — while the participant id still exists in localStorage. The
            // admin processor (scripts/process-deletion-requests.mjs)
            // cascade-deletes the user's events, sessions, surveys and pseudonym
            // mapping by that id. See ar-app/js/data-erasure.js.
            if (window.DataErasure) {
                try {
                    // The identifier actually stamped onto events/sessions is
                    // the LA module's spec-format participantId (kept at
                    // localStorage 'marsvet-participant-id'). The previous
                    // code called PseudonymisedIds.getCurrent(), which does
                    // not exist — so every erasure request was filed with
                    // pseudonym:null and the server-side cascade had nothing
                    // to delete by.
                    const pseudonym = (window.LA && window.LA.participantId) ||
                        localStorage.getItem('marsvet-participant-id') || null;
                    const authUid = (window.firebase && window.firebase.auth && window.firebase.auth().currentUser && window.firebase.auth().currentUser.uid) || null;

                    // One id was not enough. A device that could not
                    // reach the central reservation logs events and sessions
                    // under a PROVISIONAL id ("S001-k3f9x2q"); when the
                    // reservation lands, the live participantId becomes the
                    // final S### but the docs already written keep the
                    // provisional. Filing only the final id meant the
                    // cascade's `where participantId == 'S005'` never matched
                    // the provisional-era rows, and they survived an erasure
                    // the student had asked for and been told was done.
                    //
                    // One request PER id, rather than an `aliases` array: the
                    // deletionRequests rule key-locks the document shape and
                    // the admin processor already cascades a single pseudonym
                    // correctly, so filing per id needs no rules change and no
                    // processor change to take effect.
                    let ids = [];
                    try {
                        ids = (window.PseudonymisedIds &&
                            typeof window.PseudonymisedIds.getDeviceStudentIds === 'function')
                            ? window.PseudonymisedIds.getDeviceStudentIds([
                                pseudonym,
                                localStorage.getItem('marsvet-participant-id'),
                            ])
                            : [];
                    } catch (_) { ids = []; }
                    // Never file NOTHING: if the id space is unreadable, the
                    // single participantId (and the uid) is still better than
                    // an unfiled request.
                    if (ids.length === 0 && pseudonym) ids = [pseudonym];

                    // AWAITED. Fire-and-forget raced the sweep below:
                    // the request resolved (or fell back to the local queue)
                    // after localStorage had already been wiped, and if the
                    // student closed the tab first it was never written at
                    // all. Awaiting makes "filed or durably queued" true
                    // before anything is deleted.
                    //
                    // authUid goes on EVERY request, not just the first: the
                    // uid cascade is idempotent (the second run finds nothing
                    // left), and repeating it means a partial failure cannot
                    // lose the account-level erasure along with one id.
                    const results = [];
                    for (const id of (ids.length ? ids : [null])) {
                        results.push(await window.DataErasure.fileRequest({
                            pseudonym: id, authUid,
                        }));
                    }
                    if (!results.every((r) => r.requestId || r.queued === true)) return false;
                } catch (err) {
                    console.warn('[ConsentManager] Could not initiate erasure request:', err);
                    return false;
                }
            } else {
                console.warn('[ConsentManager] window.DataErasure not loaded; deletion request not filed');
                return false;
            }

            // Then remove every LOCAL trace of the participant. Sweep the whole
            // keyspace (not a fixed list) so data written by other modules is cleared
            // too: the pseudonym↔team↔class linkage map (marsvet_pseudonymised_ids),
            // participant/student id, condition, team membership, written responses,
            // session/progress, vocab & hotspot state, and all la_* analytics. Without
            // the sweep, the "delete my data" control left the on-device re-identification
            // map and the learner's responses behind. Preserve only the withdrawal
            // record (proves the erasure was honoured) and the guest-mode flag (keeps
            // collection off without re-prompting). The server cascade above handles
            // the synced copy.
            // marsvet-erasure-queue is preserved: it matches ^marsvet, but it can hold
            // the only copy of a withdrawal that has not reached the server, so the
            // sweep below must not delete it. firebase-config preserves it in the
            // device-handover sweep for the same reason; that sweep stays separate on
            // purpose (it clears the consent record, the withdrawal sweep keeps it), so
            // the key is listed in both.
            // Two shared buffers that hold other students' only copy.
            //
            // The sweep below matches ^marsvet, which takes
            // marsvet_questionnaire_queue (a T1/T2/T3 wave submitted on dropped
            // wifi lives ONLY here until it flushes) and
            // marsvet-paper-micro-surveys (whose own header says "localStorage
            // is the RECORD: if that write fails the answer does not exist
            // anywhere"). Both are arrays spanning STUDENTS on a shared
            // classroom tablet, so one student's "delete my data" must not destroy
            // another student's un-transmitted S-FLCAS / WTC answers.
            // firebase-config.js's device-handover sweep preserves the same two keys.
            //
            // Preserved but FILTERED, not blanket-kept: every entry carries its
            // own author, so the withdrawing student's entries still go and their
            // classmates' stay. marsvet-fb-offline-
            // queue is deliberately NOT preserved: that is the withdrawing student's own
            // analytics awaiting retry, and deleting it is the point.
            this._dropOwnEntriesFromSharedQueues();
            const preserve = new Set([this.STORAGE_KEY, this.GUEST_MODE_KEY, 'marsvet-erasure-queue',
                'marsvet_questionnaire_queue', 'marsvet-paper-micro-surveys', 'marsvet_consent_sync']);
            Object.keys(localStorage).forEach((k) => {
                if (preserve.has(k)) return;
                // Match every app-owned prefix. NOTE the bare `mvet:` family
                // (ar-hotspots.js `mvet:tapped:<scenario>::<location>`) — it is
                // NOT `marsvet`, so it needs its own pattern: the learner's
                // observation marks (the green ✓ / "N/N observed") must not survive a
                // "delete my data".
                // `leaderboard_snapshot_<week>__<team>` (the weekly standings
                // freeze: team name, scores, rank, neighbours) is the other
                // app-owned family outside the marsvet prefix; the handover
                // sweep in firebase-config.js already names it.
                if (/^marsvet|^mars-vet|^mvet[:_-]|^la[_-]|^leaderboard_snapshot_/i.test(k)) {
                    localStorage.removeItem(k);
                }
            });
            sessionStorage.clear();
        }

        // The sweep above clears localStorage, but a module holding its
        // own in-memory copy writes it straight back. RoleCompliance did
        // exactly that: setRole() -> saveState() on the next tap of Write
        // restored the entire pre-withdrawal action log. saveState() now
        // refuses in guest mode, which stops the RE-persist — but refusing to
        // re-persist is not deletion. The live copy has to go too, or the
        // student's actions are still sitting in memory, readable, one bug
        // away from being written somewhere else.
        try {
            if (window.RoleCompliance && typeof window.RoleCompliance.clearState === 'function') {
                window.RoleCompliance.clearState();
            }
        } catch (e) { /* best-effort: never block a withdrawal */ }

        // The account keeps the withdrawal, so it stops collection on the
        // student's other devices too (js/consent-record.js).
        try {
            if (window.ConsentRecord) window.ConsentRecord.noteLocalChange();
        } catch (e) { /* best-effort: never block a withdrawal */ }
        return true;
    },

    /**
     * Initialize consent screen handlers
     */
    initConsentScreen() {
        const dataCheckbox = document.getElementById('consent-data-collection');
        const pubCheckbox = document.getElementById('consent-anonymized-publication');
        const acceptBtn = document.getElementById('consent-accept-btn');

        if (!dataCheckbox || !pubCheckbox || !acceptBtn) return;

        // Enable accept button only when required checkboxes are checked
        const updateAcceptButton = () => {
            acceptBtn.disabled = !(dataCheckbox.checked && pubCheckbox.checked);
        };

        dataCheckbox.addEventListener('change', updateAcceptButton);
        pubCheckbox.addEventListener('change', updateAcceptButton);
        // Sync to the CURRENT checkbox state on init and on every show. Safari's
        // back-forward cache restores the page (and the already-ticked boxes)
        // WITHOUT firing 'change', which left "I Agree & Continue" stuck disabled
        // after navigating Back here — the "grayed out, can't get back in" trap.
        // Re-evaluating on load + pageshow unsticks it.
        updateAcceptButton();
        window.addEventListener('pageshow', updateAcceptButton);
    }
};

/**
 * Accept consent and proceed to app.
 * Also handles transition from guest mode to consented mode.
 */
function acceptConsent() {
    const dataCollection = document.getElementById('consent-data-collection').checked;
    const publication = document.getElementById('consent-anonymized-publication').checked;

    if (!dataCollection || !publication) {
        mvAlert(window.i18nT('consent.required.alert', 'Please check the required consent boxes to continue.'));
        return;
    }

    // Store consent (also clears guest mode flag)
    ConsentManager.storeConsent({
        dataCollection: true,
        anonymizedPublication: true
    });

    // Re-enable Firebase writes (in case transitioning from guest mode)
    if (window.FirebaseService) {
        window.FirebaseService.guestMode = false;
    }

    // Spec-format pseudonymised IDs: mint the participant's S### at the
    // exact moment of first consent and persist the full mapping table to
    // Firestore BEFORE any event is logged, which guarantees T1/T2/T3 survey
    // joins without an external mapping file.
    if (window.PseudonymisedIds) {
        try {
            if (window.LA && typeof window.LA.ensurePseudonymisedId === 'function') {
                window.LA.ensurePseudonymisedId();
            }
            // Fire-and-forget: do not block the UI transition on the write.
            // Ensure an anonymous auth session exists FIRST — the
            // pseudonymised_ids rules require request.auth != null for the
            // create/update, and without the session the write was denied.
            Promise.resolve(
                window.FirebaseService && window.FirebaseService.ensureAuth
                    ? window.FirebaseService.ensureAuth()
                    : null
            ).then(() => window.PseudonymisedIds.persistAllMappingsToFirestore());
        } catch (e) {
            console.warn('[ConsentManager] Pseudonymised ID mint/persist failed:', e);
        }
    }

    // Hide consent screen, show landing screen
    document.getElementById('consent-screen').classList.remove('active');
    document.getElementById('landing-screen').classList.add('active');

    // Update consent management UI
    updateConsentManagementUI();

    // Consent granted → no longer a guest: restore the roster-placement copy
    // and re-gate Start on a verified team.
    if (window.app) window.app.refreshGuestLandingState();

    // first-time student tour. Fire it after the landing
    // screen is in the DOM and visible. maybeStartTour gates on the
    // localStorage "seen" flag so the tour only runs once per device.
    maybeStartTour();
}

/**
 * thin i18n adapter the MarsTour controller calls with
 * (key, fallback). The LoginI18n lookup session-resume.js / ms-states.js
 * use (MV.i18n.makeT, js/shared/mv-core.js), so EN/EL strings come through
 * the same translation file: the entry in LoginI18n's language, its English
 * when that is null or undefined, and for a key the map lacks the fallback,
 * or the key itself when there is none.
 */
window.i18nT = function (key, fallback) {
    return MV.i18n.makeT(MV.i18n.loginMap, {
        lang: MV.i18n.loginLang,
        onMissingKey: MV.i18n.keyIfNoFallback,
    })(key, fallback);
};

/**
 * Was the page loaded holding a SAVED LOCAL TIMER whose window had already
 * elapsed — i.e. a COLD RETURN (the tab was closed before the deadline)?
 *
 * Read at parse time, on purpose. session-timer.js runs its init() on
 * DOMContentLoaded, and the moment it sees a stale saved timer it routes to
 * handleStaleSessionOnLoad() → stop() → the key is gone. Every synchronous
 * script body runs BEFORE DOMContentLoaded, so parse time is the last point at which
 * the two "the window is spent" cases can still be told apart:
 *   • key present + elapsed  → cold return. session-timer.js deliberately
 *     offers that student a RECOVERABLE "Start a new session"; our lock must
 *     get out of its way (see the clear in init) or the escape it reloads
 *     into would be locked shut.
 *   • key absent              → the expiry fired with the app open and stop()
 *     wiped it. That is the firm lock, and it must survive the reload.
 * Duplicating the elapsed test here is what makes the two distinguishable at
 * all — it is the same test loadSavedState() branches on.
 */
const MV_BOOT_STALE_LOCAL_TIMER = (function () {
    try {
        const s = JSON.parse(localStorage.getItem('marsvet-session-timer') || 'null');
        if (!s || !s.startTime) return false;
        const dur = (window.SessionTimer && window.SessionTimer.config &&
            window.SessionTimer.config.totalDuration) || (45 * 60 * 1000);
        return (Date.now() - s.startTime) >= dur;
    } catch (e) { return false; }
})();

/**
 * The record that a LIVE lesson is OVER on the local device.
 *
 * marsvet-live-cache cannot be that record: _lockOutLiveSession deletes it,
 * deliberately, so that a device whose tab closed before the hub locked is not
 * left holding a spent window that would refuse every later solo run. But the
 * cache was also the only input to _liveWindowSpent() and to
 * _rearmLiveFollowAfterNavigation(), so deleting it left a locked device with
 * no spent-window guard AND no listener — and the ?resume=ar URL the AR
 * round-trip hands back is sticky.
 *
 * MV_LIVE_ENDED_KEY is what the cache could not be: written ONLY by a device that was
 * present and watching when the lesson ended, and carrying no authority to
 * admit anyone to anything. The two are complementary — the tab-closed device
 * never writes one, which is precisely the case the cache deletion protects.
 */
const MV_LIVE_ENDED_KEY = 'marsvet-live-session-ended';

/**
 * When the student arrived at the station they are on.
 *
 * Persisted because the trip into the AR view is a full page
 * navigation, and an in-memory start time meant station_duration_sec
 * measured only the fragment after the student came back. See
 * _openStationClock.
 */
const MV_STATION_CLOCK_KEY = 'marsvet-station-clock';

/**
 * The longest a station clock may be believed. A lesson is one class period;
 * anything older is a clock somebody left open, not a student who has been
 * standing at the condenser since yesterday.
 */
const MV_STATION_CLOCK_MAX_AGE_MS = 4 * 60 * 60 * 1000;

/**
 * How long an ended lesson keeps refusing re-entry.
 *
 * The marker has to outlive everything that belongs to the lesson it ended —
 * the reload two seconds after the lock, the student who wanders back at the
 * end of the period, the rest of the school day. It must NOT outlive the gap
 * to the next one: MARS-VET runs weekly, and a marker still speaking a week
 * later would lock a student out of a lesson it knows nothing about. A school
 * day sits comfortably between the two.
 *
 * A restart inside the window is not affected either way — _cacheActiveSession
 * clears the marker before the drop-in, and _liveCacheStillActive() outranks
 * it in the read.
 */
const MV_LIVE_ENDED_MAX_AGE_MS = 6 * 60 * 60 * 1000;

/**
 * auto-start the first-time tour if it hasn't been seen
 * yet on the device. Called from acceptConsent() (the first-run path)
 * and from checkConsentOnLoad() (the returning-user path with consent
 * already granted). The setTimeout + rAF wait gives the landing
 * screen layout a beat to settle before we measure target rects.
 */
function maybeStartTour() {
    if (!window.MarsTour || !window.TOUR_STEPS) return;
    if (window.MarsTour.isSeen()) return;
    // Never arm on top of a scenario the app is about to resume into. Every
    // step targets a LANDING-screen element (#start-btn, .subject-role-group,
    // #a11y-settings), so a student whose reload drops them straight back at
    // their location got the whole tour spotlighting controls that are not on
    // screen — and got it again on EVERY reload, because a tour nobody can
    // reach the end of is never marked seen. Read from localStorage rather
    // than window.app: checkConsentOnLoad() calls maybeStartTour() BEFORE the
    // app instance is constructed.
    if (hasResumableScenario()) return;
    requestAnimationFrame(() => {
        setTimeout(() => {
            // Re-checked at fire time. The resume is gated behind an async
            // condition read (_resolveConditionAuthoritative), so it can land
            // inside the 480ms the tour waits for the landing layout to settle —
            // the pointer check above cannot see a resume driven by a URL the
            // AR scene handed back mid-flight.
            const active = document.querySelector('.screen.active');
            if (!active || active.id !== 'landing-screen') return;
            window.MarsTour.start({ steps: tourStepsForMode(), t: window.i18nT });
        }, 480);
    });
}

/**
 * Is the app about to drop the student back into a scenario?
 *
 * Mirrors maybeResumeARScene()'s own two sources: the ?resume=ar URL that
 * scene-viewer.html returns with, and the marsvet-active-scenario pointer
 * written on every location render. Deliberately a plain localStorage read so
 * it is callable before window.app exists.
 */
function hasResumableScenario() {
    try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('resume') === 'ar' && params.get('scenario')) return true;
        const saved = JSON.parse(localStorage.getItem('marsvet-active-scenario') || 'null');
        return !!(saved && saved.scenarioId);
    } catch (e) { return false; }
}

/**
 * Guests (declined consent) are never rostered, so the final step's
 * "your teacher adds you to a team" body would be false for them —
 * swap in the guest variant without mutating the shared TOUR_STEPS.
 */
/**
 * Is a student account signed in: an e-mail or Google account, which the
 * class roster places on a team whatever the research choice? A guest who
 * came in through "Continue as Guest" on the login page has none, and only
 * that guest practises solo.
 */
function hasStudentAccount() {
    try {
        const fb = window.firebase;
        const user = fb && fb.apps && fb.apps.length && typeof fb.auth === 'function' ? fb.auth().currentUser : null;
        return !!(user && !user.isAnonymous && user.email);
    } catch (e) { return false; }
}

function tourStepsForMode() {
    const steps = (window.TOUR_STEPS || []).map(s => ({ ...s }));
    const guest = !!(window.ConsentManager
        && typeof window.ConsentManager.isGuestMode === 'function'
        && window.ConsentManager.isGuestMode()) && !hasStudentAccount();
    if (guest) {
        const last = steps.find(s => s.bodyKey === 'tour.s5.body');
        if (last) last.bodyKey = 'tour.s5.body.guest';
    }
    return steps;
}

/**
 * replay button in the consent-management area. Clears
 * the "seen" flag and re-runs the tour immediately. Wired to the
 * #replay-tour-btn click handler in index.html.
 */
function replayTour() {
    if (!window.MarsTour || !window.TOUR_STEPS) return;
    window.MarsTour.reset();
    window.MarsTour.start({ steps: tourStepsForMode(), t: window.i18nT });
}

/**
 * Decline consent — enter guest mode with full app functionality but NO data collection.
 */
async function declineConsent() {
    const guestPrompt = (typeof window.i18nT === 'function')
        ? window.i18nT('consent.guest.confirm', 'You will not take part in the research. You can still work with your class team, and nothing you do is collected for research.\n\nYou can change your decision later.\n\nDo you want to continue without the research?')
        : 'You will not take part in the research. You can still work with your class team, and nothing you do is collected for research.\n\nYou can change your decision later.\n\nDo you want to continue without the research?';
    const _lang = (window.LoginI18n && window.LoginI18n.getLanguage && window.LoginI18n.getLanguage()) || 'en';
    if (await mvConfirm(guestPrompt, {
        title: _lang === 'el' ? 'Συνέχεια χωρίς την έρευνα;' : 'Continue without the research?',
        okText: _lang === 'el' ? 'Συνέχεια χωρίς την έρευνα' : 'Continue without the research',
        cancelText: _lang === 'el' ? 'Άκυρο' : 'Cancel'
    })) {
        // Store declined consent (also sets guest mode flag)
        ConsentManager.storeConsent({
            dataCollection: false,
            anonymizedPublication: false,
            declined: true
        });

        // Disable all analytics modules for guest mode
        if (window.LA) {
            window.LA.isActive = false;
        }
        if (window.FirebaseService) {
            window.FirebaseService.guestMode = true;
        }

        // Proceed to landing screen
        document.getElementById('consent-screen').classList.remove('active');
        document.getElementById('landing-screen').classList.add('active');

        // Guest solo path: guests are untracked solo users and are never
        // rostered, so swap the "your teacher will add you to a team" promise
        // for honest guest copy and let Start work without a team.
        if (window.app) window.app.refreshGuestLandingState();
    }
}

/**
 * Check consent on page load and propagate guest mode to all modules.
 */
function checkConsentOnLoad() {
    const consent = ConsentManager.getStoredConsent();

    // A guest has DECIDED, even if their consent record is missing.
    //
    // The consent gate read the stored consent record alone, so the
    // `marsvet_guest_mode` flag — set the moment a student presses "Continue
    // as Guest" — was never consulted where the consent wall is decided. The
    // two keys are written together today, so the wall is skipped correctly;
    // honouring the flag here removes the single point of failure rather than
    // fixing a live symptom. It can only ever SKIP the wall for someone who
    // already declined, never show it to someone who has not.
    if (consent || ConsentManager.isGuestMode()) {
        // Already consented or declined - skip consent screen
        document.getElementById('consent-screen').classList.remove('active');
        document.getElementById('landing-screen').classList.add('active');

        // If guest mode (declined/revoked), disable ALL analytics pathways
        if (ConsentManager.isGuestMode()) {
            if (window.LA) {
                window.LA.isActive = false;
            }
            if (window.FirebaseService) {
                window.FirebaseService.guestMode = true;
            }
        }

        // returning user landed straight on the landing
        // screen — give them the tour if they haven't seen it yet
        // (e.g. first visit was as a guest, second visit is a fresh
        // device, or localStorage was cleared).
        maybeStartTour();
    } else {
        // Show consent screen
        ConsentManager.initConsentScreen();
    }

    // Update consent management UI on the landing screen
    updateConsentManagementUI();

    // A refusal the student made on another device arrives from the account.
    if (window.ConsentRecord) window.ConsentRecord.watch();
}

/**
 * The account carried a refusal made on another device
 * (js/consent-record.js adopt): the device is now in the state a decline or
 * withdrawal here leaves, so show the screen that state belongs to.
 */
window.addEventListener('marsvet:consent-adopted', () => {
    try {
        const consentScreen = document.getElementById('consent-screen');
        const landing = document.getElementById('landing-screen');
        if (consentScreen && consentScreen.classList.contains('active')) {
            consentScreen.classList.remove('active');
            if (landing) landing.classList.add('active');
        }
        updateConsentManagementUI();
        if (window.app) window.app.refreshGuestLandingState();
    } catch (e) { /* the stored state is what stops collection */ }
});

/**
 * Update the consent management UI on the landing screen.
 * Shows appropriate buttons based on current consent status.
 */
function updateConsentManagementUI() {
    const statusText = document.getElementById('consent-status-text');
    const revokeBtn = document.getElementById('revoke-consent-btn');
    const grantBtn = document.getElementById('grant-consent-btn');

    if (!statusText || !revokeBtn || !grantBtn) return;

    // A demonstration tab: the form was passed by the demo itself
    // (js/demo-mode.js), and nothing is collected anywhere.
    let demoTab = false;
    try { demoTab = sessionStorage.getItem('marsvet-demo-mode') === '1'; } catch (e) { demoTab = false; }
    if (demoTab) {
        statusText.textContent = window.i18nT('app.consentStatus.demo',
            'Demo: in a real class, students first agree to the research consent form. Nothing here is saved.');
        revokeBtn.style.display = 'none';
        grantBtn.style.display = 'none';
        return;
    }
    if (ConsentManager.erasureSaveFailed || ConsentManager.isGuestMode()) {
        // A signed-in student who declined or withdrew is no guest: they keep
        // working with their team, and their device saves nothing for the
        // research. Only a guest without an account practises solo.
        const inClass = !!(window.app && (window.app.teamVerified || window.app.teamId)) || hasStudentAccount();
        statusText.textContent = inClass
            ? window.i18nT('app.consentStatus.notInStudy', 'You are not taking part in the research. You can keep working with your team, and nothing is saved from you for the research.')
            : window.i18nT('app.consentStatus.guest', 'Guest mode — no data is being collected.');
        revokeBtn.style.display = ConsentManager.erasureSaveFailed ? 'inline-block' : 'none';
        grantBtn.style.display = 'inline-block';
    } else if (ConsentManager.hasConsent()) {
        statusText.textContent = window.i18nT('app.consentStatus.active', 'Data collection is active.');
        revokeBtn.style.display = 'inline-block';
        grantBtn.style.display = 'none';
    } else {
        statusText.textContent = '';
        revokeBtn.style.display = 'none';
        grantBtn.style.display = 'none';
    }
}

/**
 * Handle consent revocation from the UI.
 * Asks whether to also delete previously collected data.
 */
async function handleRevokeConsent() {
    // Cancel and Escape keep existing data.
    const deleteData = await mvConfirm(
        window.i18nT('consent.withdraw.body',
            'You are withdrawing your consent for data collection.\n\n'
            + 'Your data collection will stop immediately.\n\n'
            + 'Do you also want to DELETE all previously collected data?\n\n'
            + '“Delete my data”: data on your device is deleted now, and a deletion '
            + 'request is filed for the research copy — the server data is erased when '
            + 'the research team processes the request.\n'
            + '“Keep my data”: keep existing data but stop new collection.'),
        {
            title: window.i18nT('consent.withdraw.title', 'Withdraw consent'),
            okText: window.i18nT('consent.withdraw.delete', 'Delete my data'),
            cancelText: window.i18nT('consent.withdraw.keep', 'Keep my data'),
            danger: true
        }
    );

    // Awaited: revokeConsent now files the server-side deletion request before
    // wiping local storage.
    const saved = await ConsentManager.revokeConsent(deleteData);

    // Update all analytics modules
    if (window.LA) {
        window.LA.isActive = false;
    }
    if (window.FirebaseService) {
        window.FirebaseService.guestMode = true;
    }

    // Update UI
    ConsentManager.erasureSaveFailed = saved === false;
    updateConsentManagementUI();
    if (window.app) window.app.refreshGuestLandingState();
    if (ConsentManager.erasureSaveFailed) {
        return mvAlert(window.i18nT('app.erasureSaveFailed', 'Your deletion request could not be saved. Please try again with an internet connection.'));
    }

    // "Delete my data" takes Firestore's copy on this device too, cleared as
    // sign-out clears it. That ends Firestore for the page, so it reloads, in
    // guest mode, once the message is read. A request that has not reached
    // the server waits in the erasure queue and is sent after the reload.
    // "Keep my data" keeps it: writes still waiting to go out are kept data.
    if (deleteData) {
        try { await window.MARSVET_clearFirestoreCache(); } catch (e) { /* never blocks the withdrawal */ }
    }
    const told = mvAlert(window.i18nT('app.consentWithdrawn', 'Your consent has been withdrawn. You can keep using the app and working with your team, and nothing more is saved from you for the research.'));
    if (deleteData) {
        await told;
        // sessionStorage was cleared with the rest: this tab has been let in.
        try { sessionStorage.setItem('marsvet-entered', '1'); } catch (e) { /* the gate decides afresh */ }
        window.location.reload();
    }
}

/**
 * Handle granting consent from guest mode.
 * Redirects to the consent screen for proper consent flow.
 */
function handleGrantConsent() {
    // Clear guest mode and consent data to start fresh
    ConsentManager.erasureSaveFailed = false;
    localStorage.removeItem(ConsentManager.GUEST_MODE_KEY);
    localStorage.removeItem(ConsentManager.STORAGE_KEY);

    // Reset Firebase guest mode
    if (window.FirebaseService) {
        window.FirebaseService.guestMode = false;
    }

    // Show consent screen. Clear the pre-paint guard set in index.html's
    // <head>, or the screen we are deliberately re-showing stays display:none.
    document.documentElement.classList.remove('consent-already-given');
    document.getElementById('landing-screen').classList.remove('active');
    document.getElementById('consent-screen').classList.add('active');
    ConsentManager.initConsentScreen();
}

// ==========================================
// MARS-VET APPLICATION
// ==========================================

// Pure helper: the shared channel key the Recorder's live-draft writer AND
// every teammate's watcher derive their teamDrafts doc id from. Both sides
// MUST compute the identical key or the live view stays empty forever, so
// the fallback order is fixed and unit-tested:
//   1. the team's id (normal case),
//   2. the team CODE (every member typed the same code, so it still matches
//      across devices even when a locally-cached team id is missing/stale),
//   3. 'noteam' (solo/degenerate sessions — writer and watcher on the same
//      device still agree).
// Exposed on window so unit tests can exercise it in isolation.
function marsvetTeamChannelKey(teamId, teamCode) {
    if (teamId) return String(teamId);
    const code = (teamCode == null ? '' : String(teamCode)).trim().toUpperCase();
    if (code) return 'code_' + code;
    return 'noteam';
}
if (typeof window !== 'undefined') window.marsvetTeamChannelKey = marsvetTeamChannelKey;

class MARSVETApp {
    /**
     * How long to wait for a pending-submission write to be confirmed before
     * committing the submission locally instead.
     *
     * An offline Firestore write never resolves NOR rejects, so without a
     * deadline the offline fallback below is unreachable and nothing at all
     * gets recorded. Generous enough that a slow-but-working connection
     * finishes first and the online path is untouched; short enough that a
     * student who closes the tab has already had their work committed.
     */
    static get OFFLINE_SUBMIT_TIMEOUT_MS() { return 6000; }

    constructor() {
        this.currentRole = null;
        this.currentSpecialization = null;
        this.teamName = '';
        this.teamCode = '';
        this.teamId = null;
        this.teamVerified = false;
        this.isCaptain = false;
        this.currentScenario = null;
        this.currentLocationIndex = 0;
        this.currentLanguage = localStorage.getItem('marsvet_language') || 'en';
        // Hydrate previously-saved drafts/submissions so reloads (and the
        // post-scenario completion summary) don't show "Not completed" for
        // text that was actually submitted. saveDraft() persists the same
        // shape — { [scenarioId]: { [draftKey]: text } } — to localStorage.
        this.responses = (() => {
            try {
                const raw = localStorage.getItem('marsvet-responses');
                if (!raw) return {};
                const parsed = JSON.parse(raw);
                return (parsed && typeof parsed === 'object') ? parsed : {};
            } catch (e) {
                return {};
            }
        })();

        // CASES Framework Integration
        this.casesEnabled = true;
        this.collaborationEnabled = true;

        this.studentEmail = null;
        this._openedAt = Date.now();   // _openedAfterTheLesson

        this.init();
    }

    init() {
        this.setupEventListeners();
        this.checkURLParams();
        this.loadSavedData();
        // Session-window bookkeeping, before anything can start a clock.
        //
        // A COLD RETURN (tab closed before the deadline) belongs to
        // session-timer.js, which hands that student a recoverable "Start a
        // new session" and reloads. Drop our mirrored window here so the firm
        // lock in _startSessionClock cannot slam shut on the load that escape
        // reloads into — the student who reported "I closed the tab, came
        // back later, and can't get past Session Complete" must stay
        // recovered. Everything else keeps its window and stays locked.
        if (MV_BOOT_STALE_LOCAL_TIMER) this._clearLocalSessionWindow();
        // …and if the window ran out with the app OPEN, put the lock back up:
        // the lock must survive a reload, not live only in page memory.
        try { this._restoreSessionEndedLock(); } catch (e) { /* non-fatal */ }
        // The cache exception in _mayBrowseScenarios keys on _liveClassId,
        // which lives in page memory and is only set by enterAfterTeamSetup —
        // but the AR round-trip is a real page NAVIGATION, and its return
        // path (maybeResumeARScene, resume=ar) never goes through
        // enterAfterTeamSetup. So "← Scenarios" right after an AR return
        // passed null to the cache check and rendered the 'blocked' lobby
        // mid-lesson. The live cache stores the classId for exactly the AR-return case;
        // adopt it only while its clock is still open, so an ended session
        // can never resurrect a class id.
        try {
            const c = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            if (c && c.classId && typeof c.endMs === 'number' && c.endMs > Date.now()) {
                this._liveClassId = c.classId;
            }
        } catch (e) { /* stays unset — the gates refuse, same as before */ }
        // A device whose team was assigned a PAPER_* arm shows the
        // paper-class notice immediately (condition restored from
        // localStorage by ConditionSystem at script load), and re-checks
        // whenever the teacher reassigns the class mid-session.
        this.maybeShowPaperNotice();
        // Belt-and-suspenders: whenever the arm resolves to PAPER (roster
        // placement, teacher reassignment, or the authoritative read below),
        // eject the student to their profile — not just the cosmetic overlay.
        window.addEventListener('condition-changed', () => {
            this.maybeShowPaperNotice();
            if (this._isPaperStudent()) this._routeToPaperLanding();
        });
        // Already known to be a paper student (persisted arm)? Route now, before
        // any AR screen can render.
        if (this._isPaperStudent()) this._routeToPaperLanding();
        // Authoritatively confirm the arm from the team's Firestore doc — covers
        // a stale/empty local condition on a fresh device — and only THEN allow
        // an AR-scene resume, so a returning paper student can never flash a
        // scenario before the real condition lands. Resolves instantly (no-op)
        // when there is no team yet.
        this._resolveConditionAuthoritative().then(() => {
            if (this._isPaperStudent()) { this._routeToPaperLanding(); return; }
            this.maybeResumeARScene();
        });
        // Keep following the team doc live: a teacher correcting the class
        // arm mid-session must eject an active device, not just future loads.
        this._initConditionWatch();
        // Student login Stage 2: a logged-in student who was rostered to a team
        // (by email) is auto-placed into it — no join code. A live Firestore
        // listener (not a one-shot read) so the placement happens the MOMENT
        // the teacher assigns them — no reload. Deferred + guarded so it never
        // blocks boot, only places when not already in a team, and falls back
        // silently to the normal Team Setup for anyone not rostered.
        //
        // Armed for a RESTORED team as well, not only when there is none: the
        // watch armed just above bails until auth rehydrates, and the auth
        // callback inside is the only place a reload can arm it afterwards.
        // Skipping the call for a saved team left every reloaded device deaf
        // to removal, deletion and condition corrections for the page life.
        this._attemptRosterAutoPlace();
        // Live course/week unlock listener — works even before the student has
        // a team (the snapshot is cached and re-applied once they get one).
        this._initWeekWatch();
        this.initCASESFramework();
        // maybeResumeARScene() now runs AFTER _resolveConditionAuthoritative()
        // above, so a paper student is routed to their profile before any AR
        // scene can resume (no flash of AR content).
        // Returning guests get the honest solo copy + a working Start.
        this.refreshGuestLandingState();
        // A mid-scene reload that lands on Team Setup gets an explicit
        // "Continue where you left off" banner instead of a fresh-start look.
        this._renderResumeBanner();
        // Minor 11: collaboration tile counters survive a reload — persist a
        // snapshot whenever CASES tracks a sharing/contribution event.
        this._armCasesTilePersistence();
        // The passive phase timer's warnings reach the student as a
        // dismissable status line, never a block (see _armPhaseNotices).
        this._armPhaseNotices();
        // The language switch and the rest of a screen's own chrome go with
        // whichever screen is up, however it came up (_watchActiveScreen).
        this._watchActiveScreen();

        // Subject picker is registry-driven: built-ins render immediately
        // (offline-safe), teacher-created subjects from the Firestore
        // 'subjects' registry overlay once loaded. The custom-scenario
        // overlay waits for the registry so a scenario published under a
        // NEW subject can create its SCENARIOS_DATA bucket with the right
        // bilingual name. Never blocks the app: on any failure the two
        // built-ins keep working exactly as before.
        this.populateSubjectPicker();
        if (window.SubjectsRegistry) {
            this._teacherStories = window.SubjectsRegistry.load().then(() => {
                this.populateSubjectPicker();
                return this.loadCustomScenarios();
            });
        } else {
            this._teacherStories = this.loadCustomScenarios();
        }

        // Initialize language toggle UI from saved preference
        updateLanguageToggleUI(this.currentLanguage);

        // load the vocabulary spec once on boot, then hand it
        // to MarsVocab. The spec doubles as window.__vocabSpec for the
        // legacy VocabPopup shim so it can look up slugs by term.
        this._loadVocabSpec();

        // Living Story: ONLY initialize for AR_ASYMMETRIC condition
        if (window.LivingStory) {
            if (window.ConditionSystem && window.ConditionSystem.isAsymmetric()) {
                // Language first — LivingStory defaults to English and its
                // nudges toast over the student UI in whatever language it
                // holds; nothing else ever told it.
                window.LivingStory.setLanguage(this.currentLanguage);
                window.LivingStory.init();
            } else {
                // Defer initialization until the condition is set. NOT
                // {once:true}: the first condition-changed can carry a
                // symmetric/paper arm (roster placement, authoritative team
                // read), which consumed the one-shot listener and left
                // LivingStory permanently dead for a student whose arm was
                // later corrected to ASYMMETRIC. Keep listening until the
                // asymmetric arm actually arrives, then detach.
                const initOnAsym = (e) => {
                    if (e.detail && e.detail.condition === 'AR_ASYMMETRIC' && window.LivingStory) {
                        window.removeEventListener('condition-changed', initOnAsym);
                        window.LivingStory.setLanguage(this.currentLanguage);
                        window.LivingStory.init();
                        // A scenario may already be running (live drop-in
                        // raced the authoritative condition read): init()
                        // only binds listeners, so start the session now.
                        if (this.currentScenario && this.currentScenario.id &&
                                typeof window.LivingStory.isActive === 'function' &&
                                !window.LivingStory.isActive()) {
                            window.LivingStory.startSession(this.currentScenario.id);
                        }
                    }
                };
                window.addEventListener('condition-changed', initOnAsym);
            }
        }

        // Living Story nudges are rendered by CollaborationUI as a single
        // dismissible toast — no second handler here, to avoid the duplicate
        // banner+card overlay that previously appeared.

        // Listen for perspective-shared → render timeline assembly (ONLY for AR_ASYMMETRIC)
        document.addEventListener('perspective-shared', (e) => {
            if (window.ConditionSystem && window.ConditionSystem.shouldShowTimelineAssembly()) {
                this.renderTimelineAssembly();
            }
            // A teammate who tells while the writing page is open: their role
            // mark ticks, and in the open demo their line joins the others.
            const ws = document.getElementById('writing-screen');
            if (ws && ws.classList.contains('active')) {
                this._renderToldTicks();
                if (window.MARSVET_DEMO_SIMULATED_TEAM === true) this._renderDemoTeamShared();
            }
        });

        // Tell the boot watchdog (inline in index.html) the app shell came up,
        // so its "taking too long" recovery bar never fires on a
        // healthy load. If app.js failed to fetch/parse (a wedged service
        // worker / stalled asset), the assignment never runs and the bar appears.
        try { window.__marsvetAlive = true; } catch (e) { /* no-op */ }
    }

    /**
     * Initialize CASES Framework for research-grade collaboration tracking
     */
    initCASESFramework() {
        // Initialize collaboration UI if available
        if (window.CollabUI && this.currentRole) {
            window.CollabUI.init(this.currentRole);
        }

    }

    /**
     * The CEFR level the student works at: the CLASS's level, which the
     * educator sets for the whole class in the hub (classes[i].cefrLevel,
     * cached by _applyClassSettings as marsvet-class-cefr-level). Absent or
     * unreadable is B1, the default.
     *
     * Per-learner adaptation (a learner's own level overriding the class's)
     * is specified in the content model and not implemented, so every learner
     * of a class gets the class's level. Synchronous, so the writing screen
     * and the LA session can both ask it.
     */
    getStudentCEFRLevel() {
        try {
            const level = localStorage.getItem('marsvet-class-cefr-level');
            if (level === 'A1' || level === 'A2' || level === 'B2') return level;
        } catch (e) { /* storage unavailable — the default applies */ }
        return 'B1';
    }

    /**
     * Record the class's CEFR level on the LA session that just started
     * (cefr_level_per_session; the session doc's cefrLevelPerSession is
     * stamped at start by la-module itself). 'teacher_assigned' when the class
     * carries a level, 'system_default' when it carries none and B1 applies.
     * @private
     */
    _trackClassCefrLevel() {
        if (!window.LA || typeof window.LA.trackCEFRLevelForSession !== 'function') return;
        let assigned = false;
        try { assigned = !!localStorage.getItem('marsvet-class-cefr-level'); } catch (e) { /* default */ }
        try {
            window.LA.trackCEFRLevelForSession(this.getStudentCEFRLevel(),
                assigned ? 'teacher_assigned' : 'system_default');
        } catch (e) { /* analytics must never break the scenario start */ }
    }

    setupEventListeners() {
        // Specialization selection
        document.getElementById('specialization-select').addEventListener('change', (e) => {
            this.currentSpecialization = e.target.value;
            this.updateStartButton();
        });

        // Role and team selection — claims the role for the team + week so two
        // teammates can't hold the same role (enforced rotation for research).
        document.getElementById('role-select').addEventListener('change', (e) => {
            this._claimRole(e.target.value);
        });

        // Manual team-code entry (legacy fallback). The student-first flow places
        // students by roster auto-placement and the code box was removed from Team
        // Setup, so the code-entry elements may not exist — guard every binding.
        const teamCodeEl = document.getElementById('team-code');
        const verifyBtnEl = document.getElementById('verify-code-btn');
        if (teamCodeEl) {
            teamCodeEl.addEventListener('input', (e) => {
                this.teamCode = e.target.value.toUpperCase();
                if (this.teamVerified) { this.resetTeamVerification(); }
            });
            teamCodeEl.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') { this.verifyTeamCode(); }
            });
        }
        if (verifyBtnEl) {
            verifyBtnEl.addEventListener('click', () => { this.verifyTeamCode(); });
        }

        // Start button
        document.getElementById('start-btn').addEventListener('click', async () => {
            const btn = document.getElementById('start-btn');
            if (btn.disabled) return;
            btn.disabled = true;
            let roleOk = false;
            try {
                // Final uniqueness check: even if the claims listener lagged,
                // the role must be (re)claimed before entering — two students
                // picking the same role simultaneously get resolved here, not
                // by both walking into the scenario.
                roleOk = await this._finalizeRoleClaim();
            } finally {
                this.updateStartButton();   // re-enable unless the pick was cleared
            }
            if (!roleOk) return;
            this.saveTeamData();
            // The TEACHER's live session — not the student — decides what's next:
            // the lobby, then a synchronized drop into the teacher's scenario on
            // one shared clock. Offline / no class falls back to free browsing.
            this.enterAfterTeamSetup();
        });

        // (Removed) the QR-scanner binding. The deletion finished a removal that
        // had been left half-done: #scan-qr-btn exists in no HTML file, so the
        // guard was always false and startQRScanner() could never run. The
        // screen, the four methods, two i18n key pairs and a deferred
        // third-party fetch of unpkg.com on every student page load all
        // shipped for it. Deep-link QRs were dropped deliberately (see the note
        // in hub.html); re-adding the trigger would also re-arm the boot hazard
        // documented at the screen registry.
        //
        // Note for whoever adds a camera surface next: the 'permission'
        // state card in ms-states, and its state-permission.* strings, were
        // rendered ONLY from the scanner's own failure path. They are left in
        // place as a generic capability of that shared component, but nothing
        // calls them today, and their copy names no camera: the AR path is
        // openARCameraView, which navigates to the 2D scene-viewer.html and
        // opens no camera. A camera surface needs its own wording.

        // Navigation buttons
        document.getElementById('prev-location-btn').addEventListener('click', () => {
            this.navigateLocation(-1);
        });

        document.getElementById('next-location-btn').addEventListener('click', () => {
            this.navigateLocation(1);
        });

        // Swiping the AR screen mirrors the Previous/Next buttons.
        this._initSwipeNavigation();

        document.getElementById('writing-task-btn').addEventListener('click', () => {
            this.showWritingTask();
        });

        // (Audio/"speak" button removed — digital voice is intentionally
        // disabled; students read aloud. The dead speaker button only confused
        // users, so it's gone from the markup along with the button's listener.)

        // Writing actions
        document.getElementById('save-draft-btn').addEventListener('click', () => {
            this.saveDraft();
        });

        document.getElementById('submit-btn').addEventListener('click', () => {
            // submitWritingTask is async. Un-awaited, a rejection here
            // became an unhandled rejection while the button it had already
            // disabled stayed disabled: the student was left staring at a dead
            // Submit with no message, assuming their work had gone through.
            // Same shape as the questionnaire's submit hang.
            Promise.resolve(this.submitWritingTask()).catch((e) => {
                console.warn('[App] Submit failed:', e);
                const btn = document.getElementById('submit-btn');
                if (btn) {
                    btn.disabled = false;
                    btn.dataset.pending = '';
                    btn.textContent = window.i18nT('writing.submitBtn', 'Submit Response');
                }
                mvAlert(window.i18nT('writing.submitFailed',
                    'Your response could not be submitted. Check your connection and try again — nothing has been lost.'));
            });
        });
    }

    updateStartButton() {
        const btn = document.getElementById('start-btn');
        // The picker shows the role the device holds (currentRole, which a
        // settled claim keeps equal to the record's). A coordination re-init
        // cleared the select while a claim was on its way, and the student
        // read "Choose Role" beside an enabled Start; with picks racing, a
        // refused one stayed on screen beside the role actually held (Codex
        // QA, 18 Dec 2026). Never while a claim is on its way: the student's
        // pick being claimed is left as it is, and Start waits for it.
        const claiming = this._claimPending !== null && this._claimPending !== undefined;
        try {
            const sel = document.getElementById('role-select');
            const want = this.currentRole || '';
            if (sel && !claiming && sel.value !== want &&
                (want === '' || Array.from(sel.options || []).some((o) => o.value === want))) {
                sel.value = want;
            }
        } catch (e) { /* the picker is display only here */ }
        const teamReady = !!(this.teamVerified && this.teamName);
        // Guests are untracked SOLO users: they are never rostered, so
        // requiring a verified team dead-ended them on Team Setup forever.
        // Subject + role is enough for the guest solo path.
        btn.disabled = claiming ||
            !(this.currentSpecialization && this.currentRole && (teamReady || this._isGuestSolo()));
    }

    // A guest (declined/withdrawn consent) with no team runs the app as an
    // untracked solo user: no roster placement, no live class session, no
    // analytics — but a fully working scenario flow.
    _isGuestSolo() {
        try {
            // A signed-in student who declined is not a solo guest: the
            // roster places them on their team, where they keep working and
            // their device records nothing for the research.
            return !this.teamId && !this.teamVerified &&
                !!(window.ConsentManager && ConsentManager.isGuestMode && ConsentManager.isGuestMode()) &&
                !hasStudentAccount();
        } catch (e) { return false; }
    }

    /**
     * May the current user run a scenario at all?
     *
     * `teamVerified` alone is the wrong question, because _isGuestSolo() is
     * DEFINED as `!teamId && !teamVerified && isGuestMode()`. A guest can never
     * satisfy it, so any gate written as `if (!this.teamVerified) return;`
     * silently excludes exactly the users the guest-solo path exists for.
     *
     * The Start button already got the gate right (`teamReady || _isGuestSolo()`);
     * the AR return path did not. One helper so the two cannot drift apart.
     */
    _mayRunScenario() {
        return !!this.currentRole && (this.teamVerified || this._isGuestSolo());
    }

    /**
     * Is the writing screen demonstrably up?
     *
     * The OPPOSITE polarity to _writingTaskInProgress() below, and separate
     * from it for exactly that reason. That one guards a role CLAIM and must
     * answer "yes" when it cannot tell, so an unreadable DOM never lets a claim
     * land under someone typing. _writingScreenIsUp() guards an AUTO-SUBMIT and
     * must answer "no" when it cannot tell, because submitting a report the
     * student never saw is unrecoverable.
     *
     * Collapsing the two into one predicate would silently pick a wrong default
     * for one of them. Two names, two directions, both stated.
     */
    _writingScreenIsUp() {
        try {
            const el = document.getElementById('writing-screen');
            return !!(el && el.classList.contains('active'));
        } catch (e) {
            return false;   // FAILS CLOSED
        }
    }

    /**
     * Is a writing task on screen right now?
     *
     * Screens are marked by an `.active` class rather than tracked in a field,
     * so the check reads the DOM the same way the rest of the app does.
     *
     * Fails SAFE: if the answer cannot be determined, it reports TRUE. A stale
     * role listener is a much smaller harm than claiming a role while someone
     * is typing, so "don't know" must behave like "yes, leave it alone".
     */
    _writingTaskInProgress() {
        try {
            const el = document.getElementById('writing-screen');
            return !!(el && el.classList.contains('active'));
        } catch (e) {
            return true;
        }
    }

    /**
     * Run a role-coordination re-arm that the heal had to defer.
     * No-op unless one is actually pending.
     */
    _flushDeferredRoleCoord() {
        if (!this._roleCoordStaleAfterHeal) return;
        if (this._writingTaskInProgress()) return;   // still not safe
        this._roleCoordStaleAfterHeal = false;
        try { this._initRoleCoordination(); } catch (e) {
            console.warn('[Writing] Deferred role-coordination re-arm failed:', e);
        }
    }

    /**
     * May the student browse the scenario picker right now?
     *
     * Observed in live testing: a student with no
     * live session was offered the Week 0 training mission from the waiting
     * room, played it, tapped "back to scenarios" — and the first Tourism
     * scenario was open and interactive, with the teacher's session still not
     * live. They could play graded content the teacher never unlocked.
     *
     * The gate itself was never missing. The classSessions snapshot handler
     * already ends in "otherwise → wait for the teacher to go live" and sends
     * the student to the waiting room. But that handler only runs when the
     * SNAPSHOT fires. Navigating back from the training mission fires nothing,
     * and #exit-to-scenarios-btn called a bare showScreen('scenario-screen'),
     * so nothing re-applied the decision. Same shape as two earlier AR-page fixes: a return
     * path skipping a guard the entry path applies.
     *
     * Deliberately permissive in the four cases that legitimately have no
     * live session, so the gate closes a bypass without stranding anyone:
     *   • a guest/solo student has no teacher to wait for;
     *   • a demo visitor has no teacher AT ALL (see the demo branch below);
     *   • revision mode is the "course finished, revisit freely" state, which
     *     the snapshot handler itself routes to the picker;
     *   • an active live session, obviously.
     */
    _mayBrowseScenarios() {
        if (this._isGuestSolo()) return true;
        // Demo mode, for the same reason the ENTRY path (enterAfterTeamSetup)
        // already exempts it: there is no teacher to press Start, so the
        // live-session lobby is a dead end rather than a wait. The entry path
        // had the exception and the browse gate did not, so an examiner who finished
        // a scenario and pressed "Start New Scenario" on the completion screen
        // (startNewScenario → _exitToScenarios) was told to wait for a teacher
        // who does not exist, with no way back to the picker. Every exception
        // the entry path makes must be repeated here or the return path
        // strands exactly the users the entry path let in.
        if (this._isDemoMode()) return true;
        if (this._revisionMode) return true;
        if (this._inLiveScenario) return true;
        if (this._liveSession) return true;
        // A CACHED-ACTIVE class counts, and omitting the exception stranded exactly the
        // students the paragraph above warns about.
        //
        // _liveSession is in-memory, so it is null for a moment after ANY page
        // load — and a student who presses the browser's back button out of the
        // AR view gets a page load. Tap "← Scenarios" in that window and the
        // gate said no, so the waiting room appeared in its 'blocked' state:
        // "The scenario list opens when your teacher starts the session", to a
        // student whose session was running the whole time. Reported from live
        // testing as the back button sending them to the lobby.
        //
        // The ENTRY gate already tolerates the gap. When it cannot verify liveness
        // right now it asks _wasClassCachedActive() and, if the cached clock has
        // not run out, sends the student to the scenario list. Two gates
        // answering the same question opposite ways, on the same device, in the
        // same second.
        //
        // Safe because the cache is clock-bounded — it stores the session's end
        // time and only answers true while that is still in the future — so the
        // exception cannot admit anyone to an expired or ended session. It only
        // covers the gap before the snapshot lands, which is what it exists for.
        try {
            const cid = this._liveClassId;
            if (cid && this._wasClassCachedActive(cid)) return true;
        } catch (e) { /* fall through to the refusal below */ }
        return false;
    }

    /**
     * Leave a scenario for the picker, re-applying the session gate.
     *
     * Sends a gated student back to the waiting room instead, which is where
     * the snapshot handler would have put them.
     */
    _exitToScenarios() {
        if (this._mayBrowseScenarios()) {
            this.showScreen('scenario-screen');
            return;
        }
        try { this._renderWaitingRoom('blocked'); } catch (e) { /* non-fatal */ }
        this.showScreen('waiting-room-screen');
    }

    // (Re)paint the Team Setup entry block for the current consent state and
    // re-evaluate Start. Called at init and whenever consent flips. The key
    // is swapped on the data-i18n attribute so the LoginI18n walker keeps the
    // copy translated across EN/EL toggles.
    refreshGuestLandingState() {
        const info = document.querySelector('#team-assign-info p');
        if (info) {
            const guest = this._isGuestSolo();
            const key = guest ? 'onboard.assign.guest' : 'onboard.assign.title';
            info.setAttribute('data-i18n', key);
            info.textContent = window.i18nT(key, guest
                ? 'You are exploring as a guest — no team needed. Pick a subject and a role, then press Start to practise solo. Your work is not saved to a class.'
                : 'Your teacher will add you to a team.');
        }
        this.updateStartButton();
    }

    // ── Live session (teacher-synchronised) ─────────────────────────────────
    // After a student's team + role are set, the TEACHER's live session — not
    // the student — decides what happens next: wait in the lobby, then drop into
    // the running scenario on one shared clock so every member of every team
    // counts down together and locks out together. Students no longer pick a
    // scenario during a live session. Offline / no class / no Firebase falls
    // back to the old free scenario browser so solo file-based dev still works
    // (on the live site Firebase is present, so even solo testing runs the real
    // flow: start a session as teacher, then enter a team code as a student).

    _getDb() {
        try { if (window.firebase && firebase.apps && firebase.apps.length) return firebase.firestore(); } catch (e) {}
        return null;
    }

    _getTeamClassId() {
        try {
            if (window.TeamManager && this.teamId) {
                const t = TeamManager.getTeamById(this.teamId);
                if (t) {
                    // Sandbox safeguard: a cached "Test Team (MARS-1234)" may
                    // still carry a stale, allocation-order C## from before the
                    // Default Class id was pinned. Force the deterministic id so
                    // the student matches the teacher's live session regardless
                    // of when/where the team was first seeded.
                    const sandboxCode = (window.TeamManager && TeamManager.TEST_TEAM_CODE) || 'MARS-1234';
                    const defaultId = (window.PseudonymisedIds && PseudonymisedIds.DEFAULT_CLASSROOM_ID) || 'C00';
                    if (t.code === sandboxCode) return defaultId;
                    if (t.classId) return t.classId;
                }
            }
        } catch (e) {}
        return this.classId || null;
    }

    // Entry point from the "Start" button (and re-callable on a reload with a
    // verified team). Routes into the live-session lobby, or the offline fallback.
    enterAfterTeamSetup() {
        // Explicit entry always takes the ADMISSION path. The landing
        // screen's passive lock-follow (maybeResumeARScene's kept-pointer
        // branch) seeds _inLiveScenario and _liveSession so a teacher's
        // Lock/End can be DELIVERED there — but a seeded follow must not
        // survive into a real entry: with the seed standing, branch 1's
        // re-drop guard read "already in the run" and skipped
        // _dropIntoLiveScenario, so "Continue where you left off" became a
        // visible no-op. Reset the seed and let the fresh subscription's
        // first snapshot admit (it resumes at the saved station via the
        // pointer, as the banner promises).
        this._teardownLiveSession();
        this._inLiveScenario = false;
        this._liveSession = null;
        // A week change deferred mid-run re-keys before the next entry.
        this._runDeferredRoleRekey();
        // Guest solo path: guests have no class and no teacher session
        // to wait for — go straight to free browsing of the unlocked
        // scenarios. Everything downstream already supports no-team solo
        // sessions (writing/decision gates degrade open, channel = 'noteam').
        if (this._isGuestSolo()) {
            this.showScreen('scenario-screen');
            return;
        }
        // Demo visitors browse freely: there is no teacher to press Start, so
        // the live-session lobby ("Waiting for your teacher…") is pure
        // confusion there. Team context is kept — collaboration surfaces
        // still work against the in-browser stand-in.
        if (this._isDemoMode()) {
            this.showScreen('scenario-screen');
            return;
        }
        const classId = this._getTeamClassId();
        const db = this._getDb();
        // The sandbox team matches its live session by className (not classId),
        // so it can still subscribe even if the classId didn't resolve.
        const sandbox = this._isSandboxTeam();
        // HARD GATE: a student may only enter once the teacher has a live
        // session. When we cannot verify right now (no class id, or offline /
        // Firebase unavailable) we do NOT free-browse into the experience.
        // Researcher policy: allow only if the SAME class was already confirmed
        // live and cached (tolerates a mid-lesson network blip); otherwise the
        // student waits in the lobby for the teacher to go live.
        if (!db || (!classId && !sandbox)) {
            if (classId && this._wasClassCachedActive(classId)) {
                this.showScreen('scenario-screen');
            } else {
                this._renderWaitingRoom('waiting');
                this.showScreen('waiting-room-screen');
            }
            return;
        }
        this._liveClassId = classId;
        this._subscribeLiveSession(classId, db);
    }

    // Offline/blip tolerance for the hard gate. We cache the live session the
    // student is currently in (with its clock end), so that if Firebase becomes
    // unreachable mid-lesson they are NOT kicked out — but a COLD offline start
    // (no cached live session, or its clock already ran out) is still refused.
    _cacheActiveSession(live) {
        try {
            if (!live || !live.liveStartTimeMs || !live.durationMs) return;
            localStorage.setItem('marsvet-live-cache', JSON.stringify({
                classId: this._liveClassId || live.classId || null,
                sessionId: live.sessionId || null,
                // classCode links student-side writes (help requests) to the
                // teacher's session listeners across a mid-lesson reload.
                classCode: live.classCode || null,
                // The two numbers the shared clock is built from. endMs
                // below is already their sum, so storing them is strictly more
                // of what the live cache holds, not a new kind of trust. Without
                // them, _startSessionClock has nothing to rebuild a shared
                // clock from on the way back from the AR scene and falls
                // through to a fresh per-device 45:00.
                liveStartTimeMs: live.liveStartTimeMs,
                durationMs: live.durationMs,
                endMs: live.liveStartTimeMs + live.durationMs,
                // The teacher's pauses the device has seen (Lock counts them):
                // a team answer confirmed after a pause the device missed is
                // not sent (decision-system.js).
                pausedCount: Number(live.pausedCount) || 0
            }));
            // A lesson is running on the device again — a Start, or an Unlock
            // of the very one that ended. Whatever the marker still said about
            // the last one, it is not true now, and it is read AFTER the cache
            // in every guard, so retiring it here is the whole of the
            // bookkeeping.
            this._clearLiveSessionEnded();
        } catch (e) { /* no-op */ }
    }

    /**
     * Re-arm the classSessions follow after the AR navigation.
     *
     * There is exactly ONE classSessions subscription in the student shell,
     * inside _subscribeLiveSession, and it is reached only from
     * enterAfterTeamSetup — the Start button and the resume banner. The AR
     * round-trip is a real page NAVIGATION back to index.html?resume=ar, and
     * that boot goes straight to maybeResumeARScene → loadScenarioById. Since
     * "View in AR → Begin inspection report" is the core per-location loop, the
     * device spends most of the lesson on a page with no live listener at all.
     *
     * Everything hung off that snapshot was therefore dead for most of the
     * lesson: the teacher's Lock/End never arrived, the countdown kept ticking
     * to the original deadline, the report form stayed editable and
     * autosaving, and the student hit "Session Ended" only at submit. Across
     * lessons it is worse — linkFromLiveSession never re-pointed the
     * attribution record, so marsvet-active-class-session kept naming the OLD
     * session and la-module stamped that dead classSessionId (and that
     * teacher's uid) onto every event of the next lesson started in the same
     * page life. That is exactly what SessionLock.adoptSession was written to
     * prevent, defeated because the snapshot that calls it never arrived.
     *
     * Seeded from the RAW cache record, not from _cachedSharedClock(): that
     * returns only {liveStartTimeMs, durationMs} with no sessionId, and the
     * re-drop guard in the snapshot handler compares sessionIds — a
     * sessionId-less seed reads as "a different session" and re-runs
     * _dropIntoLiveScenario, tearing the student off the writing form the
     * resume had just opened and discarding its unsaved text.
     *
     * Follow only: the student is already admitted, and the re-arm must not re-run
     * the admission path.
     * @private
     */
    _rearmLiveFollowAfterNavigation() {
        try {
            if (this._liveSessionUnsub) return;          // already following
            if (this._isDemoMode()) return;
            const c = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            if (!c || !(Number(c.endMs) > Date.now())) return;   // no open lesson
            // A cache written before sessionId was stored cannot seed the
            // re-drop guard, and a null sessionId reads as "a different
            // session" — which would re-run _dropIntoLiveScenario and discard
            // the writing form's unsaved text. Skip rather than risk that; the
            // device simply behaves as it did before the fix.
            if (!c.sessionId) return;
            const db = this._getDb();
            if (!db) return;
            const classId = c.classId || this._getTeamClassId();
            if (!classId && !this._isSandboxTeam()) return;
            // Mark the device as already in the run so the snapshot handler
            // takes the lock-out path (which carries the deadline capture)
            // rather than the admission path, and so the re-drop guard has a
            // sessionId to compare against.
            this._inLiveScenario = true;
            this._liveSession = {
                sessionId: c.sessionId || null,
                classId: c.classId || null,
                classCode: c.classCode || null,
                liveStartTimeMs: c.liveStartTimeMs,
                durationMs: c.durationMs,
                state: 'active'
            };
            this._liveClassId = classId;
            this._subscribeLiveSession(classId, db);
        } catch (e) { /* the lesson continues even if the follow cannot re-arm */ }
    }

    _wasClassCachedActive(classId) {
        try {
            const raw = localStorage.getItem('marsvet-live-cache');
            if (!raw) return false;
            const c = JSON.parse(raw);
            return !!c && c.classId === classId && typeof c.endMs === 'number' && c.endMs > Date.now();
        } catch (e) { return false; }
    }

    // Is the device on the built-in testing sandbox team (MARS-1234)?
    _isSandboxTeam() {
        try {
            const code = (window.TeamManager && TeamManager.TEST_TEAM_CODE) || 'MARS-1234';
            if (this.teamCode === code) return true;
            if (window.TeamManager && this.teamId) {
                const t = TeamManager.getTeamById(this.teamId);
                if (t && t.code === code) return true;
            }
        } catch (e) {}
        return false;
    }

    // Paint the on-screen live-session diagnostic in the waiting room.
    _renderWaitingDiag() {
        const el = document.getElementById('waiting-room-diag');
        if (!el || !this._liveDiag) return;
        // Debug-only: an English diagnostic string has no business on a
        // student's Greek waiting room. Opt in with localStorage
        // marsvet-debug = "1" when troubleshooting a live session.
        if (localStorage.getItem('marsvet-debug') !== '1') { el.textContent = ''; return; }
        const build = ((document.querySelector('meta[name="marsvet-build"]') || {}).content) || 'dev';
        const seen = this._liveDiag.seen || [];
        const parts = seen.map(s => (s.className || s.classId || '?') + '·' + s.state + '·' + s.min + 'm');
        el.textContent = 'Looking for ' + this._liveDiag.lookingFor
            + ' · found ' + seen.length + (parts.length ? ' [' + parts.join(', ') + ']' : '')
            + (this._liveDiag.error ? ' · ERROR ' + this._liveDiag.error : '')
            + ' · build ' + String(build).split('-').pop();
    }

    async _subscribeLiveSession(classId, db) {
        this._teardownLiveSession();
        // Generation guard, the same shape _initRoleCoordination uses.
        // _subscribeLiveSession tears down synchronously but only assigns
        // _liveSessionUnsub AFTER the await below, so every `if
        // (this._liveSessionUnsub) return;` check in the callers is blind to a
        // call still in flight. The file already documents the consequence, on
        // the one caller it guarded: "Two in-flight calls would leak the first
        // listener, which would then double-deliver every snapshot." The
        // _lockoutFollowArmed flag added there protects that caller against
        // itself only; enterAfterTeamSetup and _rearmLiveFollowAfterNavigation
        // still raced each other, and a leaked listener is unreachable for the
        // rest of the page life — every later teardown kills only the tracked
        // handle while the orphan keeps delivering snapshots for the old class.
        // Guarding here covers every caller at once.
        const gen = (this._liveSubGen = (this._liveSubGen || 0) + 1);
        if (!this._inLiveScenario) { this._renderWaitingRoom('waiting'); this.showScreen('waiting-room-screen'); }
        // classSessions reads require auth (firestore.rules) and the team-code
        // entry path never signs in on its own — ensure an anonymous session.
        await this._ensureAuth();
        // A newer subscribe started while auth was rehydrating: that one has
        // already torn down and owns the listener, so the stale call must not
        // register a second one it would immediately orphan.
        if (gen !== this._liveSubGen) return;
        // Sandbox team → match the live session by the STABLE className
        // ('Default Class') instead of the allocated classId. The classId has been
        // a recurring mismatch source (per-device, storage-clearable, hydrated
        // stale); className is a fixed string both sides always agree on.
        const sandbox = this._isSandboxTeam();
        const by = sandbox
            ? { field: 'className', value: 'Default Class' }
            : { field: 'classId', value: classId };
        // Scoped to the teacher who owns the team, in the QUERY as well as in
        // _onLiveSessionSnapshot: firestore.rules let a student list class
        // sessions only by class code, or by one teacher's class id / sandbox.
        // Class ids alone are C01, C02, ... on every teacher's device, so the
        // unscoped query named every teacher's sessions and every join code.
        const owner = this._liveSessionOwner();
        this._liveDiag = { lookingFor: by.field + "='" + by.value + "'", seen: [], error: null };
        this._renderWaitingDiag();
        try {
            // Single-field query (no compound index needed); resolve state + the
            // shared clock client-side so we also notice locked/ended.
            let q = db.collection('classSessions').where(by.field, '==', by.value);
            if (owner) q = q.where('teacherId', '==', owner);
            this._liveSessionUnsub = q
                .onSnapshot(
                    (snap) => this._onLiveSessionSnapshot(snap),
                    (err) => {
                        console.warn('[live-session] listener error:', err);
                        if (this._liveDiag) { this._liveDiag.error = (err && err.code) || 'listener-error'; this._renderWaitingDiag(); }
                    }
                );
        } catch (e) {
            console.warn('[live-session] subscribe failed:', e);
            // Same hard gate as the offline path — no free-browse on error.
            if (this._wasClassCachedActive(classId)) {
                this.showScreen('scenario-screen');
            } else {
                this._renderWaitingRoom('waiting');
                this.showScreen('waiting-room-screen');
            }
        }
    }

    _teardownLiveSession() {
        if (typeof this._liveSessionUnsub === 'function') { try { this._liveSessionUnsub(); } catch (e) {} }
        this._liveSessionUnsub = null;
    }

    /**
     * The teacher whose live session this team follows: the team's owner, or
     * failing that the teacher of the class session the device joined. Null
     * when neither is known (a legacy team), in which case the unscoped
     * query is refused by the rules and the waiting room says so.
     * @private
     */
    _liveSessionOwner() {
        try {
            const team = (this.teamId && window.TeamManager && typeof window.TeamManager.getTeamById === 'function')
                ? window.TeamManager.getTeamById(this.teamId) : null;
            if (team && team.createdBy && team.createdBy !== 'teacher') return String(team.createdBy);
        } catch (e) { /* fall through */ }
        try {
            const link = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
            if (link && typeof link.teacherUid === 'string' && link.teacherUid) return link.teacherUid;
        } catch (e) { /* none */ }
        return null;
    }

    _onLiveSessionSnapshot(snap) {
        const sessions = [];
        snap.forEach(d => { const v = d.data() || {}; v.sessionId = v.sessionId || d.id; sessions.push(v); });
        // The query matches by classId, and classroom ids are minted per
        // device: every teacher's first class is C01. So another teacher's
        // live C01 session matched here and, being newer, won below — the
        // device dropped into a stranger's lesson (its link, its events and
        // students/{uid}.teacherUids then named that teacher), and that
        // teacher's End locked the student's class out. Keep only the sessions of the
        // teacher who owns the team; when either owner is unknown (a legacy
        // 'teacher' team, a session without teacherId) nothing is dropped.
        let _owner = null;
        try {
            const _team = (this.teamId && window.TeamManager && typeof window.TeamManager.getTeamById === 'function')
                ? window.TeamManager.getTeamById(this.teamId) : null;
            _owner = (_team && _team.createdBy && _team.createdBy !== 'teacher') ? _team.createdBy : null;
        } catch (e) { _owner = null; }
        if (_owner) {
            for (let i = sessions.length - 1; i >= 0; i--) {
                const t = sessions[i].teacherId;
                if (t && t !== 'unknown' && t !== _owner) sessions.splice(i, 1);
            }
        }
        const nowMs = Date.now();
        const timeLeft = (s) => (s && s.liveStartTimeMs && s.durationMs) ? (s.liveStartTimeMs + s.durationMs) - nowMs : 0;

        // 1) A live session with time still on the clock beats everything — drop
        //    in once and stay on the shared clock.
        //
        // The NEWEST session is the truth of the class, whatever its
        // state. Filtering to state==='active' FIRST meant that when the
        // teacher locked or ended their (newest) session, it dropped out of
        // the candidate set and an older, forgotten ACTIVE doc — an orphan a
        // failed sweep left behind — won instead: SessionLock re-adopted it,
        // isLocked recomputed false, and the whole class kept submitting
        // while the hub showed LOCKED. Pick the newest run still on its
        // clock, THEN honour its state: only an active one admits; a locked/
        // ended newest locks the class out exactly as the teacher intended.
        // timeLeft crosses the TEACHER's epoch and the LOCAL device's clock:
        // a student tablet skewed ahead by more than the duration computed a
        // just-started session as already over and was stranded in the
        // waiting room for the whole lesson while teammates played. Same
        // grace session-join.js applies to the identical cross-device
        // comparison (its rule: refusing a student their own live lesson is
        // worse than admitting a stale window for one afternoon) — a session
        // hours past its end is over by ANY clock, and only state==='active'
        // admits below, so a teacher's lock/end still evicts immediately.
        // SessionTimer._detectClockSkew corrects the countdown on drop-in.
        const STALE_SESSION_GRACE_MS = 2 * 60 * 60 * 1000;
        const newestOnClock = sessions
            .filter(s => timeLeft(s) > -STALE_SESSION_GRACE_MS)
            .sort((a, b) => (b.liveStartTimeMs || 0) - (a.liveStartTimeMs || 0))[0] || null;
        // The grace keeps a clock-skewed device in the CANDIDATE set,
        // but it must not make a FINISHED session look live.
        //
        // Nothing flips the doc to 'locked' unless a teacher tab is open (the
        // hub's setTimeout, dashboard.js _armSessionAutoLock); there is no
        // server-side sweep. And startShared's skew heuristic reads
        // elapsed >= autoSubmitAt as a wrong clock and grants a fresh
        // full-length countdown, which is exactly what a session that really
        // ended looks like on a HEALTHY device. So a student opening the app
        // within two hours of the bell would be dropped into the class scenario on
        // a fresh 45:00, and every tap, vote and submission would be written with
        // the finished lesson's classSessionId: post-lesson work, filed as
        // in-session research data, in a study whose whole manipulation is a
        // fixed co-present window.
        //
        // The pastItsClock check deliberately re-accepts a bounded slice of the
        // stranding the check replaced: a device fast by more than the REMAINING time is refused
        // a live lesson. That failure is visible and in-room — the teacher is there,
        // the session can be restarted or extended, the device clock can be fixed —
        // while the contamination it replaces is silent and unrecoverable in the export.
        // Every LOCAL fallback in app.js already makes the same call
        // (_wasClassCachedActive's endMs > now, _cachedSharedClock's spent
        // window); only the authoritative snapshot path omitted it.
        const ON_CLOCK_TOLERANCE_MS = 60 * 1000;   // ordinary drift, not a lesson
        const pastItsClock = !!newestOnClock && timeLeft(newestOnClock) < -ON_CLOCK_TOLERANCE_MS;
        const liveNow = (newestOnClock && newestOnClock.state === 'active' && !pastItsClock)
            ? newestOnClock : null;
        try {
            if (this._liveDiag) {
                this._liveDiag.seen = sessions.map(s => ({ classId: s.classId, className: s.className, state: s.state, min: Math.round(timeLeft(s) / 60000) }));
                this._renderWaitingDiag();
            }
        } catch (e) {}
        if (liveNow) {
            this._cacheActiveSession(liveNow); // remember for offline/blip tolerance
            // Write the class-session linkage the code-entry UI wrote
            // (localStorage marsvet-active-class-session).
            // Everything that attributes research data to the owning teacher
            // reads that record at write time, so without the linkage write every
            // session/event carried teacherUid: null and was invisible to
            // the teacher's scoped dashboard reads.
            try {
                if (window.SessionJoin && window.SessionJoin.linkFromLiveSession) {
                    window.SessionJoin.linkFromLiveSession(liveNow);
                }
                // The submit backstop adopted whatever the linkage record
                // held at DOMContentLoaded — for a fresh lesson that is the
                // PREVIOUS session's ended doc, which held SessionLock's
                // isLocked true and blocked every submission of the session
                // being admitted right here. Idempotent when unchanged.
                if (window.SessionLock && typeof window.SessionLock.adoptSession === 'function') {
                    window.SessionLock.adoptSession(liveNow.sessionId);
                }
                // The resume banner has the same one-shot binding, and
                // the same consequence: init() read the linkage record at
                // DOMContentLoaded, when it still named the PREVIOUS session
                // — the doc the hub left 'ended'. Without the adoption it announces
                // "the class session has ended" for the whole live lesson,
                // above a running clock.
                if (window.SessionResume && typeof window.SessionResume.adoptSession === 'function') {
                    window.SessionResume.adoptSession();
                }
            } catch (e) { /* linkage is best-effort — admission must proceed */ }
            // A previous lock or end left the un-dismissable "Session
            // Complete" overlay on screen. The teacher has just re-opened the
            // class (Unlock, or a new Start), so the lock has to come down
            // with it; showExpirationModal is idempotent, so nothing else
            // would ever remove it and the student would sit behind an opaque
            // "wait for your teacher" screen while their device was already
            // live. Outside the re-drop guard below on purpose: the Unlock
            // path keeps the SAME sessionId, so the guard does not fire.
            try {
                if (window.SessionTimer && typeof window.SessionTimer.clearExpirationModal === 'function') {
                    window.SessionTimer.clearExpirationModal();
                }
            } catch (e) { /* admission must proceed */ }
            if (!this._inLiveScenario || !(this._liveSession && this._liveSession.sessionId === liveNow.sessionId)) {
                this._revisionMode = false;
                this._draftRecoveryTried = null;   // each station asks for the team's report anew
                // A tab left open on the report since the last lesson: what was
                // typed there is that lesson's. Taken for this one's, it opened
                // the report again by itself, and the end sent it a second time.
                if (!this._liveSession || this._liveSession.sessionId !== liveNow.sessionId) {
                    try { this._flushDraftPublish(); } catch (e) { /* admission must proceed */ }
                    this._editedSinceOpen = false;
                    this._lateDrafts = null;
                }
                this._liveSession = liveNow;
                this._inLiveScenario = true;
                this._dropIntoLiveScenario(liveNow);
            }
            return;
        }
        // A pause that did not end in an Unlock: the teacher ended the lesson
        // (or locked it at its deadline), or its time ran out meanwhile. The
        // device left the run at the pause, so branch 2 does not run again;
        // the paused screen moves on to the end here, and the marker with it.
        try {
            const paused = () => {
                const shown = document.getElementById('session-expired-modal');
                return !!shown && shown.getAttribute('data-kind') === 'paused';
            };
            clearInterval(this._pauseWatch);
            if (this._isPausedLock(newestOnClock)) {
                // The record is not written again when the time runs out. By
                // the clock, not one long timer, which a phone asleep stops.
                this._pauseWatch = setInterval(() => {
                    if (this._isPausedLock(newestOnClock)) return;
                    clearInterval(this._pauseWatch);
                    if (this._liveSessionUnsub && paused()) this._onLiveSessionSnapshot(snap);
                }, 5000);
            } else if (paused()) {
                this._recordLiveSessionEnded(newestOnClock);
                // The end's capture, which the pause did not run: the paused
                // device's clock is stopped, so the lockout's isRunning check
                // skipped it and the report stayed unsent (Codex QA on
                // ff6500c). The same rule as there: an End by the teacher or
                // the lesson's time running out hands the report in; a lesson
                // ended because another started files nothing. One-shot through
                // warnings.expiredShown, as there.
                const t = window.SessionTimer;
                const d = newestOnClock || {};
                const atDeadline = this._endedByItsClock(d);
                const endedByTeacher = d.state === 'ended' && !d.endedReason;
                if ((atDeadline || endedByTeacher) && t && t.warnings && !t.warnings.expiredShown &&
                    typeof t.handleExpiration === 'function') {
                    this._captureAtLessonEnd(atDeadline ? undefined : 'teacher-end', d);
                } else if (window.SessionTimer && typeof window.SessionTimer.showExpirationModal === 'function') {
                    window.SessionTimer.showExpirationModal({});
                }
            }
        } catch (e) { /* the lock stands either way */ }
        // The lesson's time ran out with the app closed (_lessonEndMissed): the
        // device was in the run too, and leaves it here, with the end's capture.
        try {
            const missed = !this._inLiveScenario && newestOnClock && this._lessonEndMissed();
            if (missed && missed.sessionId === newestOnClock.sessionId) {
                this._inLiveScenario = true;
                this._liveSession = newestOnClock;
            }
        } catch (e) { /* a device outside the run, as before */ }
        // 2) We WERE in a live session and now none is running → its clock ran out
        //    (or the teacher ended it): lock everyone out together.
        if (this._inLiveScenario) {
            // The locking doc travels with the call: its timestamps are the
            // TEACHER's, and _lockOutLiveSession needs them to tell "the clock
            // ran out" from "the teacher pressed Lock" (see there).
            this._lockOutLiveSession(newestOnClock);
            return;
        }
        // The end is still handing the report in (_handInAtTheEnd). The
        // waiting room, behind "Session Complete", would take the page and the
        // Recorder's seat from it: after a pause, or with the lesson's record
        // written twice, a teammate in the seat handed nothing in.
        if (this._atTheEnd) return;
        // 2b) A doc still marked 'active' but past its clock is a lesson
        //     whose teacher tab closed before the auto-lock could fire. Say so.
        //     'waiting' + spinner here would be the clock-skew stranding again,
        //     indistinguishable from a lesson that is about to start; 'ended'
        //     is already bilingual and already hides the spinner, and it is
        //     also the diagnosable outcome for the rarer skewed-device case.
        //     Only a doc STILL 'active' qualifies: a locked/ended doc past its
        //     clock is a lesson that ended normally (the hub's auto-lock fires
        //     at the deadline), and it stays in the candidate set for two
        //     hours — routing it here turned the ordinary between-periods
        //     wait into "check your device's date and time" after every
        //     class. That doc falls through to branch 4's ordinary wait.
        if (pastItsClock && newestOnClock.state === 'active') {
            this._revisionMode = false;
            this._renderWaitingRoom('ended-stale');
            this.showScreen('waiting-room-screen');
            return;
        }
        // 3) Not in a session, course finished → free, untimed revision (revisit
        //    any week). A live session always wins over revision (handled in 1).
        if (sessions.some(s => s.state === 'revision')) {
            this._revisionMode = true;
            this._liveSession = null;
            if (window.SessionTimer && window.SessionTimer.isRunning) { try { window.SessionTimer.stop(); } catch (e) {} }
            // Retire a spent live window here. marsvet-live-cache is
            // deleted only by _lockOutLiveSession and _onTeamMembershipLost, so
            // a device whose tab closed before the teacher pressed End keeps a
            // cache with a past endMs indefinitely. Revision is explicitly
            // untimed, and a live session always wins over it (branch 1 above
            // returns first), so reaching here proves no live window is
            // running and a spent one has no authority left.
            //
            // The revision branch is the only place that can fix BOTH surfaces at once.
            // ar-session-guard.js reimplements liveWindowSpent() for the scene
            // viewer with none of the shell's escapes — no demo check, no
            // active-session check — so it locked the AR page outright for the
            // whole revision phase. Clearing the key at source leaves that
            // guard's deliberate strictness intact rather than widening it.
            try {
                const _lc = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
                if (_lc && typeof _lc.endMs === 'number' && _lc.endMs > 0 && Date.now() >= _lc.endMs) {
                    localStorage.removeItem('marsvet-live-cache');
                }
            } catch (e) { /* unreadable cache cannot be locking anyone out */ }
            // And retire the ended-lesson marker for the same reason and
            // on the same reasoning. Revision is explicitly untimed and a live
            // session always wins over it (branch 1 returns first), so the
            // last lesson's ending has no authority left here either. Without
            // the clear, a class that finished the course in the same school day
            // would find revision locked for the rest of it.
            this._clearLiveSessionEnded();
            // And take down a modal already on screen — for the same reason it is
            // done in the admission branch.
            if (window.SessionTimer && typeof window.SessionTimer.clearExpirationModal === 'function') {
                try { window.SessionTimer.clearExpirationModal(); } catch (e) {}
            }
            this.showScreen('scenario-screen');
            return;
        }
        // 3b) The student has finished the course → their own revision.
        //
        // Branch 3 above waits for a teacher to publish
        // classSessions/revision_<classId>. The hub no longer publishes that
        // marker (it deletes any it finds), because a class-wide marker opened
        // free browsing for other teachers' classes that share the id, so
        // branch 3 has never once fired in any deployment.
        //
        // The specification is not a class broadcast at all: "WHEN A STUDENT ID
        // (I.E., A STUDENT COMPLETES ALL COURSES - WEEKS) CAN ACCESS THE
        // CONTENT TO SEE THE CORRECT RESPONSES ETC. NOT TO RETAKE THE WEEKLY
        // COURSES PER SE ACTIVELY." Read per-student, all four of those
        // consequences disappear rather than need fixing: no doc is written so
        // the revision_<classId> id cannot collide; nothing is read from
        // classSessions so one teacher's marker cannot open another teacher's
        // class; a live session still wins because branch 1 returns first; and
        // it cannot fire a week early because a teacher unlocking week 6 is
        // not what triggers it — finishing every week is.
        //
        // Deliberately AFTER branch 3: if a teacher-published marker is ever
        // reinstated it keeps precedence, and branch 3b stays the fallback for a
        // student who got there on their own.
        if (this._courseComplete()) {
            this._enterRevisionMode();
            return;
        }
        // 4) Otherwise → wait, and say WHICH wait.
        //
        // _renderWaitingRoom has a fully-built 'ended' state (bilingual title
        // and subtitle, spinner hidden, Change role hidden, training mission
        // hidden) and nothing ever passed it — every call site said 'waiting'
        // or 'blocked'. So a teacher locking the class for a whole-class
        // discussion produced the following: the student bounced back from AR by
        // ar-session-guard is shown a spinner under "the activity starts the
        // moment your teacher presses Start", for a session that started forty
        // minutes ago and has just been locked — and is offered the Week 0
        // training mission on top.
        //
        // The clock test is what makes 'ended' safe. An ended doc stays 'ended'
        // forever and the candidate filter admits anything within the two-hour
        // stale grace, so state alone would turn the ordinary between-periods
        // wait into "Session ended / Time's up" and hide Change role and the
        // training mission in exactly the window they exist for. Time still on
        // the clock means the teacher stopped a run we were inside. Same bound
        // ar-session-guard uses to create the bounce-back in the first place.
        this._revisionMode = false;
        const stoppedMidRun = !!newestOnClock && timeLeft(newestOnClock) > 0 &&
            (newestOnClock.state === 'locked' || newestOnClock.state === 'ended');
        this._renderWaitingRoom(stoppedMidRun ? 'ended' : 'waiting');
        this.showScreen('waiting-room-screen');
    }

    /**
     * Has the student finished every week of their track?
     *
     * The specified trigger for the revision phase: "A STUDENT COMPLETES ALL
     * COURSES - WEEKS". Computed from the two things that already exist on the
     * device — the completed-scenario list and the catalogue's own week
     * numbers — so it needs no new storage, no new doc and no teacher action.
     *
     * WEEK 0 IS EXCLUDED. It is the AR training mission ("Licence granted!
     * Next week: a real mission, in your real subject"), it exists in EVERY
     * subject bucket, and treating it as coursework would let a student who
     * has only ever done the tutorial into revision.
     *
     * Requires at least two real weeks before it will answer yes. A track
     * mid-authoring can hold a single week, and "finished the course" after
     * one scenario is not what the specification means.
     *
     * DEVICE-LOCAL, and honestly so: marsvet-completed-scenarios lives on the
     * browser, so a student on a new phone loses eligibility until their
     * evidence is rebuilt. That is the same limitation the progress page has
     * and the same one primeTeamSubmissionTruth exists to answer there; wiring
     * the check to team truth is the obvious next step, deliberately not
     * half-done here (post-pilot follow-up). Failing CLOSED is the
     * right side to err on: a student wrongly kept out sees the ordinary
     * waiting room, while a student wrongly let in gets untimed access to
     * every answer in the course.
     * @private
     */
    _courseComplete() {
        try {
            if (this._isGuestSolo && this._isGuestSolo()) return false;
            if (typeof SCENARIOS_DATA === 'undefined' || !SCENARIOS_DATA) return false;

            const track = this.currentSpecialization;
            const data = track ? SCENARIOS_DATA[track] : null;
            if (!data || !Array.isArray(data.scenarios)) return false;

            let done = [];
            try {
                const raw = JSON.parse(localStorage.getItem('marsvet-completed-scenarios') || '[]');
                if (Array.isArray(raw)) done = raw;
            } catch (e) { return false; }
            if (done.length === 0) return false;
            const finished = new Set(done);

            // Every week the track teaches, and the weeks the student has
            // closed at least one scenario in.
            const required = new Set();
            const covered = new Set();
            data.scenarios.forEach((s) => {
                // Library extension scenarios sit outside the sequence and
                // never count towards finishing it.
                if (!s || s.practice === true || s.extension === true) return;
                const w = Number(s.week);
                if (!Number.isInteger(w) || w <= 0) return;
                required.add(w);
                if (finished.has(s.id)) covered.add(w);
            });
            if (required.size < 2) return false;
            for (const w of required) if (!covered.has(w)) return false;
            return true;
        } catch (e) {
            return false;
        }
    }

    /**
     * Put the device into revision: untimed browsing, and read-only.
     *
     * The browsing half already existed for branch 3 (timer stopped,
     * _mayBrowseScenarios open, spent live-window cache retired). The
     * READ-ONLY half did not exist at all, and it is the half the
     * specification emphasises: "NOT TO RETAKE THE WEEKLY COURSES PER SE
     * ACTIVELY".
     * _revisionMode alone only unlocked the scenario list — a student could
     * still replay a week and submit, which would enter the research dataset
     * as ordinary work.
     * @private
     */
    _enterRevisionMode() {
        this._revisionMode = true;
        this._liveSession = null;
        if (window.SessionTimer && window.SessionTimer.isRunning) {
            try { window.SessionTimer.stop(); } catch (e) {}
        }
        if (window.SessionTimer && typeof window.SessionTimer.clearExpirationModal === 'function') {
            try { window.SessionTimer.clearExpirationModal(); } catch (e) {}
        }
        // Retire the spent live window on the revision-entry path too. The other
        // retirement sits in _onLiveSessionSnapshot's revision branch, which
        // only a teacher-created `revision` session doc (or any snapshot,
        // online) can reach. _enterRevisionMode is the LOCAL entry — _courseComplete
        // on a device that may be offline — and it left marsvet-live-cache
        // standing with its past endMs. The shell shrugged that off, but
        // ar-session-guard.js reimplements liveWindowSpent() with none of the
        // shell's escapes, so scene-viewer showed its non-dismissable
        // "session time is up" overlay on every AR scene for the whole
        // revision phase. Same rule as there: revision is untimed and a live
        // session always wins over it, so a spent window has no authority
        // here — and neither has the last lesson's ended marker (same
        // reasoning, same branch).
        try {
            const _lc = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            if (_lc && typeof _lc.endMs === 'number' && _lc.endMs > 0 && Date.now() >= _lc.endMs) {
                localStorage.removeItem('marsvet-live-cache');
            }
        } catch (e) { /* unreadable cache cannot be locking anyone out */ }
        try { this._clearLiveSessionEnded(); } catch (e) { /* marker absent */ }
        try { this._setWritingSurfacesReadOnly(true); } catch (e) { /* form not built yet */ }
        this._showRevisionBanner();
        this.showScreen('scenario-screen');
    }

    /**
     * A standing marker that the student is in revision, not a lesson.
     *
     * Without it the scenario list looks exactly like a live class: same
     * picker, same scenarios, no timer. A student would reasonably assume
     * their work counts, which is the one misunderstanding revision mode must not
     * create. The refusal toast only appears if they press Submit, which is
     * too late to have set the expectation.
     *
     * Built here rather than in index.html because nothing else needs it and
     * an element that is display:none for every ordinary student is the
     * "renders but can never appear" shape the project keeps having to
     * delete.
     * @private
     */
    _showRevisionBanner() {
        try {
            if (document.getElementById('revision-banner')) return;
            const host = document.getElementById('scenario-screen');
            if (!host) return;
            const bar = document.createElement('div');
            bar.id = 'revision-banner';
            bar.setAttribute('role', 'status');
            bar.textContent = window.i18nT
                ? window.i18nT('app.revision.banner',
                    'Review mode — the course is complete. Nothing here is recorded.')
                : 'Review mode — the course is complete. Nothing here is recorded.';
            bar.style.cssText = 'margin:0 0 14px;padding:10px 14px;border-radius:10px;'
                + 'background:#EAF3EE;border:1px solid #BFD9C9;color:#1F4633;'
                + 'font-size:0.9rem;font-weight:600;line-height:1.45;';
            host.insertBefore(bar, host.firstChild);
        } catch (e) { /* the mode still works without its label */ }
    }

    /**
     * Render the authored answer key for a revisited location.
     *
     * "TO SEE THE CORRECT RESPONSES ETC." — the stated reason for a
     * revision phase at all.
     *
     * The data is already on the device: high-scaffold templates ship an
     * authored `answers` array, one entry per blank in template order, and it
     * is what _validateStructuredWithAnswers already grades against.
     * js/answer-key.js already turns that into labelled rows with the expected
     * text and a hint — it was written for the teacher's grading mirror in
     * hub.html and needed nothing but loading on the student page too.
     *
     * Passing '' as the response deliberately: on a revisiting device the
     * original text is usually gone, and buildMirror then reports every blank
     * as unmarked rather than pretending to grade an empty form. What the
     * student is here for is the `expected` column.
     *
     * Renders NOTHING when the location has no authored key (buildMirror
     * returns null for a template whose blank count no longer matches its
     * answers — a key that is off by one is worse than no key, which is the
     * rule that module was built around). A silent absence is correct here:
     * low-scaffold locations have no single right answer to show.
     * @private
     */
    _renderRevisionAnswers(location) {
        try {
            if (!window.AnswerKey || typeof window.AnswerKey.buildMirror !== 'function') return;
            const lang = (window.LoginI18n && typeof window.LoginI18n.getLanguage === 'function')
                ? window.LoginI18n.getLanguage() : 'en';
            const mirror = window.AnswerKey.buildMirror(location, '', lang);
            if (!mirror || !Array.isArray(mirror.rows) || mirror.rows.length === 0) return;

            const host = document.getElementById('writing-screen');
            if (!host) return;
            const old = document.getElementById('revision-answers');
            if (old) old.remove();

            const box = document.createElement('section');
            box.id = 'revision-answers';
            box.style.cssText = 'margin:18px 0 0;padding:14px 16px;border-radius:12px;'
                + 'background:#F7F8FC;border:1px solid #E6E8F0;';
            const h = document.createElement('h3');
            h.textContent = window.i18nT
                ? window.i18nT('app.revision.answersTitle', 'Model answers')
                : 'Model answers';
            h.style.cssText = 'margin:0 0 10px;font-size:0.95rem;font-weight:800;'
                + 'letter-spacing:.04em;text-transform:uppercase;color:#44507A;';
            box.appendChild(h);

            const list = document.createElement('dl');
            list.style.cssText = 'margin:0;font-size:0.92rem;line-height:1.55;color:#2A3556;';
            mirror.rows.forEach((row) => {
                // An open-ended blank has no single right answer; showing it
                // with an empty "expected" would read as a missing key.
                if (row.open || !row.expected) return;
                const dt = document.createElement('dt');
                dt.textContent = row.label || '';
                dt.style.cssText = 'font-weight:700;color:#44507A;margin-top:8px;';
                const dd = document.createElement('dd');
                dd.textContent = row.expected;
                dd.style.cssText = 'margin:2px 0 0;';
                list.appendChild(dt);
                list.appendChild(dd);
                if (row.hint) {
                    const hint = document.createElement('dd');
                    hint.textContent = row.hint;
                    hint.style.cssText = 'margin:2px 0 0;font-size:0.86rem;color:#6B7596;';
                    list.appendChild(hint);
                }
            });
            if (!list.children.length) return;   // every blank was open-ended
            box.appendChild(list);
            host.appendChild(box);
        } catch (e) {
            console.warn('[revision] could not render the answer key:', e && e.message);
        }
    }

    /**
     * Say why a submission was refused.
     *
     * A Submit button that silently does nothing is the failure mode the
     * project keeps finding (the offline help request is the same
     * shape). The student is not being blocked by an error — they have
     * finished the course and are reading it back — so the message says that
     * rather than apologising.
     * @private
     */
    _showRevisionRefusal() {
        const msg = window.i18nT
            ? window.i18nT('app.revision.readOnly',
                'You have finished the course — you are in review mode. Your answers are shown, but nothing you type here is submitted or marked.')
            : 'You have finished the course — you are in review mode. Your answers are shown, but nothing you type here is submitted or marked.';
        try { (window.mvToast ? window.mvToast(msg) : alert(msg)); } catch (e) {}
    }

    /**
     * Is the device in read-only revision?
     *
     * The single predicate every write path asks, so "revision does not write"
     * is one decision rather than one per call site. Same shape as the consent
     * gates added beside it, and for the same reason: the writers
     * are spread across the file and a duplicated condition is how they drift.
     * @private
     */
    _revisionReadOnly() {
        return this._revisionMode === true;
    }

    _dropIntoLiveScenario(live) {
        // Specialization follows the teacher's scenario so analytics / condition
        // / role content all line up with what the class is actually running.
        // The Week 0 training scenario exists in EVERY subject bucket, so a
        // first-hit scan would force e.g. a Tourism class onto
        // 'hvac-refrigeration' (buckets load in a fixed order). Keep the
        // student's own subject whenever it also carries the live scenario;
        // only fall back to the scan when it doesn't.
        try {
            if (typeof SCENARIOS_DATA !== 'undefined' && SCENARIOS_DATA) {
                const holds = (specKey) => {
                    const d = SCENARIOS_DATA[specKey];
                    return d && Array.isArray(d.scenarios) && d.scenarios.some(s => s && s.id === live.scenarioId);
                };
                if (!(this.currentSpecialization && holds(this.currentSpecialization))) {
                    for (const specKey of Object.keys(SCENARIOS_DATA)) {
                        if (holds(specKey)) { this.currentSpecialization = specKey; break; }
                    }
                }
            }
        } catch (e) {}
        // Verify the scenario is resolvable BEFORE handing off.
        // loadScenarioById's miss path is alert('Scenario not found') plus
        // the landing screen, and the snapshot handler has already committed
        // _liveSession/_inLiveScenario — so a miss would strand the
        // student on the landing screen with every later snapshot skipping
        // the re-drop ("sessionId already matches"). The common miss is a
        // teacher-authored scenario: it arrives via the async
        // customScenarios overlay, which needs the class linkage that was
        // written seconds ago by the same admission (linkFromLiveSession),
        // so the boot-time overlay ran too early to see it.
        const holdsScenario = () => {
            try {
                if (typeof SCENARIOS_DATA === 'undefined' || !SCENARIOS_DATA) return false;
                return Object.values(SCENARIOS_DATA).some(d =>
                    d && Array.isArray(d.scenarios) &&
                    d.scenarios.some(s => s && s.id === live.scenarioId));
            } catch (e) { return false; }
        };
        if (!holdsScenario()) {
            // Un-commit the admission so later snapshots (and the retry
            // below) re-attempt, and hold the student in the waiting room
            // rather than alert + landing with the flags stuck.
            this._liveSession = null;
            this._inLiveScenario = false;
            this._renderWaitingRoom('waiting');
            this.showScreen('waiting-room-screen');
            if (this._liveDropRetryFor !== live.sessionId) {
                this._liveDropRetryFor = live.sessionId;
                Promise.resolve()
                    .then(() => this.loadCustomScenarios())
                    .then(() => {
                        if (this._inLiveScenario) return; // another snapshot won
                        if (holdsScenario()) {
                            this._revisionMode = false;
                            this._liveSession = live;
                            this._inLiveScenario = true;
                            this._dropIntoLiveScenario(live);
                        }
                    })
                    .catch(() => { /* stay in the waiting room; snapshots retry */ });
            }
            return;
        }
        // loadScenarioById resolves the scenario, shows ar-screen, and (because
        // this._liveSession is set) starts the SHARED clock via _startSessionClock.
        //
        // Re-admission mid-lesson (reload, banner resume) must land on the
        // station the student was at, not station 1: the
        // marsvet-active-scenario pointer records it, is only ever written
        // for the scenario being played, and is cleared on completion and on
        // any boot whose session is over — so a fresh lesson still starts at
        // the top. The picker path (startScenario) resumes from the same
        // pointer, and loadScenarioById clamps an index that outlived a
        // scenario edit.
        const saved = this._readActiveScenario();
        const resumeAt = (saved && saved.scenarioId === live.scenarioId &&
            Number.isInteger(saved.locationIndex)) ? saved.locationIndex : 0;
        // A scenario the LOCAL DEVICE already completed must not be re-entered as
        // in-progress. The URL/banner resume path has exactly the same guard
        // (maybeResumeARScene), but the live drop-in was missed: a student who
        // finished with time on the shared clock and then reloaded (or came
        // back from the progress page) was dropped into Station 1 of their
        // finished, locked scenario — editable-looking form, "✓ Saved"
        // autosave flashes, nothing actually saved. The scenario list is the
        // honest landing: its card already says Completed, and the gate
        // permits browsing while the session is live.
        if (this._isScenarioCompleted(live.scenarioId)) {
            this.showScreen('scenario-screen');
            return;
        }
        this.loadScenarioById(live.scenarioId, resumeAt);
    }

    // Single place both startScenario() and loadScenarioById() call to start the
    // clock: a teacher-synchronised shared clock during a live session, else the
    // per-device fallback (resume / offline solo dev).
    _startSessionClock() {
        if (!window.SessionTimer) return;
        if (this._revisionMode) return;   // revision is untimed — no clock
        const live = this._liveSession;
        if (live && live.liveStartTimeMs && live.durationMs) {
            // A teacher clock supersedes any spent per-device window: the class
            // has been given a NEW session, so the local lock below must not
            // survive into it. A teacher clock is the researcher-controlled way
            // out of that lock, and deliberately the only one.
            this._clearLocalSessionWindow();
            window.SessionTimer.startShared(live.liveStartTimeMs, live.durationMs);
            return;
        }
        // The AR round-trip is a real page NAVIGATION (index.html ->
        // scene-viewer.html -> index.html), so app.js reboots and
        // `this._liveSession` starts null. It is filled by the classSessions
        // snapshot, which is async — and both callers of _startSessionClock sit on
        // the scenario-entry path, which runs FIRST. So the fallback below won
        // the race on every trip into and out of the AR scene, and
        // SessionTimer.start() handed the student a brand-new 45:00.
        //
        // Not a missing guard: the shared clock is deliberately never
        // persisted to marsvet-session-timer (a stale copy is what caused
        // fresh-40:00 clocks before), so after a navigation there was simply
        // nothing left to rebuild it from. The live cache — which already
        // exists for offline/blip tolerance and already survives navigation —
        // now carries the epoch, and bridges the gap until the snapshot lands.
        const cached = this._cachedSharedClock();
        if (cached) {
            this._clearLocalSessionWindow();
            window.SessionTimer.startShared(cached.liveStartTimeMs, cached.durationMs);
            return;
        }
        // A spent LIVE window must stay spent too. _cachedSharedClock()
        // returns null for one, so without the guard the fallback below hands the
        // student a brand-new full-length session after the class clock ran
        // out — the same defect the per-device gate underneath prevents, on
        // the clock that actually matters in a classroom.
        // …and so must a lesson the TEACHER ended. _liveWindowSpent()
        // reads the live cache, which _lockOutLiveSession has just deleted, so
        // on that path there was nothing left here to refuse with: the reload
        // fell through to the per-device fallback below and started a fresh
        // full-length clock on a lesson that was over.
        if (this._liveWindowSpent() || this._liveSessionEnded()) {
            this._showSessionEndedLock();
            return;
        }
        // A per-device window that has already been SPENT must stay spent.
        //
        // SessionTimer.handleExpiration() ends with stop(), and stop() deletes
        // marsvet-session-timer — so once the "Session Complete" lock is up,
        // the only record that the window had been used would live in page memory.
        // A reload would then drop the lock and the fallback below would hand the
        // student a brand-new full-length session. A timed research condition
        // a participant can reset with a refresh is not a condition, so the
        // window is mirrored to a key SessionTimer does not own (see
        // _recordLocalSessionWindow) and re-read here.
        if (this._localSessionEnded()) {
            this._showSessionEndedLock();
            return;
        }
        if (!window.SessionTimer.isRunning) {
            window.SessionTimer.start();
        }
        // Recorded on every local start AND on every re-entry with the clock
        // already running: a mid-session reload restores the timer inside
        // SessionTimer.loadSavedState(), so the branch above is a no-op and
        // the call below would be the only place the window gets re-stamped.
        // It re-reads SessionTimer.startTime rather than "now", so re-stamping
        // can never extend the deadline.
        this._recordLocalSessionWindow();
    }

    /**
     * Mirror the PER-DEVICE session window to storage SessionTimer does not
     * clear.
     *
     * Not a duplicate of marsvet-session-timer: that key is deliberately
     * removed by stop(), which is exactly what an expiry does, so it can never
     * answer "has the device already used its session?" after the fact.
     * Shared/live clocks are excluded — they are rebuilt from the session doc
     * (or marsvet-live-cache) and persisting a per-device copy of one is the
     * bug that caused stale fresh clocks before.
     * @private
     */
    _recordLocalSessionWindow() {
        try {
            // Demo is a throwaway in-browser stand-in with no research data to
            // protect, and an examiner who lets the clock run out must be able
            // to demo again — same exemption the browse gate makes.
            if (this._isDemoMode()) return;
            const t = window.SessionTimer;
            if (!t || !t.isRunning || t.shared || !t.startTime) return;
            const dur = (t.config && t.config.totalDuration) || (45 * 60 * 1000);
            localStorage.setItem('marsvet-local-session-window',
                JSON.stringify({ startTime: t.startTime, durationMs: dur }));
        } catch (e) { /* storage is best-effort; never block the clock */ }
    }

    /** @private */
    _clearLocalSessionWindow() {
        try { localStorage.removeItem('marsvet-local-session-window'); } catch (e) { /* ignore */ }
    }

    /**
     * Has the device's per-device session already run out?
     *
     * Only ever true for a window that ENDED WITH THE APP OPEN. A tab closed
     * before the deadline is a COLD RETURN, which session-timer.js handles on
     * its own with a recoverable "Start a new session" screen — and that
     * escape is cleared out of the way at boot (see the MV_BOOT_STALE_LOCAL_TIMER
     * handling in init) so the session-ended lock can never land on top of it.
     * @private
     */
    _localSessionEnded() {
        try {
            if (this._isDemoMode()) return false;
            const w = JSON.parse(localStorage.getItem('marsvet-local-session-window') || 'null');
            if (!w) return false;
            const start = Number(w.startTime);
            const dur = Number(w.durationMs);
            if (!isFinite(start) || !isFinite(dur) || start <= 0 || dur <= 0) return false;
            return Date.now() >= (start + dur);
        } catch (e) { return false; }
    }

    /**
     * Re-show the firm "Session Complete" lock. Idempotent — SessionTimer's own
     * modal bails when one is already on screen, so the method is safe to call from
     * boot and from the scenario-entry gate in the same page life.
     * @private
     */
    _showSessionEndedLock() {
        try {
            if (window.SessionTimer && typeof window.SessionTimer.showExpirationModal === 'function') {
                // A teacher's pause stays a pause through a reload. Codex QA on
                // 9a5aa64: the refreshed page said "Session Complete" while the
                // lesson was only locked, and Unlock took the class on.
                window.SessionTimer.showExpirationModal(this._restoredLockIsPause() ? { midLesson: true } : {});
                return;
            }
            if (window.SessionLock && typeof window.SessionLock.showLockedMessage === 'function') {
                window.SessionLock.showLockedMessage();
            }
        } catch (e) { /* never let the lock UI break the boot */ }
    }

    /**
     * Is the lock a reload puts back up the teacher's pause? Only when the
     * device recorded the lesson's lock as a pause (_recordLiveSessionEnded,
     * `midLesson`) and no clock of its own has run out: a lock at the
     * deadline, an End and a spent window stay "Session Complete".
     * @private
     */
    _restoredLockIsPause() {
        try {
            if (this._localSessionEnded() || this._liveWindowSpent()) return false;
            if (!this._liveSessionEnded()) return false;
            const m = JSON.parse(localStorage.getItem(MV_LIVE_ENDED_KEY) || 'null');
            return !!(m && m.midLesson === true);
        } catch (e) { return false; }
    }

    /**
     * Has the cached LIVE class window already run out?
     *
     * The shared-clock counterpart of _localSessionEnded(). A shared clock is
     * deliberately never persisted to marsvet-session-timer, so after the AR
     * navigation marsvet-live-cache is the only record of it that survives —
     * and _cachedSharedClock() returns null once the window is spent, which
     * dropped the caller straight through to the per-device fallback and a
     * brand-new full-length clock.
     *
     * That is verbatim the failure _localSessionEnded() exists to prevent
     * ("a timed research condition a participant can reset with a refresh is
     * not a condition"), reproduced for the LIVE clock — the only clock a real
     * classroom uses. The Recorder whose 45 minutes ran out mid-report presses
     * F5 on the resume=ar URL and gets the form back, their text in it, and
     * 45:00 on the timer.
     *
     * Two escapes, both mirroring _localSessionEnded:
     *   • demo is a throwaway with no research data to protect;
     *   • a RUNNING per-device clock wins. marsvet-live-cache is deleted only
     *     by _lockOutLiveSession and _onTeamMembershipLost, so a device whose
     *     tab closed before the hub locked keeps a spent cache indefinitely —
     *     without the escape, a later solo/offline run would be locked out with no
     *     way back. A teacher Unlock or new Start is unaffected either way:
     *     _cacheActiveSession re-stamps endMs before the drop-in, and the live
     *     branch returns before the spent-window check is reached.
     * @private
     */
    _liveWindowSpent() {
        try {
            if (this._isDemoMode()) return false;
            if (this._isSessionActive()) return false;
            const c = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            return !!c && typeof c.endMs === 'number' && c.endMs > 0 && Date.now() >= c.endMs;
        } catch (e) { return false; }
    }

    /**
     * The lesson whose time ran out with the app closed: in the AR view, or on
     * a phone that had dropped the page. Only a lock takes the live cache away
     * (_lockOutLiveSession), so where a spent one is left the device never saw
     * the end, and what its student had typed and not sent was not handed in.
     * The app keeps the student's station (maybeResumeARScene) and closes the
     * lesson once the class's record is here (_onLiveSessionSnapshot). For two
     * hours, as long as a lesson's record counts there; null else.
     * @private
     */
    _lessonEndMissed() {
        try {
            if (!this._liveWindowSpent()) return null;
            const c = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            return (c.sessionId && Date.now() - c.endMs < 2 * 60 * 60 * 1000) ? c : null;
        } catch (e) { return null; }
    }

    /**
     * Was the page opened when the lesson's time had been up for a minute or
     * more? Its student was not there at the end: the page hands in a report
     * that was left, and logs nothing else of the lesson. An expiry logged an
     * hour later would lengthen the student's session by that hour.
     * @private
     */
    _openedAfterTheLesson() {
        const s = this._liveSession || {};
        return this._openedAt > Number(s.liveStartTimeMs) + Number(s.durationMs) + 60000;
    }

    /**
     * Remember that the LIVE lesson ENDED, now that the cache cannot.
     *
     * Written by _lockOutLiveSession, immediately after it drops the live
     * cache. See MV_LIVE_ENDED_KEY for why the two keys are not the same
     * thing: the ended key is only ever written by a device that WATCHED the lesson
     * end, so it cannot reproduce the "spent cache locks out a later solo run"
     * failure the deletion exists to prevent.
     * @private
     */
    _recordLiveSessionEnded(lockedDoc) {
        try {
            // Demo is a throwaway with no research data to protect, and an
            // examiner must be able to demo again — same exemption every other
            // window guard in app.js makes.
            if (this._isDemoMode()) return;
            localStorage.setItem(MV_LIVE_ENDED_KEY, JSON.stringify({
                // Diagnostics only: the guard below never compares ids. "Is a
                // lesson running NOW?" is answered by the live cache, which
                // _cacheActiveSession re-stamps before any drop-in.
                sessionId: (lockedDoc && lockedDoc.sessionId)
                    || (this._liveSession && this._liveSession.sessionId) || null,
                classId: (lockedDoc && lockedDoc.classId) || this._liveClassId || null,
                endedAt: Date.now(),
                // A teacher's pause (_isPausedLock): the AR page's guard says
                // "paused", not "Session Complete". It locks all the same.
                midLesson: this._isPausedLock(lockedDoc)
            }));
        } catch (e) { /* the lock still goes up without it */ }
    }

    /**
     * Keep listening AFTER the lock, so an Unlock still reaches us.
     *
     * The "Session Complete" modal is dismissable by nothing the student can
     * press — that is the point of a lock, and the app already had to fix the
     * consequence once: a device re-admitted underneath an overlay it could
     * not remove sat reading "wait for your teacher" while its lesson was
     * running again. On a resume boot NOTHING subscribes to classSessions
     * (that is the gap _rearmLiveFollowAfterNavigation exists for), so
     * a lock raised on such a boot would be a dead end for the full six hours
     * the marker lives.
     *
     * _rearmLiveFollowAfterNavigation cannot serve here: it seeds from the
     * live cache, which the lock deleted, and it marks the device as already
     * IN the run — the opposite of true. The method attaches the same single
     * subscription with nothing seeded, so a lesson that comes back arrives
     * through the ADMISSION branch, which is what re-entry after a lockout
     * is. If none comes back, nothing changes.
     * @private
     */
    _followClassAfterLockout() {
        try {
            if (this._liveSessionUnsub) return;          // already following
            // _subscribeLiveSession only assigns _liveSessionUnsub after an
            // await, so the check above cannot see a call still in flight —
            // and a boot can reach here twice (the lock at init, then the
            // refused resume). Two in-flight calls would leak the first
            // listener, which would then double-deliver every snapshot. Set
            // only once the call is certain, so an early attempt that bails
            // because Firebase is not up yet does not disarm the later one.
            if (this._lockoutFollowArmed) return;
            if (this._isDemoMode()) return;
            const db = this._getDb();
            if (!db) return;
            const m = JSON.parse(localStorage.getItem(MV_LIVE_ENDED_KEY) || 'null');
            const classId = (m && m.classId) || this._getTeamClassId();
            if (!classId && !this._isSandboxTeam()) return;
            this._lockoutFollowArmed = true;
            this._liveClassId = classId;
            this._subscribeLiveSession(classId, db);
        } catch (e) { /* the lock stands with or without the listener */ }
    }

    /** @private */
    _clearLiveSessionEnded() {
        try { localStorage.removeItem(MV_LIVE_ENDED_KEY); } catch (e) { /* ignore */ }
    }

    /**
     * Did the LIVE lesson the device was in already end?
     *
     * The third member of the family with _localSessionEnded() and
     * _liveWindowSpent(), and the one that covers what neither could: a lesson
     * the TEACHER finished (Lock, End, or the hub's silent auto-lock) rather
     * than one that ran off a clock the device can still read.
     * @private
     */
    _liveSessionEnded() {
        try {
            if (this._isDemoMode()) return false;
            // A live lesson cached as still OPEN outranks any past ending: the
            // teacher pressed Start or Unlock again, and _cacheActiveSession
            // has already re-stamped the cache ahead of the drop-in.
            if (this._liveCacheStillActive()) return false;
            const m = JSON.parse(localStorage.getItem(MV_LIVE_ENDED_KEY) || 'null');
            const at = m && Number(m.endedAt);
            if (!isFinite(at) || at <= 0) return false;
            return (Date.now() - at) < MV_LIVE_ENDED_MAX_AGE_MS;
        } catch (e) { return false; }
    }

    /**
     * Put the "Session Complete" lock back up after a reload.
     *
     * Restricted to a student who was still IN a scenario when the window ran
     * out — that is the state the lock interrupted, and marsvet-active-scenario
     * is cleared on the very next boot (maybeResumeARScene drops a pointer
     * whose session is over), so the restore cannot follow anyone into a later
     * lesson. The gate in _startSessionClock is what actually enforces the
     * lock; the restore only makes it VISIBLE again, so a student who refreshes is
     * told the session is over instead of silently finding the app inert.
     * @private
     */
    _restoreSessionEndedLock() {
        if (!this._readActiveScenario()) return;
        // Either clock. The live one is the classroom case.
        // And the teacher's Lock/End, which leaves no clock behind at all.
        if (!this._localSessionEnded() && !this._liveWindowSpent()
            && !this._liveSessionEnded()) return;
        this._showSessionEndedLock();
        // A lock raised at BOOT has no listener behind it — see
        // _followClassAfterLockout. Harmless for the per-device case: a solo
        // student has no class to follow and it returns without subscribing.
        this._followClassAfterLockout();
    }

    /**
     * The shared clock as last seen, or null.
     *
     * Deliberately strict, because the cached clock is the one path that can
     * resurrect a clock without the session doc in hand:
     *   • the cached window must still be OPEN. A finished session must lock,
     *     never restart — that is the failure "never persist a shared clock"
     *     was written to prevent, and re-introducing it here would be worse
     *     than a stale clock.
     *   • both numbers must be present and finite. A cache written before the
     *     numbers were cached has neither, so it falls through to the old
     *     behaviour rather than throwing.
     *
     * When the snapshot does land, startShared re-armed with the SAME epoch is
     * a no-op, so the authoritative value either agrees or corrects — the
     * bridge never fights the source of truth.
     * @private
     */
    _cachedSharedClock() {
        try {
            const c = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            if (!c) return null;
            const start = Number(c.liveStartTimeMs);
            const dur = Number(c.durationMs);
            if (!isFinite(start) || !isFinite(dur) || start <= 0 || dur <= 0) return null;
            if (!(start + dur > Date.now())) return null;   // window already spent
            return { liveStartTimeMs: start, durationMs: dur };
        } catch (e) {
            return null;
        }
    }

    /**
     * Did the lesson end by its clock? It was locked at the deadline, or its
     * time is up and nobody ended it: a pause that no Unlock undid (after the
     * time Unlock opens nothing), or a record still active, with no teacher's
     * page open to lock it.
     * @private
     */
    _endedByItsClock(doc) {
        const ends = doc ? Number(doc.liveStartTimeMs) + Number(doc.durationMs) : NaN;
        if (!isFinite(ends)) return false;
        return Date.parse(doc.lockedAt || doc.endTime || '') >= ends - 5000 ||
            (doc.state !== 'ended' && Date.now() >= ends);
    }

    // A teacher's Lock before the lesson's clock runs out is a pause: Unlock
    // takes the class back into the same lesson, and nothing is captured
    // (below). The hub's silent auto-lock at the deadline uses the same
    // 'locked' state, at the clock's end, and is no pause. Both times are
    // the teacher's device's. Once the lesson's time is up Unlock opens
    // nothing, so the pause is the end.
    _isPausedLock(doc) {
        if (!doc || doc.state !== 'locked' || doc.endedReason) return false;
        const at = Date.parse(doc.lockedAt || '');
        const ends = Number(doc.liveStartTimeMs) + Number(doc.durationMs);
        return isFinite(at) && isFinite(ends) && at < (ends - 5000) && Date.now() < ends;
    }

    _lockOutLiveSession(lockedDoc) {
        this._inLiveScenario = false;
        // Session ended/locked — drop the offline cache so a reconnect or reload
        // can't re-enter a finished session via the blip-tolerance path. Must
        // happen BEFORE the deferred re-key below: the re-key's own mid-run
        // guard reads the live cache, and a still-present entry would re-defer.
        try { localStorage.removeItem('marsvet-live-cache'); } catch (e) {}
        // A team answer still waiting for the record is never sent once the
        // lesson has stopped (decision-system.js), so it does not stay on the
        // device (Codex QA on 44e6407: End offline, then Back and Forward).
        try { localStorage.removeItem('marsvet-pending-team-answer'); } catch (e) {}
        // …and put in its place the one fact the deletion threw away: the
        // lesson is over. Without it the reload right after the lock found no
        // spent-window guard, no listener and no evidence of the last hour,
        // and _startSessionClock handed the student a brand-new full-length
        // clock on a finished lesson — the failure _liveWindowSpent was
        // written to prevent, on the clock a real classroom actually uses.
        this._recordLiveSessionEnded(lockedDoc);
        // The end-of-session capture, before the timer is silenced.
        //
        // The hub arms a silent auto-lock at liveStart + duration on the
        // TEACHER's clock; the student device's own tick fires on its own clock —
        // later on a phone re-based at drop-in, since getElapsed restarts from
        // the moment the device joined. stop() below makes tick() a permanent
        // no-op, so whichever arrived first decided whether the team's report
        // was ever captured: in the common case the lock won, and the lesson
        // ended with no auto-submit and no session_expired_no_submission —
        // the very event that exists so "the team reached the limit having
        // written nothing" is countable rather than inferred from an absence.
        //
        // When the lock IS the deadline, and when the teacher presses End. End
        // finishes the lesson, so a team's unsent report is handed in as it
        // stands, the way the deadline hands it in (the owner's decision,
        // 12 Dec 2026); before, a team that had filled its report but not sent
        // it lost it at End. A mid-lesson manual Lock can be undone with
        // Unlock, so it still just stops submissions rather than filing every
        // team's half-written report as their final answer, and a session
        // ended because another one started (endedReason) files nothing
        // either. The comparison (_endedByItsClock) is of the teacher's own
        // times; the student's clock has a say only where nobody ended the
        // lesson. handleExpiration is one-shot (warnings.expiredShown), so a
        // device whose own tick already fired does nothing here.
        try {
            const t = window.SessionTimer;
            const atDeadline = this._endedByItsClock(lockedDoc);
            const endedByTeacher = !!lockedDoc && lockedDoc.state === 'ended' && !lockedDoc.endedReason;
            if ((atDeadline || endedByTeacher) && t) {
                // Handles both cases itself: an active writing screen with
                // content is auto-submitted, anything else logs the
                // no-submission event. Not gated on the writing screen here —
                // a team still in AR at the deadline is exactly the case that
                // event was written for. An End before the deadline is named
                // in the session_expired event, so the data can tell the two
                // apart. Not gated on a running clock either: a device back
                // from the AR view, or reloaded to Team Setup, follows the
                // lesson before its clock restarts (_captureAtLessonEnd).
                this._captureAtLessonEnd(atDeadline ? undefined : 'teacher-end', lockedDoc);
            }
        } catch (e) { /* the lock must go up even if the capture throws */ }
        // A week change that arrived mid-run deferred its role re-key — the
        // run is over now, so the rotation may take the role, once the
        // report is handed in by the role that wrote it.
        this._runDeferredRoleRekey();
        // And close the PHASE log, for the same reason it is closed on
        // the completion path. endLocation() is reached only from
        // renderCurrentLocation (the student MOVED on) and showCompletion (the
        // student FINISHED). A lesson that ends on the clock, or that the
        // teacher Locks or Ends, is neither — so the station the team was
        // actually on emitted no phase_complete and no location_phase_summary
        // at all. That is precisely the team the timing data is most
        // interesting for: the one that ran out of time.
        this._endPhaseLog('session locked');
        try { if (window.SessionTimer) window.SessionTimer.stop(); } catch (e) {}
        // A review still open (a pause: nothing is captured) is closed as
        // "keep editing" before the session page hides it: hidden, it never
        // resolved and its submit stayed in progress. The draft stays.
        try { this._cancelSubmitReview?.(); } catch (e) { /* already closed */ }
        if (window.SessionTimer && typeof window.SessionTimer.showExpirationModal === 'function') {
            // A pause says so: "Session Complete" told every student the lesson
            // was over while the teacher meant to go on (Codex QA, 18 Dec 2026).
            window.SessionTimer.showExpirationModal(this._isPausedLock(lockedDoc) ? { midLesson: true } : {});
        } else if (window.SessionLock && typeof window.SessionLock.showLockedMessage === 'function') {
            window.SessionLock.showLockedMessage();
        }
    }

    _renderWaitingRoom(state) {
        // Remembered so a live EN/EL toggle can re-render the same state.
        this._waitingRoomState = state;
        const el = (id) => document.getElementById(id);
        const lang = (this.currentLanguage === 'el') ? 'el' : 'en';
        // 'ended-stale' is the SAME screen as 'ended' plus one extra line.
        // It is reached when the class doc is still marked active but is past
        // its clock: either the teacher's tab closed before the auto-lock
        // fired (the common case, and the message is simply true), or the
        // device's clock is fast by more than the lesson's remaining time (the
        // rarer case, and then the extra line is the fix). We cannot tell them
        // apart without a trusted clock, so we say the true thing and name the
        // one thing the student can check.
        const staleActive = state === 'ended-stale';
        const ended = state === 'ended' || staleActive;
        // 'blocked' is the same wait, reached a different way: the student
        // asked for the scenario list and the gate sent them here instead.
        // Without a line saying so, a deliberate redirect reads as the button
        // being broken.
        const blocked = state === 'blocked';
        const title = el('waiting-room-title');
        const sub = el('waiting-room-sub');
        const team = el('waiting-room-team');
        if (title) title.textContent = ended
            ? (lang === 'el' ? 'Η συνεδρία έληξε' : 'Session ended')
            : (lang === 'el' ? 'Περιμένουμε τον/την εκπαιδευτικό σου…' : 'Waiting for your teacher…');
        if (sub) sub.textContent = ended
            ? ((lang === 'el' ? 'Ο χρόνος τελείωσε. Περίμενε οδηγίες από τον/την εκπαιδευτικό σου.' : "Time's up. Please wait for your teacher's instructions.")
                + (staleActive
                    ? (lang === 'el'
                        ? ' Αν το μάθημα της τάξης σου συνεχίζεται, έλεγξε την ημερομηνία και την ώρα της συσκευής σου.'
                        : " If your class is still running, check your device's date and time.")
                    : ''))
            : blocked
                ? (lang === 'el' ? 'Η λίστα σεναρίων ανοίγει μόλις ο/η εκπαιδευτικός ξεκινήσει το μάθημα.' : 'The scenario list opens when your teacher starts the session.')
                : (lang === 'el' ? 'Η δραστηριότητα ξεκινά μόλις ο/η εκπαιδευτικός πατήσει «Έναρξη».' : 'The activity starts the moment your teacher presses Start.');
        if (team) team.textContent = this.teamName ? ((lang === 'el' ? 'Ομάδα: ' : 'Team: ') + this.teamName) : '';
        const spin = el('waiting-room-spinner');
        if (spin) spin.style.display = ended ? 'none' : '';
        const standingsBtn = el('waiting-room-standings');
        if (standingsBtn) standingsBtn.textContent = (lang === 'el') ? 'Κατάταξη' : 'View leaderboard';
        const changeRoleBtn = el('waiting-room-changerole');
        if (changeRoleBtn) {
            changeRoleBtn.textContent = (lang === 'el') ? 'Αλλαγή ρόλου' : 'Change role';
            // Changing role only makes sense before go-live; hide it once the
            // session has ended (the role is committed for that run).
            changeRoleBtn.style.display = ended ? 'none' : '';
        }
        // Escape hatch back to work already in progress.
        //
        // The live-session gate sends a student here when they ask for the
        // scenario list without a session running — including a student who
        // was WORKING IN a scenario and pressed "back to scenarios". Every
        // other control in the waiting room leads away from that work (training,
        // leaderboard, change role), so the only route back was pressing the
        // browser's Back button until the scenario reappeared. The gate is
        // right to withhold the LIST; it was never meant to strand someone
        // outside the scenario they were already in.
        //
        // Hidden once the session has ended: at that point the run is over
        // and the completion screen owns what happens next.
        const resumeBtn = el('waiting-room-resume');
        if (resumeBtn) {
            resumeBtn.textContent = (lang === 'el') ? 'Πίσω στο σενάριό σου' : 'Back to your scenario';
            const canResume = !ended && !!(this.currentScenario && this.currentScenario.id);
            resumeBtn.style.display = canResume ? '' : 'none';
        }
        const trainingBtn = el('waiting-room-training');
        if (trainingBtn) {
            trainingBtn.textContent = (lang === 'el') ? 'Δοκίμασε την εκπαιδευτική αποστολή' : 'Try the training mission';
            // Only while genuinely waiting (not after a session ended), and
            // only when a practice scenario actually resolves on the device.
            trainingBtn.style.display = (!ended && this._resolvePracticeScenarioId()) ? '' : 'none';
        }
    }

    // The Week 0 practice mission, from whichever bucket holds it — the
    // student's own subject first so analytics/labels stay on-track.
    _resolvePracticeScenarioId() {
        try {
            if (typeof SCENARIOS_DATA === 'undefined' || !SCENARIOS_DATA) return null;
            const practiceIn = (specKey) => {
                const d = SCENARIOS_DATA[specKey];
                const hit = d && Array.isArray(d.scenarios)
                    ? d.scenarios.find(s => s && (s.practice === true || Number(s.week) === 0))
                    : null;
                return hit ? hit.id : null;
            };
            if (this.currentSpecialization) {
                const own = practiceIn(this.currentSpecialization);
                if (own) return own;
            }
            for (const specKey of Object.keys(SCENARIOS_DATA)) {
                const hit = practiceIn(specKey);
                if (hit) return hit;
            }
        } catch (e) {}
        return null;
    }

    /**
     * Recompute the Previous/Next buttons for the current location.
     *
     * Lifted out of the location render so it can also run when the student
     * comes BACK to the location screen: "Back to Location" is a bare
     * showScreen('ar-screen'), so a student who opened the writing task,
     * submitted it, and returned would find Next still disabled from before
     * they wrote anything. On a multi-location scenario that is a hard stop:
     * the only way onward would be to leave the scenario and re-enter it, or
     * reload the page.
     *
     * Cheap and idempotent — three DOM reads and two writes — so calling it on
     * every return to the location screen costs nothing.
     */
    _refreshLocationNav() {
        const scenario = this.currentScenario;
        if (!scenario || !Array.isArray(scenario.locations)) return;
        const prevBtn = document.getElementById('prev-location-btn');
        const nextBtn = document.getElementById('next-location-btn');
        if (!prevBtn || !nextBtn) return;

        prevBtn.disabled = this.currentLocationIndex === 0;
        // Companion to the unfinished-location sweep — Next was disabled ONLY at the last index, so a team
        // could walk past a location without writing its report and only find
        // out at the end, when the scenario had already locked. Block the step
        // forward until the current location's report is submitted.
        const loc = scenario.locations[this.currentLocationIndex] || {};
        const responses = this.responses[scenario.id] || {};
        const needsReport = !!loc.writingTask &&
            !this._resolveLocationResponse(responses, this.currentLocationIndex, null, true);
        const isLast = this.currentLocationIndex === scenario.locations.length - 1;
        nextBtn.disabled = isLast || needsReport;
        // A teacher's own story has its report at the last station, so the
        // ones before it have nothing to write: their Writing Task button led
        // only to "No writing task for the current location".
        const writeBtn = document.getElementById('writing-task-btn');
        if (writeBtn) writeBtn.style.display = loc.writingTask ? '' : 'none';

        // Say WHY, when the reason is something the student can act on.
        //
        // Being on the last location is self-evident from the dots; an
        // unfinished writing task is not, and that is the case where the grey
        // button reads as the app being broken rather than as a step being
        // owed. Same defect shape as the waiting room that gave no reason for
        // withholding the scenario list.
        const hint = document.getElementById('next-blocked-hint');
        if (hint) {
            const show = needsReport && !isLast;
            hint.textContent = show
                ? window.i18nT('ar.nav.finishWritingFirst',
                    'Finish the current location’s writing task to move on.')
                : '';
            hint.style.display = show ? 'block' : 'none';
        }

        // The LAST location had no forward route of its own.
        //
        // "Continue →" on the post-submit feedback panel was the only control
        // that ever reached the completion screen. Leaving the writing screen
        // any other way — "← Back to Location" is a bare
        // showScreen('ar-screen') — dropped the student back here with Next
        // correctly grey (last location), Previous the only live button, and
        // nothing at all leading forward. The final report was written, saved
        // and accepted, and the scenario could not be finished: the same
        // "entry path computed something the return path never recomputed"
        // shape as the Next-button staleness above, but with no escape at all.
        //
        // Deliberately gated on the CURRENT location's report only, not on a local
        // scan of every location. The Recorder ROTATES, so an earlier report
        // legitimately may not exist on the device, and a local all-clear
        // check would hide the way out from exactly the teammates who cannot
        // see the team's work. The click routes through proceedAfterWriting(),
        // which applies the authoritative all-reports check against team
        // truth and walks the student back to any location still owed — so
        // offering the button early is recoverable, while withholding it is
        // not.
        this._renderFinishScenarioCta(isLast && !needsReport);
    }

    /**
     * Show/hide the "Finish scenario" CTA under the location nav.
     *
     * Built here rather than in index.html because it must not exist for the
     * majority of renders (every non-final location), and a permanently
     * present-but-hidden button in the nav row would reflow the four existing
     * nav buttons on every screen. Inserted BEFORE .ar-navigation so it reads
     * as the primary next step, above the Previous/Next bar.
     * @private
     */
    _renderFinishScenarioCta(show) {
        let btn = document.getElementById('finish-scenario-btn');
        if (!show) { if (btn) btn.style.display = 'none'; return; }

        if (!btn) {
            const nav = document.querySelector('#ar-screen .ar-navigation');
            if (!nav || !nav.parentNode) return;
            btn = document.createElement('button');
            btn.id = 'finish-scenario-btn';
            btn.type = 'button';
            btn.className = 'primary-btn';
            btn.style.cssText = 'max-width: 800px; margin: 10px auto 0;';
            btn.addEventListener('click', () => {
                // Same funnel as the feedback panel's "Continue →", so the
                // all-reports guard and every bit of end-of-writing teardown run
                // exactly once and in the same order on both routes.
                btn.disabled = true;
                Promise.resolve()
                    .then(() => this.proceedAfterWriting())
                    .catch((e) => console.warn('[MARS-VET] finish scenario failed:', e))
                    .finally(() => { btn.disabled = false; });
            });
            nav.parentNode.insertBefore(btn, nav);
        }
        // Both keys ARE in login-i18n.js now, so i18nT answers from the table
        // and the literals below are only the last-resort fallback for a page where
        // the table has not loaded. Kept in both languages regardless: the
        // button is the sole exit from the final location, and falling back to
        // English on a Greek class would be a worse failure than a slightly
        // redundant literal.
        const el = (this.currentLanguage === 'el');
        btn.textContent = window.i18nT('ar.nav.finishScenario',
            el ? 'Ολοκλήρωση σεναρίου →' : 'Finish scenario →');
        btn.setAttribute('aria-label', window.i18nT('a11y.finishScenario',
            el ? 'Ολοκλήρωση σεναρίου και προβολή της σύνοψης'
               : 'Finish the scenario and see your summary'));
        btn.style.display = 'block';
    }

    /**
     * Return to the scenario the device already has open.
     *
     * Deliberately NOT a way around the live-session gate: it reopens the one
     * scenario already loaded here, at the location the student had reached,
     * and does nothing at all when there is none. Browsing the LIST still
     * requires a live session.
     */
    _resumeScenarioFromWaitingRoom() {
        const id = this.currentScenario && this.currentScenario.id;
        if (!id) return;
        const at = Number.isInteger(this.currentLocationIndex) ? this.currentLocationIndex : 0;
        this.loadScenarioById(id, at);
    }

    // Waiting-room escape hatch: play the Week 0 training mission while the
    // teacher hasn't gone live yet. Deliberately does NOT touch _liveSession
    // or _inLiveScenario and keeps the classSessions listener running, so the
    // moment the teacher presses Start, snapshot case 1 still fires and pulls
    // the student into the live scenario on the shared clock. Without a live
    // session the clock falls back to the per-device timer.
    _startTrainingFromWaitingRoom() {
        if (this._inLiveScenario) return;
        const practiceId = this._resolvePracticeScenarioId();
        if (!practiceId) return;
        try {
            if (typeof SCENARIOS_DATA !== 'undefined' && SCENARIOS_DATA) {
                const holds = (specKey) => {
                    const d = SCENARIOS_DATA[specKey];
                    return d && Array.isArray(d.scenarios) && d.scenarios.some(s => s && s.id === practiceId);
                };
                if (!(this.currentSpecialization && holds(this.currentSpecialization))) {
                    for (const specKey of Object.keys(SCENARIOS_DATA)) {
                        if (holds(specKey)) { this.currentSpecialization = specKey; break; }
                    }
                }
            }
        } catch (e) {}
        this.loadScenarioById(practiceId, 0);
    }

    // "Change role" from the lobby: drop the live-session listener and return to
    // the role picker. Re-picking + Start re-enters the lobby. Only useful before
    // the teacher goes live — once in the scenario the role is committed.
    _leaveWaitingToChangeRole() {
        this._teardownLiveSession();
        this._inLiveScenario = false;
        this.showScreen('landing-screen');
    }

    // Ensure an (anonymous) auth session so Firestore reads/writes that require
    // request.auth != null (classSessions, roleRotationHistory) succeed. The
    // team-code entry path never signs in on its own. Idempotent.
    async _ensureAuth() {
        try {
            if (!window.firebase || !firebase.auth) return null;
            const auth = firebase.auth();
            // Wait for the persisted session to REHYDRATE before deciding:
            // checking currentUser synchronously races Firebase's async auth
            // restore, so a boot-time caller (saved-state restore →
            // _initRoleCoordination) saw null for a student who was actually
            // signed in with email/password and the anonymous sign-in below
            // REPLACED their real session (roster query
            // denied, login gate bounce). The first onAuthStateChanged tick
            // marks rehydration complete; raced against a timeout because a
            // wedged auth IndexedDB can stall it forever.
            await new Promise((resolve) => {
                let unsub = null;
                const timer = setTimeout(() => {
                    if (typeof unsub === 'function') { try { unsub(); } catch (e) {} }
                    resolve();
                }, 6000);
                try {
                    unsub = auth.onAuthStateChanged(() => {
                        clearTimeout(timer);
                        if (typeof unsub === 'function') { try { unsub(); } catch (e) {} }
                        resolve();
                    });
                } catch (e) { clearTimeout(timer); resolve(); }
            });
            // Never downgrade an existing session (email OR anonymous).
            if (auth.currentUser) return auth.currentUser;
            // Race against a timeout: a wedged Firebase-auth IndexedDB (the kind
            // of corrupt state that clearing storage fixes) can make
            // signInAnonymously() hang indefinitely. Callers await _ensureAuth() before
            // subscribing to the live session, so an un-timed hang strands the
            // student on the waiting-room spinner. After 6s we give up and let
            // the caller proceed (it degrades to the waiting room, not a hang).
            const signIn = auth.signInAnonymously().then(cred => (cred && cred.user) || null);
            const timed = new Promise(resolve => setTimeout(() => resolve(null), 6000));
            const user = await Promise.race([signIn.catch(() => null), timed]);
            return user || auth.currentUser || null;
        } catch (e) { console.warn('[auth] anonymous sign-in failed:', e); return null; }
    }

    // Student login Stage 2: if the logged-in student's email is on a team's
    // roster (set by the teacher in Manage teams), join that team automatically —
    // no code. Only ACTS on a match; otherwise it's a silent no-op and the normal
    // Team Setup stays, so unrostered/anonymous students are unaffected.
    //
    // The method arms a KEPT-ALIVE auth listener (not a one-shot race against a
    // timeout): auth-state rehydration on a fresh device (cold IndexedDB,
    // school Wi-Fi) can outlast any fixed wait, which would permanently
    // disable auto-placement for the whole page lifetime: the student would stay
    // stuck on "Your teacher will add you to a team." even after the teacher
    // assigned them. Whenever a real (email) account appears the roster
    // listener is (re)armed with that email; on sign-out it is torn down.
    // Called with a team already restored too — the callback then arms the
    // team-doc watch instead of the roster listener (see inside).
    _attemptRosterAutoPlace() {
        try {
            if (typeof firebase === 'undefined' || !firebase.auth || !firebase.firestore) return;
            if (typeof this._rosterAuthUnsub === 'function') return;  // already armed
            this._rosterAuthUnsub = firebase.auth().onAuthStateChanged((user) => {
                const email = (user && user.email) ? user.email.trim().toLowerCase() : null;
                if (!email) { this._teardownRosterWatch(); this._teardownCaptainRaceWatch(); return; }  // signed out / anonymous
                if (this.teamId) {
                    // A save resumed meanwhile. Auth resolving is also the first moment
                    // a RESTORED session can arm the team-doc membership
                    // watch: init()'s own arm ran before auth rehydrated and
                    // bailed on the no-email guard, so without the re-arm a
                    // reload kept a removed student in the phantom team.
                    // Idempotent — _initConditionWatch no-ops when already
                    // armed for the team.
                    this._initConditionWatch();
                    return;
                }
                this._armRosterWatch(email);
            });
        } catch (e) {
            console.warn('[roster] auto-place unavailable (falling back to Team Setup):', e);
        }
    }

    // (Re)subscribe the real-time roster listener for the given email. onSnapshot
    // fires immediately with the current result AND again the instant the
    // teacher writes the student's email into a team's roster (hub "Logged-in
    // students" panel → TeamManager.addToRoster → the team doc's roster
    // array), which is what flips the Team Setup screen to the team card
    // without a reload. array-contains on roster only (no compound index) —
    // the exact query shape the security rules authorise for a student's own
    // token email; the active flag stays filtered client-side.
    _armRosterWatch(email) {
        if (!email || this.teamId) return;
        this._teardownRosterWatch();                                  // never stack listeners
        this._rosterWatchEmail = email;
        try {
            this._rosterWatchUnsub = firebase.firestore().collection('teams')
                .where('roster', 'array-contains', email)
                .onSnapshot(
                    (snap) => this._onRosterSnapshot(snap, email),
                    (err) => {
                        // Transient failure (offline blip, auth token not yet
                        // attached, stale deployed rules): fall back to the
                        // retry timer, which re-ARMS the listener — no error
                        // path may leave the student unwatched forever.
                        console.warn('[roster] listener error — retrying:', err);
                        // A refusal can mean an unconfirmed e-mail (firestore.rules
                        // verifiedPerson). If the student has confirmed it since,
                        // say in another tab, a fresh token carries that before
                        // the retry instead of up to an hour later.
                        if (err && err.code === 'permission-denied') this._refreshVerifiedToken();
                        this._scheduleRosterRecheck();
                    }
                );
        } catch (e) {
            console.warn('[roster] subscribe failed — retrying:', e);
            this._scheduleRosterRecheck();
        }
    }

    async _refreshVerifiedToken() {
        try {
            const u = firebase.auth().currentUser;
            if (!u || u.isAnonymous || u.emailVerified) return;
            await u.reload();
            const fresh = firebase.auth().currentUser;
            if (fresh && fresh.emailVerified) await fresh.getIdToken(true);
        } catch (e) { /* the next retry tries again */ }
    }

    // Stop the captaincy-race watch (armed while the team-size picker is
    // up — see showTeamSizeSelector). Runs when the race resolves either
    // way and alongside the roster-watch teardown on sign-out.
    _teardownCaptainRaceWatch() {
        if (typeof this._captainRaceUnsub === 'function') { try { this._captainRaceUnsub(); } catch (e) {} }
        this._captainRaceUnsub = null;
    }

    // Stop the roster listener + its retry timer. Runs when a join lands, on
    // sign-out, and before every re-subscribe so listeners never stack. (The
    // auth listener itself stays alive: it re-arms the watch on re-login.)
    _teardownRosterWatch() {
        if (typeof this._rosterWatchUnsub === 'function') { try { this._rosterWatchUnsub(); } catch (e) {} }
        this._rosterWatchUnsub = null;
        clearTimeout(this._rosterRecheckTimer);
        this._rosterRecheckPending = false;
    }

    /**
     * Choose the roster team DETERMINISTICALLY, or admit we cannot.
     *
     * Returns the doc to join, `null` for "no match yet, keep listening", or
     * the AMBIGUOUS sentinel for "several classes claim the student".
     *
     * The tie-break is the class the device is actually in a lesson for.
     * That is the only signal that means anything here: a student rostered in
     * two classes is in exactly one of them right now, and the live session
     * says which. Document order says nothing at all.
     *
     * A sentinel rather than `null` for the ambiguous case, deliberately: they
     * need opposite handling — "no match" keeps waiting quietly, "several
     * matches" has to speak up. Collapsing them is how the ambiguity stayed silent.
     * @private
     */
    _pickRosterTeam(docs) {
        const active = (docs || []).filter(d => (d.data() || {}).isActive !== false);
        if (active.length === 0) return null;
        if (active.length === 1) return active[0];

        // Several classes claim the student. Prefer the one whose lesson the
        // device is in.
        const liveClassId = this._liveClassId
            || (this._liveSession && this._liveSession.classId)
            || null;
        if (liveClassId) {
            const inClass = active.filter(d => (d.data() || {}).classId === liveClassId);
            if (inClass.length === 1) return inClass[0];
            // Two teams in the SAME class is a different fault — the teacher's
            // own clash guard should have refused it — and still not something
            // to resolve by document order.
        }
        try {
            if (window.LA && LA.logEvent) {
                LA.logEvent('roster_placement_ambiguous', {
                    matches: active.length,
                    classIds: active.map(d => (d.data() || {}).classId || null),
                    liveClassId
                });
            }
        } catch (e) { /* telemetry is best-effort */ }
        return AMBIGUOUS;
    }

    _onRosterSnapshot(snap, email) {
        // The server answered, so the retry ladder starts low again. Not on a
        // cache-served snapshot: with persistence, a refused listen can fire
        // one from cache before its error, and resetting there would undo
        // the backoff on every try.
        if (snap && snap.metadata && !snap.metadata.fromCache) this._rosterRetryDelay = 8000;
        try {
            if (this.teamId) { this._teardownRosterWatch(); return; } // a save resumed meanwhile
            // CACHE-SERVED snapshots must not place anyone. With IndexedDB
            // persistence, the first snapshot after (re)arming can replay the
            // LAST lesson's roster — most damaging right after a mid-lesson
            // removal: the stale copy still lists the team the teacher just
            // took the student off, the join attempt below consumed the
            // watch ("torn down BEFORE acting") and then failed against the
            // server's rules — leaving the student with NO watch at all, so
            // the teacher's NEXT assignment never reached them. Keep
            // listening instead: the server snapshot follows the moment the
            // connection allows, and joining is a server-truth decision
            // anyway (the same provenance rule the class-week confirm uses).
            if (snap && snap.metadata && snap.metadata.fromCache) return;
            // The pick was `snap.docs.find(d => …isActive !== false)`: the
            // FIRST active team Firestore happened to return.
            //
            // addToRoster only refuses a duplicate WITHIN a class
            // (`t.classId === team.classId`), so a student rostered in two
            // classes matches two teams — and which one they landed in came
            // down to document order, silently, with no message to them or to
            // either teacher. They could sit in the wrong class's team for a
            // whole lesson and nothing would say so.
            const doc = this._pickRosterTeam(snap.docs);
            if (doc === AMBIGUOUS) {
                // Refuse to guess. Keep listening: the teacher removing them
                // from the other class's roster fires the snapshot again and
                // the placement resolves itself.
                this.showTeamError(window.i18nT('roster.multiClass',
                    'You are on the roster for more than one class, so we cannot tell which team to put you in. Ask your teacher to remove you from the class you are not in — you will join automatically once they do.'));
                return;
            }
            if (!doc) return;                                         // not assigned — keep listening
            const team = doc.data();
            // A full team must NOT consume the watch: tearing the
            // listener down would leave the student stranded on a dead error toast after
            // the failed join. Keep listening instead — the
            // teacher enlarging the team or freeing a slot fires the
            // snapshot again and the student joins automatically.
            const _members = Array.isArray(team.members) ? team.members : [];
            const _isMember = _members.some(m => m && (m.email === email || (this.studentId && m.id === this.studentId)));
            // The roster watch only fires for a ROSTERED email, and the join
            // transaction now raises maxSize for exactly that student. Testing
            // maxSize here would pre-empt it and keep showing "your team is
            // full" for a seat the transaction would have created. Four is the
            // real ceiling (the study's team is 3-4), so the guard below now means
            // "genuinely at four" rather than "at whatever the captain picked".
            if (!_isMember && team.isConfigured && _members.length >= 4) {
                this.showTeamError(window.i18nT('roster.teamFullWait',
                    'Your team is currently full. Stay on the page — you will join automatically as soon as your teacher frees a spot.'));
                return;
            }
            // The listener's job is done — torn down BEFORE acting so a second
            // snapshot can't re-enter the join mid-flight.
            this._teardownRosterWatch();
            // Cache the Firestore team into localStorage BEFORE joining. joinTeam()
            // / showTeamSizeSelector() resolve the team via getTeamByCode(), which
            // reads localStorage only — on the student's own (fresh) device the
            // teacher-created team isn't there, so the auto-join would silently
            // fail "Invalid team code". The Firestore copy is authoritative here.
            try {
                if (window.TeamManager) {
                    const stored = window.TeamManager.getStoredData();
                    const idx = stored.teams.findIndex(t => t.id === team.id);
                    if (idx === -1) stored.teams.push(team); else stored.teams[idx] = team;
                    window.TeamManager.setStoredData(stored);
                }
            } catch (e) { /* non-fatal — join may still resolve via fallback */ }
            // If the roster placed the student into a PAPER arm, record the
            // condition and send them straight to their profile — a paper
            // student never runs the app. (The team doc is authoritative:
            // condition is teacher-only writable.)
            try {
                if (team.condition && window.ConditionSystem
                    && window.ConditionSystem.isPaperCondition(team.condition)) {
                    // Record membership FIRST: paper students never run the AR
                    // join flow, so without the silent join the team doc's members[] stays
                    // empty — the teacher's team card reads "Waiting" forever
                    // and the paper progress log seeds no students. Registered
                    // before setCondition because its condition-changed event
                    // routes us away; _routeToPaperLanding holds (bounded) for
                    // the join promise so the transaction isn't killed mid-flight.
                    this._paperJoinPending = this._paperSilentJoin(team, email);
                    window.ConditionSystem.setCondition(team.condition, {
                        setBy: 'roster_autoplace', teamId: team.id, teamName: team.name
                    });
                    // Persist the team name for the profile page — a paper
                    // student never reaches the AR join flow that normally
                    // writes it, so without the stored name their profile header falls
                    // back to the generic "Your Team".
                    try { if (team.name) localStorage.setItem('marsvet-team-name', team.name); } catch (_) {}
                    this._routeToPaperLanding();
                    return;
                }
            } catch (_) { /* fall through to normal AR join */ }
            // Make sure we carry a stable identity into the join path.
            const user = firebase.auth().currentUser;
            this.studentEmail = email;
            // Rejoin continuity: the account may already BE on the team,
            // published from another device (or the same device before its storage
            // was cleared). Adopt that member id instead of minting a second
            // identity — the role claim, pending submissions and research
            // rows are all keyed under it, and a forked id turned a
            // mid-lesson rejoin into a dead end: the student's own role read
            // as "taken by a teammate" and every option greyed out.
            try {
                const mine = _members.find(m => m && m.email === email && typeof m.id === 'string');
                if (mine && mine.id !== this.studentId && window.PseudonymisedIds &&
                    window.PseudonymisedIds.adoptStudentId(mine.id)) {
                    this.studentId = mine.id;
                    if (mine.name && !this.studentName) this.studentName = mine.name;
                    localStorage.setItem('marsvet-student-id', mine.id);
                    if (window.LA) {
                        window.LA.participantId = mine.id;
                        localStorage.setItem(window.LA.PARTICIPANT_ID_KEY, mine.id);
                    }
                }
            } catch (e) { /* fall through — the mint path still yields a valid id */ }
            this.studentId = this.studentId || (user && user.uid) || ('S_' + email);
            this.studentName = this.studentName || (user && (user.displayName || user.email)) || email;
            if (!Array.isArray(team.members)) team.members = [];
            // Only the genuine first member becomes captain. A team is "fresh"
            // when it has no members AND no captain assigned yet. Checking
            // captainId (not just members.length) prevents a second student —
            // who may briefly read a not-yet-synced members:[] from Firestore —
            // from being handed the captain / size-selector flow a second time.
            if (team.members.length === 0 && !team.captainId) {
                this.showTeamSizeSelector(team);                      // first member sets size
            } else {
                this.joinTeamAsNonCaptain(team);                      // join existing team
            }
            // Same rule, same reason: the console on a shared classroom
            // tablet is not part of what the student consented to. The team
            // code is enough to follow the flow; the email is a minor's PII.
        } catch (e) {
            console.warn('[roster] auto-place skipped (falling back to Team Setup):', e);
            this._scheduleRosterRecheck();
        }
    }

    // Retry ladder for the roster LISTENER: when subscribing fails, re-arm it
    // after a pause — the onSnapshot stream is the steady state, the timer
    // only gets the student back onto it. It never gives up: the teacher may
    // assign the student at any point in the lesson, and a capped poll going
    // quiet was exactly the "stuck on Team Setup" bug the ladder replaces.
    // (A successful join / sign-out clears the timer via
    // _teardownRosterWatch, so it never spins for a placed student.)
    //
    // But it backs off: 8 s, doubling to 2 minutes, and back to 8 s once the
    // server answers. Every refused listen bills the rules' document reads,
    // and a student whose e-mail is not confirmed yet (firestore.rules
    // verifiedPerson) is refused on every try: at a flat 8 s, one class of
    // such students could spend the free plan's daily reads in a lesson.
    // Coming back to the tab (from the verification e-mail, say) retries at
    // once, with a fresh token.
    //
    // The retry email is re-resolved from the LIVE auth user at fire time:
    // the roster query is only authorised for the CURRENT token's email
    // (rules L504), so retrying with a remembered email while the session is
    // anonymous/absent is a guaranteed denial loop. With no email user signed
    // in the timer re-schedules itself and, in parallel, the kept-alive
    // onAuthStateChanged listener (_attemptRosterAutoPlace) re-arms the watch
    // the instant a real user's session (re)appears — so a torn-down watch is
    // never permanent while the student remains unplaced.
    _scheduleRosterRecheck() {
        if (this.teamId) return;
        clearTimeout(this._rosterRecheckTimer);
        const delay = this._rosterRetryDelay || 8000;
        this._rosterRetryDelay = Math.min(delay * 2, 120000);
        this._rosterRecheckPending = true;
        this._watchRosterVisibility();
        this._rosterRecheckTimer = setTimeout(() => this._runRosterRecheck(), delay);
    }

    _runRosterRecheck() {
        this._rosterRecheckPending = false;
        if (this.teamId) return;
        let live = null;
        try { live = firebase.auth().currentUser; } catch (e) { /* no auth */ }
        const liveEmail = (live && live.email) ? live.email.trim().toLowerCase() : null;
        const email = liveEmail || this._rosterWatchEmail;
        if (liveEmail) {
            this._armRosterWatch(liveEmail);
        } else if (email) {
            // Auth not (re)resolved to a real user yet — keep the ladder
            // alive so the watch re-arms as soon as it is.
            this._scheduleRosterRecheck();
        }
    }

    // Registered once per page. A retry that is waiting runs as soon as the
    // student is back on the tab, so a long pause never stands between a
    // confirmed e-mail and the team card.
    _watchRosterVisibility() {
        if (this._rosterVisibilityWatched || typeof document === 'undefined') return;
        this._rosterVisibilityWatched = true;
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible' || !this._rosterRecheckPending || this.teamId) return;
            clearTimeout(this._rosterRecheckTimer);
            this._rosterRecheckPending = false;
            this._rosterRetryDelay = 8000;
            this._refreshVerifiedToken().then(() => this._runRosterRecheck());
        });
    }

    // ── Role rotation (one role per teammate per week + 6-week cycle) ───────
    // When a student picks a role it is CLAIMED for their team + week in the
    // roleRotationHistory collection ({teamId}_w{week} doc, roles map of
    // role → studentId); a role a teammate already holds for the week is greyed
    // out and can't be taken. Across the 6-week cycle roles the student
    // already played are also marked out (js/role-rotation.js) until they
    // have visited every role slot at least once — teams are fixed, roles
    // rotate. Degrades to the old free pick when Firebase isn't available.
    async _initRoleCoordination() {
        const db = this._getDb();
        // Returning students (saved-state restore) reach here without the join
        // flow having stamped this.studentId — resolve the device's spec-format
        // S### (the same identity joinTeamAsCaptain/NonCaptain would set) so
        // their claims and rotation history key consistently across sessions.
        if (!this.studentId) {
            try {
                const sid = this.generateStudentId();
                if (sid) this.studentId = sid;
            } catch (e) { /* stay unarmed below */ }
        }
        if (!db || !this.teamId || !this.studentId) return;
        // Generation guard: joins, saved-state restore and week refreshes can
        // all (re)initialise concurrently — only the latest run may win.
        const gen = (this._roleCoordGen = (this._roleCoordGen || 0) + 1);
        // No claim record before the week is verified (_roleWeekSettled): the
        // picker waits from here, so a pick made while the class record is
        // still on its way is only held on the device.
        if (!this._roleWeekSettled()) this._waitForRoleWeek();
        // Agree on the week FIRST: claims keyed to a stale per-device cached
        // week would land in a different {teamId}_w{N} doc than teammates',
        // silently allowing duplicate roles. refreshClassWeek() re-enters
        // _initRoleCoordination when the week changed, so bail out here if it did.
        try { await this.refreshClassWeek(); } catch (e) { /* keep cached week */ }
        if (gen !== this._roleCoordGen) return;
        await this._ensureAuth();
        if (gen !== this._roleCoordGen) return;
        this._teardownRoleCoord();
        if (!this._roleWeekSettled()) { this._waitForRoleWeek(); return; }
        this._roleCoordWaiting = false;
        const week = this.getCurrentWeek();
        // The doc id may only carry a week the device can VOUCH for.
        // See _roleCoordDocId. When it cannot, the week field is written null
        // so the claims never masquerade as a particular week's rotation
        // history — the same treatment Week 0 gets.
        const confirmed = this._classWeekConfirmed === true;
        this._roleCoordWeek = confirmed ? week : null;
        this._roleCoordRef = db.collection('roleRotationHistory').doc(this._roleCoordDocId(week));
        // Rotation history: pull the team's earlier-week claim docs so roles
        // the student already held can be marked out for the rest of the cycle.
        try {
            const snap = await db.collection('roleRotationHistory')
                .where('teamId', '==', this.teamId).get();
            if (gen !== this._roleCoordGen) return;
            const docs = [];
            // The week a record belongs to is the one in its id
            // ({teamId}_w{N}): a claim in flight at a week change used to
            // stamp the NEXT week on the old record (Codex QA, 18 Dec 2026:
            // T001_w2.week became 3 when Week 3 opened), and the history then
            // left that week out, so roles came round again.
            snap.forEach((d) => {
                const data = d.data() || {};
                const idWeek = this._claimDocWeek(d.id);
                docs.push(idWeek !== null ? Object.assign({}, data, { week: idWeek }) : data);
            });
            this._myPastRoles = window.RoleRotation
                ? window.RoleRotation.buildRoleHistory(docs, this.studentId, week)
                : [];
            // Kept for the teammates' half of the check in _claimRole: the
            // same docs hold every teammate's earlier weeks.
            this._roleHistoryDocs = docs;
            this._roleHistoryWeek = week;
        } catch (e) { this._myPastRoles = []; this._roleHistoryDocs = []; }
        // The success path re-checks the generation after the history
        // query but the catch fell through, so a stale run whose query
        // rejected (offline blip) still subscribed below and overwrote
        // this._roleCoordUnsub. When the newer run later assigned its own
        // handle, the stale listener was orphaned — kept writing _roleClaims
        // from an old team/week doc after every subsequent teardown.
        if (gen !== this._roleCoordGen) return;
        try {
            this._roleCoordUnsub = this._roleCoordRef.onSnapshot((snap) => {
                this._roleClaims = (snap.exists && snap.data() && snap.data().roles) ? snap.data().roles : {};
                this._roleClaimsLoaded = true;
                // Which record holds the student's role, under which id: the
                // AR page follows it (ar-session-guard, a role moved away).
                this._noteRoleClaimRecord();
                // First, with the role this page entered the lesson with.
                this._leaveLessonIfRoleMoved();
                // Rejoin continuity: surface the student's own live claim
                // back into an empty picker before availability greys it out.
                this._restoreOwnRoleClaim();
                this._applyRoleAvailability();
                // And whatever else this device shows: the role the record
                // holds for the student (_settleRoleToRecord), and the team
                // entry with it.
                this._settleRoleToRecord();
                if (typeof this._reconcileMemberRole === 'function') this._reconcileMemberRole(this._lastTeamDocData);
                // The team and the database are up: a Recorder back on Team
                // Setup gets the station's report from the team's draft.
                const landing = document.getElementById('landing-screen');
                if (landing && landing.classList.contains('active') && typeof this._prefetchSetupDraft === 'function'
                    && document.getElementById('landing-resume-banner')) this._prefetchSetupDraft();
            }, (e) => console.warn('[roleCoord] listener:', e));
        } catch (e) { /* leave the picker fully enabled */ }
        this._applyRoleAvailability();
        // Retro-claim: the picker is armed at init but the team join resolves
        // asynchronously, so a role picked in that window (or restored from a
        // previous session) was never claimed — teammates couldn't see it and
        // duplicates slipped through. Claim it now; on conflict or a rotation
        // violation _claimRole reverts the picker and explains why.
        // A role restored from an EARLIER week must never be
        // auto-re-claimed.
        //
        // Weeks 2-4 were only safe by accident: rolesToMarkOut rejected the
        // repeat. Once the student has held every role the cycle COMPLETES and
        // that function resets to [] (role-rotation.js), so from week 5 the
        // retro-claim below silently re-pinned every student to their week-4
        // role — for the whole LOW-scaffolding half of the study. No conflict
        // could catch it either: each teammate re-claims their own distinct
        // role, so the transaction's role-taken check never fires. Meanwhile
        // the Teams tab tells the teacher rotation is automatic and needs no
        // intervention, and the student sees their old role pre-selected with
        // Start already enabled.
        //
        // A device with a pre-fix blob (no roleWeek) re-picks once, and a Week
        // 0 trial role no longer carries into week 1 — both correct.
        // _restoreOwnRoleClaim still resumes a genuine same-week claim from the
        // snapshot, so a mid-week reload is unaffected.
        if (confirmed && !this._pendingRoleClaim && Number(this._roleClaimWeek) !== week) {
            this.currentRole = '';
            this._roleClaimWeek = null;
            const _sel0 = document.getElementById('role-select');
            if (_sel0) _sel0.value = '';
            this.updateStartButton();
        }
        const pickedBefore = !!this._pendingRoleClaim;
        const want = this._pendingRoleClaim || this.currentRole;
        this._pendingRoleClaim = null;
        // Never AUTO-claim into a past week's doc. A fat-fingered week
        // rollback (2 → 1 → back to 2 within a minute) would otherwise make every
        // device retro-claim its CURRENT role into the week-1 history doc —
        // deleting the student's genuine week-1 entry inside the claim
        // transaction and falsifying the rotation record. Past-week docs are
        // treated as immutable by the automatic path; a deliberate teacher
        // rollback still works because students can re-pick by hand (the
        // picker's own claims don't come through here).
        let rolledBack = false;
        try {
            const hw = parseInt(localStorage.getItem(this._weekHighwaterKey()) || '0', 10);
            rolledBack = this._classWeekConfirmed === true &&
                Number.isInteger(week) && week < hw;
        } catch (e) { rolledBack = false; }
        // Nor mid-run. A reload during a live scenario re-inits with the
        // ALREADY-BUMPED localStorage week, and the retro-claim's rotation
        // rejection would wipe the role the student is actively holding — the
        // exact harm the _deferredRoleRekey path defers when the bump arrives
        // without a reload. _liveCacheStillActive is the persisted form of
        // _inLiveScenario (written on live entry, cleared at lockout), so it
        // survives the reload; the deferred flag makes the run's end re-key.
        const midRun = this._inLiveScenario === true || this._liveCacheStillActive();
        if (midRun) { this._deferredRoleRekey = true; }
        // A pick made before coordination was up is the student's own choice
        // and may move their claim; a role carried in from earlier (the team
        // blob, a reload, another tab) may only confirm the claim the record
        // holds, never move it (Codex QA on 81b3c3d: two tabs, two roles).
        if (want && !rolledBack && !midRun) { await this._claimRole(want, false, { keepHeld: !pickedBefore }); }
    }

    /**
     * Firestore doc id for the team's role-claim coordination.
     *
     * The id was always `{teamId}_w{getCurrentWeek()}`, and getCurrentWeek
     * is purely device-local:
     *
     *     return parseInt(localStorage.getItem('marsvet-current-week') || '1');
     *
     * refreshClassWeek() is wrapped in try/catch and silently keeps the cached
     * week on ANY miss — a classId or teamName mismatch, an offline blip. So
     * two teammates could hold different cached weeks (a fresh device defaults
     * to '1' while a returning one cached '2') and claim into
     * {teamId}_w1 and {teamId}_w2. The transactional uniqueness guard
     * (`if (roles[role] && roles[role] !== myId) throw 'role-taken'`) only
     * protects claims WITHIN one doc, so each saw the other's role as free and
     * BOTH could take Recorder. The one-role-per-teammate invariant the whole
     * research design rests on failed silently, and the role telemetry for
     * that team was corrupted.
     *
     * The week may key the doc only when it came from the shared class record
     * (_applyClassWeek matched the student's class). Otherwise every device
     * falls back to ONE fixed doc per team — teammates who cannot agree on the
     * week can still agree on each other, which is what the guard needs.
     * @private
     */
    _roleCoordDocId(week) {
        if (this._classWeekConfirmed === true) return this.teamId + '_w' + week;
        return this.teamId + '_wpending';
    }

    /**
     * May the claim record be read and written? Only once the server's copy
     * of the class has answered: the week confirmed from it, or no week in it
     * for the team (_noClassWeekFromServer), when the team's shared
     * {teamId}_wpending record is the only one its devices can agree on.
     * Codex QA on 44e6407: with the database out, a page opened by Back and
     * Forward read the empty {teamId}_wpending record from its cache, blanked
     * the student's role and the team entry, and a pick there wrote a second
     * record and a second Navigator into the team while the week's record
     * still held the student as the Recorder.
     * @private
     */
    _roleWeekSettled() {
        return this._classWeekConfirmed === true || this._classWeekNone === true;
    }

    /**
     * Until the week is verified the device reads and writes no claim record
     * and no team entry: the picker shows the role the device holds and
     * offers no other, and a pick made all the same is held on the device and
     * claimed, with every check, in the verified week's record
     * (_initRoleCoordination's retro-claim). The re-key in _applyClassWeek
     * brings the coordination up when the server answers.
     * @private
     */
    _waitForRoleWeek() {
        this._roleCoordWaiting = true;
        this._applyRoleAvailability();
        this.updateStartButton();
    }

    /**
     * The server's copy of the classes has been applied (_applyClassWeek)
     * and confirmed no week for the team, whose own record was at hand to
     * match against (no class, none matched, no week in it), or the classes
     * cannot be read: the team's devices coordinate in {teamId}_wpending.
     * @private
     */
    _classWeekAfterServer(fromCache) {
        try {
            if (fromCache || this._classWeekConfirmed === true || !this.teamId) return;
            const team = (window.TeamManager && typeof window.TeamManager.getTeamById === 'function')
                ? window.TeamManager.getTeamById(this.teamId) : null;
            // Not without the team's own record: the match may only be waiting for it.
            if (team) this._noClassWeekFromServer();
        } catch (e) { /* the week stays unverified */ }
    }

    _noClassWeekFromServer() {
        if (this._classWeekConfirmed === true || this._classWeekNone === true) return;
        this._classWeekNone = true;
        if (this._roleCoordWaiting && this.teamId && this.studentId) {
            try { this._initRoleCoordination(); } catch (e) { /* the next apply re-keys */ }
        }
    }

    /**
     * The week a claim record belongs to, read off its id ({teamId}_w{N}),
     * or null for the unconfirmed-week record ({teamId}_wpending). A
     * DocumentReference or a plain id.
     * @private
     */
    _claimDocWeek(refOrId) {
        const id = (refOrId && typeof refOrId === 'object') ? refOrId.id : refOrId;
        const m = /_w(\d+)$/.exec(String(id || ''));
        return m ? Number(m[1]) : null;
    }

    _teardownRoleCoord() {
        if (typeof this._roleCoordUnsub === 'function') { try { this._roleCoordUnsub(); } catch (e) {} }
        this._roleCoordUnsub = null; this._roleCoordRef = null; this._roleCoordWeek = null;
        this._roleClaims = {}; this._myPastRoles = []; this._roleHistoryDocs = [];
        this._roleClaimsLoaded = false;
    }

    // The team's designed size — CAPACITY, not who turned up.
    //
    // Team size is now one of two named questions, answered in
    // js/team-size.js: capacity for SCORING, presence for GATING. _getTeamSize is
    // capacity, and every scoring consumer (cases-framework's integration
    // requirements and turn balance) reads it through here, unchanged.
    // RashomonNarrative completeness was named here too until it
    // moved to presence with the rest of the gates — see _rashomonOptions.
    // An absent teammate must count against the team;
    // re-normalising to whoever showed up would flatter exactly the teams that
    // collaborated least.
    //
    // Kept as a method rather than replaced at ~30 call sites: the name is
    // right for what it returns, and TeamSize.capacity() is the same value
    // resolved in one place instead of three.
    _getTeamSize() {
        if (window.TeamSize) return window.TeamSize.capacity(this.teamId);
        try {
            if (window.TeamManager && this.teamId) {
                const t = TeamManager.getTeamById(this.teamId);
                if (t && t.maxSize) return parseInt(t.maxSize, 10);
            }
        } catch (e) { /* fall through to full team */ }
        return 4;
    }

    // How many teammates are actually on the roster — PRESENCE.
    //
    // The role picker is a GATE, so it must size itself from who is
    // really here. Sizing the rotation from capacity created a role slot
    // nobody could fill: a team declared maxSize 4 with three students was
    // offered a Critic, the three took Navigator/Narrator/Critic, and NOBODY
    // held Recorder — so the recorder gate blocked the team's submission for
    // the entire week.
    _teamSizeForGating() {
        if (window.TeamSize) {
            return window.TeamSize.forGating(this._rosterMembers(), this.teamId);
        }
        return this._getTeamSize();
    }

    // The live roster, when the device holds one. Read through TeamManager
    // first because it is the freshest; the stored blob is the same list
    // mirrored for pages that do not load it.
    _rosterMembers() {
        try {
            if (window.TeamManager && typeof TeamManager.getTeamById === 'function' && this.teamId) {
                const t = TeamManager.getTeamById(this.teamId);
                if (t && Array.isArray(t.members) && t.members.length) return t.members;
            }
        } catch (e) { /* fall through — TeamSize reads the stored blob itself */ }
        return null;
    }

    // Roles the student already played in earlier weeks of the CURRENT
    // rotation cycle (empty once they've visited every slot — the cycle then
    // resets). Applies a final safety valve on top of RoleRotation's: history
    // marks combined with teammate claims must always leave at least one
    // pickable option, otherwise the history marks are ignored.
    _effectiveMarkedOutRoles() {
        if (!window.RoleRotation || !window.ResearchConfig ||
            window.ResearchConfig.ROLE_ASSIGNMENT_STRATEGY !== 'rotation') return [];
        const sel = document.getElementById('role-select');
        const allRoles = sel
            ? Array.from(sel.options).map((o) => o.value).filter(Boolean)
            : window.RoleRotation.ALL_ROLES;
        // GATING, so presence. Sizing the rotation cycle from capacity
        // created a slot nobody could fill, and a cycle that never completes
        // never resets its marks.
        const marked = window.RoleRotation.rolesToMarkOut(
            this._myPastRoles || [], this._teamSizeForGating(), allRoles);
        if (!marked.length) return marked;
        // Whole slots: in a 2-member team a teammate on Navigator holds the
        // Narrator half of the pair too (RoleRotation.slotClaims).
        const claims = (typeof window.RoleRotation.slotClaims === 'function')
            ? window.RoleRotation.slotClaims(this._roleClaims || {}, this._teamSizeForGating(), allRoles)
            : (this._roleClaims || {});
        const myId = this.studentId;
        // The valve counted a role the picker then disabled.
        //
        // allRoles comes off the DOM, and the Critic <option> is only ever
        // disabled, never removed, so it was always in allRoles. In any team
        // that does not use a standalone Critic, _applyRoleAvailability greys
        // that option out a few lines later — so the valve asked "is anything
        // still open?", was answered "yes, the Critic", kept the history
        // marks, and the picker then disabled the Critic anyway.
        //
        // Worse than a bad edge case: cycleGroups dropped 'critic' for sub-4
        // teams so it was never marked out, and _claimRole's noCriticClaim
        // guard meant no teammate could ever claim it — so in a team of three or
        // two, 'critic' was UNCONDITIONALLY in stillOpen and the last-resort
        // reset could never fire at all. Measured on the real functions: a
        // trio in week 2 where two teammates swapped roles, and a dyad whose
        // members both played navigator/narrator, each leave the third student
        // with all four options disabled, currentRole '' and Start off, with
        // no toast, no hint and no teacher control that frees a claim. A team
        // of four with the identical claim/history shape was always fine.
        const pickable = this._rolesThisTeamUses(allRoles);
        const stillOpen = pickable.filter((r) =>
            marked.indexOf(r) === -1 && !(claims[r] && claims[r] !== myId));
        return stillOpen.length ? marked : [];
    }

    /**
     * The roles the team's picker will actually enable, out of the ones the
     * markup offers. One source, so the availability pass and the
     * marked-out valve above cannot disagree about the Critic again.
     * @private
     */
    _rolesThisTeamUses(allRoles) {
        const roles = allRoles || [];
        return this._usesStandaloneCritic() ? roles : roles.filter((r) => r !== 'critic');
    }

    /**
     * Does the team give the Critic a seat of its own? True for teams of
     * four and three (a team of three pairs Navigator+Narrator instead);
     * false for a team of two, where the Critic goes with the Recorder.
     * @private
     */
    _usesStandaloneCritic() {
        // The standalone Critic is decided by the declared roster, not by
        // CAPACITY (a team of three declared as four must not be offered a
        // Critic and leave the Recorder unheld) and not by an exact `=== 3`
        // (a two-person team must not get one either).
        return !window.TeamSize
            ? this._getTeamSize() >= 3
            : window.TeamSize.usesStandaloneCritic(this._rosterMembers(), this.teamId);
    }

    // Put the student's own live claim back into an empty picker. Runs off
    // the claims snapshot so a rejoining device (new phone, cleared storage)
    // resumes the role the student already holds in the current week — the claim doc is
    // authoritative, and the rejoining device's picker change handler was never
    // involved in making it.
    _restoreOwnRoleClaim() {
        if (this.currentRole || !this.studentId) return;   // a live pick always wins
        // Not while a claim or a release is on its way: a student who had
        // just cleared their pick got the old role back from a snapshot
        // taken before the release landed (Codex QA on 81b3c3d).
        if (this._claimPending !== null && this._claimPending !== undefined) return;
        const claims = this._roleClaims || {};
        const mine = Object.keys(claims).find((r) => claims[r] === this.studentId);
        if (!mine) return;
        this.currentRole = mine;
        // The restored claim came from the CURRENT week's claims doc, so it is fresh.
        this._roleClaimWeek = this.getCurrentWeek();
        const sel = document.getElementById('role-select');
        if (sel) sel.value = mine;
        this.updateStartButton();
        // The team entry too: a restored claim never reached members[].role.
        this._syncMemberRole(mine);
    }

    // Grey out roles a teammate already holds for the week AND roles the
    // student already played earlier in the cycle; clear the device's pick if a
    // concurrent claim just took it.
    _applyRoleAvailability() {
        const sel = document.getElementById('role-select');
        if (!sel) return;
        // Teams of two and three hold roles in pairs: a teammate on
        // Navigator greys out the Narrator half too, so nobody splits a pair
        // and leaves another seat empty (RoleRotation.slotClaims; a team of
        // four is unchanged).
        const optionRoles = Array.from(sel.options).map((o) => o.value).filter(Boolean);
        const seatSize = this._teamSizeForGating();
        const claims = (window.RoleRotation && typeof window.RoleRotation.slotClaims === 'function')
            ? window.RoleRotation.slotClaims(this._roleClaims || {}, seatSize, optionRoles)
            : (this._roleClaims || {});
        // The seat each option sits in, so an open paired option can say
        // which other role comes with it.
        const seats = (window.RoleRotation && typeof window.RoleRotation.cycleGroups === 'function')
            ? window.RoleRotation.cycleGroups(seatSize, optionRoles) : [];
        const roleNames = {
            navigator: window.i18nT('role.navigator', 'Navigator'),
            narrator: window.i18nT('role.narrator', 'Narrator'),
            recorder: window.i18nT('role.recorder', 'Recorder'),
            critic: window.i18nT('role.critic', 'Critic')
        };
        const roleName = (r) => roleNames[r] || r;
        const pairLbl = (r) => {
            const seat = seats.find((g) => g.indexOf(r) !== -1);
            const others = seat ? seat.filter((x) => x !== r) : [];
            return others.length
                ? ' ' + window.i18nT('onboard.role.pairWith', '— together with the {role} role')
                    .replace('{role}', others.map(roleName).join(' + '))
                : '';
        };
        const myId = this.studentId;
        const markedOut = this._effectiveMarkedOutRoles();
        const takenLbl = ' ' + window.i18nT('onboard.role.taken', '— taken by a teammate');
        const playedLbl = ' ' + window.i18nT('onboard.role.played', '— already played, pick a new one');
        // Four roles operate in every team. Only a team of two has no
        // standalone Critic option: the Critic goes with the Recorder there,
        // so the option greys out and the Recorder option carries the pair.
        //
        // Through the shared helper, so the marked-out valve in
        // _effectiveMarkedOutRoles decides the Critic question the same way.
        // The two once held separate copies of the question and could disagree,
        // leaving a trio with every option disabled.
        const noCritic = !this._usesStandaloneCritic();
        const unusedLbl = ' ' + window.i18nT('onboard.role.criticWithRecorder', '— held with the Recorder in a team of 2');
        // The week not verified yet (_waitForRoleWeek): no role is offered,
        // and the one the device holds stays shown.
        if (this._roleCoordWaiting && !this._roleCoordRef) {
            const waitLbl = ' ' + window.i18nT('onboard.role.waitingWeek', '— waiting for your class');
            Array.from(sel.options).forEach((opt) => {
                if (!opt.value) return;
                const key = opt.getAttribute('data-i18n');
                const mapped = (key && window.LoginI18n && window.LoginI18n.map && window.LoginI18n.map[key]);
                const base = mapped ? window.i18nT(key) : (opt.getAttribute('data-base-label') || opt.textContent);
                opt.setAttribute('data-base-label', base);
                opt.disabled = opt.value !== (this.currentRole || '');
                opt.textContent = base + (opt.disabled ? waitLbl : '');
            });
            return;
        }
        Array.from(sel.options).forEach((opt) => {
            if (!opt.value) return;
            if (noCritic && opt.value === 'critic') {
                opt.disabled = true;
                const key0 = opt.getAttribute('data-i18n');
                const base0 = (key0 && window.LoginI18n && window.LoginI18n.map && window.LoginI18n.map[key0])
                    ? window.i18nT(key0)
                    : (opt.getAttribute('data-base-label') || opt.textContent);
                opt.setAttribute('data-base-label', base0);
                opt.textContent = base0 + unusedLbl;
                return;
            }
            const state = window.RoleRotation
                ? window.RoleRotation.roleState(opt.value, { claims, myId, markedOut })
                : ((claims[opt.value] && claims[opt.value] !== myId) ? 'taken' : 'free');
            opt.disabled = state !== 'free';
            // Resolve the clean label from the i18n map (options carry
            // data-i18n keys) so suffixes survive a language flip; fall back
            // to the cached base label for options without a key.
            const key = opt.getAttribute('data-i18n');
            const mapped = (key && window.LoginI18n && window.LoginI18n.map && window.LoginI18n.map[key]);
            const base = mapped ? window.i18nT(key)
                : (opt.getAttribute('data-base-label') || opt.textContent);
            opt.setAttribute('data-base-label', base);
            opt.textContent = base + (state === 'taken' ? takenLbl : (state === 'played' ? playedLbl : pairLbl(opt.value)));
        });
        if (this.currentRole && claims[this.currentRole] && claims[this.currentRole] !== myId &&
            !(this._claimPending !== null && this._claimPending !== undefined)) {
            // A teammate holds it (a pick kept after its save failed, lost to
            // a teammate's claim): back to what the record holds for the
            // student, not to a blank picker beside a role still held (Codex
            // QA on 81b3c3d, two learners taking a vacated Navigator).
            this._pendingRoleClaim = null;
            this._backToHeldRole(this._heldClaimRole(), sel);
        }
        if (noCritic && this.currentRole === 'critic') {
            this.currentRole = ''; this._roleClaimWeek = null; sel.value = ''; this.updateStartButton();
        }
    }

    // Claim a role transactionally (releasing any role I held). Rejects if a
    // teammate grabbed it first or the student already played it earlier in
    // the cycle — the picker reverts and nudges another choice.
    // Returns true when the pick may stand, false when it was rejected.
    //
    // One claim at a time decides. Codex QA on c93ea2d, four devices
    // switching roles in a ring 70 ms apart: one device SHOWED Narrator with
    // Start enabled while its claim record, its team entry and currentRole
    // all said Critic, and Start entered it as the Critic. So: while a claim
    // is on its way Start is off; a newer pick supersedes an older one still
    // on its way (the older writes nothing and changes nothing here); a
    // refused pick goes back to the role the record still holds; and once
    // the latest claim settles the picker shows currentRole, the role the
    // record holds and the role Start enters.
    async _claimRole(role, again = false, opts = {}) {
        const seq = this._claimSeq = (this._claimSeq || 0) + 1;
        this._claimPending = role || '';
        this.updateStartButton();
        try {
            return await this._claimRoleNow(role, again, seq, opts || {});
        } finally {
            if (seq === this._claimSeq) {
                this._claimPending = null;
                const sel = document.getElementById('role-select');
                if (sel && sel.value !== (this.currentRole || '')) sel.value = this.currentRole || '';
                this.updateStartButton();
                // The team entry follows once the pick settles, not only on
                // the next change to the team record: four phones clearing at
                // once could leave an old role there with nothing to follow
                // (Codex QA on 81b3c3d).
                if (typeof this._reconcileMemberRole === 'function') this._reconcileMemberRole(this._lastTeamDocData);
            }
        }
    }

    /**
     * A page inside the lesson whose role the claim record no longer gives
     * the student goes back to Team Setup. Codex QA on 9a5aa64: one student
     * started as the Recorder in one tab, then switched to the Navigator in a
     * second tab and started there; one learner saw both roles' private clues,
     * and with a new Recorder in the team, two learners saw the Recorder's.
     * Only when the record holds the student in another role, or holds the
     * page's role for a teammate: a record read without the student's claim
     * (a re-read at a week's confirmation) changes nothing. The page's clock
     * stops, so its end captures nothing; the student starts again as the
     * role they hold.
     * @private
     */
    _leaveLessonIfRoleMoved() {
        try {
            const role = this.currentRole;
            if (!role || !this.studentId || !this.currentScenario) return;
            const inLesson = ['ar-screen', 'writing-screen'].some((id) => {
                const el = document.getElementById(id);
                return !!(el && el.classList && el.classList.contains('active'));
            });
            if (!inLesson) return;
            const claims = this._roleClaims || {};
            const held = this._heldClaimRole();
            const movedHere = !!held && held !== role;
            const takenHere = !!claims[role] && claims[role] !== this.studentId;
            if (!movedHere && !takenHere) return;
            this._cancelSubmitReview?.();
            try { this._flushDraftAutosave(); } catch (e) { /* the copy stays as last saved */ }
            try { if (window.SessionTimer && typeof window.SessionTimer.stop === 'function') window.SessionTimer.stop(); } catch (e) {}
            try { this._teardownLiveSession(); } catch (e) {}
            this._inLiveScenario = false;
            this.showScreen('landing-screen');
            this.currentScenario = null;
            this.currentRole = held || '';
            this._roleClaimWeek = held ? this.getCurrentWeek() : null;
            const sel = document.getElementById('role-select');
            if (sel) sel.value = this.currentRole;
            this.updateStartButton();
            if (typeof mvAlert === 'function') {
                mvAlert(window.i18nT('team.roleMovedElsewhere',
                    'Your role changed in another window or on another device, so the lesson closed here. Team Setup shows the role you hold now.'),
                    { title: window.i18nT('team.roleMovedElsewhereTitle', 'Role changed') });
            }
        } catch (e) { /* the claim record stays authoritative */ }
    }

    /**
     * The weekly claim record the student's role is in, and the id it is held
     * under, for the AR page: scene-viewer.html loads no app.js, and a tab
     * left in the AR view as the Recorder kept the Recorder's clue and
     * answered the team's decision after the student took the Navigator in
     * another tab (Codex QA on cbcdaba). ar-session-guard.js follows the
     * record and closes the page for work when the role moves away.
     * @private
     */
    _noteRoleClaimRecord() {
        try {
            if (!this._roleCoordRef || !this.studentId) return;
            const next = JSON.stringify({ docId: this._roleCoordRef.id, studentId: this.studentId });
            if (localStorage.getItem('marsvet-role-claim') !== next) localStorage.setItem('marsvet-role-claim', next);
        } catch (e) { /* the AR page follows nothing: as before */ }
    }

    /** The role the claim record (as last read) holds for this student, or null. @private */
    _heldClaimRole() {
        const claims = this._roleClaims || {};
        return Object.keys(claims).find((r) => claims[r] === this.studentId) || null;
    }

    /** A refused pick: the device holds, shows and would enter the role the record still holds, or none. @private */
    _backToHeldRole(held, sel) {
        this.currentRole = held || '';
        this._roleClaimWeek = held ? this.getCurrentWeek() : null;
        if (sel) sel.value = this.currentRole;
        this.updateStartButton();
    }

    async _claimRoleNow(role, again, seq, opts = {}) {
        const sel = document.getElementById('role-select');
        if (!role) {   // cleared selection — release any claim I held
            this._pendingRoleClaim = null;
            this.currentRole = ''; this._roleClaimWeek = null; this.updateStartButton();
            this._syncMemberRole(null);   // keep members[].role honest (once the week is verified)
            // Release the coordination claim too: without the release the cleared
            // role stayed "taken by a teammate" for the whole team until
            // the student picked something else (or forever, if they left
            // the picker empty) — permanently stranding that role.
            if (this._roleCoordRef && this.studentId) {
                const relRef = this._roleCoordRef, relId = this.studentId;
                try {
                    await this._getDb().runTransaction(async (tx) => {
                        const snap = await tx.get(relRef);
                        // A newer pick took over while the release was on its
                        // way (a clear and a pick 70 ms apart): it writes
                        // nothing. Retried after the pick landed, it deleted
                        // the pick from the record (Codex QA on 81b3c3d).
                        if (seq !== undefined && seq !== this._claimSeq) throw new Error('superseded');
                        if (!snap.exists) return;
                        const roles = Object.assign({}, (snap.data() || {}).roles || {});
                        let changed = false;
                        Object.keys(roles).forEach((r) => { if (roles[r] === relId) { delete roles[r]; changed = true; } });
                        if (changed) tx.update(relRef, { roles: roles, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
                    });
                } catch (e) { /* best effort — any later real claim also releases */ }
            }
            return true;
        }
        // A team of two has no standalone Critic seat: the Critic goes with
        // the Recorder, whose option carries the pair.
        // Same predicate as the picker: a raw size check
        // disagreed with TeamSize.usesStandaloneCritic, so a restored
        // critic pick in a team of a different joined size was
        // COMMITTED to the claims doc while the picker immediately cleared
        // the local selection — a phantom Critic seat on the roster.
        const noCriticClaim = !window.TeamSize
            ? this._getTeamSize() < 3
            : !window.TeamSize.usesStandaloneCritic(this._rosterMembers(), this.teamId);
        if (role === 'critic' && noCriticClaim) {
            this._pendingRoleClaim = null;
            this._backToHeldRole(this._heldClaimRole(), sel);
            this._roleToast(window.i18nT('onboard.role.criticWithRecorderToast',
                'In a team of 2 the Critic goes with the Recorder — pick the Recorder to hold both.'));
            return false;
        }
        // Rotation guard: a role already played in an earlier week of the
        // cycle can't be re-picked until every role slot has been visited.
        if (this._effectiveMarkedOutRoles().indexOf(role) !== -1) {
            this._pendingRoleClaim = null;
            this._backToHeldRole(this._heldClaimRole(), sel);
            this._roleToast(window.i18nT('onboard.role.playedToast',
                'You already had the role in an earlier week — choose one you have not tried.'));
            return false;
        }
        if (!this._roleCoordRef) {
            // Coordination not up yet (the team join is still resolving) or
            // Firebase genuinely unavailable. Remember the pick so
            // _initRoleCoordination retro-claims it the moment the team
            // resolves; with no Firebase the choice stays the legacy free pick.
            this._pendingRoleClaim = role;
            this.currentRole = role; this._roleClaimWeek = this.getCurrentWeek(); this.updateStartButton();
            // The week not verified yet (_waitForRoleWeek): nothing is
            // written, and the student is told the pick waits.
            if (this._roleCoordWaiting) {
                this._roleToast(window.i18nT('onboard.role.waitingWeekToast',
                    'Your class cannot be reached yet, so the role is not saved. It is saved when the connection is back, if it is still free.'));
            }
            return true;
        }
        const db = this._getDb();
        const ref = this._roleCoordRef;
        // The week the claim is for is the week of the record it goes into,
        // never the device's week at commit time: a transaction waits on the
        // network (and is retried under contention), and a week change in
        // between re-keyed the coordination and stamped the new week on the
        // old record.
        const refWeek = this._claimDocWeek(ref);
        const myId = this.studentId;
        let seat = null;
        let heldBefore = null;
        try {
            await db.runTransaction(async (tx) => {
                const snap = await tx.get(ref);
                // A newer pick on this device took over while this one was on
                // its way: it writes nothing (the newer one decides).
                if (seq !== undefined && seq !== this._claimSeq) throw new Error('superseded');
                // The coordination moved on while the claim was on its way:
                // nothing goes into the record it left.
                // (By id: a re-init of the same week makes a new reference.)
                if (!this._roleCoordRef || this._roleCoordRef.id !== ref.id) throw new Error('week-moved');
                const data = (snap.exists && snap.data()) ? snap.data() : {};
                const roles = Object.assign({}, data.roles || {});
                heldBefore = Object.keys(roles).find((r) => roles[r] === myId) || null;
                // Start and the rejoin re-claim confirm; they never move a
                // claim the record holds for another role (keepHeld).
                if (opts.keepHeld && heldBefore && heldBefore !== role) throw new Error('held-elsewhere');
                if (roles[role] && roles[role] !== myId) throw new Error('role-taken');
                // The constrained picker's team-level half, against the
                // FRESH claims: refuse a claim that leaves a rostered,
                // still-unclaimed teammate with no role they have not played
                // (RoleRotation.checkClaim). A claim already standing is not
                // re-litigated — the Start button re-claims the same role.
                seat = (roles[role] === myId) ? null : this._rotationSeatCheck(role, roles);
                if (seat && seat.reason === 'slot-taken') throw new Error('role-taken');
                if (seat && !seat.ok) throw new Error('role-reserved');
                Object.keys(roles).forEach((r) => { if (roles[r] === myId) delete roles[r]; });
                roles[role] = myId;
                // teamSize: the size the seats were built for, so the history
                // credits both roles of a paired seat (RoleRotation.buildRoleHistory).
                const payload = { teamId: this.teamId, week: refWeek, roles: roles, teamSize: this._teamSizeForGating(), updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
                if (snap.exists) tx.update(ref, payload); else tx.set(ref, payload);
            });
            // Written, but a newer pick took over meanwhile: that one decides
            // what this device holds and shows.
            if (seq !== undefined && seq !== this._claimSeq) return false;
            this._pendingRoleClaim = null;
            this.currentRole = role; this._roleClaimWeek = this.getCurrentWeek(); this.updateStartButton();
            // The claims doc is the coordination truth, but downstream
            // surfaces (completion identity card, submit-review "role seats
            // filled" checklist, teacher roster) read team.members[].role —
            // which the join flow initialises to null and nothing updated.
            // Mirror the successful claim onto the student's member entry.
            this._syncMemberRole(role);
            // The safety valve let a repeat through (no unplayed role was
            // open to the student, e.g. after a missed week): record it.
            if (seat && seat.repeat) this._logForcedRepeat(role, seat);
            return true;
        } catch (err) {
            if (err && err.message === 'superseded') return false;
            if (seq !== undefined && seq !== this._claimSeq) return false;
            if (err && err.message === 'week-moved') {
                // The unconfirmed record ({teamId}_wpending) gave way to the
                // confirmed week's: claim once more where the team now is,
                // where the rotation checks run again. A week's record left
                // for the next week's starts the new week with an empty pick,
                // as its init left it.
                if (!again && refWeek === null && this._roleCoordRef) {
                    return this._claimRole(role, true, opts);
                }
                this._pendingRoleClaim = null;
                this.currentRole = ''; this._roleClaimWeek = null; if (sel) sel.value = ''; this.updateStartButton();
                return false;
            }
            if (err && err.message === 'held-elsewhere') {
                // The record holds the student in another role (chosen in
                // another tab or on another device): this device follows it.
                this._pendingRoleClaim = null;
                this._backToHeldRole(heldBefore, sel);
                return false;
            }
            if (err && err.message === 'role-taken') {
                this._pendingRoleClaim = null;
                // Back to what the record still holds for the student (their
                // earlier pick this week, or none): the refused role is not
                // theirs, so it is neither shown nor entered.
                this._backToHeldRole(heldBefore, sel);
                this._roleToast(window.i18nT('onboard.role.takenToast',
                    'A teammate just took that role — pick another.'));
                return false;
            }
            if (err && err.message === 'role-reserved') {
                this._pendingRoleClaim = null;
                this._backToHeldRole(heldBefore, sel);
                this._roleToast(window.i18nT('onboard.role.reservedToast',
                    'A teammate still needs that role to try every role once — pick another one you have not had yet.'));
                return false;
            }
            // Transport-level failure (offline blip, rules hiccup): keep the
            // pick provisionally and let the Start-button finalize retry it —
            // blocking the student on infrastructure would be worse.
            this._pendingRoleClaim = role;
            this.currentRole = role; this._roleClaimWeek = this.getCurrentWeek(); this.updateStartButton();
            return true;
        }
    }

    // Last line of defence behind the Start button: (re)claim the selected
    // role so two students who picked the same role simultaneously (or while
    // team join / the claims listener lagged) can never BOTH enter.
    async _finalizeRoleClaim() {
        if (!this.currentRole) return false;   // Start is disabled without a role
        if (!this._roleCoordRef && this.teamId && this.studentId && this._getDb()) {
            try { await this._initRoleCoordination(); } catch (e) { /* degrade below */ }
        }
        if (!this._roleCoordRef && this._roleCoordWaiting) {
            // The week not verified (_waitForRoleWeek): the role the device
            // holds from the week's record may start; a pick held on the
            // device since, or a role from another week, waits for the record.
            if (this._pendingRoleClaim || Number(this._roleClaimWeek) !== this.getCurrentWeek()) {
                this._roleToast(window.i18nT('onboard.role.waitingWeekStart',
                    'Your class cannot be reached yet, so your role cannot be checked. Press Start again when the connection is back.'));
                return false;
            }
            return !!this.currentRole;
        }
        if (!this._roleCoordRef) return !!this.currentRole;   // no Firebase — legacy free pick
        if (!this.currentRole) return false;   // init's retro-claim rejected the pick
        // Start confirms the role the record holds; it never moves the claim.
        // A tab still showing a role the student has since left in another tab
        // (or on another device) was let in under it, and one student entered
        // as two roles with both roles' private clues (Codex QA on 81b3c3d). A
        // role the record holds for nobody else, with nothing held by the
        // student, is still claimed: a pick whose save failed is retried here.
        return this._claimRole(this.currentRole, false, { keepHeld: true });
    }

    /**
     * The team-level check behind the constrained picker, for one claim
     * against the given (fresh) claims map. Every rostered teammate's
     * marked-out roles come from the history docs _initRoleCoordination
     * loaded; the student's own from the same _myPastRoles the picker greys
     * out with. Without RoleRotation the claim is not second-guessed.
     *
     * @param {string} role
     * @param {Object} claims - role → studentId for the current week
     * @returns {{ok:boolean, reason:(string|null), repeat:boolean, before:number, after:number}}
     * @private
     */
    _rotationSeatCheck(role, claims) {
        const RR = window.RoleRotation;
        if (!RR || typeof RR.checkClaim !== 'function') {
            return { ok: true, reason: null, repeat: false, before: 0, after: 0 };
        }
        const sel = document.getElementById('role-select');
        const allRoles = sel
            ? Array.from(sel.options).map((o) => o.value).filter(Boolean)
            : RR.ALL_ROLES;
        const size = this._teamSizeForGating();
        const roster = (this._rosterMembers() || [])
            .map((m) => ((m && typeof m === 'object') ? m.id : m))
            .filter(Boolean);
        // Outside the rotation strategy nobody carries marks, so the check
        // only keeps the 2-member pairs whole.
        const rotating = !!(window.ResearchConfig
            && window.ResearchConfig.ROLE_ASSIGNMENT_STRATEGY === 'rotation');
        const markedOut = rotating
            ? RR.markedOutByStudent(this._roleHistoryDocs || [], roster,
                this._roleHistoryWeek, size, allRoles)
            : {};
        if (rotating) {
            markedOut[this.studentId] = RR.rolesToMarkOut(this._myPastRoles || [], size, allRoles);
        }
        return RR.checkClaim({
            role, myId: this.studentId, claims: claims || {}, roster,
            markedOut, teamSize: size, roles: allRoles
        });
    }

    /**
     * Log a repeat the safety valve had to allow (no unplayed role was open
     * to the student). `week` is null when the device could not vouch for
     * the class week, the same rule the claims doc follows.
     * @private
     */
    _logForcedRepeat(role, seat) {
        try {
            if (!window.LA || typeof window.LA.logEvent !== 'function') return;
            window.LA.logEvent('role_repeat_forced', {
                role: role,
                week: this._roleCoordWeek,
                teamSize: this._teamSizeForGating(),
                playedRoles: (this._myPastRoles || []).slice(),
                freshSeats: seat ? seat.before : null
            });
        } catch (e) { /* telemetry never blocks a claim */ }
    }

    _roleToast(msg) {
        try { (window.mvToast ? window.mvToast(msg) : alert(msg)); } catch (e) {}
    }

    // Mirror a successful role claim (or release, role=null) onto the
    // student's entry in team.members — locally AND on the shared team doc —
    // so every surface that renders roles from the roster (completion
    // identity card, submit-review checklist, teacher's Manage-teams panel)
    // reflects the claim instead of the join-time `role: null`.
    //
    // The Firestore write is a TRANSACTION on the team doc: teammates all
    // update the same members array when claiming, and a plain read-modify-
    // write would let one member's stamp erase another's. The student update
    // rule allows exactly the {members, updatedAt} diff. Fire-and-forget:
    // the claims doc stays the coordination truth; the team-doc copy is a mirror.
    async _syncMemberRole(role, opts = {}) {
        try {
            if (!this.teamId || !this.studentId) return;
            // The team entry follows the claim record, and there is none to
            // follow before the week is verified (_roleWeekSettled).
            if (this._getDb() && !this._roleWeekSettled()) return;
            const val = role || null;
            // Local cache first so same-device renders are correct even offline.
            if (window.TeamManager) {
                const stored = TeamManager.getStoredData();
                const t = (stored.teams || []).find(x => x.id === this.teamId);
                const m = t && Array.isArray(t.members)
                    ? t.members.find(mm => mm && mm.id === this.studentId) : null;
                if (m && m.role !== val) {
                    m.role = val;
                    TeamManager.setStoredData(stored);
                }
            }
            const db = this._getDb();
            if (!db) return;
            const ref = db.collection('teams').doc(this.teamId);
            await db.runTransaction(async (tx) => {
                const snap = await tx.get(ref);
                if (!snap.exists) return;
                const members = (snap.data().members || []);
                let changed = false;
                const next = members.map(mm => {
                    if (mm && mm.id === this.studentId && mm.role !== val) {
                        changed = true;
                        return Object.assign({}, mm, { role: val });
                    }
                    return mm;
                });
                if (!changed) return;
                tx.update(ref, { members: next, updatedAt: new Date().toISOString() });
            });
        } catch (e) {
            console.warn('[roleCoord] member-role mirror failed (claims doc still authoritative):', e);
            // Four phones writing the team record at once can exhaust a
            // transaction's retries. Once more, a moment later, to the role
            // the claim record holds by then.
            if (!opts.retried) {
                setTimeout(() => {
                    if (this._claimPending !== null && this._claimPending !== undefined) return;   // the settle reconciles
                    if (!this._roleClaimsLoaded) return;
                    this._syncMemberRole(this._heldClaimRole() || null, { retried: true });
                }, 400 + Math.floor(Math.random() * 800));
            }
        }
    }

    /**
     * Keep the student's team entry (members[].role) to the role the claim
     * record holds for them. _syncMemberRole updates an entry that is
     * already there: a claim that landed before the device's own join write
     * found none, and the join then wrote the student with role null, which
     * stayed until Start (Codex QA on c93ea2d, quickAgain and bannerTime). The
     * team watch hands every copy of the team record here; a settled claim
     * that the entry does not show is written once more. Nothing while a
     * claim is on its way.
     * @private
     */
    /**
     * A device whose final S### was reserved after it had joined (a slow
     * reservation) published its provisional id in the team entry and the
     * role claim. Codex QA on 9a5aa64: after a reload the app took the final
     * id, the team still held the provisional, every seat read as taken and
     * Start stayed off. The device keeps the id the team knows it by for the
     * team's shared records (team entry, role claim, pending submissions), as
     * before the reload; the research rows of the two ids join through the
     * reservation's link (PseudonymisedIds). Only this device's own
     * provisional, so no other learner's seat is taken over.
     * @returns {boolean} whether the device's id changed
     * @private
     */
    _keepPublishedId(members) {
        try {
            if (!this.studentId || !Array.isArray(members) || !window.PseudonymisedIds
                || typeof window.PseudonymisedIds.ownProvisionalFor !== 'function') return false;
            if (members.some((m) => m && m.id === this.studentId)) return false;
            const prov = window.PseudonymisedIds.ownProvisionalFor(this.studentId);
            if (!prov) return false;
            const mine = members.find((m) => m && m.id === prov);
            if (!mine) return false;
            if (this.studentEmail && mine.email
                && String(mine.email).toLowerCase() !== String(this.studentEmail).toLowerCase()) return false;
            this.studentId = prov;
            return true;
        } catch (e) { return false; }
    }

    _reconcileMemberRole(data) {
        try {
            if (!data || !Array.isArray(data.members) || !this.studentId) return;
            // The id the team knows this device by: the picker reads the
            // claim with it (_keepPublishedId).
            if (typeof this._keepPublishedId === 'function' && this._keepPublishedId(data.members)) {
                this._restoreOwnRoleClaim();
                this._applyRoleAvailability();
                this._settleRoleToRecord();
                this.updateStartButton();
            }
            if (!this._roleClaimsLoaded) return;   // the record not read yet: nothing to follow
            if (this._claimPending !== null && this._claimPending !== undefined) return;
            // What the claim record holds for the student, none included: a
            // cleared pick left the old role in members, and a teammate who
            // then took it stood beside them there (Codex QA on 81b3c3d).
            const held = this._heldClaimRole();
            const me = data.members.find((m) => m && typeof m === 'object' && m.id === this.studentId);
            if (!me || (me.role || null) === (held || null)) return;
            this._syncMemberRole(held || null);
        } catch (e) { /* the claim record stays authoritative */ }
    }

    /**
     * On Team Setup, once no claim is on its way, the device holds and shows
     * the role the claim record holds for the student, none included, and
     * Start follows it. Codex QA on 81b3c3d: a picker left blank beside a
     * role still held; a cleared pick restored from a snapshot older than
     * its release, with Start enabled and no claim; a second tab still on a
     * role the student had left in the first. A pick kept after its save
     * failed (_pendingRoleClaim) stands until Start retries it. Never off
     * Team Setup: a role is not changed under a student inside a lesson.
     * @private
     */
    _settleRoleToRecord() {
        try {
            if (!this._roleCoordRef || !this._roleClaimsLoaded || !this.studentId) return;
            if (this._claimPending !== null && this._claimPending !== undefined) return;
            if (this._pendingRoleClaim) return;
            const landing = document.getElementById('landing-screen');
            if (!landing || !landing.classList || !landing.classList.contains('active')) return;
            const held = this._heldClaimRole() || '';
            if ((this.currentRole || '') === held) return;
            this._backToHeldRole(held, document.getElementById('role-select'));
        } catch (e) { /* the claim record stays authoritative */ }
    }

    // True when the CURRENT device is a PAPER-arm student. Authoritative: also reads
    // the persisted condition blob, so it holds even if ConditionSystem's
    // in-memory value hasn't hydrated yet.
    _isPaperStudent() {
        try {
            return !!(window.ConditionSystem
                && typeof window.ConditionSystem.isPaperAuthoritative === 'function'
                && window.ConditionSystem.isPaperAuthoritative());
        } catch (e) { return false; }
    }

    // Send a paper student to their profile (surveys + standings) instead of
    // any AR screen. Idempotent within a page load; stops the session timer so
    // no AR machinery keeps running as we navigate away.
    _routeToPaperLanding() {
        if (this._routingToPaper) return;
        this._routingToPaper = true;
        try { if (window.SessionTimer && typeof window.SessionTimer.stop === 'function') window.SessionTimer.stop(); } catch (_) {}
        // replace() (not href) so the AR entry point isn't stacked in history —
        // otherwise every Back press lands on index.html which bounces forward
        // again. Matches scene-viewer.html's guard.
        const go = () => { try { window.location.replace('student-progress.html?tab=research&paper=1'); } catch (_) {} };
        // A first roster placement kicks a membership write just before the
        // route — navigating immediately would abort it. Hold for it, bounded
        // so a hung network can never strand a paper student on the current page.
        const pending = this._paperJoinPending;
        if (pending && typeof pending.then === 'function') {
            Promise.race([pending, new Promise(res => setTimeout(res, 6000))]).then(go, go);
        } else {
            go();
        }
    }

    // Best-effort membership record for a paper student. The AR join flow
    // (captain size-picker + joinTeamTransactional) is what normally fills the
    // team doc's members[]; paper students are routed to their profile before
    // ever reaching it, so the teacher-facing surfaces that read members[] —
    // the team card status and the paper progress roster — saw an empty team.
    // Uses the same S### identity as the AR join (_resolveStudentIdAsync) so
    // the paper progress log keys rows exactly like the questionnaire export.
    // Idempotent: joinTeamTransactional treats an existing member as success.
    async _paperSilentJoin(team, email) {
        try {
            if (!window.TeamManager || typeof window.TeamManager.joinTeamTransactional !== 'function') return;
            const student = {
                id: await this._resolveStudentIdAsync(),
                name: (() => {
                    try {
                        const u = firebase.auth().currentUser;
                        return (u && (u.displayName || u.email)) || email;
                    } catch (_) { return email; }
                })(),
                email: email
            };
            if (!student.id) return;
            // First joiner configures the team. Prefer the rostered size when
            // the condition allows it, else the largest allowed size — the
            // teacher can correct maxSize from the hub at any time.
            const allowed = (typeof window.TeamManager.getAllowedSizes === 'function'
                && window.TeamManager.getAllowedSizes(team.condition)) || [4];
            const rostered = Array.isArray(team.roster) ? team.roster.length : 0;
            const size = allowed.includes(rostered) ? rostered : allowed[allowed.length - 1];
            await window.TeamManager.joinTeamTransactional(team.code, student, size);
        } catch (e) {
            console.warn('[paper] membership record failed (best effort):', e);
        }
    }

    // Resolve the research condition from the AUTHORITATIVE source — the team's
    // Firestore doc (teacher-only writable) — rather than a possibly stale or
    // empty local cache. Fixes the case where a rostered paper student's device
    // never learned its PAPER_* arm (stale/absent local team.condition) and so
    // fell into the AR scenario. Best-effort + async; the showScreen gate is
    // the synchronous backstop.
    async _resolveConditionAuthoritative() {
        try {
            if (!this.teamId) return;
            if (typeof firebase === 'undefined' || !firebase.firestore) return;
            // The teams read rule authorises students via the auth
            // token's email (roster membership); an anonymous session
            // carries none, so the read was denied on every run and
            // swallowed as best-effort. Skip it (as _healTeamIdFromRoster
            // does) — the local condition blob is the designed fallback.
            const condUser = (firebase.auth && firebase.auth().currentUser) || null;
            if (!condUser || !condUser.email) return;
            const doc = await firebase.firestore().collection('teams').doc(this.teamId).get();
            const cond = doc && doc.exists && (doc.data() || {}).condition;
            if (cond) this._cacheTeamCondition(cond);
            if (cond && window.ConditionSystem && typeof window.ConditionSystem.setCondition === 'function') {
                window.ConditionSystem.setCondition(cond, { setBy: 'authoritative_team_read', teamId: this.teamId });
                if (this._isPaperStudent()) this._routeToPaperLanding();
            }
        } catch (e) { /* best effort — the gate still protects every render */ }
    }

    // Keep TeamManager's cached team.condition in step with the team doc.
    // loadConditionFromClassAssignment (run by saveTeamData on every Start
    // and by both join paths) prefers that cached value, and nothing else
    // refreshes it after join — so when the teacher changed the class arm,
    // the watch below applied the new arm and the next Start put the device
    // straight back on the old one, logging it as a fresh class_assignment.
    _cacheTeamCondition(cond) {
        try {
            if (!cond || !this.teamId) return;
            if (!window.TeamManager || typeof TeamManager.getStoredData !== 'function') return;
            const stored = TeamManager.getStoredData();
            const t = (stored.teams || []).find((x) => x && x.id === this.teamId);
            if (t && t.condition !== cond) {
                t.condition = cond;
                TeamManager.setStoredData(stored);
            }
        } catch (e) { /* best effort */ }
    }

    // Live watch on the team doc's condition. The boot-time authoritative read
    // above only helps on reload — the live watch catches the teacher correcting
    // the class arm MID-SESSION (e.g. fixing a team that wrongly carried
    // AR_ASYMMETRIC in a paper-pinned class) and applies it immediately:
    // setCondition fires the 'condition-changed' handler wired in init(),
    // which shows the paper notice and ejects a paper-arm student to their
    // profile without waiting for a reload. Rebindable: re-arming after a
    // team change tears the old listener down first.
    _initConditionWatch() {
        try {
            if (!this.teamId) return;
            if (typeof firebase === 'undefined' || !firebase.firestore) return;
            // Same anonymous-session skip as the boot read above: the
            // listener would only ever deliver permission-denied.
            const watchUser = (firebase.auth && firebase.auth().currentUser) || null;
            if (!watchUser || !watchUser.email) return;
            if (this._condWatchTeamId === this.teamId && this._condWatchUnsub) return;
            if (typeof this._condWatchUnsub === 'function') { try { this._condWatchUnsub(); } catch (_) {} }
            this._condWatchTeamId = this.teamId;
            this._condWatchUnsub = firebase.firestore().collection('teams').doc(this.teamId)
                .onSnapshot((doc) => {
                    try {
                        // Membership honesty: the watch is the ONLY post-join
                        // listener on the team doc, so it must notice a deleted team
                        // (doc.exists false) or a student the teacher removed mid-lesson;
                        // otherwise the live device keeps playing, claiming roles and writing
                        // team docs into a team the teacher's UI shows as gone.
                        if (doc && doc.exists === false) {
                            this._onTeamMembershipLost('team-deleted');
                            return;
                        }
                        const data = (doc && doc.exists && doc.data()) || {};
                        if (doc && doc.exists && this._membershipGone(data)) {
                            this._onTeamMembershipLost('removed-from-team');
                            return;
                        }
                        // A teammate who joins after you is invisible.
                        //
                        // The listener grew from "read nothing but condition"
                        // to also catching a student REMOVED from the team. It
                        // never learned the other direction, and nothing else
                        // does either: the device's roster mirror is written
                        // by saveTeamData() from TeamManager's local cache,
                        // which is populated at join and not refreshed.
                        //
                        // Measured on the emulator. Teacher places a second
                        // student on the team; that student joins, claims a
                        // role and goes live. Server-side the team doc now has
                        // roster:[2] members:[2]. On the FIRST student's
                        // device the blob still reads teamMembers 1,
                        // teamRosterSize 1 — so TeamSize.forGating answers 1,
                        // and every gate sized by presence runs as if they
                        // were alone: the discuss hold never engages, the
                        // consensus majority clears on one vote, the recorder
                        // gate has nobody to wait for, and the role picker
                        // sizes itself for one.
                        //
                        // The doc in hand carries exactly the two arrays the
                        // mirror needs, so refresh from it rather than
                        // re-deriving through a cache that is the stale thing.
                        this._refreshTeamMirrorFromDoc(data);
                        this._refreshTeamMembersCount(data);
                        // Kept, so a pick or a release that settles later can
                        // check the team entry against it (_reconcileMemberRole).
                        this._lastTeamDocData = data;
                        this._reconcileMemberRole(data);
                        const cond = data.condition;
                        if (cond) this._cacheTeamCondition(cond);
                        if (!cond || !window.ConditionSystem) return;
                        if (cond === window.ConditionSystem.getCondition()) return;
                        window.ConditionSystem.setCondition(cond, { setBy: 'team_doc_watch', teamId: this.teamId });
                    } catch (_) { /* best effort */ }
                }, (err) => {
                    // firestore.rules gate a student's team read on their
                    // email being in roster[] — removal turns the stream
                    // into a permission-denied, and Firestore CANCELS the
                    // listener on denial. Swallowing it would leave a removed student's
                    // device in the phantom team. For a signed-in email user the
                    // denial IS the removal signal.
                    if (err && err.code === 'permission-denied') {
                        this._onTeamMembershipLost('read-denied');
                    }
                });
        } catch (e) { /* best effort */ }
    }

    // Does the team doc still carry the student? Conservative: only a doc
    // that HAS membership lists which BOTH exclude the student reads as a
    // removal — a legacy doc without them proves nothing and changes nothing.
    _membershipGone(team) {
        const email = String(this.studentEmail || '').trim().toLowerCase();
        if (!email) return false;                      // codeless/guest — not rostered
        const roster = Array.isArray(team.roster) ? team.roster : null;
        const members = Array.isArray(team.members) ? team.members : null;
        if (!roster && !members) return false;
        const onRoster = !!roster && roster.some((e) => String(e || '').trim().toLowerCase() === email);
        const onMembers = !!members && members.some((m) => m && (
            (m.email && String(m.email).trim().toLowerCase() === email) ||
            (this.studentId && m.id === this.studentId)));
        return !onRoster && !onMembers;
    }

    // The teacher moved the student off the team (or deleted it) mid-run.
    // Stop writing into a team that is no longer theirs, say so, and hand
    // the device back to roster auto-placement — which re-places them
    // automatically if the teacher assigned them somewhere else.
    _onTeamMembershipLost(reason) {
        if (!this.teamId) return;                      // already handled
        console.warn('[team] membership lost (' + reason + ') — leaving team', this.teamId);
        try { if (typeof this._condWatchUnsub === 'function') this._condWatchUnsub(); } catch (e) {}
        this._condWatchUnsub = null; this._condWatchTeamId = null;
        try { this._teardownRoleCoord(); } catch (e) {}
        try { this._teardownCaptainRaceWatch(); } catch (e) {}
        try { this._unsubscribeTeamDraft(); } catch (e) {}
        // The hints/nudges and interventions streams are keyed by the old
        // teamId and readable without membership (firestore.rules), so no
        // permission-denied cancels them for us: torn down here or the old
        // team's toasts, chimes and scaffolding bumps keep landing.
        try { this._teardownTeacherHintsListener(); } catch (e) {}
        try { this._teardownTeacherInterventionsListener(); } catch (e) {}
        try {
            if (window.SessionLock && typeof window.SessionLock.teardownPendingListener === 'function') {
                window.SessionLock.teardownPendingListener();
            }
        } catch (e) {}
        try { this._teardownLiveSession(); } catch (e) {}
        this.teamId = null;
        this.teamName = null;
        this.teamCode = null;
        this.teamVerified = false;
        this.isCaptain = false;
        this.currentRole = '';
        this._roleClaimWeek = null;
        // An in-memory scaffolding bump belongs to the team just left; the
        // next team's own (teamId-keyed) override is read fresh from storage.
        this._scaffoldOverride = null;
        this._inLiveScenario = false;
        try { localStorage.removeItem('marsvet-team'); } catch (e) {}
        try { localStorage.removeItem('marsvet-team-name'); } catch (e) {}
        try { localStorage.removeItem('marsvet-live-cache'); } catch (e) {}
        // The student is off the team whose lesson ended, so that ending is no
        // longer about them — and the team they are placed on next may be
        // mid-lesson. Dropped alongside the cache, for the same reason.
        this._clearLiveSessionEnded();
        try {
            if (typeof mvAlert === 'function') {
                mvAlert(window.i18nT('team.membershipLost',
                    'Your teacher changed your team. If you were placed on another team you will join it automatically — otherwise wait to be assigned.'),
                    { title: window.i18nT('team.membershipLostTitle', 'Team changed') });
            }
        } catch (e) { /* the screen change below still says the state */ }
        try { this.showScreen('landing-screen'); } catch (e) {}
        try { this.updateStartButton(); } catch (e) {}
        // Back onto the roster stream: a reassignment auto-places, a plain
        // removal leaves Team Setup honestly waiting for the teacher.
        try {
            const live = (firebase.auth && firebase.auth().currentUser) || null;
            const em = (live && live.email) ? live.email.trim().toLowerCase() : null;
            if (em) this._armRosterWatch(em);
        } catch (e) { /* the recheck ladder re-arms when auth resolves */ }
    }

    showScreen(screenId) {
        // PAPER-ARM HARD GATE. A paper-condition student must NEVER reach the AR
        // scenario / immersive flow — the class works from printed kits. showScreen is
        // the single chokepoint every scenario/AR/scanner/camera/writing/
        // completion render funnels through, so no path (picker click,
        // startScenario, loadScenarioById/QR/resume/live drop-in, next-location
        // advance, camera return) can paint AR content for them. AR students are
        // unaffected (_isPaperStudent() is false for them).
        const AR_GATED = new Set([
            'scenario-screen', 'ar-screen',
            'ar-camera-screen', 'writing-screen', 'completion-screen'
        ]);
        if (AR_GATED.has(screenId) && this._isPaperStudent()) {
            this._routeToPaperLanding();
            return;
        }

        // Leaving the QR scanner (Back/Cancel, a successful scan, or any other
        // navigation) must release the camera — otherwise the stream keeps
        // running in the background. showScreen is the single catch-all so the inline
        // Back handler doesn't need to know about the scanner.

        document.querySelectorAll('.screen').forEach(screen => {
            screen.classList.remove('active');
        });
        const screen = document.getElementById(screenId);
        screen.classList.add('active');
        // The writing screen has just been left (or was never on):
        // the screen switch is the earliest moment a deferred role-coordination
        // re-arm can run without flipping the recorder gate under someone who
        // is typing. Placed AFTER the class flip so _writingTaskInProgress()
        // reads the new screen, not the old one.
        try { this._flushDeferredRoleCoord(); } catch (e) { /* non-fatal */ }
        // Out of the scenario (its list, the waiting room, the landing or the
        // consent screen): the Recorder's seat is no longer this device's to
        // keep, so its check-ins stop (js/recorder-seat.js). The completion
        // screen keeps them, as teammates may still be at the last station.
        if (screenId === 'scenario-screen' || screenId === 'waiting-room-screen'
            || screenId === 'landing-screen' || screenId === 'consent-screen') {
            try {
                const S = window.MARSVET_RecorderSeat;
                if (S && typeof S.leave === 'function') S.leave();
            } catch (e) { /* non-fatal */ }
        }
        // "Back to Location" is a bare showScreen('ar-screen') click handler,
        // so nothing ended the writing task: the interval kept ticking against
        // a hidden screen and firing warnings at nobody. Suspending here covers
        // that button and every other way off the writing screen, without
        // editing click handlers one at a time.
        //
        // SUSPEND, not stop: the deadline is kept, so coming back resumes the
        // same countdown instead of granting a fresh full limit.
        try {
            if (screenId !== 'writing-screen' && window.WritingTaskTimer &&
                typeof window.WritingTaskTimer.suspend === 'function') {
                window.WritingTaskTimer.suspend();
            }
        } catch (e) { /* non-fatal */ }
        // The same catch-all for the Recorder's queued live-draft broadcast
        // (_publishDraft waits for a pause in the typing): whatever way off
        // the writing screen, teammates get the last words now, while the
        // station is still the one they were typed for.
        if (screenId !== 'writing-screen') {
            try { this._flushDraftPublish(); } catch (e) { /* non-fatal */ }
            this._cancelSubmitReview?.();
            this._flushDraftAutosave();
        }
        // Returning to the location screen must re-read what the student has
        // saved since they left it. "Back to Location" is a bare
        // showScreen('ar-screen'), so a submitted writing task left Next
        // disabled from before it was written — a hard stop on a
        // multi-location scenario, escapable only by leaving the scenario or
        // reloading. Same shape as the other return-path defects: the entry
        // path computed something the return path never recomputed.
        if (screenId === 'ar-screen') {
            try { this._refreshLocationNav(); } catch (e) { /* non-fatal */ }
        }
        this._relocateChromeIntoScreen(screen);

        // Each screen is a normal-flow block that grows the body, so the WINDOW
        // scrolls. Switching screens left the old scroll position in place, so a
        // tap from a scrolled list landed mid-way down the new (tall) screen
        // instead of at its top. Reset to the top on every screen change.
        window.scrollTo(0, 0);
        if (screen.scrollTop) screen.scrollTop = 0;

        // The scenario list re-renders on every entry. Several paths reach
        // ar-screen without ever painting the list (QR scan, scene-viewer
        // resume via loadScenarioById), so the inline "← Scenarios" /
        // scanner-cancel buttons in index.html would land on an empty
        // scenario-screen. Centralising here means no caller has to
        // remember to pair showScreen with loadScenarioList.
        if (screenId === 'scenario-screen') {
            this.loadScenarioList();
        }

        // Landing gets its dynamic affordances refreshed on every entry: the
        // resume banner and the guest solo copy/Start state.
        if (screenId === 'landing-screen') {
            this._renderResumeBanner();
            this.refreshGuestLandingState();
        }

        // Focus follows the screen.
        //
        // The old screen goes display:none, so the control the student just
        // pressed stops existing and the browser drops document.activeElement
        // to <body>. Nothing is announced — a screen-reader student was moved
        // from the scenario list into a location, or into the writing task,
        // and told nothing at all — and the next Tab restarts at the top of
        // the page instead of continuing from where they were.
        //
        // Deferred one frame on purpose: several callers render INTO the
        // screen after showScreen returns (startScenario does showScreen('ar-screen')
        // and then renderCurrentLocation), so reading the heading now would
        // announce "Loading…".
        try {
            const wanted = screenId;
            requestAnimationFrame(() => {
                const el = document.getElementById(wanted);
                if (!el || !el.classList.contains('active')) return;   // already moved on
                // Re-entrant showScreen('ar-screen') happens while the student
                // is working on that very screen — never yank focus off a
                // control they are using.
                if (el.contains(document.activeElement)) return;
                // A modal owns focus while it is OPEN; its own trap is
                // authoritative. Visibility is the whole test here, not mere
                // presence: #me-panel sits in index.html permanently with
                // role="dialog" aria-modal="true" and display:none, so a bare
                // querySelector matched on every single call and the entire
                // block became dead code — the fix shipped and did nothing.
                // getClientRects(), not offsetParent: the modal overlays are
                // position:fixed, for which offsetParent is null even when
                // they are on screen.
                const openModal = Array.prototype.some.call(
                    document.querySelectorAll('[role="dialog"][aria-modal="true"]'),
                    (dlg) => dlg.getClientRects().length > 0);
                if (openModal) return;
                const target = el.querySelector('h1, h2, h3') || el;
                if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
                // preventScroll keeps the deliberate scrollTo(0, 0) above.
                try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); }
            });
        } catch (e) { /* non-fatal */ }
        // Where this tab is, for the other tabs of the browser at the end
        // (_otherTabWritingHere).
        if (typeof this._noteTabState === 'function') this._noteTabState();
    }

    /**
     * Keep a screen's own chrome (the language switch, the session clock,
     * "Need help?") in whichever screen is up, however it came up.
     * showScreen moves them, but the consent gate and the consent decision
     * swap the consent form and Team Setup by their class alone, and the
     * switch would otherwise stand fixed in the screen's corner over the
     * page. Display only.
     * @private
     */
    _watchActiveScreen() {
        if (this._activeScreenWatched) return;
        this._activeScreenWatched = true;
        const relocate = () => {
            const screen = document.querySelector('.screen.active');
            if (screen) { try { this._relocateChromeIntoScreen(screen); } catch (e) { /* display only */ } }
        };
        if (typeof MutationObserver === 'function') {
            try {
                const watch = new MutationObserver((records) => {
                    if (records.some((r) => r.target && r.target.classList && r.target.classList.contains('active'))) relocate();
                });
                document.querySelectorAll('.screen').forEach((s) => watch.observe(s, { attributes: true, attributeFilter: ['class'] }));
            } catch (e) { /* showScreen still moves them */ }
        }
        relocate();
    }

    // Move the global session timer + language toggle into the active
    // screen's banner slots if it has them. Screens that opt in declare
    // <div class="session-timer-slot"></div> / <div class="lang-toggle-slot"></div>
    // inside their banner; the timer/lang then scroll WITH the page rather
    // than floating over content (which was the original UX complaint).
    // Screens without a session-timer-slot also hide the timer entirely so
    // a saved-state restore doesn't leave it hovering over team setup /
    // consent / completion when no session is in progress for the active screen.
    _relocateChromeIntoScreen(screen) {
        const timer = document.getElementById('session-timer-container');
        const lang = document.getElementById('language-toggle-btn');

        if (timer) {
            const slot = screen.querySelector('.session-timer-slot');
            if (slot) {
                if (timer.parentElement !== slot) slot.appendChild(timer);
                // Re-show only if SessionTimer is actually counting; otherwise
                // keep hidden until start() runs.
                if (window.SessionTimer && window.SessionTimer.isRunning) {
                    timer.style.display = 'flex';
                }
            } else {
                if (timer.parentElement !== document.body) document.body.appendChild(timer);
                // No slot on the screen — hide. The interval keeps ticking
                // so the time stays accurate when we land on a hosting screen.
                timer.style.display = 'none';
            }
        }
        if (lang) {
            const slot = screen.querySelector('.lang-toggle-slot');
            if (slot && lang.parentElement !== slot) slot.appendChild(lang);
            else if (!slot && lang.parentElement !== document.body) document.body.appendChild(lang);
        }
        // Keep help after the screen’s content at every width.
        const help = document.getElementById('student-help-btn');
        if (help) {
            const end = screen.querySelector('.writing-content') || screen;
            if (end.lastElementChild !== help) end.appendChild(help);
        }
    }

    // Check URL parameters for direct scenario/location access
    checkURLParams() {
        const params = new URLSearchParams(window.location.search);
        const scenarioId = params.get('scenario');
        const locationIndex = params.get('location');
        const resume = params.get('resume');
        const writing = params.get('writing');

        // A "Pick a scenario" link (student-progress.html) asks with
        // view=scenarios: show the scenario list instead of auto-resuming the
        // in-progress scene.
        if (params.get('view') === 'scenarios') this._pendingView = 'scenarios';

        if (scenarioId) {
            // Direct link to a scenario - need to select role first
            this.pendingScenario = {
                scenarioId,
                locationIndex: parseInt(locationIndex) || 0,
                resume: resume || null,
                // The AR scene-viewer's "Begin inspection report" CTA returns
                // here with writing=1 so we open the report form on arrival.
                writing: writing === '1',
            };
        }
    }

    /**
     * Do something with a scenario once it is on the device. A teacher's own
     * story arrives after the page has started (loadCustomScenarios), so a way
     * back into one, from the AR view, a reload or the resume banner, that
     * looked for it at once read "Scenario not found" and stood on Team Setup.
     * A ready-made scenario the teacher has edited is here from the start, but
     * in its original words, which is what the student came back to. The
     * pointer says when the device was showing the teacher's copy
     * (_persistActiveScenario). Any other built-in scenario waits for nothing.
     */
    _whenScenarioHere(scenarioId, go) {
        const here = (copyOnly) => {
            try {
                return Object.values(SCENARIOS_DATA).some(d => d && Array.isArray(d.scenarios)
                    && d.scenarios.some(s => s && s.id === scenarioId && (!copyOnly || !!s.ownerUid)));
            } catch (e) { return false; }
        };
        const saved = this._readActiveScenario();
        const copy = !!(saved && saved.scenarioId === scenarioId && saved.teacherCopy);
        if (here(copy)) { go(); return; }
        // The load the page started with; once more when it ran before the
        // device had its class link. Then go on whatever came of it: a story
        // that is really gone still says so.
        const landed = Promise.resolve(this._teacherStories).catch(() => {})
            .then(() => (here(copy) ? null : this.loadCustomScenarios()));
        // With the original to fall back on, a slow network holds nobody up.
        const wait = here(false) ? Promise.race([landed, new Promise(ok => setTimeout(ok, 5000))]) : landed;
        wait.then(go, go);
    }

    // If the student is coming back from scene-viewer.html via the
    // Back button, the URL carries resume=ar&scenario=...&location=...
    // Restore them directly to the ar-screen instead of dropping them
    // on team-setup (which is what a fresh load of index.html shows).
    maybeResumeARScene() {
        // An explicit "Scenario" exit from the AR scene wins over any saved
        // in-progress scene: the student asked for the list, so don't bounce
        // them straight back into AR. The saved pointer is kept — the list's
        // resume affordances still work.
        if (this._pendingView === 'scenarios') {
            this._pendingView = null;
            // A guest pressing "Scenario" in the AR view matches neither the list
            // branch nor anything after it, so it must open the list here rather
            // than leave them stranded in the AR slice.
            if (this._mayRunScenario()) this.showScreen('scenario-screen');
            return;
        }
        let p = this.pendingScenario;

        // No URL resume param? Fall back to a saved in-progress scene so a
        // reopened tab / reload drops the student back where they were rather
        // than on team-setup — but ONLY while the session window is still
        // live. (Fixed real-time window: once the session length is spent the
        // session is over; SessionTimer clears its key and shows "Session
        // Complete", and we leave the student on that, not back in the scene.)
        if (!p || p.resume !== 'ar' || !p.scenarioId) {
            const saved = this._readActiveScenario();
            if (saved && this._isSessionActive()) {
                p = { resume: 'ar', scenarioId: saved.scenarioId, locationIndex: saved.locationIndex || 0 };
            } else {
                // Keep the pointer while the LIVE class window is still open:
                // a shared clock is never persisted to the session-timer key
                // (SessionTimer.startShared clears it), so after a mid-scene
                // reload the live cache is the only resume evidence left. The
                // landing banner reads the pointer to offer an explicit
                // one-tap resume through the live-session gate. Kept in a
                // teacher's pause too: Unlock goes on at the station, and an
                // End hands its report in (_restoreStationForCapture), as it
                // does for a lesson whose end the device missed.
                if (saved && !this._liveCacheStillActive() && !this._restoredLockIsPause() && !this._lessonEndMissed()) {
                    this._clearActiveScenario();   // stale: the session ended
                } else if (saved) {
                    // And FOLLOW the class session from here too. The
                    // AR guard's Lock/End redirect lands on exactly the saved-state
                    // branch (bare index.html, live clock still running), and
                    // with nothing following classSessions the teacher's lock
                    // never reached the device: the student sat under a
                    // "Continue where you left off" banner instead of the
                    // promised waiting-room lockout, free to walk back into
                    // the scene. Follow-only, like the resume path one screen
                    // over — the lock-out branch of the snapshot handler is
                    // what delivers the ejection.
                    this._rearmLiveFollowAfterNavigation();
                }
                return;
            }
        }
        // The return path from the AR scene's "Begin inspection report".
        // Gating on teamVerified dropped every guest-solo student back on the
        // landing screen instead of opening the report form they had just
        // asked for, with no message and no way to tell what had happened.
        if (!this._mayRunScenario()) return;

        // The teacher ended the lesson and the student pressed F5.
        //
        // The two gates above both belong to the SAVED-POINTER fallback;
        // an explicit ?resume=ar URL skips them entirely, which is right for
        // the AR round-trip it exists to serve and wrong once the lesson is
        // over. That URL is sticky — scene-viewer.html hands it back, and it
        // stays in the address bar for every reload afterwards — so the URL was
        // the door back into a finished lesson, and the fresh clock waiting
        // inside loadScenarioById's _startSessionClock was the second half of
        // the same bug. Refuse the re-entry and say why, rather than loading
        // the scene under a modal.
        if (this._liveSessionEnded()) {
            this.pendingScenario = null;
            this._showSessionEndedLock();
            this._followClassAfterLockout();
            return;
        }

        // If the student already finished the scenario, don't drop them
        // back into it via a stale URL param. Send them to the scenarios
        // list so they can see the next unlocked week instead.
        try {
            const done = JSON.parse(localStorage.getItem('marsvet-completed-scenarios') || '[]');
            if (Array.isArray(done) && done.includes(p.scenarioId)) {
                this.pendingScenario = null;
                this._clearActiveScenario();
                this.showScreen('scenario-screen');
                return;
            }
        } catch (e) { /* ignore */ }

        this._whenScenarioHere(p.scenarioId, () => this._enterResumedScene(p));
    }

    /** The scene a student comes back to, and the report form when the AR view asked for it. */
    _enterResumedScene(p) {
        try {
            this.loadScenarioById(p.scenarioId, p.locationIndex || 0);
            // The resume boot never went through enterAfterTeamSetup, so
            // nothing is following classSessions. Re-arm the follow (not the
            // admission) or the teacher's Lock/End never reaches the device
            // for the rest of the lesson. See _rearmLiveFollowAfterNavigation.
            this._rearmLiveFollowAfterNavigation();
            // Hand-off from the AR slice's "Begin inspection report" CTA:
            // open the writing form for the location now that it's loaded.
            if (p.writing && typeof this.showWritingTask === 'function') {
                try { this.showWritingTask(); } catch (e) { console.warn('[MARS-VET] openWriting on resume failed:', e); }
            }
        } catch (e) {
            console.warn('[MARS-VET] Failed to resume AR scene:', e);
        }
    }

    // ── In-progress scene persistence (resume on return) ───────────────
    // Mirror the student's current scenario + location to localStorage so a
    // reopened tab can resume the scene (see maybeResumeARScene) instead of
    // dropping back to team-setup. Written on every location render.
    _persistActiveScenario() {
        try {
            if (!this.currentScenario || !this.currentScenario.id) return;
            localStorage.setItem('marsvet-active-scenario', JSON.stringify({
                scenarioId: this.currentScenario.id,
                locationIndex: this.currentLocationIndex || 0,
                role: this.currentRole || '',
                // Only a teacher's copy has an owner; _whenScenarioHere waits for it.
                ...(this.currentScenario.ownerUid ? { teacherCopy: true } : {}),
                ts: Date.now()
            }));
        } catch (e) { /* localStorage unavailable — non-fatal */ }
    }

    _readActiveScenario() {
        try {
            const v = JSON.parse(localStorage.getItem('marsvet-active-scenario') || 'null');
            return (v && v.scenarioId) ? v : null;
        } catch (e) { return null; }
    }

    _clearActiveScenario() {
        try { localStorage.removeItem('marsvet-active-scenario'); } catch (e) { /* ignore */ }
    }

    // A session is "in progress" only while the timer's saved window is
    // unspent. SessionTimer removes its key the moment the session window elapses
    // (and shows "Session Complete"), so an absent/expired key reads as
    // inactive — exactly when we must NOT auto-resume into the scene.
    _isSessionActive() {
        try {
            const s = JSON.parse(localStorage.getItem('marsvet-session-timer') || 'null');
            if (!s || !s.startTime) return false;
            const dur = (window.SessionTimer && window.SessionTimer.config &&
                window.SessionTimer.config.totalDuration) || (45 * 60 * 1000);
            return (Date.now() - s.startTime) < dur;
        } catch (e) { return false; }
    }

    // Is the cached LIVE class window still open? The shared clock is never
    // persisted to marsvet-session-timer, so after a reload the live cache is the
    // only evidence a live session is still running (same blip tolerance the
    // waiting-room gate uses, but without needing the classId).
    _liveCacheStillActive() {
        try {
            const c = JSON.parse(localStorage.getItem('marsvet-live-cache') || 'null');
            return !!c && typeof c.endMs === 'number' && c.endMs > Date.now();
        } catch (e) { return false; }
    }

    // Localised display title for a scenario id (built-ins + loaded custom
    // scenarios). Falls back to the raw id when the catalogue isn't loaded.
    _scenarioTitleById(scenarioId) {
        try {
            if (typeof SCENARIOS_DATA !== 'undefined' && SCENARIOS_DATA) {
                for (const specData of Object.values(SCENARIOS_DATA)) {
                    const s = ((specData && specData.scenarios) || []).find((x) => x && x.id === scenarioId);
                    if (s && s.name) return this.getText(s.name);
                }
            }
        } catch (e) { /* fall through to the raw id */ }
        return scenarioId;
    }

    // ── Explicit resume banner on the landing screen ────────────────────────
    // A mid-scene reload can land on Team Setup looking like a fresh start
    // even though marsvet-active-scenario knows exactly where the student
    // was. Show a "Continue where you left off: {scenario}" banner whose CTA
    // re-enters the scene (still-open per-device window) or the live-session
    // gate (shared class clock — the same path Start takes).
    _renderResumeBanner() {
        const host = document.querySelector('#landing-screen .landing-content');
        if (!host) return;
        const prior = document.getElementById('landing-resume-banner');
        const saved = this._readActiveScenario();
        let show = !!saved && (this._isSessionActive() || this._liveCacheStillActive());
        if (show) {
            try {
                const done = JSON.parse(localStorage.getItem('marsvet-completed-scenarios') || '[]');
                if (Array.isArray(done) && done.includes(saved.scenarioId)) show = false;
            } catch (e) { /* keep showing */ }
        }
        if (!show) { if (prior) prior.remove(); return; }
        // The end may come before Continue: bring the device's copy of the
        // station's report up to the team's now (_prefetchSetupDraft).
        if (typeof this._prefetchSetupDraft === 'function') this._prefetchSetupDraft();
        const title = window.i18nT('landing.resume.title', 'Continue where you left off: {scenario}')
            .replace('{scenario}', this._scenarioTitleById(saved.scenarioId));
        const cta = window.i18nT('landing.resume.cta', 'Continue');
        const banner = prior || document.createElement('div');
        banner.id = 'landing-resume-banner';
        banner.style.cssText = 'background:#E4EEF3; border:1px solid #A9CBD9; border-left:4px solid #11657D;'
            + ' border-radius:8px; padding:12px 14px; margin:0 0 14px; display:flex; align-items:center;'
            + ' gap:12px; flex-wrap:wrap; text-align:left;';
        banner.innerHTML = '<span style="flex:1 1 200px; color:#1F4A55; font-weight:600; font-size:0.95rem;"></span>'
            + '<button type="button" class="primary-btn" style="width:auto; margin:0; padding:10px 18px;"'
            + ' data-on-click="window.app && window.app._resumeSavedScenario()"></button>';
        banner.querySelector('span').textContent = title;      // textContent — no HTML injection
        banner.querySelector('button').textContent = cta;
        if (!prior) {
            const teamSetup = host.querySelector('.team-setup');
            host.insertBefore(banner, teamSetup || host.firstChild);
        }
    }

    // CTA behind the resume banner. A still-open PER-DEVICE session window
    // (solo / offline fallback clock) re-opens the scene directly; otherwise
    // re-enter through the live-session gate, which drops the student back
    // into the teacher's running scenario on the shared clock.
    _resumeSavedScenario() {
        const saved = this._readActiveScenario();
        if (!saved) { this._renderResumeBanner(); return; }
        if (this._isSessionActive()) {
            this._whenScenarioHere(saved.scenarioId, () => {
                try {
                    this.loadScenarioById(saved.scenarioId, saved.locationIndex || 0);
                } catch (e) {
                    console.warn('[MARS-VET] banner resume failed:', e);
                    this.enterAfterTeamSetup();
                }
            });
            return;
        }
        this.enterAfterTeamSetup();
    }

    loadSavedData() {
        const saved = localStorage.getItem('marsvet-team');
        if (saved) {
            // A corrupt record (quota-interrupted write on a shared tablet)
            // must not throw out of init() and abort the whole boot before
            // the subject picker or consent routing runs. Fresh team-setup
            // state is the right fallback; the bad key is dropped so the next
            // boot is clean.
            let data;
            try {
                data = JSON.parse(saved);
            } catch (e) {
                console.warn('[MARS-VET] corrupt marsvet-team record dropped:', e && e.message);
                try { localStorage.removeItem('marsvet-team'); } catch (_) {}
                return;
            }
            this.teamName = data.teamName || '';
            this.teamCode = data.teamCode || '';
            this.teamId = data.teamId || null;
            this.teamVerified = data.teamVerified || false;
            this.isCaptain = data.isCaptain || false;
            this.currentRole = data.role || '';
            // The WEEK that role was claimed in. Without it the retro-claim
            // below cannot tell "the role I hold now" from "the role I held
            // last week", and re-pins the latter (see _initRoleCoordination).
            this._roleClaimWeek = Number.isFinite(Number(data.roleWeek))
                ? Number(data.roleWeek) : null;
            this.currentSpecialization = data.specialization || '';

            // Populate form fields (team-code box may be absent in the
            // student-first flow — guard it).
            const _tc = document.getElementById('team-code');
            if (_tc) _tc.value = this.teamCode;
            document.getElementById('role-select').value = this.currentRole;
            document.getElementById('specialization-select').value = this.currentSpecialization;

            // ROLE ROTATION: the saved role is restored as a SELECTION only —
            // the picker stays enabled because roles rotate weekly (teams are
            // fixed for the study, roles are not). _initRoleCoordination()
            // below re-claims the restored role for the current week and
            // clears it when it's no longer eligible (a teammate holds it, or
            // the student already played it earlier in the 6-week cycle).

            // If team was verified previously, show the team info panel
            if (this.teamVerified && this.teamName) {
                this.showVerifiedTeamInfo({
                    name: this.teamName,
                    code: this.teamCode,
                    members: data.teamMembers || [],
                    maxSize: data.teamMaxSize || 4
                });
            }

            this.updateStartButton();
            // The id the team knows this device by (_keepPublishedId), before
            // anything reads the role claim or the pending submissions.
            if (!this.studentId) {
                try { const sid = this.generateStudentId(); if (sid) this.studentId = sid; } catch (e) { /* resolved below */ }
            }
            if (typeof this._keepPublishedId === 'function') this._keepPublishedId(data.teamMembers);
            // v2.1: returning student — bind the per-team pending-submissions
            // listener so the device shows the teammate undo strip even if
            // a submission was already in flight when we loaded.
            this._initPendingSubmissionsListener();
            this._initRoleCoordination();
        }
    }

    /**
     * bind SessionLock's per-team pendingSubmissions listener.
     * Idempotent — safe to call from loadSavedData, joinTeamAsCaptain,
     * and joinTeamAsNonCaptain.
     * @private
     */
    _initPendingSubmissionsListener() {
        if (!window.SessionLock || typeof window.SessionLock.initPendingSubmissionsListener !== 'function') return;
        // Resume/reload/direct-entry paths reach here before any join flow
        // stamped this.studentId — resolve the device's stable S### now (the
        // same identity _initRoleCoordination resolves). Without it the guard
        // below silently left the listener unarmed on every restored session:
        // pending docs never finalized, the 30s undo strip never showed, and
        // trackWritingSubmission never fired.
        if (!this.studentId) {
            try {
                const sid = this.generateStudentId();
                if (sid) this.studentId = sid;
            } catch (e) { /* stay unarmed below */ }
        }
        if (!this.teamId || !this.studentId) return;
        window.SessionLock.initPendingSubmissionsListener({
            teamId: this.teamId,
            studentId: this.studentId,
            role: this.currentRole,
            callbacks: {
                onPending: (docId, data, meta) => this._onPendingSubmissionAppeared(docId, data, meta),
                onRemoved: (docId, data) => this._onPendingSubmissionRemoved(docId, data),
                onFinal:   (docId, data) => this._onPendingSubmissionFinalized(docId, data)
            }
        });
        // Also bind the teacher → student hints/nudges channel.
        this._initTeacherHintsListener();
        // …and the teacher → student interventions channel (scaffolding bump).
        this._initTeacherInterventionsListener();
    }

    /**
     * Subscribe to teacher-pushed hints/nudges for the team and surface
     * them in-app. The teacher attention queue writes to the `hints` and
     * `nudges` collections keyed by teamId (see attention-queue.js); this
     * listener shows them, so a teacher's "Send hint" reaches the team.
     *
     * Only docs created after the listener attaches are shown, so joining
     * or reloading mid-session doesn't replay a backlog of old hints. Each
     * doc is shown once (deduped by id).
     * @private
     */
    _initTeacherHintsListener() {
        if (!this.teamId || typeof firebase === 'undefined' || !firebase.firestore) return;
        // Idempotent: tear down any previous listeners (e.g. team change).
        this._teardownTeacherHintsListener();

        // firestore.rules: a team's hints and nudges are read by the team (a
        // rostered account, or any signed-in session on a legacy channel), so
        // the query needs the restored user. One sent before it is refused, and
        // Firestore cancels a refused listener for good, so wait for the user.
        if (firebase.auth && !(firebase.auth().currentUser)) {
            try {
                let stop = null;
                stop = firebase.auth().onAuthStateChanged((user) => {
                    if (!user || !stop) return;
                    try { stop(); } catch (_) {}
                    if (this._hintsAuthWait === stop) this._hintsAuthWait = null;
                    this._initTeacherHintsListener();
                });
                this._hintsAuthWait = stop;
            } catch (_) { /* no auth on this surface: no hints */ }
            return;
        }

        const db = firebase.firestore();
        const sinceIso = new Date().toISOString();
        this._seenHintIds = this._seenHintIds || new Set();
        const seen = this._seenHintIds;

        const handle = (change) => {
            if (change.type !== 'added') return;
            const data = change.doc.data() || {};
            const id = change.doc.id;
            if (seen.has(id)) return;
            // Skip docs that predate the listener (backlog on (re)join).
            if (data.createdAt && data.createdAt < sinceIso) { seen.add(id); return; }
            seen.add(id);
            // Canned dashboard messages carry a Greek variant in textEl —
            // show it when the student's UI language is Greek.
            const hintText = (this.currentLanguage === 'el' && data.textEl) ? data.textEl : data.text;
            this._showTeacherHint(hintText, data.kind);
            // The dashboard broadcast form offers "Play alert sound on
            // devices" — honour it. Best-effort: autoplay policy may veto
            // audio on a device with no prior interaction, and the visual
            // nudge above stands either way.
            if (data.sound) this._playAttentionChime();
        };
        const onErr = (err) => console.warn('[App] teacher hints listener error:', err);

        // Server side, today's docs only. The handler above drops every doc
        // created before the listener attached anyway, so the team's whole
        // hint/nudge history (one doc per message, never pruned, for every
        // week of the study) was downloaded on each arm — every page load,
        // which includes every AR round trip — only to be thrown away.
        // The bound is the start of the local day rather than `sinceIso` so
        // the query is the SAME on every arm that day: the SDK's persisted
        // resume token then lets a re-arm fetch only what changed.
        const dayIso = this._teacherChannelSinceIso();
        this._hintsUnsub = this._listenTeacherChannel(db, 'hints', this.teamId, dayIso,
            (snap) => snap.docChanges().forEach(handle), onErr);
        this._nudgesUnsub = this._listenTeacherChannel(db, 'nudges', this.teamId, dayIso,
            (snap) => snap.docChanges().forEach(handle), onErr);
    }

    /**
     * Midnight at the start of the device's local day, as the ISO-8601 UTC
     * string the teacher surfaces stamp `createdAt` with (attention-queue.js
     * writeHintDoc / send-nudge / add-scaffolding, dashboard.js
     * interventions and messages all write `new Date().toISOString()`). A
     * string range only matches strings, and ISO-8601 in UTC sorts
     * chronologically, so this is a time bound. Local, because a lesson is a
     * local school day — the same day _isCurrentLessonDay compares.
     * @private
     */
    _teacherChannelSinceIso(nowMs) {
        const now = new Date(typeof nowMs === 'number' ? nowMs : Date.now());
        return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    }

    /**
     * Listen to one teacher → team channel (hints, nudges, interventions),
     * from `sinceIso` on when given, or the whole channel when it is null.
     *
     * The bounded shape (teamId ==, createdAt >=) is served by a composite
     * index in firestore.indexes.json. If that index is not built yet — the
     * app can be live minutes before a fresh index finishes — the query
     * fails with failed-precondition and Firestore cancels the listener for
     * good; a teacher's messages must not go silent for that, so it re-arms
     * once on the unbounded query the handlers have always coped with.
     * Returns the unsubscribe function, whichever query ends up attached.
     * @private
     */
    _listenTeacherChannel(db, collection, teamId, sinceIso, onSnap, onErr) {
        let unsub = null;
        let stopped = false;
        const attach = (bound) => {
            let q = db.collection(collection).where('teamId', '==', teamId);
            if (bound) q = q.where('createdAt', '>=', bound);
            unsub = q.onSnapshot(onSnap, (err) => {
                if (bound && !stopped && err && err.code === 'failed-precondition') {
                    console.warn('[App] ' + collection + ': bounded listener refused (index not ready?) — listening to the whole channel');
                    attach(null);
                    return;
                }
                onErr(err);
            });
        };
        attach(sinceIso || null);
        return () => {
            stopped = true;
            if (typeof unsub === 'function') { try { unsub(); } catch (_) {} }
            unsub = null;
        };
    }

    /** @private */
    _teardownTeacherHintsListener() {
        if (typeof this._hintsAuthWait === 'function') { try { this._hintsAuthWait(); } catch (_) {} }
        this._hintsAuthWait = null;
        if (typeof this._hintsUnsub === 'function') { try { this._hintsUnsub(); } catch (_) {} }
        if (typeof this._nudgesUnsub === 'function') { try { this._nudgesUnsub(); } catch (_) {} }
        this._hintsUnsub = null;
        this._nudgesUnsub = null;
    }

    /**
     * Subscribe to teacher-pushed interventions for the team and apply them.
     * The attention queue's "Add scaffolding" action writes an
     * `interventions` doc `{ teamId, kind:'scaffolding-bump', delta, createdAt }`
     * (see attention-queue.js handleAction). The listener mirrors the
     * hints/nudges channel and raises the writing scaffolding to full support.
     *
     * A scaffolding bump is a *persistent* state change (unlike a one-off
     * hint), so the chosen level is cached per-team in localStorage and
     * re-applied on reload by loadScaffolding(). Live docs (created after the
     * listener attaches) additionally re-render the current writing screen and
     * notify the student; backlog docs are applied silently via the cache.
     *
     * The backlog is the whole difficulty here, and it defeated the week-stamped override twice —
     * see _orderInterventions and _isCurrentLessonDay for each half.
     * @private
     */
    _initTeacherInterventionsListener() {
        if (!this.teamId || typeof firebase === 'undefined' || !firebase.firestore) return;
        // Idempotent: tear down any previous listener (e.g. team change).
        this._teardownTeacherInterventionsListener();

        const db = firebase.firestore();
        const sinceIso = new Date().toISOString();
        this._seenInterventionIds = this._seenInterventionIds || new Set();
        const seen = this._seenInterventionIds;

        const handle = (change) => {
            if (change.type !== 'added') return;
            const data = change.doc.data() || {};
            const id = change.doc.id;
            if (seen.has(id)) return;
            seen.add(id);
            // Live = created after the listener attached. Backlog docs still
            // (re)apply the cached level via loadScaffolding(); they just don't
            // re-toast or force a re-render of an already-correct screen.
            const isLive = !data.createdAt || data.createdAt >= sinceIso;
            if (data.kind === 'scaffolding-bump') {
                // Clearing is always safe — it returns the team to the level
                // their condition assigns. Raising is not, so only the reset
                // branch below replays unconditionally: a bump left in the
                // backlog is applied only when it belongs to the lesson
                // happening now. Live docs are untouched by the day check, so a
                // teacher clock running behind cannot suppress a bump they just sent.
                if (!isLive && !this._isCurrentLessonDay(data.createdAt)) return;
                this._applyScaffoldingBump(isLive);
            } else if (data.kind === 'scaffolding-reset') {
                // The teacher taking the extra support back off. There
                // was no way to remove a bump at all: the override was written once
                // and never removed anywhere in the repo, and the dashboard's
                // "Low" button and the attention queue's "lower-scaffolding"
                // action both emitted a BUMP, so the lowering control RAISED
                // support. A team bumped in week 2 stayed on HIGH for the rest
                // of the six-week study — the scaffolding manipulation is the
                // study's core experimental variable, so that corrupts the
                // condition and the exported scaffolding_level with it.
                this._clearScaffoldingBump(isLive);
            }
        };
        const onErr = (err) => console.warn('[App] teacher interventions listener error:', err);

        // Server side, bounded like the hints channel, but only when that
        // provably changes nothing. Unlike a hint, the BACKLOG here is
        // replayed, so what a pre-today doc does has to be spelled out:
        //   - a bump: skipped (not live, and _isCurrentLessonDay is false);
        //   - a reset: _clearScaffoldingBump(false), which removes a cached
        //     override — and with none cached, removes nothing and says
        //     nothing (`live && had` is false).
        // So with no override cached, every doc before today is a no-op and
        // the query asks for today's alone. With one cached (a team the
        // teacher bumped this week) the whole channel is replayed as before:
        // an earlier reset is what may take that override off.
        const dayIso = this._hasScaffoldOverrideState() ? null : this._teacherChannelSinceIso();
        this._interventionsUnsub = this._listenTeacherChannel(db, 'interventions', this.teamId, dayIso,
            (snap) => this._orderInterventions(snap.docChanges()).forEach(handle), onErr);
    }

    /**
     * Is any teacher scaffolding override held for the team — in memory or
     * in storage, current or not yet expired by a read? A presence check
     * only: _getScaffoldOverride would expire and rewrite it as a side
     * effect, and the question here is just whether an old reset could
     * still have something to clear.
     * @private
     */
    _hasScaffoldOverrideState() {
        if (this._scaffoldOverride) return true;
        const key = this._scaffoldOverrideKey();
        if (!key) return false;
        try { return !!localStorage.getItem(key); } catch (_) { return true; }
    }

    /**
     * Replay a snapshot's changes in the order the teacher made them.
     *
     * A query with no orderBy is returned in document-id order, and `.add()`
     * mints RANDOM ids, so the backlog (every existing doc arrives together
     * in the first snapshot) would replay in an order unrelated to when
     * anything was pressed. A bump and the reset that took it back off could
     * land either way round, so the order is restored client-side.
     *
     * Not `.orderBy('createdAt')`, deliberately: that needs a
     * composite index on (teamId, createdAt), and Firestore drops documents
     * that lack the ordered field entirely, so a doc written without a
     * `createdAt` would stop being delivered at all. Sorting the batch
     * client-side has neither cost.
     *
     * `createdAt` is an ISO-8601 string, so a lexicographic sort is a
     * chronological one. Ties and missing values keep their arrival order.
     * @private
     */
    _orderInterventions(changes) {
        const list = Array.prototype.slice.call(changes || []);
        const at = (c) => {
            try {
                const v = (c && c.doc && typeof c.doc.data === 'function' && c.doc.data() || {}).createdAt;
                return typeof v === 'string' ? v : '';
            } catch (_) { return ''; }
        };
        return list
            .map((c, i) => ({ c: c, i: i, at: at(c) }))
            .sort((x, y) => (x.at < y.at ? -1 : (x.at > y.at ? 1 : x.i - y.i)))
            .map((x) => x.c);
    }

    /**
     * Was the intervention made during the lesson happening now?
     *
     * The stored override was given a week so a bump could not outlive its
     * lesson and pin a team to HIGH through their LOW weeks. The override was
     * not the only record of it. Every intervention doc for the team is
     * replayed from Firestore on the next load, and _applyScaffoldingBump
     * re-stamps the override with getCurrentWeek() — the week it is being
     * REPLAYED in, not the week it was sent in. So a week-2 bump wrote itself
     * back as a week-5 bump on every reload, and the expiry never fired.
     * That is the same corruption of the study's manipulation that fix removed,
     * arriving by the other door.
     *
     * The doc carries no week, and adding one would need the two teacher
     * surfaces and the student to agree on a week they read from different
     * places (the class's curriculum pointer vs `marsvet-current-week`).
     * `createdAt` is already on every doc both writers produce, and is exact
     * enough: MARS-VET runs one lesson per week and no school day crosses
     * local midnight, so an intervention made on another calendar day cannot
     * belong to the current lesson. Compared in LOCAL time, which is the day the
     * people in the room are having.
     *
     * Fails in the direction that protects the manipulation: an absent or
     * unparseable timestamp reads as "not the current lesson", so the team keeps the
     * level their condition assigns.
     * @private
     */
    _isCurrentLessonDay(createdAt) {
        if (typeof createdAt !== 'string' || !createdAt) return false;
        const then = new Date(createdAt);
        const ms = then.getTime();
        if (typeof ms !== 'number' || ms !== ms) return false;
        const now = new Date();
        return then.getFullYear() === now.getFullYear()
            && then.getMonth() === now.getMonth()
            && then.getDate() === now.getDate();
    }

    /** @private */
    _teardownTeacherInterventionsListener() {
        if (typeof this._interventionsUnsub === 'function') {
            try { this._interventionsUnsub(); } catch (_) {}
        }
        this._interventionsUnsub = null;
    }

    /**
     * localStorage key for a team's teacher scaffolding override, so the bump
     * survives a page reload mid-session. Scoped by teamId so two teams on the
     * same device (lab machine reuse) don't leak overrides into each other.
     * @private
     */
    _scaffoldOverrideKey() {
        return this.teamId ? ('marsvet-scaffold-override-' + this.teamId) : null;
    }

    /**
     * Returns the teacher-forced scaffolding level ('high') if a bump is
     * active for the team, else null. Read by loadScaffolding() so the
     * override wins over the week/CEFR default and persists across locations.
     * @private
     */
    _getScaffoldOverride() {
        if (this._scaffoldOverride) return this._scaffoldOverride;
        const key = this._scaffoldOverrideKey();
        if (!key) return null;
        let raw = null;
        try { raw = localStorage.getItem(key); } catch (_) { return null; }
        if (!raw) return null;

        // The override carries the week it was made in and stops applying
        // outside it: a teacher intervention is an in-LESSON adjustment, not a
        // permanent change to the team's assigned condition (a bare 'high' with
        // no week would pin the team to HIGH through the LOW-default weeks 4-6).
        let level = null;
        let week = null;
        if (raw.charAt(0) === '{') {
            try {
                const parsed = JSON.parse(raw);
                level = parsed && parsed.level;
                week = Number.isInteger(parsed && parsed.week) ? parsed.week : null;
            } catch (_) { return null; }
        } else {
            // A value written before the JSON shape existed. Its week is unknown,
            // and treating "unknown" as expired would silently undo a bump a
            // teacher made minutes ago. Adopt it into the CURRENT week instead: an
            // active intervention survives, and a stale one is bounded from
            // here rather than forever.
            level = raw;
            week = this.getCurrentWeek();
            this._writeScaffoldOverride(level, week);
        }
        if (!level) return null;
        if (week !== null && week !== this.getCurrentWeek()) {
            // Expired. Drop it so the next read is a plain miss rather than a
            // re-parse, and so the team's assigned level is what the export
            // records.
            this._clearScaffoldingBump(false);
            return null;
        }
        this._scaffoldOverride = level;
        return level;
    }

    /** @private */
    _writeScaffoldOverride(level, week) {
        const key = this._scaffoldOverrideKey();
        if (!key) return;
        try {
            localStorage.setItem(key, JSON.stringify({
                level: level, week: week, at: Date.now()
            }));
        } catch (_) {}
    }

    /**
     * Remove a teacher scaffolding override so the team returns to the level
     * their condition assigns.
     *
     * "Lower" can only ever mean a RESET in a study whose scaffolding level is
     * the manipulation: a teacher may add support beyond the assigned level
     * and take it back again, but pushing a team BELOW their assigned level
     * would be changing their condition mid-experiment.
     * @private
     */
    _clearScaffoldingBump(live) {
        const had = !!this._scaffoldOverride;
        this._scaffoldOverride = null;
        const key = this._scaffoldOverrideKey();
        if (key) { try { localStorage.removeItem(key); } catch (_) {} }

        if (this.currentScaffolding && typeof this.switchScaffoldLevel === 'function') {
            const section = document.getElementById('scaffolding-section');
            if (section && !section.classList.contains('hidden')) {
                // The same week loadScaffolding serves (a library scenario's is the class's).
                const week = (typeof window.getScaffoldingWeekForScenario === 'function')
                    ? window.getScaffoldingWeekForScenario(this.currentScenario, this.getCurrentWeek())
                    : (this.currentScenario && this.currentScenario.week);
                let level;
                if (window.ResearchConfig) {
                    level = window.ResearchConfig.getScaffoldingLevel(week).toLowerCase();
                } else {
                    level = (week <= 3) ? 'high' : 'low';
                }
                // preserveWork for the same reason the bump does: the
                // team may be mid-sentence, and an intervention must never
                // cost them what they have already written.
                try { this.switchScaffoldLevel(level, { preserveWork: true }); } catch (_) {}
            }
        }

        if (live && had) {
            const msg = this.currentLanguage === 'el'
                ? 'Ο/Η εκπαιδευτικός επανέφερε τη συνήθη υποστήριξη γραφής.'
                : 'Your teacher set your writing support back to normal.';
            this._showTeacherHint(msg, 'suggestion');
        }
    }

    /**
     * Apply a teacher "Add scaffolding" intervention: force full support
     * ('high') for the team's writing task. Only HIGH and LOW exist in the
     * study, so a bump always means HIGH. Persisted so it sticks across
     * locations and reloads. When `live`, the current writing screen is
     * re-rendered immediately and the student is notified.
     * @private
     */
    _applyScaffoldingBump(live) {
        const already = this._scaffoldOverride === 'high';
        this._scaffoldOverride = 'high';
        // Stamped with the week it was made in so it cannot outlive the
        // lesson and pin the team to HIGH through their LOW weeks.
        this._writeScaffoldOverride('high', this.getCurrentWeek());

        // Re-render the writing screen live if scaffolding is on-screen.
        // preserveWork: the team is mid-sentence when the bump fires. Swapping the
        // writing surface out from under them dropped the Recorder's text from
        // the submission entirely — the bump adds support, it must never
        // cost the team what they have already written.
        if (this.currentScaffolding && typeof this.switchScaffoldLevel === 'function') {
            const section = document.getElementById('scaffolding-section');
            if (section && !section.classList.contains('hidden')) {
                try { this.switchScaffoldLevel('high', { preserveWork: true }); } catch (_) {}
            }
        }

        if (live && !already) {
            const msg = this.currentLanguage === 'el'
                ? 'Ο/Η εκπαιδευτικός πρόσθεσε περισσότερη βοήθεια για το γράψιμό σου.'
                : 'Your teacher added more writing support.';
            this._showTeacherHint(msg, 'suggestion');
        }
        // The added support is in "Help me write": a live bump opens it.
        try {
            const help = live ? document.getElementById('scaffolding-section') : null;
            if (help && 'open' in help && !help.classList.contains('hidden')) help.open = true;
        } catch (e) { /* display only */ }
    }

    /**
     * Render a teacher hint/nudge. Reuses the Living Story nudge toast when
     * present (collaboration-ui), else falls back to a minimal toast.
     * @private
     */
    /**
     * Short attention chime for teacher broadcasts sent with "Play alert
     * sound on devices". WebAudio so no asset is needed; wrapped so an
     * autoplay-policy veto (or absent audio hardware) degrades silently.
     * @private
     */
    _playAttentionChime() {
        try {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            this._chimeCtx = this._chimeCtx || new Ctx();
            const ctx = this._chimeCtx;
            if (ctx.state === 'suspended') { ctx.resume().catch(() => { /* stays muted */ }); }
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = 880;
            gain.gain.setValueAtTime(0.0001, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.65);
        } catch (_) { /* no audio — the visual nudge stands */ }
    }

    _showTeacherHint(text, kind) {
        if (!text) return;
        if (window.CollabUI && typeof window.CollabUI.showNudge === 'function') {
            window.CollabUI.showNudge(text, kind === 'concern' ? 'concern' : 'suggestion');
            return;
        }
        const el = document.createElement('div');
        el.setAttribute('role', 'status');
        el.textContent = text;
        el.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);' +
            'max-width:380px;width:90%;padding:12px 16px;background:#E4EEF3;' +
            'border:1px solid #A9CBD9;border-left:3px solid #11657D;border-radius:4px;color:#1F4A55;z-index:9998;' +
            'box-shadow:0 4px 20px rgba(0,0,0,0.12);font-size:0.9em;';
        document.body.appendChild(el);
        setTimeout(() => { el.remove(); }, 8000);
    }

    /**
     * v2.1: a pending doc appeared for the team. All four devices render
     * the .ms-review-undo strip and lock the textarea. The strip's label
     * flips between recorder and non-recorder via MarsStates.renderUndoStrip.
     * @private
     */
    /**
     * Put #submit-btn back the way the role gate had it.
     *
     * _onPendingSubmissionAppeared disables the button and overwrites its
     * label with "✓ Submitted" on EVERY teammate's device. Two handlers are
     * supposed to undo that — Undo and finalize — and between them they got
     * it wrong twice:
     *
     *   - finalize never re-enabled it at all (the reported bug);
     *   - Undo re-enabled it but hardcoded "Submit Response", so a watcher's
     *     button came back with the writer's label on it.
     *
     * The label is role-dependent — _applyWritingRoleGate writes "Submit
     * Response" for the designated writer and "Continue" for everyone else —
     * so restoring it correctly means asking the same question that set it.
     * Both callers go through here now, and the markup mirrors the gate's
     * exactly so the two cannot drift.
     * @private
     */
    _restoreSubmitButtonAffordance() {
        const submitBtn = document.getElementById('submit-btn');
        if (!submitBtn) return;
        submitBtn.disabled = false;
        submitBtn.dataset.pending = '';
        submitBtn.style.background = '';
        submitBtn.style.color = '';
        submitBtn.style.cursor = '';
        const canWrite = (typeof this._isDesignatedWriter === 'function')
            ? this._isDesignatedWriter() : true;
        const el = (this.currentLanguage === 'el');
        submitBtn.innerHTML = canWrite
            ? '<span class="micon micon-circle-check" aria-hidden="true"></span> <span>'
                + (window.i18nT ? window.i18nT('writing.submitBtn', 'Submit Response') : 'Submit Response') + '</span>'
            : '<span class="micon micon-arrow-right" aria-hidden="true"></span> <span>'
                + (el ? 'Συνέχεια' : 'Continue') + '</span>';
    }

    /**
     * Is the pending-submission doc about the location currently on screen?
     *
     * The location-guard lesson, reused: the pending window is 30s and the Recorder does
     * not wait it out — proceedAfterWriting moves them to location N+1. So a
     * finalize/undo callback can arrive while the device is already typing
     * the NEXT location's answer, and anything that touches the writing UI
     * unconditionally would reach across and change work in progress.
     * @private
     */
    _pendingDocIsForCurrentLocation(data) {
        return !!data &&
            data.locationIndex === this.currentLocationIndex &&
            data.scenarioId === (this.currentScenario && this.currentScenario.id);
    }

    _onPendingSubmissionAppeared(docId, data, meta) {
        // The station's report is sent, whoever sent it: its phase notices
        // stop on this device too. Display only, before any early return.
        if (typeof this._noteTeamReportSent === 'function') this._noteTeamReportSent(data, true);
        if (!window.MarsStates || typeof window.MarsStates.renderUndoStrip !== 'function') return;
        // A doc the device already committed via the LOCAL fallback:
        // its optimistic echo (hard-offline) or late server ack (timeout
        // ordering) must not stack a second, transaction-driven strip over
        // the live local one — that strip's Undo cannot transact offline and
        // its countdown parks at 0s forever.
        if (this._localFallbackDocIds && this._localFallbackDocIds.has(docId)) return;
        // Ignore echoes of the same version only.
        this._pendingSubmissions = this._pendingSubmissions || new Map();
        const previous = this._pendingSubmissions.get(docId);
        if (previous && previous.version === data.version) return;
        if (previous) previous.clear();
        // Deadlines must not compare the RECORDER's clock against the LOCAL
        // device's. For a LIVE arrival (fresh submit; arrival ≈ write time)
        // schedule the full window RELATIVE to now — immune to absolute
        // skew (a device >30s ahead would see pendingUntilMs as
        // already past and commit instantly, destroying the team's undo
        // window). For an initial-snapshot doc (reload mid-window) anchor to
        // the doc's SERVER timestamp when present; the recorder's own
        // latency-compensated echo has recordedAt still null and falls back
        // to pendingUntilMs, which is self-consistent there (same clock).
        const windowMs = (window.SessionLock && window.SessionLock.PENDING_WINDOW_MS) || 30000;
        const isLive = !!(meta && meta.isLive);
        const anchoredDeadline = (data.recordedAt && typeof data.recordedAt.toMillis === 'function')
            ? data.recordedAt.toMillis() + windowMs
            : data.pendingUntilMs;
        const remainingMs = isLive
            ? windowMs
            : Math.max(0, (typeof anchoredDeadline === 'number' ? anchoredDeadline : Date.now()) - Date.now());
        const stripUntil = Date.now() + remainingMs;
        const here = this._pendingDocIsForCurrentLocation(data);
        const pending = { version: data.version };
        pending.renderStrip = () => window.MarsStates.renderUndoStrip({
            // WHOSE submission the doc holds, and whether it is MINE.
            //
            // The strip is read off the doc, not off this.currentRole (the role of
            // whoever is LOOKING): otherwise every device in the team would be told
            // "Recorder submitted", including the student who had just pressed the
            // button, and about a Recorder who is absent by construction (the only
            // reason the seat passes).
            //
            // submittedByRole comes off the pending doc, so every device
            // agrees; `mine` is decided by student id, not by role, because
            // in a dyad two seats can be held by one person.
            role: data.submittedByRole || null,
            mine: !!(data.recorderStudentId && data.recorderStudentId === this.studentId),
            pendingUntil: stripUntil,
            onUndo: () => {
                if (window.SessionLock && typeof window.SessionLock.undoSubmission === 'function') {
                    window.SessionLock.undoSubmission(docId, this.currentRole || 'unknown', pending.version);
                }
            }
        });
        if (here) this._showPendingSubmission(pending);
        // Only the station on screen gets the strip and lock. Every report gets a timer.
        // Schedule the commit transaction on the local device for when the
        // pendingUntilMs deadline passes. All four devices schedule the
        // same commit; the Firestore transaction in commitSubmission
        // re-reads inside the txn so only ONE wins (the others see
        // status='final' already and no-op). Small role-based jitter
        // reduces simultaneous contention without affecting correctness.
        // The Recorder's 0 is a real entry, not a miss: an own-property test
        // keeps it from falling into the unknown-role fallback.
        const roleJitter = { recorder: 0, narrator: 150, navigator: 300, critic: 450 };
        const roleKey = (this.currentRole || '').toLowerCase();
        const jitter = Object.prototype.hasOwnProperty.call(roleJitter, roleKey) ? roleJitter[roleKey] : 200;
        const delay = remainingMs + jitter;
        pending.timer = setTimeout(() => {
            pending.timer = null;
            if (this._pendingSubmissions.get(docId) !== pending) return; // doc replaced or removed
            if (window.SessionLock && typeof window.SessionLock.commitSubmission === 'function') {
                window.SessionLock.commitSubmission(docId, pending.version);
            }
        }, delay);
        pending.clear = () => {
            pending.strip?.dismiss();
            clearTimeout(pending.timer);
            this._pendingSubmissions.delete(docId);
        };
        this._pendingSubmissions.set(docId, pending);
    }

    _showPendingSubmission(pending) {
        pending.strip = pending.renderStrip();
        const ta = document.getElementById('team-response');
        if (ta) ta.dataset.prePendingValue = ta.value;
        this._setWritingSurfacesReadOnly(true);
        const submitBtn = document.getElementById('submit-btn');
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.dataset.pending = 'true';
            submitBtn.textContent = window.i18nT('writing.submittedBtn', '✓ Submitted');
            submitBtn.style.background = '#D0D7DE';
            submitBtn.style.color = '#475569';
            submitBtn.style.cursor = 'not-allowed';
        }
    }

    /**
     * v2.1: a teammate (anyone) tapped Undo. The transaction succeeded
     * so the Firestore doc is gone. All four devices restore the
     * textarea + button to draft state.
     * @private
     */
    _onPendingSubmissionRemoved(docId, data) {
        // Undo retracts what the submit path already committed.
        //
        // The analytics event is fired on `final` (see
        // _onPendingSubmissionFinalized), so an Undo correctly produces no
        // writing_submission. But the submit path commits the team truth before
        // the pending window even opens:
        //
        //     this._submittedLocations.add(submitKey);
        //     this._finalizeTeamDraft(...)   // teamDrafts { submitted: true }
        //
        // leaderboard-system's primeTeamSubmissionTruth counts every teamDrafts doc
        // with `submitted === true`, so an undone submission would keep contributing
        // its word count and integration score to the team's standing.
        //
        // Retracted FIRST, before any UI restoration below can return early.
        this._retractTeamSubmission(data);
        // Taken back: the station's phase notices may come again.
        if (typeof this._noteTeamReportSent === 'function') this._noteTeamReportSent(data, false);
        // A teammate's Undo must also stop/roll back the LOCAL device's
        // local fallback for the same location (6s-timeout ordering): the
        // local strip would otherwise commit — or its already-expired commit
        // stand — for work the team explicitly took back.
        try {
            if (this._localFallbackDocIds) this._localFallbackDocIds.delete(docId);
            const lf = this._localFallbackUndo?.get(docId);
            if (lf) {
                if (lf.strip && typeof lf.strip.dispose === 'function') lf.strip.dispose();
                if (this._writingAnalyticsCommitted) {
                    this._writingAnalyticsCommitted.delete(lf.key);
                    this._persistWritingCommitted();
                }
                this._localFallbackUndo.delete(docId);
            }
        } catch (e) { /* the shared retraction above already ran */ }
        this._pendingSubmissions?.get(docId)?.clear();
        const sameLocation = this._pendingDocIsForCurrentLocation(data);
        // The button reset must not hardcode "Submit Response", which is the
        // WRITER's label: a watcher cannot type in the form.
        if (sameLocation) this._restoreSubmitButtonAffordance();
        // Unlock only the device that is allowed to write. An unconditional
        // readOnly=false here would leave every WATCHER's (always-visible,
        // mirrored) form keyboard-editable after any Undo.
        const canWrite = (typeof this._isDesignatedWriter === 'function') ? this._isDesignatedWriter() : true;
        if (sameLocation) this._setWritingSurfacesReadOnly(!canWrite);
        const ta = document.getElementById('team-response');
        if (ta) {
            // Restore the pre-pending text on the Recorder device (which
            // had the live draft). Other devices just keep whatever they
            // had — the textarea was locked, not cleared.
            //
            // The location guard is the point. Undo can be tapped by ANY
            // teammate for up to 30s, and the Recorder does not wait around:
            // proceedAfterWriting moves them to location N+1 (immediately when
            // no feedback panel is shown). Without comparing the removed doc's
            // location to the one on screen, a watcher's Undo overwrote the
            // Recorder's fresh N+1 draft with N's finalized text — destroying
            // work they were in the middle of typing.
            //
            // recorderStudentId === studentId alone is trivially true on the
            // Recorder's device no matter who tapped Undo, so it never guarded
            // anything here.
            // Same predicate as the finalize guard, one definition.
            if (data && data.recorderStudentId === this.studentId && data.responseText && sameLocation) {
                ta.value = data.responseText;
            }
        }
        if (window.LA && typeof window.LA.logEvent === 'function') {
            window.LA.logEvent('writing_submission_draft_restored', {
                pendingSubmissionId: docId,
                locationIndex: data && data.locationIndex,
                scenarioId: data && data.scenarioId,
                wasMine: !!(data && data.recorderStudentId === this.studentId),
                timestamp: new Date().toISOString()
            });
        }
    }

    /**
     * v2.1: the commit transaction won — status flipped to 'final'.
     * All four devices clear the strip + unlock the textarea (textarea
     * stays read-only conceptually because the submission is now final,
     * but we restore the UI primitives in case the team continues to
     * the next location). The transaction *winner* fires the team-level
     * analytics so it's recorded exactly once per submission.
     * @private
     */
    _onPendingSubmissionFinalized(docId, data) {
        // Final: the station's report is sent (display state only).
        if (typeof this._noteTeamReportSent === 'function') this._noteTeamReportSent(data, true);
        // A finalized doc closes the local-fallback ownership window: a
        // LATER genuine resubmission of the same location (same
        // deterministic id, after reconnect) must render the pending strip
        // normally again.
        try { if (this._localFallbackDocIds) this._localFallbackDocIds.delete(docId); } catch (e) {}
        // A finalized doc also closes the CURRENT device's local-fallback strip
        // for the same location. goLocal('timeout') opens that strip 6 s after
        // a write that may well have landed, so its 30 s outlives the doc's
        // pending window: the strip's Undo — a plain delete with no status
        // check, unlike the transactional undoSubmission that refuses
        // 'already-final' — stayed tappable for ~6 s after teammates had
        // finalized the doc and logged the submission, and deleted a FINAL
        // doc. The finalize winner records the submission under the same
        // key, so nothing is lost by closing the strip without its commit.
        try {
            const lf = this._localFallbackUndo?.get(docId);
            if (lf) {
                if (lf.strip && typeof lf.strip.dispose === 'function') lf.strip.dispose();
                this._localFallbackUndo.delete(docId);
            }
        } catch (e) { /* the finalize below still runs */ }
        this._pendingSubmissions?.get(docId)?.clear();

        // "Other devices just update their UI" was the intent; the body
        // only dismissed the strip. _onPendingSubmissionAppeared had disabled
        // #submit-btn on every teammate's device and relabelled it
        // "✓ Submitted"; the Undo path re-enabled it and the finalize path did not.
        //
        // So on the NORMAL outcome — nobody taps Undo — the 2-3 watching
        // teammates were left staring at a disabled button mislabelled
        // "✓ Submitted" while the Recorder had already advanced. They could
        // not tap Continue at all. Only their own writing-task timer
        // eventually unstuck them, minutes later; on a single-location
        // scenario they never reached the completion screen manually.
        //
        // Guarded on the location, not applied unconditionally. The pending
        // window is 30s and the Recorder does not wait it out, so by the time
        // the finalize fires a device may be on location N+1 with a fresh draft — and
        // re-labelling its button from under it would be the location-guard bug in a new
        // place. If we have moved on, the gate has already set the button for
        // where we are and there is nothing here to restore.
        if (this._pendingDocIsForCurrentLocation(data)) {
            this._restoreSubmitButtonAffordance();
            // The form stays read-only for everyone: the submission is FINAL.
            // Only the button is an affordance to give back — it is what lets
            // a watcher advance with the team instead of waiting on a timer.
            this._setWritingSurfacesReadOnly(true);
        }

        // The watcher's way FORWARD, not just their button back.
        //
        // The location nav's companion gate (needsReport in
        // _refreshLocationNav) checks the device's submission receipt,
        // and on every non-Recorder device the accepted report exists only in
        // the team doc — so after a perfectly good team submission the
        // watchers' Next stayed grey behind "Finish this location's writing
        // task to move on", an instruction their read-only form cannot obey.
        // On a multi-location scenario that was a hard stop for everyone but
        // the Recorder, and it kept showCompletion (and with it
        // marsvet-completed-scenarios) unreachable on their devices — a
        // finished scenario still offered itself for resume there.
        //
        // Stash the finalized team text as the device's own local response — the
        // same team-truth-first value _resolveLocationResponse resolves when
        // it can see the team doc — and re-run the nav refresh so Next / the
        // finish CTA recompute. Finalized docs only: an Undo can no longer
        // retract the submission, so the stash can never need reverting.
        if (data && data.scenarioId && typeof data.locationIndex === 'number' &&
            typeof data.responseText === 'string' && data.responseText.trim()) {
            // The handler must never throw (telemetry below still has to
            // run), and early/lifted contexts may not have the map yet.
            if (!this.responses) this.responses = {};
            if (!this.responses[data.scenarioId]) this.responses[data.scenarioId] = {};
            const stashKey = `${data.scenarioId}-loc${data.locationIndex}`;
            try { this._saveSubmissionReceipt(docId); } catch (e) { /* quota */ }
            // Never clobber work the device holds itself (the Recorder's own
            // copy, or a fallback-unlocked teammate's draft).
            if (!this.responses[data.scenarioId][stashKey]) {
                this.responses[data.scenarioId][stashKey] = data.responseText;
                // Carry the WRITER's honest word count with the text.
                // `responseText` is the SERIALIZED form for a HIGH-scaffolding
                // template — "CHAIN OF EVENTS:" and every printed label
                // included — and the watching device has no `__structured` sibling to
                // sift it with, so LeaderboardSystem._userContentWordCount
                // counted the printed template as student writing. Teammates'
                // "Words Written" therefore read far higher than the writer's
                // own device for the very same submission, on a page whose
                // whole premise is that its surfaces cannot disagree. The
                // pending doc already carries the user-content-only count the
                // writer computed; keep it beside the text.
                const stashedWords = Number(data.wordCount);
                if (Number.isFinite(stashedWords) && stashedWords >= 0) {
                    this.responses[data.scenarioId][stashKey + '__userWords'] = stashedWords;
                }
                try {
                    localStorage.setItem('marsvet-responses', JSON.stringify(this.responses));
                } catch (e) { /* quota — the in-memory copy still unblocks the nav */ }
            }
            if (this.currentScenario && this.currentScenario.id === data.scenarioId) {
                try { this._refreshLocationNav(); } catch (e) { /* nav not on screen */ }
            }
        }

        // Deliberately NOT auto-advancing watchers here. Calling
        // proceedAfterWriting on every device would keep the team in lockstep,
        // but it fires ~30s after the submit, on devices that may be reading a
        // feedback panel or have navigated elsewhere — yanking a student out
        // of a screen they chose is a worse failure than the one being fixed.
        // Restoring Continue lets them advance when they are ready.

        // Only the transaction winner fires team-level telemetry. Other
        // devices just update their UI.
        const winnerStudentId = data && data.finalizedBy;
        // The offline fallback may already have committed the
        // submission's analytics locally, and the write it gave up on can
        // still land minutes later when the network returns. One marker,
        // checked by both, is what stops two writing_submission events for one
        // piece of work.
        const finalizeKey = (data && data.scenarioId)
            ? data.scenarioId + ':' + (data.locationIndex ?? 0) : null;
        // The finalize routinely runs on a page load LONG after the
        // submit, with no scenario entered. The commit timer dies with the
        // page (the AR round trip to scene-viewer.html is a full navigation,
        // taken within the 30s window as a matter of course), and the doc is
        // then committed by the listener's boot-time rescue sweep — on the
        // landing screen, where LA.isActive is false because trackSessionStart
        // only runs at scenario entry. trackWritingSubmission dropped the
        // event silently there, while the marker below had ALREADY recorded it
        // as committed — so the submission never reached `events`, ever, on
        // any device. Every teacher surface built on writing_submission events
        // (Writing Submissions, Words Written, completion %, vocabulary,
        // grades) read zero for work the team really submitted and the hub's
        // grading panel could see.
        //
        // Two changes, one contract: arm the lesson session BEFORE the commit
        // (the tab resume makes it the same session when the tab survived), and
        // keep the marker only for an event that was actually recorded — one
        // that could not be stays uncommitted so a later finalize pass (the
        // rescue fires onFinal again on every listener init) can retry.
        if (winnerStudentId === this.studentId && window.LA && finalizeKey &&
            window.MARSVET_SESSION_OVER !== true) {
            // The marker is taken FIRST. Final docs are never deleted, so the
            // rescue replays the key on every later page load of the winner's
            // device, and a key already held has nothing left to record —
            // arming LA for it wrote a session doc from the landing screen,
            // with the old scenarioId, that nothing ever closed. A held key
            // therefore arms nothing; a key taken here is handed back below if
            // the event proves unrecordable, so it stays retryable.
            if (!this._markWritingAnalyticsCommitted(finalizeKey)) return;
            let armedHere = false;
            if (!window.LA.isActive && this.teamName && data.scenarioId &&
                typeof window.LA.trackSessionStart === 'function') {
                try {
                    window.LA.trackSessionStart(
                        this.teamName,
                        this.currentRole || data.submittedByRole || 'recorder',
                        data.scenarioId,
                        this.currentSpecialization,
                        window.ConditionSystem ? window.ConditionSystem.getCondition() : null
                    );
                    armedHere = window.LA.isActive === true;
                } catch (err) {
                    console.warn('[App] LA arm-for-finalize failed:', err);
                }
            }
            if (window.LA.isActive) {
                try {
                    const metrics = {
                        pendingSubmissionId: docId,
                        finalizedVia: 'pending-window',
                        // Who submitted the report, whichever device wins the
                        // finalize race: the research exports credit the report
                        // to this student's session (analytics/report-credit.js).
                        recorderStudentId: data.recorderStudentId || null,
                        teamId: data.teamId || null
                    };
                    // Student-typed content only, for honest vocab/word analysis
                    // (the winner may be a teammate's device whose own form is
                    // empty — the pending doc is the truth).
                    if (typeof data.userText === 'string') metrics.userText = data.userText;
                    window.LA.trackWritingSubmission(
                        data.locationIndex,
                        data.responseText || '',
                        data.wordCount || 0,
                        data.timeSpentSec || 0,
                        metrics
                    );
                    window.LA.trackLocationConsensus(data.locationIndex, true);
                } catch (err) {
                    console.warn('[App] trackWritingSubmission on finalize failed:', err);
                }
                // A session armed solely to record the commit is not a
                // lesson: close it again so the live dashboard does not show
                // a ghost active team from the landing screen.
                if (armedHere) {
                    try { window.LA.endSession(); } catch (err) { /* non-fatal */ }
                }
            } else {
                // Nothing recordable (guest mode refuses a session, or the
                // arm threw): hand the key back so the next pass can retry.
                this._writingAnalyticsCommitted.delete(finalizeKey);
                this._persistWritingCommitted();
            }
        }
    }

    /**
     * Take back the team truth an Undo has just cancelled.
     *
     * Two pieces of state say "the location is submitted", and both were left
     * standing:
     *   • `_submittedLocations` — local, gates re-submission and the
     *     unfinished-location sweep;
     *   • `teamDrafts/{...}.submitted` — SHARED, and what the leaderboard
     *     counts.
     *
     * EVERY device that sees the removal retracts, rather than electing one.
     * The finalize path can elect a winner because it runs inside a
     * transaction; a removal has no such handle, and the alternative — "only
     * the designated writer retracts" — leaves the truth committed whenever
     * the writer's device is the one that walked away, which is precisely when
     * a teammate taps Undo. The write is idempotent and Undo is a rare,
     * 30-second-window action, so a few duplicate writes are the cheaper
     * mistake.
     *
     * The draft doc is NOT deleted. It still carries the live text teammates
     * are watching; only the submission fields are taken back, so the team
     * returns to "drafting" rather than to "nothing ever happened".
     * @private
     */
    _retractTeamSubmission(data) {
        const scenarioId = (data && data.scenarioId) || null;
        const locationIndex = (data && typeof data.locationIndex === 'number')
            ? data.locationIndex : null;
        if (!scenarioId || locationIndex === null) return;   // nothing addressable

        // Local first: it needs no network and it is what stops the student's
        // own device believing the location is finished.
        try { this._forgetReportSent(scenarioId, locationIndex); } catch (e) { /* non-fatal */ }

        // Un-complete the scenario the retraction just reopened. The Recorder
        // reaches showCompletion within seconds of the last submit (the 30s
        // team Undo window is still open), and showCompletion stamps
        // marsvet-completed-scenarios — after which every write path refuses
        // re-entry: the picker locks the card, submitWritingTask refuses,
        // saveDraft no-ops, the resume banner hides. An Undo landing then
        // retracted the team's final report AND left the scenario sealed —
        // "Undo-then-resubmit is a real flow" made impossible at the
        // exact moment it matters most. Runs on every teammate device via the
        // pendingSubmissions listener, so all devices unlock together.
        try {
            const done = JSON.parse(localStorage.getItem('marsvet-completed-scenarios') || '[]');
            if (Array.isArray(done) && done.includes(scenarioId)) {
                localStorage.setItem('marsvet-completed-scenarios',
                    JSON.stringify(done.filter((id) => id !== scenarioId)));
                // A device parked on the completion screen for the scenario
                // is looking at a claim that is no longer true — walk it back
                // to the reopened location and say why.
                const onCompletion = (document.querySelector('.screen.active') || {}).id === 'completion-screen'
                    && this.currentScenario && this.currentScenario.id === scenarioId;
                if (onCompletion) {
                    this.currentLocationIndex = locationIndex;
                    this.showScreen('ar-screen');
                    try { this.renderCurrentLocation(); } catch (e) { /* re-render best-effort */ }
                }
                if (typeof mvAlert === 'function') {
                    mvAlert(window.i18nT('writing.undoReopenedScenario',
                        'Your team withdrew the last report — the scenario is open again so you can resubmit.'),
                        { title: window.i18nT('writing.undoReopenedTitle', 'Report withdrawn') });
                }
            }
        } catch (e) { /* the flag stays — the retraction below still runs */ }

        try {
            if (typeof firebase === 'undefined' || !firebase.firestore) return;
            if (!firebase.apps || !firebase.apps.length) return;
            const db = firebase.firestore();
            db.collection('teamDrafts').doc(this._teamDraftIdFor(scenarioId, locationIndex))
                .set({
                    submitted: false,
                    // Zeroed, not left behind: primeTeamSubmissionTruth skips
                    // on `submitted !== true`, but a later writer that merges
                    // rather than replaces would otherwise resurrect the old
                    // word count alongside a fresh submission.
                    wordCount: 0,
                    retractedAt: Date.now(),
                    updatedAt: Date.now(),
                    // The retracting teammate writes as themselves (see
                    // _draftWriterUid); without it the merged doc keeps the
                    // Recorder's uid and the rules refuse the write.
                    ...(this._draftWriterUid() ? { writerUid: this._draftWriterUid() } : {})
                }, { merge: true })
                .catch((err) => {
                    // Never silent: a failed retraction leaves the team's
                    // standing crediting work they took back.
                    console.warn('[Writing] Submission retraction failed:', err);
                    try {
                        if (window.LA && LA.logEvent) {
                            LA.logEvent('team_submission_retract_failed', {
                                scenarioId, locationIndex,
                                error: (err && err.message) || String(err)
                            });
                        }
                    } catch (e) { /* logging is best-effort */ }
                });
        } catch (e) {
            console.warn('[Writing] Submission retraction could not run:', e);
        }
    }

    /**
     * Bring the device's roster mirror up to date from the team doc.
     *
     * Only the three membership fields, merged in place. Rewriting the blob
     * wholesale would clobber `role`, `roleWeek` and `specialization`, which
     * are the device's own state and are not in the team document.
     *
     * TeamManager's cached copy is updated too, or the next saveTeamData()
     * would write the stale numbers straight back over the refresh — that cache is
     * the thing that went stale in the first place.
     *
     * @returns {boolean} whether anything actually changed.
     * @private
     */
    _refreshTeamMirrorFromDoc(data) {
        try {
            if (!data || !this.teamId) return false;
            const members = Array.isArray(data.members) ? data.members : null;
            const roster = Array.isArray(data.roster) ? data.roster : null;
            const max = Number(data.maxSize);
            if (!members && !roster && !isFinite(max)) return false;

            const raw = localStorage.getItem('marsvet-team');
            if (!raw) return false;
            const b = JSON.parse(raw);
            if (!b || b.teamId !== this.teamId) return false;   // a different team's blob
            const before = JSON.stringify([
                Array.isArray(b.teamMembers) ? b.teamMembers.length : null,
                b.teamRosterSize, b.teamMaxSize
            ]);
            if (members) b.teamMembers = members;
            // Guarded on length: an empty roster is "the teacher has not
            // placed anyone", which must not overwrite a real count with 0
            // and deadlock every gate the other way.
            if (roster && roster.length) b.teamRosterSize = roster.length;
            if (isFinite(max) && max > 0) b.teamMaxSize = max;
            const after = JSON.stringify([
                Array.isArray(b.teamMembers) ? b.teamMembers.length : null,
                b.teamRosterSize, b.teamMaxSize
            ]);
            if (after === before) return false;
            localStorage.setItem('marsvet-team', JSON.stringify(b));

            if (window.TeamManager && typeof TeamManager.getStoredData === 'function') {
                const stored = TeamManager.getStoredData();
                const idx = (stored.teams || []).findIndex((t) => t && t.id === this.teamId);
                if (idx !== -1) {
                    if (members) stored.teams[idx].members = members;
                    if (roster && roster.length) stored.teams[idx].roster = roster;
                    if (isFinite(max) && max > 0) stored.teams[idx].maxSize = max;
                    TeamManager.setStoredData(stored);
                }
            }
            // The role picker sizes itself from the mirror; a teammate arriving
            // mid-setup must free up the seats they do not hold.
            try { if (typeof this.updateStartButton === 'function') this.updateStartButton(); } catch (e) {}
            return true;
        } catch (e) {
            return false;   // a stale mirror is bad; a broken boot is worse
        }
    }

    saveTeamData() {
        // Get team data from TeamManager
        let teamMembers = [];
        let teamMaxSize = 4;
        let teamClassId = null;
        // How many students the TEACHER put on the team. TeamSize.assigned()
        // reads it from TeamManager, which only index.html loads; the scene
        // viewer, where the decision gates actually run, has no way to ask. So
        // mirror it into the blob the viewer can read, exactly as maxSize is
        // already mirrored for capacity(). Without it a four-person team whose
        // first member walked into the AR view before the others joined gated
        // its consensus at ONE.
        let teamRosterSize = null;
        if (window.TeamManager && this.teamId) {
            const team = TeamManager.getTeamById(this.teamId);
            if (team) {
                teamMembers = team.members;
                teamMaxSize = team.maxSize;
                teamClassId = team.classId || null;
                if (Array.isArray(team.roster) && team.roster.length) {
                    teamRosterSize = team.roster.length;
                } else if (team.teamRosterSize > 0) {
                    teamRosterSize = team.teamRosterSize;
                }
            }
        }

        localStorage.setItem('marsvet-team', JSON.stringify({
            teamName: this.teamName,
            teamCode: this.teamCode,
            teamId: this.teamId,
            // The team's class (spec id, e.g. 'C00'). LA sessions stamp the class id
            // so the hub's Grading tab can find a class's submissions even
            // when the student played OUTSIDE a live class session (the only
            // linkage before was the live-session join).
            classId: teamClassId,
            teamVerified: this.teamVerified,
            isCaptain: this.isCaptain,
            teamMembers: teamMembers,
            teamMaxSize: teamMaxSize,
            teamRosterSize: teamRosterSize,
            role: this.currentRole,
            // The week the role was CLAIMED, not the week it was saved.
            // Stamping "now" here would launder a role restored from an earlier
            // week past the freshness guard on the next boot, because the join
            // paths call saveTeamData() before _initRoleCoordination runs.
            roleWeek: (this._roleClaimWeek == null ? null : this._roleClaimWeek),
            specialization: this.currentSpecialization
        }));

        // Also store team name separately for progress page compatibility
        localStorage.setItem('marsvet-team-name', this.teamName);

        // ROLE ROTATION: no cross-session role lock. The weekly role lives in
        // the marsvet-team blob above as the current week's selection; the canonical
        // week-by-week record is the roleRotationHistory collection, which
        // _initRoleCoordination() reads to mark out already-played roles.

        // RESEARCH: Load condition assignment for the team's class
        this.loadConditionFromClassAssignment();
    }

    /**
     * Verify team code and join team
     * Uses async Firebase fallback when team is not found locally.
     */
    async verifyTeamCode() {
        const errorEl = document.getElementById('team-code-error');
        const code = this.teamCode.trim();

        if (!code) {
            this.showTeamError(window.i18nT('team-code.err.empty',
                'Please enter a team code.'));
            return;
        }

        // Check if TeamManager is available
        if (!window.TeamManager) {
            this.showTeamError(window.i18nT('team-code.err.systemUnavailable',
                'Team system not available. Please refresh the page.'));
            return;
        }

        // Show a brief loading state on the verify button
        const verifyBtn = document.getElementById('verify-code-btn');
        if (verifyBtn) {
            verifyBtn.disabled = true;
            verifyBtn.textContent = window.i18nT('team-code.checking', 'Checking…');
        }

        try {
            // Try localStorage first, then Firebase
            let team = TeamManager.getTeamByCode(code);
            if (!team) {
                team = await TeamManager.fetchTeamFromFirebase(code);
            }

            if (!team) {
                // Best-effort: if the code matches a class SESSION classCode,
                // the student typed the session code instead of a team code.
                // Common confusion since both look like MARS-XXXX.
                const isSessionCode = await this._looksLikeSessionCode(code);
                if (isSessionCode) {
                    this.showTeamError(window.i18nT('team-code.err.sessionCodeGiven',
                        'That is the class session code, not a team code. ' +
                        'Ask your teacher to open "Manage teams" and share the team code with you.'));
                } else {
                    this.showTeamError(window.i18nT('team-code.err.invalid',
                        'Invalid team code. Please check and try again.'));
                }
                return;
            }

            if (!team.isActive) {
                this.showTeamError(window.i18nT('team-code.err.inactive',
                    'The team is no longer active.'));
                return;
            }

            if (team.isFull) {
                this.showTeamError(window.i18nT('team-code.err.full',
                    'The team is already full.'));
                return;
            }

            // Check if team needs captain to set size (genuine first member).
            // A team is only "fresh" when it has neither members nor a captain
            // yet — keying off captainId (not just members.length) stops a
            // second student from re-triggering the captain / team-size flow
            // when their copy of the team hasn't synced the captain's join.
            if ((team.members || []).length === 0 && !team.captainId) {
                // First member - show size selector
                this.showTeamSizeSelector(team);
                return;
            }

            // Otherwise, join the team directly
            this.joinTeamAsNonCaptain(team);
        } finally {
            if (verifyBtn) {
                verifyBtn.disabled = false;
                verifyBtn.textContent = window.i18nT('team-code.verifyBtn', 'Verify Code');
            }
        }
    }

    /**
     * Best-effort check: does the code match a class session's classCode?
     * Used to give a smarter "you typed the session code" error when a
     * team lookup fails. Returns false on any error or no Firebase.
     */
    async _looksLikeSessionCode(code) {
        try {
            if (typeof firebase === 'undefined' || !firebase.firestore) return false;
            const snapshot = await firebase.firestore()
                .collection('classSessions')
                .where('classCode', '==', code.toUpperCase())
                .limit(1)
                .get();
            return !snapshot.empty;
        } catch (e) {
            return false;
        }
    }

    /**
     * The single writer for #team-members-info, and the reason it exists.
     *
     * That one paragraph carries TWO unrelated messages depending on how the
     * student arrived: "You will be the team captain!" for the first member,
     * and "Members: 2/4" for everyone joining an already-configured team.
     * Neither had a data-i18n attribute, so the attribute walker could not
     * reach them, and neither writer re-ran on a language toggle — the line
     * froze in whichever language was active when the team was verified.
     *
     * The obvious fix — re-stamp one of the two strings from setLanguage — is
     * wrong, and worth spelling out because it looks right. Whichever message
     * you pick, you overwrite the other: re-stamping the captain line turns a
     * joiner's member count into "You will be the team captain!", telling a
     * student they lead a team they just joined, and re-stamping the count
     * paints "Members: 0" over the captain's prompt. The element's text does
     * not say which message it holds — "Members: 2/4" and the captain line are
     * both just text — so nothing can be recovered by reading it back.
     *
     * So the STATE is recorded instead of the string, and re-translation
     * replays it. Both writers go through here; adding a third message means
     * adding a branch here, which is the point.
     */
    _setTeamMembersInfo(state) {
        this._teamMembersInfoState = state || null;
        const el = document.getElementById('team-members-info');
        if (!el || !state) return;
        const t = (k, f) => (window.i18nT ? window.i18nT(k, f) : f);
        if (state.kind === 'captain') {
            el.textContent = t('onboard.captainMsg', 'You will be the team captain!');
            return;
        }
        if (state.kind === 'count') {
            const label = t('onboard.teamMembers', 'Members:');
            let line = state.maxSize
                ? `${label} ${state.count}/${state.maxSize}`
                : `${label} ${state.count}`;
            // The open demo's other seats are simulated teammates whose shares
            // arrive later (js/demo-mode.js): said here, beside the count.
            if (window.MARSVET_DEMO_SIMULATED_TEAM === true) {
                line += ' · ' + t('onboard.demoSimulated', '3 more are simulated in the demo');
            }
            el.textContent = line;
        }
    }

    /**
     * Team Setup's "Members: n/m", kept to the team record. It was written
     * once, from the record as it stood when the device joined, so four
     * teammates read 1/4, 2/4, 3/4 and 4/4 once all were in (Codex QA,
     * 18 Dec 2026). The team watch (_initConditionWatch) hands every new
     * copy of the record here. A captain who has chosen the team's size
     * (the selector is gone) reads the count too; one still choosing keeps
     * the captain line, which explains the selector.
     * @private
     */
    _refreshTeamMembersCount(data) {
        const st = this._teamMembersInfoState;
        if (!st || !data || !Array.isArray(data.members)) return;
        if (st.kind === 'captain') {
            const selector = document.getElementById('team-size-selector');
            if (selector && selector.style.display !== 'none') return;
        } else if (st.kind !== 'count') {
            return;
        }
        const max = Number(data.maxSize);
        this._setTeamMembersInfo({
            kind: 'count',
            count: data.members.length,
            maxSize: (isFinite(max) && max > 0) ? max : (st.maxSize || null)
        });
    }

    /** Replay the recorded #team-members-info state in the current language. */
    _retranslateTeamMembersInfo() {
        if (this._teamMembersInfoState) this._setTeamMembersInfo(this._teamMembersInfoState);
    }

    /**
     * A team's name as the student reads it. Only the open demo names a team
     * per language (js/demo-mode.js MARSVET_teamLabel: "Team Demo" is
     * «Ομάδα Δοκιμής» in Greek); every real team's name is its record's.
     * Display only: the records and the research log keep the stored name.
     */
    _teamLabel(name) {
        try {
            if (typeof window.MARSVET_teamLabel === 'function') return window.MARSVET_teamLabel(name, this.currentLanguage);
        } catch (e) { /* the stored name */ }
        return name;
    }

    /**
     * Show team size selector for captain (first member)
     */
    /**
     * Re-stamp the captain's team-size panel in the current language.
     *
     * The panel is built once with innerHTML from i18nT and then never read
     * again, so it kept whatever language was active when the captain's team
     * was verified. A Greek student who switched to EL — or who switched
     * before reaching the panel and got here anyway — was left with an English size
     * chooser and an English "Create Team & Join as Captain", all of which
     * have perfectly good Greek translations that simply never got asked for.
     * Measured: language 'el', panel entirely English.
     *
     * Re-stamping rather than rebuilding, so a size the captain has already
     * chosen survives the toggle — rebuilding would silently clear it and
     * re-disable the button.
     */
    _retranslateTeamSizePanel() {
        const wrap = document.getElementById('size-options');
        if (!wrap) return;
        const descs = this._lastSizeDescriptions;
        if (!Array.isArray(descs)) return;

        wrap.querySelectorAll('label').forEach((label) => {
            const radio = label.querySelector('input[name="team-size"]');
            if (!radio) return;
            const opt = descs.find((d) => String(d.value) === String(radio.value));
            if (!opt) return;
            const divs = label.querySelectorAll('div > div');
            if (divs[0]) divs[0].textContent = window.i18nT(`onboard.size.${opt.value}.label`, opt.label);
            if (divs[1]) divs[1].textContent = window.i18nT(`onboard.size.${opt.value}.desc`, opt.description);
        });

        const btn = document.getElementById('confirm-team-size-btn');
        if (btn) btn.textContent = window.i18nT('onboard.captainCreateBtn', 'Create Team & Join as Captain');
        const hint = document.getElementById('team-size-hint');
        // Only the text — never the visibility, which tracks whether a size
        // has been chosen and has nothing to do with language.
        if (hint) hint.textContent = window.i18nT('onboard.size.pickFirst', 'Choose a team size above to continue.');
    }

    showTeamSizeSelector(team) {
        // Hide error
        document.getElementById('team-code-error').style.display = 'none';

        // Team engaged — retire the "waiting / enter a code" entry block and stop
        // the roster listener (and its retry timer).
        const entryBlock = document.getElementById('team-entry-block');
        if (entryBlock) entryBlock.style.display = 'none';
        this._teardownRosterWatch();

        // The captaincy is a RACE the device can lose while the student is
        // still looking at the picker: a teacher assigns the whole team
        // within seconds, so every device's roster snapshot fires while the
        // team doc is still captainless and every one of them is offered
        // the captain flow. joinTeamTransactional already arbitrates the
        // WRITE (the second confirm lands as a plain member, its size
        // discarded) — but a student who hesitates here sits forever on
        // "You are the team captain!" with no listener left to correct it.
        // Watch the team doc while the picker is up: the moment somebody
        // else's claim lands, stop offering a captaincy the device can no
        // longer win and join as a member instead.
        this._teardownCaptainRaceWatch();
        try {
            this._captainRaceUnsub = firebase.firestore().collection('teams').doc(team.id)
                .onSnapshot((doc) => {
                    const t = doc.exists ? doc.data() : null;
                    if (!t || !t.captainId) return;
                    if (this.studentId && t.captainId === this.studentId) return; // our own claim
                    this._teardownCaptainRaceWatch();
                    const sizeSelector = document.getElementById('team-size-selector');
                    if (sizeSelector) sizeSelector.style.display = 'none';
                    this.joinTeamAsNonCaptain(Object.assign({}, team, t, { id: team.id }));
                }, () => { /* best-effort — the confirm transaction still arbitrates */ });
        } catch (e) { /* same: the transaction remains the arbiter */ }

        // Show team info panel
        const panel = document.getElementById('team-info-panel');
        panel.style.display = 'block';

        this._verifiedTeamName = team.name;
        document.getElementById('verified-team-name').textContent = this._teamLabel(team.name);
        this._setTeamMembersInfo({ kind: 'captain' });

        // Show size selector
        const sizeSelector = document.getElementById('team-size-selector');
        sizeSelector.style.display = 'block';

        // Get allowed sizes based on team condition
        const sizeDescriptions = TeamManager.getSizeDescriptions(team.condition);
        // Kept so an EN/EL toggle can re-stamp the panel without rebuilding
        // it — see _retranslateTeamSizePanel().
        this._lastSizeDescriptions = sizeDescriptions;

        const sizeOptionsEl = document.getElementById('size-options');
        // Size labels/descriptions + the confirm button route through the
        // shared i18n map (TeamManager's descriptions are the EN fallback) so
        // the captain flow follows the EN/EL toggle like the rest of Team
        // Setup instead of staying hardcoded English.
        sizeOptionsEl.innerHTML = sizeDescriptions.map(opt => `
            <label style="display: flex; align-items: flex-start; gap: 10px; padding: 10px; border: 1px solid #D0D7DE; border-radius: 6px; cursor: pointer; transition: all 0.2s;">
                <input type="radio" name="team-size" value="${opt.value}" style="margin-top: 3px;">
                <div>
                    <div style="font-weight: 500;">${window.i18nT(`onboard.size.${opt.value}.label`, opt.label)}</div>
                    <div style="font-size: 0.85em; color: #3E4A57;">${window.i18nT(`onboard.size.${opt.value}.desc`, opt.description)}</div>
                </div>
            </label>
        `).join('');

        // Add confirm button, and say why it is not pressable yet.
        //
        // It renders disabled and is enabled only by a radio 'change'. No size
        // is pre-selected, so the first thing a captain sees is a prominent
        // primary button greyed out for a reason stated nowhere on screen —
        // on the very first screen of the app, before they have done anything
        // wrong. Measured: pick either size and it enables instantly, so the
        // student is one unmentioned click away the whole time.
        //
        // Same defect as the greyed "Next" that did not mention the writing
        // task. The hint clears the moment a size is chosen, so it never
        // nags someone who has already understood it.
        sizeOptionsEl.innerHTML += `
            <p id="team-size-hint" role="status" style="margin: 10px 0 0; font-size: 0.85rem; color: #5B6573;">
                ${window.i18nT('onboard.size.pickFirst', 'Choose a team size above to continue.')}
            </p>
            <button id="confirm-team-size-btn" class="primary-btn" style="margin-top: 10px;" disabled>
                ${window.i18nT('onboard.captainCreateBtn', 'Create Team & Join as Captain')}
            </button>
        `;

        // Enable confirm button when size is selected
        sizeOptionsEl.querySelectorAll('input[name="team-size"]').forEach(radio => {
            radio.addEventListener('change', () => {
                document.getElementById('confirm-team-size-btn').disabled = false;
                const hint = document.getElementById('team-size-hint');
                if (hint) hint.style.display = 'none';
            });
        });

        // Handle confirm button
        document.getElementById('confirm-team-size-btn').addEventListener('click', () => {
            const selectedSize = document.querySelector('input[name="team-size"]:checked');
            if (!selectedSize) return;
            // joinTeamAsCaptain is async, and the confirm handler called it un-awaited
            // with no catch. It reports a REJECTED join through
            // showTeamError(result.message), but only when the promise
            // RESOLVES with { success: false }. A throw — the offline case, a
            // transaction that gives up, anything TeamManager lets escape —
            // became an unhandled rejection: the captain tapped "Create Team &
            // Join as Captain", nothing happened, nothing was said, and the
            // rest of the team was waiting on a code that would never exist.
            // Same shape as the un-awaited submit.
            //
            // The button is also locked for the duration. Without that, a
            // second tap during the transaction raced a second join for the
            // same student, and the whole reason joinTeamTransactional exists
            // is to arbitrate exactly that kind of collision.
            const btn = document.getElementById('confirm-team-size-btn');
            if (btn) btn.disabled = true;
            Promise.resolve(this.joinTeamAsCaptain(team, parseInt(selectedSize.value)))
                .catch((e) => {
                    console.warn('[App] captain join failed:', e);
                    this.showTeamError(window.i18nT('team-code.err.captainFailed',
                        'Could not create your team. Check your connection and try again.'));
                })
                // Always released, on both paths: a captain who cannot retry is
                // stranded, and on success the verified-team UI replaces the
                // block anyway so re-enabling a detached button costs nothing.
                .finally(() => { if (btn) btn.disabled = false; });
        });

        // Store team reference temporarily
        this._pendingTeam = team;
    }

    /**
     * Resolve the device's student ID for publication into SHARED state
     * (team membership, role claims). Prefers the CENTRAL Firestore
     * reservation so four fresh devices get four DISTINCT S### ids (a
     * device-local counter would hand every fresh device "S001", collapsing
     * the whole team into one member (dedupe on m.id), making everyone
     * captain and defeating duplicate-role blocking).
     * Bounded by a timeout so a join can never hang: on
     * timeout/offline it falls back to generateStudentId(), which now
     * returns a device-suffixed provisional (also collision-free) that is
     * upgraded to a real S### on the first successful sync.
     *
     * @returns {Promise<string|null>} the student id to publish
     */
    async _resolveStudentIdAsync() {
        // An identity adopted from the team roster (rejoin continuity) or
        // established earlier in the session is already published in shared
        // state — re-minting here is what forked rejoining students in two.
        if (this.studentId && window.PseudonymisedIds &&
            (window.PseudonymisedIds.STUDENT_ID_REGEX.test(this.studentId) ||
             window.PseudonymisedIds.isProvisionalStudentId(this.studentId))) {
            return this.studentId;
        }
        try {
            if (window.LA && typeof window.LA.ensureReservedParticipantId === 'function') {
                const id = await Promise.race([
                    window.LA.ensureReservedParticipantId(),
                    new Promise((resolve) => setTimeout(() => resolve(null), 8000))
                ]);
                if (id) {
                    localStorage.setItem('marsvet-student-id', id);
                    return id;
                }
            }
        } catch (e) { /* fall through to the sync path */ }
        return this.generateStudentId();
    }

    /**
     * Join team as captain (first member, sets team size)
     */
    async joinTeamAsCaptain(team, teamSize) {
        const studentId = await this._resolveStudentIdAsync();
        if (!studentId) {
            this.showTeamError(window.i18nT('team-code.err.noId',
                'Could not assign your student ID. Please check your connection and try again.'));
            return;
        }
        const studentName = 'Student ' + studentId.slice(-4);
        // Persist identity on the instance — it's read by the pending-submissions
        // listener and the recorder-ownership checks, which silently no-op'd while
        // this.studentId was undefined.
        this.studentId = studentId;
        this.studentName = studentName;

        // Transactional join: the cloud team doc arbitrates. If a teammate
        // claimed the captaincy while the student was looking at the size
        // selector, the commit lands them as a normal member instead of
        // minting a second captain (which would clobber the first join).
        const result = await TeamManager.joinTeamTransactional(team.code, {
            id: studentId,
            name: studentName,
            // Real login email when we have one — the teacher's roster panel
            // recognizes joined students by email, and the synthetic
            // @student.marsvet placeholder made every joined student look
            // permanently "not joined" there. Codeless/guest devices still
            // fall back to the synthetic address.
            email: this.studentEmail || (studentId + '@student.marsvet')
        }, teamSize);

        if (result.success) {
            // Race resolved (either we are the captain or the transaction
            // landed us as a member) — the picker's team-doc watch is done.
            this._teardownCaptainRaceWatch();
            this.teamName = result.team.name;
            this.teamCode = result.team.code;
            this.teamId = result.team.id;
            this.teamVerified = true;
            this.isCaptain = !!result.isCaptain;
            this._initConditionWatch();

            // Assign pseudonymised IDs for research data
            this._assignPseudonymisedIds(studentId, result.team.id, result.team.classId);

            this.showVerifiedTeamInfo(result.team);
            this.updateStartButton();
            // Persist the team identity NOW, not only when Start is pressed:
            // a device that joins but never enters a run — e.g. a
            // student signing in on a fresh phone just to check their
            // progress page — otherwise carries no marsvet-team blob, so the
            // progress page cannot resolve the team channel and a reload
            // forgets the team entirely.
            try { this.saveTeamData(); } catch (e) { /* non-fatal */ }
            // v2.1: bind the per-team pending-submissions listener so the
            // device participates in the transactional submit window.
            this._initPendingSubmissionsListener();
            this._initRoleCoordination();
        } else {
            this.showTeamError(result.message);
            // A refused join must not strand the student without a watch —
            // the roster snapshot that led here was consumed before acting
            // ("torn down BEFORE acting"). Re-enter the recheck ladder so a
            // corrected roster (or a transient failure clearing) places them.
            this._scheduleRosterRecheck();
        }
    }

    /**
     * Join team as non-captain (subsequent members)
     */
    async joinTeamAsNonCaptain(team) {
        // Central reservation first — publishing a device-local id into
        // team.members is what collapsed teammates into one member.
        const studentId = await this._resolveStudentIdAsync();
        if (!studentId) {
            this.showTeamError(window.i18nT('team-code.err.noId',
                'Could not assign your student ID. Please check your connection and try again.'));
            return;
        }
        const studentName = 'Student ' + studentId.slice(-4);
        // See joinTeamAsCaptain: keep this.studentId/Name in sync so the
        // session-lock listener and recorder checks actually arm.
        this.studentId = studentId;
        this.studentName = studentName;

        const result = await TeamManager.joinTeamTransactional(team.code, {
            id: studentId,
            name: studentName,
            // Real login email when we have one — the teacher's roster panel
            // recognizes joined students by email, and the synthetic
            // @student.marsvet placeholder made every joined student look
            // permanently "not joined" there. Codeless/guest devices still
            // fall back to the synthetic address.
            email: this.studentEmail || (studentId + '@student.marsvet')
        });

        // The fresh cloud read can reveal the team is actually unclaimed
        // (e.g. the presumed captain never committed): hand the student the
        // size-selector/captain flow instead of dead-ending.
        if (result.needsSize) {
            this.showTeamSizeSelector(result.team || team);
            return;
        }

        if (result.success) {
            // A join by any path settles the captaincy race for the device.
            this._teardownCaptainRaceWatch();
            this.teamName = result.team.name;
            this.teamCode = result.team.code;
            this.teamId = result.team.id;
            this.teamVerified = true;
            this.isCaptain = result.isCaptain;
            this._initConditionWatch();

            // Assign pseudonymised IDs for research data
            this._assignPseudonymisedIds(studentId, result.team.id, result.team.classId);

            this.showVerifiedTeamInfo(result.team);
            this.updateStartButton();
            // Persist at join time — see joinTeamAsCaptain. joinTeamAsNonCaptain is the
            // roster auto-place path, i.e. exactly the fresh-device flow.
            try { this.saveTeamData(); } catch (e) { /* non-fatal */ }
            // v2.1: bind the per-team pending-submissions listener so the
            // device participates in the transactional submit window.
            this._initPendingSubmissionsListener();
            this._initRoleCoordination();
        } else {
            this.showTeamError(result.message);
            // A refused join must not strand the student without a watch —
            // the roster snapshot that led here was consumed before acting
            // ("torn down BEFORE acting"). Re-enter the recheck ladder so a
            // corrected roster (or a transient failure clearing) places them.
            this._scheduleRosterRecheck();
        }
    }

    /**
     * Return the spec-format student ID (S001–S080) for the device.
     *
     * The app-level student ID is ALWAYS the same spec-format identifier as
     * the LA module's participantId, so event logs and team rosters can be
     * joined without an external mapping file. If no pseudonymised ID has
     * been minted yet, one is minted now (first-consent path).
     *
     * @returns {string|null} Spec-format student ID, or null if allocation cap reached
     */
    generateStudentId() {
        // Prefer the LA module's participant ID — it's the same identity.
        if (window.LA && window.LA.participantId &&
            window.PseudonymisedIds && window.PseudonymisedIds.isSpecFormat(window.LA.participantId)) {
            localStorage.setItem('marsvet-student-id', window.LA.participantId);
            return window.LA.participantId;
        }

        // Check for a previously minted spec-format student ID.
        const stored = localStorage.getItem('marsvet-student-id');
        if (stored && window.PseudonymisedIds && window.PseudonymisedIds.isSpecFormat(stored)) {
            return stored;
        }

        // Mint a fresh one via the pseudonymisation module.
        if (window.PseudonymisedIds) {
            let minted = null;
            // If LA holds a legacy ID, ensure migration path so both codes
            // point at the same fresh S###.
            if (window.LA && typeof window.LA.ensurePseudonymisedId === 'function') {
                minted = window.LA.ensurePseudonymisedId();
            }
            if (!minted) {
                minted = window.PseudonymisedIds.mintStudentId();
            }
            if (minted) {
                localStorage.setItem('marsvet-student-id', minted);
                return minted;
            }
        }

        console.error('[App] Unable to generate spec-format student ID — PseudonymisedIds unavailable or cap reached');
        return null;
    }

    /**
     * Ensure pseudonymised IDs are assigned and persisted to Firestore for
     * research data. After the method returns, the student, team, and classroom
     * IDs visible to downstream code are all in spec format (S###/T###/C##).
     *
     * @param {string} studentId - The spec-format student ID (S###)
     * @param {string} teamId - The spec-format team ID (T###)
     * @param {string} [classroomId] - Optional classroom identifier
     */
    _assignPseudonymisedIds(studentId, teamId, classroomId) {
        if (!window.PseudonymisedIds) return;

        // Student: already spec-format from generateStudentId(). If not
        // (legacy call path), mint fresh.
        let pseudoStudentId = studentId;
        if (!window.PseudonymisedIds.isSpecFormat(studentId)) {
            pseudoStudentId = window.PseudonymisedIds.mintStudentId(classroomId);
        }

        // Make sure the LA module's participant ID points at the same S###.
        if (window.LA && pseudoStudentId) {
            window.LA.participantId = pseudoStudentId;
            localStorage.setItem(window.LA.PARTICIPANT_ID_KEY, pseudoStudentId);
        }

        // Team: already minted at createTeam time, but defend against older
        // team records that pre-date the migration.
        if (teamId && !window.PseudonymisedIds.isSpecFormat(teamId)) {
            window.PseudonymisedIds.assignTeamId(teamId, classroomId);
        }

        // Classroom: ensure C## mapping exists.
        if (classroomId && !window.PseudonymisedIds.isSpecFormat(classroomId)) {
            window.PseudonymisedIds.getClassroomPseudoId(classroomId);
        }
    }

    /**
     * Show verified team info panel
     */
    showVerifiedTeamInfo(team) {
        document.getElementById('team-code-error').style.display = 'none';

        // Team engaged — retire the "waiting / enter a code" entry block and stop
        // the roster listener (and its retry timer).
        const entryBlock = document.getElementById('team-entry-block');
        if (entryBlock) entryBlock.style.display = 'none';
        this._teardownRosterWatch();

        const panel = document.getElementById('team-info-panel');
        panel.style.display = 'block';

        this._verifiedTeamName = team.name;
        document.getElementById('verified-team-name').textContent = this._teamLabel(team.name);

        this._setTeamMembersInfo({
            kind: 'count',
            count: team.members.length,
            maxSize: team.maxSize || null
        });

        // Hide size selector since team is already configured
        document.getElementById('team-size-selector').style.display = 'none';

        // Newly teamed — the course/week unlock can now resolve (the
        // teacherClasses match needs a team). Re-apply the cached unlock
        // snapshot, re-scope the live listener, and pull a fresh copy so the
        // student lands on the teacher's currently unlocked course/week
        // without a reload.
        this._reapplyClassWeek();
    }

    /**
     * Show team verification error
     */
    showTeamError(message) {
        const errorEl = document.getElementById('team-code-error');
        errorEl.textContent = message;
        errorEl.style.display = 'block';

        // Hide team info panel
        document.getElementById('team-info-panel').style.display = 'none';
    }

    /**
     * Reset team verification state
     */
    resetTeamVerification() {
        this.teamVerified = false;
        this.teamName = '';
        this.teamId = null;
        this.isCaptain = false;

        document.getElementById('team-info-panel').style.display = 'none';
        document.getElementById('team-code-error').style.display = 'none';

        this._teardownRoleCoord();
        this.updateStartButton();
    }

    /**
     * Load research condition from class assignment
     * Teachers assign conditions to classes via the hub
     */
    loadConditionFromClassAssignment() {
        let matchedCondition = null;

        // First, check if team has a condition assigned via TeamManager
        if (window.TeamManager && this.teamId) {
            const team = TeamManager.getTeamById(this.teamId);
            if (team && team.condition) {
                matchedCondition = team.condition;
            }
        }

        // If no team condition, check class assignments
        if (!matchedCondition) {
            // Unguarded, and the parse runs while resolving the study
            // condition during startup: a corrupt blob threw here and took the
            // screen with it. Wrong-shaped JSON is as fatal as invalid —
            // JSON.parse('42') succeeds and the property read below then
            // throws — so the shape is checked too.
            let conditionAssignments = {};
            try {
                const _raw = localStorage.getItem('marsvet-condition-assignments');
                const _parsed = _raw ? JSON.parse(_raw) : {};
                if (_parsed && typeof _parsed === 'object' && !Array.isArray(_parsed)) {
                    conditionAssignments = _parsed;
                }
            } catch (e) { /* corrupt blob — fall through with no assignments */ }

            // Check if team name directly matches a class
            if (conditionAssignments[this.teamName]) {
                matchedCondition = conditionAssignments[this.teamName].condition;
            }

            // Otherwise, fall back to "the team name contains a class name".
            //
            // The name match is a heuristic standing in for a link the team record
            // does not carry here, and it decides which arm of the study a student
            // is in — so where it cannot be sure, it must decline rather than guess.
            // It takes the longest match, not the FIRST in Object.entries order:
            // with classes "Class 1" and "Class 10", team "Class 10 Team A" must not
            // match whichever the object happens to list first, or the arm would
            // depend on insertion order. Assigning a student to the wrong condition
            // is silent and contaminates the 2x2 design; assigning none is visible
            // and recoverable.
            //
            // So: prefer the LONGEST matching class name, because it is the
            // most specific ("Class 10" beats "Class 1"). If the longest match
            // is a tie between classes that disagree about the condition,
            // assign nothing and say so.
            if (!matchedCondition) {
                const lowerTeam = this.teamName.toLowerCase();
                const hits = Object.entries(conditionAssignments)
                    .filter(([className]) => className && lowerTeam.includes(className.toLowerCase()))
                    .sort((a, b) => b[0].length - a[0].length);
                if (hits.length) {
                    const longest = hits[0][0].length;
                    const tied = hits.filter(([className]) => className.length === longest);
                    const conditions = new Set(tied.map(([, data]) => data && data.condition));
                    if (conditions.size === 1) {
                        matchedCondition = tied[0][1].condition;
                    } else {
                        console.warn('[condition] team name "' + this.teamName + '" matches '
                            + tied.map(([c]) => '"' + c + '"').join(' and ')
                            + ' equally well, and they are in different arms — assigning none.');
                    }
                }
            }
        }

        // Apply the condition if found
        if (matchedCondition && window.ConditionSystem) {
            window.ConditionSystem.setCondition(matchedCondition, {
                teamName: this.teamName,
                teamId: this.teamId,
                setBy: 'class_assignment',
                specialization: this.currentSpecialization
            });
        }
        this.maybeShowPaperNotice();
    }

    // Paper study arms never use the app: the class works from the printed
    // station kits. If the device's team landed in a PAPER_* condition,
    // cover the app with a clear notice instead of letting the student fall
    // into scenario content authored for the AR arms.
    maybeShowPaperNotice() {
        const isPaper = !!(window.ConditionSystem
            && typeof window.ConditionSystem.isPaper === 'function'
            && window.ConditionSystem.isPaper());
        let host = document.getElementById('paper-condition-notice');
        if (!isPaper) { if (host) host.remove(); return; }
        if (host) return;
        host = document.createElement('div');
        host.id = 'paper-condition-notice';
        host.setAttribute('role', 'alertdialog');
        host.style.cssText = 'position:fixed;inset:0;z-index:12000;background:#F4F6F8;display:flex;'
            + 'align-items:center;justify-content:center;padding:24px;text-align:center;';
        host.innerHTML = `
            <div style="max-width:460px;background:#fff;border:1px solid #D0D7DE;border-radius:14px;padding:28px 24px;box-shadow:0 8px 30px rgba(18,26,36,.12);">
                <div style="font-size:2.2rem;margin-bottom:10px;"><span class="micon micon-printer" aria-hidden="true"></span></div>
                <h2 style="font-size:1.15rem;margin:0 0 10px;color:#121A24;">${window.i18nT('paper.notice.title', 'Your class works on paper')}</h2>
                <p style="color:#3E4A57;line-height:1.55;margin:0;">${window.i18nT('paper.notice.body',
                    "Your class is in the paper condition — you don't need the app for the lessons. Follow your teacher's printed station kit.")}</p>
                <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:18px;">
                    <a href="student-progress.html?tab=research&paper=1" style="display:inline-block;padding:12px 20px;background:#11657D;color:#fff;border-radius:10px;text-decoration:none;font-weight:700;">${window.i18nT('paper.notice.profile', 'Open my profile')}</a>
                    <a href="student-progress.html?tab=standings&paper=1" style="display:inline-block;padding:12px 20px;background:#fff;color:#11657D;border:1.5px solid #11657D;border-radius:10px;text-decoration:none;font-weight:700;">${window.i18nT('paper.notice.rankings', 'Rankings')}</a>
                </div>
                <p style="color:#5B6573;font-size:.8rem;line-height:1.5;margin:12px 0 0;">${window.i18nT('paper.notice.surveyHint2', 'Fill the research questionnaire from your profile when your teacher asks — your answers link to your research code automatically.')}</p>
            </div>`;
        document.body.appendChild(host);
    }

    // Get current week (from localStorage or default to 1).
    //
    // The teacher dashboard sets per-class weeks in `settings/classes` on
    // Firestore (and mirrors them to its own localStorage). The student app
    // caches the resolved value here so subsequent reads stay synchronous
    // for the rendering path; refreshClassWeek() re-pulls from Firestore
    // and re-renders the scenario list when a newer week comes in.
    // Public demonstration mode (entered via demo.html; per-tab flag; the
    // whole backend is an in-browser stand-in). Real classes never carry it.
    _isDemoMode() {
        try { return sessionStorage.getItem('marsvet-demo-mode') === '1'; } catch (e) { return false; }
    }

    /**
     * Who the device is, for the Rashomon research record.
     *
     * init()'s fourth argument is the only way _teamId and _sessionNumber
     * are ever set, and it was added for scene-viewer alone. The shell's two
     * call sites passed three arguments, so every rashomon_sharing row
     * written from index.html — the surface where the share button actually
     * lives — named no team and no week.
     *
     * teamSize is passed in, not left to the callee: _getTeamSize() is
     * CAPACITY, and completeness asks "can the perspective ever arrive?",
     * which is a GATE and therefore takes presence (the resolution
     * scene-viewer.html:3665 uses and the unit suite pins). Sizing by capacity
     * would leave a team declared maxSize 4 with three students and no teacher
     * roster at 75% completeness for ever: isComplete would never become true
     * and the writing screen would keep asking for a Critic the app itself
     * would not let anyone be (see _usesStandaloneCritic); story_completeness
     * in the rashomon_sharing export would top out at 0.75.
     *
     *
     * forGating falls back to capacity when presence is unknowable and takes
     * the teacher's roster when there is one, so an absent teammate on a
     * rostered team still counts against the team — only a seat nobody was
     * ever assigned to stops being demanded.
     * @private
     */
    _rashomonOptions() {
        return {
            teamId: this.teamId || null,
            sessionNumber: this.getCurrentWeek(),
            teamSize: window.TeamSize
                ? window.TeamSize.forGating(null, this.teamId)
                : this._getTeamSize()
        };
    }

    getCurrentWeek() {
        // The Default Class sandbox now behaves like a REAL class: it respects
        // the teacher's week pointer instead of force-unlocking every scenario.
        // (Removed the verification-team "week 999" all-unlock so testing is a
        // faithful replica of a live class — the teacher chooses what's open.)
        // Demo visitors are the one exception: they explore the whole
        // curriculum freely, so every intervention week is open.
        if (this._isDemoMode()) return 6;
        return parseInt(localStorage.getItem('marsvet-current-week') || '1');
    }

    /**
     * Detect the MARS-1234 verification team — the testing sandbox.
     * Checks (in order): the team code captured at join time, the
     * isVerificationTeam flag synthesised by TeamManager, and finally
     * the verification classId so callers that only know one of the
     * three still resolve.
     */
    _isVerificationTeam() {
        if (this.teamCode === 'MARS-1234') return true;
        if (this.teamId && window.TeamManager &&
            typeof window.TeamManager.getTeamById === 'function') {
            try {
                const t = window.TeamManager.getTeamById(this.teamId);
                if (t && (t.isVerificationTeam || t.classId === 'verification')) return true;
            } catch (e) { /* ignore */ }
        }
        return false;
    }

    // Pull the current week for the student's class from Firestore and,
    // when it differs from the cached value, update localStorage and
    // re-render the scenario list so newly-unlocked weeks appear without
    // requiring a manual refresh.
    //
    // Match priority (most reliable first):
    //   1. team.classId (a spec-format C##) === class's pseudonymised C##.
    //      team.classId is the canonical link — every team is created against a
    //      specific class via TeamManager.createTeam, which stores the
    //      class's spec id on team.classId.
    //   2. Direct equality of teamName and class.name (legacy fallback for
    //      installations where the team name and class name happen to match).
    //   3. Substring containment (very-legacy fallback).
    async refreshClassWeek() {
        if (typeof firebase === 'undefined' || !firebase.firestore) return;
        if (!this.teamName && !this.teamId) return;

        // Class lists moved from the single global settings/classes doc to
        // per-teacher teacherClasses/{uid} docs (the global doc was shared
        // by every teacher and each save overwrote the whole array). Read
        // order:
        //   1. The owning teacher's doc, when the student joined a class
        //      session (session-join.js stored teacherUid) — avoids
        //      cross-teacher specId collisions (every teacher has a C01).
        //   2. All teacherClasses docs unioned — same semantics the global
        //      doc had (it held everyone's classes in one array).
        //   3. The legacy settings/classes doc — pre-migration installs.
        const db = firebase.firestore();
        let classes = [];
        // With IndexedDB persistence enabled, a get() the server cannot
        // answer resolves FROM CACHE — last lesson's class list. That copy
        // may render the scenario list, but it must not CONFIRM the week
        // (see _applyClassWeek).
        let fromCache = false;
        try {
            let linkTeacherUid = null;
            try {
                const link = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
                linkTeacherUid = (link && link.teacherUid) || null;
            } catch (_) { /* no class link */ }

            if (linkTeacherUid) {
                const ownerDoc = await db.collection('teacherClasses').doc(linkTeacherUid).get();
                if (ownerDoc.exists && Array.isArray(ownerDoc.data().classes)) {
                    classes = ownerDoc.data().classes;
                    fromCache = !!(ownerDoc.metadata && ownerDoc.metadata.fromCache);
                }
            }
            if (classes.length === 0) {
                const all = await db.collection('teacherClasses').get();
                all.docs.forEach(d => {
                    const list = d.data() && d.data().classes;
                    if (Array.isArray(list)) classes = classes.concat(list);
                });
                if (classes.length) fromCache = !!(all.metadata && all.metadata.fromCache);
            }
        } catch (err) {
            console.warn('[Week] Could not fetch teacherClasses from Firestore:', err);
        }

        if (classes.length === 0) {
            // Legacy fallback: the pre-migration global doc.
            try {
                const snapshot = await db.collection('settings').doc('classes').get();
                if (snapshot.exists) {
                    const data = snapshot.data() || {};
                    if (Array.isArray(data.classes)) {
                        classes = data.classes;
                        fromCache = !!(snapshot.metadata && snapshot.metadata.fromCache);
                    }
                }
            } catch (err) {
                console.warn('[Week] Could not fetch class weeks from Firestore:', err);
                return;
            }
        }
        this._applyClassWeek(classes, { fromCache });
        this._classWeekAfterServer(classes.length ? fromCache : true);
    }

    // Shared matcher used by BOTH the real-time teacherClasses listener
    // (_initWeekWatch) and the legacy one-shot refreshClassWeek() above:
    // resolve the student's class record and, when its week differs from
    // the cached value, update localStorage, re-key the role claim doc, and
    // re-render the scenario list if it is on screen.
    _applyClassWeek(classes, opts = {}) {
        // An empty list names no class, the student's or any other:
        // refreshClassWeek passes one whenever its reads returned nothing,
        // which is no evidence that the class is gone, so it changes
        // nothing. The live listener never passes one.
        if (!Array.isArray(classes) || classes.length === 0) return;
        // No team yet → nothing to match against, so no class's settings
        // apply: drop any an earlier student's class left on the device.
        // Not a dead end: the live listener caches every snapshot
        // (_weekWatchClasses) and the join path re-applies it
        // (_reapplyClassWeek), so a student who is placed AFTER the teacher
        // unlocked a course/week still lands on it, settings included.
        if (!this.teamName && !this.teamId) {
            this._applyClassSettings(null);
            return;
        }

        // 1) Resolve student's team to its class spec id (e.g. "C02") and
        // match it against each class's pseudonymised id. The id match works no
        // matter what the team and class are named.
        let teamClassId = null;
        // Who owns the team, so a colliding class id can be resolved.
        let teamOwnerUid = null;
        if (this.teamId && window.TeamManager && typeof window.TeamManager.getTeamById === 'function') {
            try {
                const team = window.TeamManager.getTeamById(this.teamId);
                if (team && team.classId) teamClassId = team.classId;
                if (team && team.createdBy) teamOwnerUid = team.createdBy;
            } catch (e) { /* ignore */ }
        }

        // 1a) Best path: each class record carries its own specId
        // (stamped by saveClasses() on the teacher side). Match against
        // that — no local pseudonym mapping needed on the student side.
        //
        // The match was `classes.find(...)`, first hit wins, with no
        // ambiguity guard — while the legacy name branch below explicitly
        // refuses to guess, for the same stakes and in the same function.
        //
        // Classroom spec ids are NOT globally unique. They come from a
        // device-local counter in pseudonymised-ids.js, so every teacher's
        // first class is C01 and every sandbox is C00; hub.html and
        // team-manager.js both say so in their own comments, and
        // team-manager filters teams by createdBy for exactly the same reason.
        // When the device has no class-session link, _initWeekWatch and
        // refreshClassWeek read the WHOLE teacherClasses collection, so the
        // array really does hold several classes with specId 'C01'. A student
        // in teacher B's C01 matched teacher A's C01 record, and silently:
        // _applyClassTrack then sets the subject picker to A's track, disables
        // it AND hides it, so the student is locked into the wrong
        // specialisation with no way back, on A's week.
        //
        // Resolve it by owner, and where that cannot, match nothing — an
        // unlocked picker is recoverable, the caller already returns without a
        // confirmed week, and that is the choice the branch below already made.
        let matched = null;
        if (teamClassId) {
            const specHits = classes.filter(c => c && c.specId && c.specId === teamClassId);
            if (specHits.length === 1) {
                matched = specHits[0];
            } else if (specHits.length > 1) {
                const owned = teamOwnerUid
                    ? specHits.filter(c => c.ownerUid && c.ownerUid === teamOwnerUid)
                    : [];
                if (owned.length === 1) {
                    matched = owned[0];
                } else {
                    console.warn('[class-match] class id "' + teamClassId + '" is held by '
                        + specHits.length + ' classes ('
                        + specHits.map(c => '"' + (c.name || '?') + '"').join(', ')
                        + ') and the team\'s owner does not pick one out — matching none.');
                }
            }
        }

        // 1b) Older class records may not have specId yet. Fall back to
        // looking the class name up in the browser's local pseudonym mapping.
        if (!matched && teamClassId && window.PseudonymisedIds &&
            typeof window.PseudonymisedIds.lookupClassroomPseudoId === 'function') {
            for (const c of classes) {
                if (!c || !c.name) continue;
                let classSpecId = null;
                try {
                    classSpecId = window.PseudonymisedIds.lookupClassroomPseudoId(c.name);
                } catch (e) { classSpecId = null; }
                if (classSpecId && classSpecId === teamClassId) {
                    matched = c;
                    break;
                }
            }
        }

        // 2) Legacy fallbacks for installs where team name encodes the class.
        if (!matched && this.teamName) {
            const teamLower = this.teamName.toLowerCase();
            matched = classes.find(c => c && c.name && c.name === this.teamName);
            if (!matched) {
                // Same hazard as the condition heuristic, and a costlier one:
                // "Class 1" and "Class 10" both appear in "Class 10 Team A",
                // and find() returned whichever sat earlier in the array. What
                // the match decides is not cosmetic — _applyClassTrack LOCKS the
                // specialisation picker to the matched class's track, and
                // matched.week becomes the CONFIRMED week that keys the
                // role-coordination doc every teammate reads. A wrong match
                // studies the wrong domain, on the wrong week, silently.
                //
                // Prefer the longest (most specific) name. Where the longest
                // is a tie between classes that disagree about track or week,
                // match nothing: an unlocked picker is recoverable, and the
                // caller already returns early without a confirmed week.
                const hits = classes
                    .filter(c => c && c.name && teamLower.includes(c.name.toLowerCase()))
                    .sort((a, b) => b.name.length - a.name.length);
                if (hits.length) {
                    const longest = hits[0].name.length;
                    const tied = hits.filter(c => c.name.length === longest);
                    const distinct = new Set(tied.map(c =>
                        String(c.track || '').toLowerCase() + '|' + String(c.week)));
                    if (distinct.size === 1) {
                        matched = tied[0];
                    } else {
                        console.warn('[class-match] team name "' + this.teamName
                            + '" matches ' + tied.map(c => '"' + c.name + '"').join(' and ')
                            + ' equally well, and they differ in track or week — matching none.');
                    }
                }
            }
        }

        // No class matched, or the match was ambiguous and refused above: no
        // class's settings apply, so the device falls back to the 30-second
        // window and role-divided information instead of keeping whatever an
        // earlier class cached. The week is left as it was.
        if (!matched) {
            this._applyClassSettings(null);
            return;
        }

        // Rostered students inherit the class's subject/track — they never
        // pick one by hand, so lock the Team Setup picker to it (guests and
        // teamless students keep the free choice; _applyClassWeek returns early
        // for them above).
        this._applyClassTrack(matched);

        // The class's own settings ride on the same record. Applied BEFORE
        // the week's early returns below: a teacher who changes only a
        // setting leaves the week unchanged, and the unchanged-week return
        // would otherwise drop the change.
        this._applyClassSettings(matched);

        if (!Number.isInteger(matched.week)) return;

        // From here the week is CONFIRMED: it came from the shared class
        // record every teammate reads, not from the device's localStorage.
        // Only a confirmed week may key the role-coordination doc.
        //
        // "the shared class record" must mean the SERVER's copy. With
        // IndexedDB persistence on, a get()/onSnapshot the server cannot
        // answer replays the CACHED record — last week's number. Confirming
        // that keyed the device's claims into the previous week's
        // {teamId}_w{N} doc while online teammates coordinated in the new
        // one, and the duplicate roles came back. A cache-served
        // week still APPLIES (scenario list, track lock) but stays
        // unconfirmed, so claims key the shared _wpending doc until the live
        // watch re-fires with the server's copy.
        const wasConfirmed = this._classWeekConfirmed === true;
        if (opts.fromCache !== true) {
            this._classWeekConfirmed = true;
            // High-water mark of confirmed weeks, for the rollback guard in
            // _initRoleCoordination's retro-claim. Keyed PER TEAM:
            // one global marsvet-week-highwater let a shared tablet carry
            // week 3 from class A into class B's week-1 guard — and never
            // reset when a new term legitimately restarted at week 1. A new
            // term means new teams, so a team-scoped mark ages out with the
            // team itself.
            try {
                if (this.teamId) {
                    const key = this._weekHighwaterKey();
                    const hw = parseInt(localStorage.getItem(key) || '0', 10);
                    if (matched.week > hw) localStorage.setItem(key, String(matched.week));
                    localStorage.removeItem('marsvet-week-highwater'); // legacy global mark
                }
            } catch (e) { /* best effort */ }
        }

        // In a demonstration tab getCurrentWeek() is pinned to 6 (every week
        // open), so it never equals the class's week: each refresh "changed"
        // the week, redrew the list, and the redraw refreshed again, an
        // endless loop that froze the student demo as soon as the class
        // record was found (a visitor who had opened the hub first). The demo
        // compares with the week it stored instead.
        const demoTab = typeof this._isDemoMode === 'function' && this._isDemoMode();
        const previous = demoTab
            ? parseInt(localStorage.getItem('marsvet-current-week') || '0', 10)
            : this.getCurrentWeek();
        if (matched.week === previous) {
            // Same NUMBER, but the doc id still changes the first time we can
            // vouch for it: an unconfirmed device keys the shared _wpending
            // doc, so it has to move once the class record arrives. Without
            // the move, a device whose cached guess happened to be right would
            // stay on the fallback doc for the whole session.
            if (!wasConfirmed && this._classWeekConfirmed === true &&
                this._roleCoordRef && this.teamId && this.studentId) {
                this._initRoleCoordination();
            } else if (!wasConfirmed && this._classWeekConfirmed === true && this._roleCoordWaiting &&
                this.teamId && this.studentId) {
                // A device waiting for the week (_waitForRoleWeek) starts its
                // coordination now.
                this._initRoleCoordination();
            }
            return;
        }

        localStorage.setItem('marsvet-current-week', String(matched.week));

        // Re-key the role claim doc to the real week: a claim made against
        // the stale cached week sits in a different {teamId}_w{N} doc than
        // teammates' claims, silently allowing duplicate roles. The re-init
        // also re-checks the current selection against the new week's
        // rotation history. (No re-entry while an init is already in flight —
        // _roleCoordWeek is null until the init lands.)
        // The in-flight test moved from _roleCoordWeek to _roleCoordRef.
        // _roleCoordWeek is now deliberately null on a device that could not
        // confirm the week, so it can no longer double as "an init landed";
        // _roleCoordRef is set only by a completed init and cleared by the
        // teardown at the top of the next one, which is exactly the signal
        // the guard wanted.
        if (this._roleCoordWaiting && !this._roleCoordRef && this._classWeekConfirmed === true &&
            this.teamId && this.studentId) {
            // A device waiting for the week (_waitForRoleWeek) has no
            // coordination to re-key: it starts it, whose retro-claim keeps
            // to a running lesson's rules (midRun).
            if (this._inLiveScenario === true || this._atTheEnd) this._deferredRoleRekey = true;
            else this._initRoleCoordination();
        } else if (this._roleCoordRef && this._roleCoordWeek !== matched.week &&
            this.teamId && this.studentId) {
            // NOT while the student is inside a live run. The re-init
            // makes the just-finished week's claims "history", marks the
            // student's ACTIVE role as already-played, and the retro-claim's
            // rejection then wipes currentRole mid-story — dissolving the
            // Recorder-only writing gate for a role the student is holding
            // RIGHT NOW. A teacher prepping next week five minutes before
            // the bell silently stripped every live team. Defer the re-key
            // to the session's end (or the next entry) — the week itself is
            // already applied above for the scenario list.
            // _liveCacheStillActive covers the reload race: on a mid-run
            // reload the class snapshot with the new week can land before the
            // live re-entry flips _inLiveScenario back on.
            if (this._inLiveScenario === true || this._atTheEnd || this._liveCacheStillActive()) {
                this._deferredRoleRekey = true;
            } else {
                this._initRoleCoordination();
            }
        }

        const scenarioScreen = document.getElementById('scenario-screen');
        if (scenarioScreen && scenarioScreen.classList.contains('active')) {
            this.loadScenarioList();
        }
    }

    // Cache the matched class's per-class settings for the pages that read
    // them without running app.js (scene-viewer.html loads decision-system.js
    // but not app.js). Written from the hub's Settings tab into
    // teacherClasses/{uid}.classes[i]; firestore.rules range-checks the first
    // ten entries and the method re-checks every one. A missing or out-of-range
    // value REMOVES the key, so a shared tablet never carries another
    // class's setting into the current one; _applyClassWeek passes null when no
    // class matches, which removes both.
    //   deliberationSeconds → marsvet-deliberation-seconds (10..60; read by
    //     DecisionSystem.resolveDiscussionWindowSeconds, default 30). Not
    //     cached for a team that carries a research arm: its students run
    //     the study's 30 seconds, which the resolver enforces for any device
    //     with an arm. The team record is checked here because
    //     ConditionSystem can still be null while the arm resolves (the same
    //     check _visibilityCondition makes for the briefing), so the cache
    //     and the resolver agree.
    //   infoMode → marsvet-class-info-mode ('shared' only; role-divided is the
    //     absence of the key). Read by _visibilityCondition below and by
    //     scene-viewer.html, and only for a student with no research arm.
    //     infoMode is a class setting, not a research condition: it never goes
    //     near ConditionSystem or marsvet-condition.
    //   leaderboardWeights → marsvet-leaderboard-weights ('writing' or
    //     'collaboration'; the default is the absence of the key). Read by
    //     LeaderboardSystem.resolveClassPreset on student-progress.html, which
    //     scores the device's own runs. Not cached for a team that carries a
    //     research arm, which scores with the study's default weights; the
    //     resolver checks the device's arm as well, and every score checks
    //     the session's own arm.
    //   cefrLevel → marsvet-class-cefr-level ('A1', 'A2' or 'B2'; B1, the
    //     default, is the absence of the key). Read by getStudentCEFRLevel
    //     (the writing supports) and by the LA session (cefrLevelPerSession).
    //     Cached for an armed team too: the level is a class property,
    //     applied the same way in every arm, and it never goes near
    //     ConditionSystem or marsvet-condition.
    _applyClassSettings(cls) {
        let teamArmed = false;
        try {
            const team = (this.teamId && window.TeamManager
                && typeof window.TeamManager.getTeamById === 'function')
                ? window.TeamManager.getTeamById(this.teamId) : null;
            teamArmed = !!(team && team.condition);
        } catch (e) { /* no team record — the class setting applies */ }
        try {
            const secs = cls ? cls.deliberationSeconds : undefined;
            if (!teamArmed && Number.isInteger(secs) && secs >= 10 && secs <= 60) {
                localStorage.setItem('marsvet-deliberation-seconds', String(secs));
            } else {
                localStorage.removeItem('marsvet-deliberation-seconds');
            }
        } catch (e) { /* storage unavailable — the 30 s default applies */ }
        try {
            if (cls && cls.infoMode === 'shared') {
                localStorage.setItem('marsvet-class-info-mode', 'shared');
            } else {
                localStorage.removeItem('marsvet-class-info-mode');
            }
        } catch (e) { /* storage unavailable — role-divided applies */ }
        try {
            const preset = cls ? cls.leaderboardWeights : undefined;
            if (!teamArmed && (preset === 'writing' || preset === 'collaboration')) {
                localStorage.setItem('marsvet-leaderboard-weights', preset);
            } else {
                localStorage.removeItem('marsvet-leaderboard-weights');
            }
        } catch (e) { /* storage unavailable — the default weights apply */ }
        try {
            const level = cls ? cls.cefrLevel : undefined;
            if (level === 'A1' || level === 'A2' || level === 'B2') {
                localStorage.setItem('marsvet-class-cefr-level', level);
            } else {
                localStorage.removeItem('marsvet-class-cefr-level');
            }
        } catch (e) { /* storage unavailable — B1 applies */ }
    }

    // Whether the student's briefing shows every role's information.
    //
    // Not a rule of its own: the briefing asks THE visibility predicate
    // (ARHotspots.isVisibleTo, js/ar-hotspots.js), the one the scene-viewer
    // markers, the overlay rings and the observation count ask, whether the
    // seat sees every role's briefing under the visibility value
    // _visibilityCondition resolves. Under an asymmetric value a seat sees
    // only its own roles' items (a seat never holds all four), so the
    // briefing is role-divided; under a symmetric value every role's item is
    // visible and the briefing is the shared brief. Reads only; never sets
    // or changes a condition.
    _sharedInformation(condition) {
        const seat = (this.currentRole && typeof this._getEffectiveRoles === 'function')
            ? this._getEffectiveRoles() : [this.currentRole];
        const visibility = this._visibilityCondition(condition);
        return ['navigator', 'narrator', 'recorder', 'critic'].every((role) =>
            window.ARHotspots.isVisibleTo({ roleVisibility: [role] }, seat, visibility));
    }

    // The visibility value the briefing hands the predicate: what decides
    // the visible set, as scene-viewer.html's visibilityCondition does for
    // the markers and the rings.
    //
    // The research arm ALWAYS decides when there is one. On the AR client
    // that is one of the two AR arms (ConditionSystem.CONDITIONS; the scene
    // viewer likewise accepts only an AR arm from storage). Any other value
    // reads the role-divided default: a paper arm never reaches the briefing
    // (showScreen's paper gate), and a stale or unknown string is not an arm
    // to share information on. Only a student with no
    // arm at all follows the class's "Information" setting (hub Settings →
    // teacherClasses → _applyClassSettings): 'CLASS_SHARED' when it is
    // Shared. The team record is the student app's authority for the arm and
    // ConditionSystem can still be null while it resolves, so a team that
    // carries an arm keeps the role-divided default rather than borrowing
    // the class setting. The default is AR_ASYM, the scene viewer's.
    //
    // One rule comes before the arm: the Week-0 training scenario is
    // identical across conditions, so on a practice scenario every role sees
    // the full information in every arm and the symmetric arm is never
    // exposed to the asymmetry manipulation (ConditionSystem.isPracticeScenario):
    // 'PRACTICE_SHARED', as the scene viewer resolves it.
    _visibilityCondition(condition) {
        const cs = window.ConditionSystem;
        // The open demo only (js/demo-mode.js sets the flag, nothing else
        // does): with no arm, the training scenario follows the class's
        // Information setting like every other week, so a demo visitor in a
        // role-divided class meets the jigsaw from Week 0. Real classes keep
        // the rule below.
        let demoFollowsClass = window.MARSVET_DEMO_FOLLOWS_CLASS_INFO === true && !condition;
        if (demoFollowsClass) {
            try {
                const team = (this.teamId && window.TeamManager
                    && typeof window.TeamManager.getTeamById === 'function')
                    ? window.TeamManager.getTeamById(this.teamId) : null;
                if (team && team.condition) demoFollowsClass = false;
            } catch (e) { /* no team record: no arm */ }
        }
        if (!demoFollowsClass && this.currentScenario && cs && typeof cs.isPracticeScenario === 'function'
            && cs.isPracticeScenario(this.currentScenario)) return 'PRACTICE_SHARED';
        if (condition) return (condition === 'AR_ASYMMETRIC' || condition === 'AR_SYMMETRIC') ? condition : 'AR_ASYM';
        try {
            const team = (this.teamId && window.TeamManager
                && typeof window.TeamManager.getTeamById === 'function')
                ? window.TeamManager.getTeamById(this.teamId) : null;
            if (team && team.condition) return 'AR_ASYM';
        } catch (e) { /* no team record — fall through to the class setting */ }
        try {
            return localStorage.getItem('marsvet-class-info-mode') === 'shared' ? 'CLASS_SHARED' : 'AR_ASYM';
        } catch (e) {
            return 'AR_ASYM';
        }
    }

    // The team sizes the platform runs, as the scenario cards print them
    // ("2–4"). Every scenario runs with a team of two, three or four in every
    // arm (TeamManager.getAllowedSizes); the catalogue's own `groupSize`
    // predates the rule (it still reads 3–4), so the card asks the rule.
    _teamSizeRange() {
        const sizes = (window.TeamManager && typeof window.TeamManager.getAllowedSizes === 'function')
            ? window.TeamManager.getAllowedSizes() : [2, 3, 4];
        return Math.min.apply(null, sizes) + '–' + Math.max.apply(null, sizes);
    }

    // Is the open scenario the Week-0 training scenario? See
    // _sharedInformation: it runs with shared information in every arm.
    _isPracticeRun() {
        const cs = window.ConditionSystem;
        return !!(this.currentScenario && cs && typeof cs.isPracticeScenario === 'function'
            && cs.isPracticeScenario(this.currentScenario));
    }

    // Per-team localStorage key for the confirmed-week high-water mark. Team
    // scoped so a shared device can't carry one class's week into another
    // class's rollback guard, and so a new term's new teams start clean.
    _weekHighwaterKey() {
        return 'marsvet-week-highwater.' + (this.teamId || 'noteam');
    }

    /**
     * Close the phase log for the station in progress, if any.
     *
     * endLocation() runs when the student MOVES to the next location, and
     * this helper covers the other ways a station can end: the completion
     * path, the clock running out, and the teacher pressing Lock/End. One
     * helper, so a further end-of-lesson path cannot quietly skip the
     * location_phase_summary.
     *
     * @param {string} why  for the warning only — the student is never told.
     * @private
     */
    _endPhaseLog(why) {
        if (!window.PhaseTimer || typeof window.PhaseTimer.isActive !== 'function') return;
        if (!window.PhaseTimer.isActive()) return;
        try {
            window.PhaseTimer.endLocation();
        } catch (e) {
            console.warn('[App] PhaseTimer.endLocation (' + why + ') failed:', e);
        }
    }

    /**
     * Passive phase notices: the warning half of "a passive timer that warns
     * without blocking".
     *
     * PhaseTimer dispatches `phasetimer:phase-warning` 30 s before each
     * suggested boundary and `phasetimer:phase-enter` as each phase opens,
     * and logs both to LA, but nothing listened, so no student ever saw a
     * warning. The listeners below put the wording in a small dismissable
     * status line (#phase-notice). It never blocks, takes focus, pauses,
     * redirects or submits anything: the phases stay suggestions.
     *
     * The writing phase has no warning: no boundary follows it but the end
     * of the lesson, which the lesson clock announces. The report has no
     * clock of its own.
     * @private
     */
    _armPhaseNotices() {
        if (this._phaseNoticesArmed) return;
        this._phaseNoticesArmed = true;
        window.addEventListener('phasetimer:phase-warning', (e) => {
            this._onPhaseNoticeEvent('warning', e && e.detail);
        });
        window.addEventListener('phasetimer:phase-enter', (e) => {
            this._onPhaseNoticeEvent('enter', e && e.detail);
        });
        // The station is over: a leftover "30 seconds left" would be stale.
        window.addEventListener('phasetimer:location-end', () => this._hidePhaseNotice());
        // Re-word a visible notice when the student flips EN/EL.
        document.addEventListener('marsvet-language-changed', () => {
            const last = this._phaseNoticeLast;
            const box = document.getElementById('phase-notice');
            if (!last || !box || box.hidden) return;
            const text = this._phaseNoticeText(last.kind, last.detail);
            const msg = box.querySelector('.phase-notice-text');
            if (text && msg) msg.textContent = text;
            this._labelPhaseNoticeClose(box);
        });
    }

    /** @private */
    _onPhaseNoticeEvent(kind, detail) {
        try {
            const text = this._phaseNoticeText(kind, detail);
            if (!text) return;
            this._phaseNoticeLast = { kind, detail };
            // A boundary warning stays until the student dismisses it or
            // the phase it announces opens; the "now" line fades on its own.
            this._showPhaseNotice(text, kind === 'enter' ? 10000 : 0);
        } catch (e) { /* a notice is a courtesy: it must never break a station */ }
    }

    /**
     * The notice wording for a PhaseTimer event, or '' for none.
     *
     * None for: the read-only revision screen (untimed), an event from a
     * station the student is no longer on, the last phase's warning (no
     * boundary follows it but the end of the lesson), the first phase's
     * "now" (arriving at the station says it), and the writing phase's
     * "now" while the writing screen is up (the team is writing already).
     * @private
     */
    _phaseNoticeText(kind, detail) {
        if (!detail || !detail.phaseId) return '';
        if (this._revisionReadOnly()) return '';
        // Once the station's report is sent, its phases are over for the
        // team, in every class. A team that writes early is ahead of the
        // phase plan, so "About 25 seconds left in Individual Discovery.
        // Next: Collaborative Sharing" must not appear after the report.
        // The notice is only shown; PhaseTimer logs the phases as
        // before. typeof: unit harnesses lift the method alone.
        if (typeof this._reportSentHere === 'function' && this._reportSentHere()) return '';
        const scenario = this.currentScenario;
        if (!scenario) return '';
        if (detail.scenarioId && detail.scenarioId !== scenario.id) return '';
        if (typeof detail.locationIndex === 'number' &&
            detail.locationIndex !== this.currentLocationIndex) return '';
        const t = (k, f) => (typeof window.i18nT === 'function' ? window.i18nT(k, f) : f);
        const phases = Array.isArray(scenario.phases) ? scenario.phases : [];
        const at = phases.findIndex(p => p && (p.id || p.phaseId) === detail.phaseId);
        const nameOf = (p) => {
            if (!p) return '';
            if (p.name) { try { return this.getText(p.name) || ''; } catch (e) { /* fall through */ } }
            return String(p.id || p.phaseId || '');
        };
        const name = nameOf(phases[at]) || String(detail.phaseId);
        if (kind === 'warning') {
            if (at === -1 || at >= phases.length - 1) return '';
            // Rounded to the 5-second tick, never below 5: "about 30
            // seconds" reads better than "28", and no form is singular.
            const raw = Math.max(0, Number(detail.remainingSec) || 0);
            const secs = Math.max(5, Math.round(raw / 5) * 5);
            return t('phaseTimer.warning',
                'About {n} seconds left in {phase}. Next: {next}. Move on when your team is ready.')
                .replace('{n}', String(secs))
                .replace('{phase}', name)
                .replace('{next}', nameOf(phases[at + 1]));
        }
        if (kind === 'enter') {
            if (!(Number(detail.phaseIndex) > 0)) return '';
            if (at === phases.length - 1 && this._writingScreenIsUp()) return '';
            const mins = Math.max(1, Math.round((Number(detail.durationSec) || 0) / 60));
            return t('phaseTimer.enter', 'Now: {phase}, about {n} min. The timing is a guide, not a lock.')
                .replace('{phase}', name)
                .replace('{n}', String(mins));
        }
        return '';
    }

    /**
     * Show (or re-word) the single phase notice. Created once and kept, so
     * the live region is in the document before its text changes, which
     * is what makes a screen reader announce it (same rule as mvToast).
     * @param {string} text
     * @param {number} autoHideMs  0 = stays until dismissed or replaced
     * @private
     */
    _showPhaseNotice(text, autoHideMs) {
        const keep = (change) => (typeof window.mvKeepView === 'function' ? window.mvKeepView(change) : change());
        let box = document.getElementById('phase-notice');
        if (!box) {
            box = document.createElement('div');
            box.id = 'phase-notice';
            box.className = 'phase-notice';
            const icon = document.createElement('span');
            icon.className = 'micon micon-clock';
            icon.setAttribute('aria-hidden', 'true');
            const msg = document.createElement('span');
            msg.className = 'phase-notice-text';
            msg.setAttribute('role', 'status');
            msg.setAttribute('aria-live', 'polite');
            msg.setAttribute('aria-atomic', 'true');
            const close = document.createElement('button');
            close.type = 'button';
            close.className = 'phase-notice-close';
            close.textContent = '×';
            close.addEventListener('click', () => this._hidePhaseNotice());
            box.appendChild(icon);
            box.appendChild(msg);
            box.appendChild(close);
        }
        this._labelPhaseNoticeClose(box);
        // Placed, and shown, before its words are written: a live region
        // announces a change to what is already in the document.
        keep(() => {
            this._placePhaseNotice(box);
            box.hidden = false;
        });
        const msg = box.querySelector('.phase-notice-text');
        if (msg) msg.textContent = text;
        if (this._phaseNoticeTimer) { clearTimeout(this._phaseNoticeTimer); this._phaseNoticeTimer = null; }
        if (autoHideMs > 0) {
            this._phaseNoticeTimer = setTimeout(() => this._hidePhaseNotice(), autoHideMs);
        }
    }

    /**
     * Where the phase notice stands: in the page, right under the active
     * screen's header (its role="banner" row, or the top row of a screen
     * without one), where the coaching notes stand, or at the top of the
     * screen. Display only.
     * @private
     */
    _placePhaseNotice(box) {
        const screen = (typeof document.querySelector === 'function')
            ? document.querySelector('.screen.active') : null;
        const head = (screen && typeof screen.querySelector === 'function')
            ? screen.querySelector(':scope > [role="banner"], :scope > .screen-topbar') : null;
        if (head && typeof head.insertAdjacentElement === 'function') {
            if (head.nextElementSibling !== box) head.insertAdjacentElement('afterend', box);
        } else if (screen && typeof screen.insertBefore === 'function') {
            if (screen.firstElementChild !== box) screen.insertBefore(box, screen.firstChild);
        } else if (box.parentNode !== document.body) {
            document.body.appendChild(box);
        }
    }

    /** @private */
    _labelPhaseNoticeClose(box) {
        const close = box && box.querySelector('.phase-notice-close');
        if (!close) return;
        const label = typeof window.i18nT === 'function'
            ? window.i18nT('phaseTimer.dismiss', 'Dismiss the timing notice')
            : 'Dismiss the timing notice';
        close.setAttribute('aria-label', label);
        close.setAttribute('title', label);
    }

    /**
     * Has the current station's report been sent, from this device or a
     * teammate's? Every class. The keys are the ones the submit adds and
     * Undo removes (_submittedLocations, this device) and the ones the
     * team's pending submission brings to every device (_teamReportsSent,
     * _noteTeamReportSent). Display state only.
     * @private
     */
    _reportSentHere() {
        const key = typeof this._writingSubmitKey === 'function' ? this._writingSubmitKey() : null;
        if (!key) return false;
        return !!((this._submittedLocations && this._submittedLocations.has(key))
            || (this._teamReportsSent && this._teamReportsSent.has(key)));
    }

    /**
     * The team's report for a station was sent (or, on Undo, taken back),
     * as the pending-submission listener tells every teammate's device: the
     * station's phase notices stop there too (_phaseNoticeText), and one
     * already up goes. The listener tells it again at every start of the app,
     * so a later lesson knows a report the team sent itself
     * (_reopenReportFromEarlierLesson). Nothing is written.
     * @private
     */
    _noteTeamReportSent(data, sent) {
        try {
            if (!data || !data.scenarioId || typeof this._writingSubmitKeyFor !== 'function') return;
            const key = this._writingSubmitKeyFor(data.scenarioId, data.locationIndex);
            if (!key) return;
            this._teamReportsSent = this._teamReportsSent || new Set();
            if (sent) this._teamReportsSent.add(key);
            else this._teamReportsSent.delete(key);
            if (sent && this._reportSentHere()) this._hidePhaseNotice();
        } catch (e) { /* a notice is a courtesy: it must never break a submission */ }
    }

    /** @private */
    _hidePhaseNotice() {
        if (this._phaseNoticeTimer) { clearTimeout(this._phaseNoticeTimer); this._phaseNoticeTimer = null; }
        this._phaseNoticeLast = null;
        const box = document.getElementById('phase-notice');
        if (!box) return;
        // In the page: what the student is reading further down stays put.
        if (typeof window.mvKeepView === 'function' && !box.hidden) window.mvKeepView(() => { box.hidden = true; });
        box.hidden = true;
        const msg = box.querySelector('.phase-notice-text');
        if (msg) msg.textContent = '';
    }

    // Run a role-coordination re-key that _applyClassWeek deferred because a
    // live run was in progress. Fires from the two ways a run ends: the
    // session lockout, and the next deliberate entry via Start.
    _runDeferredRoleRekey() {
        if (!this._deferredRoleRekey || this._atTheEnd) return;   // the end calls it once it has handed in
        this._deferredRoleRekey = false;
        if (this.teamId && this.studentId) {
            try { this._initRoleCoordination(); } catch (e) { /* next apply re-keys */ }
        }
    }

    // Resolve the class's track to a SCENARIOS_DATA bucket key (same mapping
    // as the hub's mcV2TrackToSpecialization) and pin the subject picker to
    // it. The change event runs the normal handler so the role list, Start
    // button and scenario list stay consistent.
    _applyClassTrack(cls) {
        const raw = cls && cls.track ? String(cls.track).toLowerCase() : null;
        if (!raw) return;
        const spec = (raw === 'hvac') ? 'hvac-refrigeration'
            : (typeof SCENARIOS_DATA !== 'undefined' && SCENARIOS_DATA[raw]) ? raw : null;
        if (!spec) return;
        const sel = document.getElementById('specialization-select');
        if (!sel || !Array.from(sel.options).some(o => o.value === spec)) return;
        if (sel.value !== spec) {
            sel.value = spec;
            try { sel.dispatchEvent(new Event('change')); } catch (e) {
                this.currentSpecialization = spec;
            }
        }
        sel.disabled = true;
        sel.title = window.i18nT('onboard.subject.lockedByClass',
            'Set by your class — your teacher chose the subject.');
        // The teacher assigns the course, so a rostered student has no
        // subject to choose — hide the control rather than show it greyed out.
        //
        // The <select> itself STAYS in the DOM. setupEventListeners() reads it
        // as the FIRST statement of Team Setup binding (app.js:788) and
        // loadSavedData() reads it unguarded on session restore, so removing
        // the node would throw before the role picker and every later listener
        // binds — a total Team Setup boot failure.
        //
        // Only rostered students are hidden: _applyClassTrack runs solely on a class
        // match, so guests and unmatched students keep the visible picker. They
        // have no teacher to inherit a subject from, and updateStartButton()
        // gates Start on currentSpecialization — hiding it for them would leave
        // Start permanently disabled.
        const wrap = sel.closest('.specialization-selection');
        if (wrap) {
            wrap.hidden = true;
            wrap.style.display = 'none';
        }
    }

    // Real-time course/week unlock: subscribe to the teacher's teacherClasses
    // doc (world-readable by design — it only carries class names + week
    // pointers) so an unlock reaches every student device the moment the
    // teacher saves it — including accounts created AFTER the unlock and
    // students still waiting on Team Setup, neither of which the one-shot
    // refreshClassWeek() (only called while rendering the scenario list, and
    // only with a team) could ever serve. Prefers the owning teacher's doc
    // when a class-session link exists; otherwise watches the whole
    // (research-pilot-sized) collection — the same union the one-shot reads.
    _initWeekWatch() {
        // Three states, not two: SDK absent, SDK present + app initialized —
        // and SDK present with NO initialized app (unconfigured credentials:
        // local-only mode, which CI now runs the whole suite in). In that
        // third state `firebase.firestore` exists but CALLING it throws
        // app-compat/no-app — and _initWeekWatch runs bare inside init(), so the
        // throw aborted everything after it in the boot sequence: roles,
        // scenario list, writing flow, all dead with one console line.
        if (typeof firebase === 'undefined' || !firebase.firestore ||
            !(firebase.apps && firebase.apps.length)) return;
        this._teardownWeekWatch();
        const db = firebase.firestore();
        let linkTeacherUid = null;
        try {
            const link = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
            linkTeacherUid = (link && link.teacherUid) || null;
        } catch (_) { /* no class link */ }
        // On stream error just log: refreshClassWeek() (invoked by every
        // scenario-list render) remains the one-shot fallback, so a failed
        // listener degrades to the pre-listener behavior, not a dead end.
        const onError = (err) => {
            console.warn('[Week] unlock listener error (one-shot refresh still covers):', err);
            // The server refused the classes: no week can be verified, so
            // the team's devices coordinate in its shared record.
            if (err && err.code === 'permission-denied') this._noClassWeekFromServer();
        };
        // Metadata changes too: the copy the cache served at a reload with
        // the database out confirms nothing, and when the server's copy
        // arrives with the same classes the listener fires only for its
        // metadata (Codex QA on 44e6407, Back and Forward with the database
        // out: the week stayed unconfirmed until Continue).
        const withMeta = { includeMetadataChanges: true };
        try {
            if (linkTeacherUid) {
                this._weekWatchUnsub = db.collection('teacherClasses').doc(linkTeacherUid)
                    .onSnapshot(withMeta, (docSnap) => {
                        const data = (docSnap && docSnap.exists) ? (docSnap.data() || {}) : {};
                        this._onTeacherClassesUpdate(Array.isArray(data.classes) ? data.classes : [],
                            !!(docSnap && docSnap.metadata && docSnap.metadata.fromCache));
                    }, onError);
            } else {
                this._weekWatchUnsub = db.collection('teacherClasses')
                    .onSnapshot(withMeta, (snap) => {
                        let all = [];
                        snap.forEach(d => {
                            const list = d.data() && d.data().classes;
                            if (Array.isArray(list)) all = all.concat(list);
                        });
                        this._onTeacherClassesUpdate(all,
                            !!(snap && snap.metadata && snap.metadata.fromCache));
                    }, onError);
            }
        } catch (e) {
            console.warn('[Week] unlock subscribe failed (one-shot refresh still covers):', e);
        }
    }

    _teardownWeekWatch() {
        if (typeof this._weekWatchUnsub === 'function') { try { this._weekWatchUnsub(); } catch (e) {} }
        this._weekWatchUnsub = null;
    }

    // Cache the latest class list, then apply it. The cache is what fixes the
    // "new account never reacts to an unlock" report: a student with no team
    // is skipped by _applyClassWeek, but once roster auto-placement lands,
    // _reapplyClassWeek() re-runs the match against the cached snapshot.
    _onTeacherClassesUpdate(classes, fromCache) {
        this._weekWatchClasses = Array.isArray(classes) ? classes : [];
        // Provenance rides along: a cache-served snapshot may APPLY the week
        // but must not CONFIRM it (see _applyClassWeek).
        this._weekWatchFromCache = !!fromCache;
        if (this._weekWatchClasses.length) {
            this._applyClassWeek(this._weekWatchClasses, { fromCache: this._weekWatchFromCache });
        }
        this._classWeekAfterServer(this._weekWatchFromCache);
    }

    // Runs when a team join lands (showVerifiedTeamInfo): re-apply the cached
    // unlock snapshot, re-scope the live listener (a class-session link may
    // exist now), and pull a fresh copy in case the stream missed anything.
    _reapplyClassWeek() {
        try {
            if (Array.isArray(this._weekWatchClasses) && this._weekWatchClasses.length) {
                this._applyClassWeek(this._weekWatchClasses, { fromCache: this._weekWatchFromCache === true });
            }
            this._initWeekWatch();
            this.refreshClassWeek();
        } catch (e) { /* cached week stays until the next refresh */ }
    }

    // Rebuild the subject <select> from the SubjectsRegistry: the two
    // built-ins always render (offline-safe — they're hardcoded in the
    // registry), teacher-created subjects follow once the Firestore
    // 'subjects' collection loads. Inactive subjects are hidden. The current
    // selection is preserved across re-renders (registry refresh, language
    // flip). Built-in options keep their data-i18n keys so the existing
    // LoginI18n walker still translates them; custom options carry the
    // bilingual name straight from their registry doc.
    populateSubjectPicker() {
        const select = document.getElementById('specialization-select');
        if (!select || !window.SubjectsRegistry) return;
        const lang = this.currentLanguage || 'en';
        const previous = select.value;

        select.innerHTML = '';
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.setAttribute('data-i18n', 'onboard.subject.placeholder');
        placeholder.textContent = window.i18nT
            ? window.i18nT('onboard.subject.placeholder', '-- Choose Subject --')
            : '-- Choose Subject --';
        select.appendChild(placeholder);

        const builtinI18nKeys = {
            'hvac-refrigeration': 'onboard.subject.hvac',
            'tourism': 'onboard.subject.tourism'
        };
        window.SubjectsRegistry.list().forEach(subject => {
            const opt = document.createElement('option');
            opt.value = subject.id;
            opt.textContent = (subject.name && (subject.name[lang] || subject.name.en)) || subject.id;
            if (builtinI18nKeys[subject.id]) {
                opt.setAttribute('data-i18n', builtinI18nKeys[subject.id]);
            }
            select.appendChild(opt);
        });

        if (previous && select.querySelector(`option[value="${CSS.escape(previous)}"]`)) {
            select.value = previous;
        }
    }

    // Overlay teacher-edited scenarios saved from the Hub Content Editor.
    // The editor writes the FULL scenario object to customScenarios/{id}
    // (keyed by the built-in scenario id), so a custom doc cleanly replaces
    // its built-in counterpart by id; a doc with a new id is appended to the
    // matching specialization. A scenario published under a teacher-created
    // subject (Subjects registry) gets a fresh SCENARIOS_DATA bucket so the
    // whole student flow — picker, list, locations — renders it like a
    // built-in. Read-only and best-effort: on any error (no Firebase,
    // offline, guest mode) we silently keep the built-in content.
    async loadCustomScenarios() {
        try {
            if (typeof SCENARIOS_DATA === 'undefined') return;
            if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) return;
            // Scope to the JOINED CLASS's teacher (stored by session-join.js)
            // so a student only ever sees THAT teacher's scenario copies — the
            // built-ins stay pristine for everyone else. No class link
            // (solo/guest browsing) → no overlay at all, just the built-ins.
            let ownerUid = null;
            try {
                const link = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
                ownerUid = (link && link.teacherUid) || null;
            } catch (_) { /* no class link */ }
            if (!ownerUid) return;
            const snap = await firebase.firestore().collection('customScenarios')
                .where('ownerUid', '==', ownerUid).get();
            if (snap.empty) return;

            let merged = 0;
            snap.forEach(doc => {
                const custom = doc.data();
                if (!custom || !custom.id || !Array.isArray(custom.locations)) return;

                let placed = false;
                // No break: the Week 0 training scenario lives in EVERY
                // subject bucket, so a published edit must replace every
                // copy — stopping at the first hit left the other subjects'
                // students on the stale built-in version.
                for (const specData of Object.values(SCENARIOS_DATA)) {
                    if (!specData || !Array.isArray(specData.scenarios)) continue;
                    const idx = specData.scenarios.findIndex(s => s.id === custom.id);
                    if (idx !== -1) {
                        specData.scenarios[idx] = window.CustomScenes.forStudent(custom, specData.scenarios[idx]);
                        if (!placed) merged++;
                        placed = true;
                    }
                }
                if (!placed && custom.specialization && window.CustomScenes.forStudent(custom)) {
                    // Registry subjects get their bucket created on demand —
                    // the step that lets a teacher-authored subject ship a
                    // course without any code change.
                    if (!SCENARIOS_DATA[custom.specialization] &&
                        window.SubjectsRegistry &&
                        window.SubjectsRegistry.get(custom.specialization)) {
                        SCENARIOS_DATA[custom.specialization] = {
                            name: window.SubjectsRegistry.labelFor(custom.specialization, 'en'),
                            scenarios: []
                        };
                    }
                    if (SCENARIOS_DATA[custom.specialization] &&
                        Array.isArray(SCENARIOS_DATA[custom.specialization].scenarios)) {
                        SCENARIOS_DATA[custom.specialization].scenarios.push(custom);
                        merged++;
                    }
                }
            });

            // If the picker is already on-screen, re-render so saved edits
            // appear without a reload. loadScenarioList self-guards when no
            // specialization is selected yet, so the re-render is safe to call anytime.
            if (merged > 0 && document.getElementById('scenario-list') &&
                document.getElementById('scenario-list').children.length > 0) {
                this.loadScenarioList();
            }
            // The resume banner named a teacher's story by its id until it was here.
            if (merged > 0 && document.getElementById('landing-resume-banner')) this._renderResumeBanner();
        } catch (err) {
            console.warn('[customScenarios] overlay skipped:', err && err.message);
        }
    }

    // Load scenario list from data - filtered by selected specialization
    loadScenarioList() {
        const container = document.getElementById('scenario-list');
        container.innerHTML = '';

        if (typeof SCENARIOS_DATA === 'undefined') {
            const loadErr = window.i18nT ? window.i18nT('scenarios.loadError', 'The scenarios could not be loaded. Check your connection and reload the page.') : 'The scenarios could not be loaded. Check your connection and reload the page.';
            container.innerHTML = `<p>${this.escapeHTML(loadErr)}</p>`;
            return;
        }

        // Get scenarios for the selected specialization only
        const specData = SCENARIOS_DATA[this.currentSpecialization];

        if (!specData || !specData.scenarios) {
            container.innerHTML = '<p>' + window.i18nT('scenarios.noneForSubject',
                'No scenarios available for the chosen subject. Please select a different subject.') + '</p>';
            return;
        }

        // Get current week and update display. Render synchronously from
        // the cached week so the list always paints something; then kick off
        // a Firestore refresh so the teacher's latest unlock takes effect
        // (refreshClassWeek will re-render the list if the week changed).
        const currentWeek = this.getCurrentWeek();
        const weekDisplay = document.getElementById('current-week-display');
        if (weekDisplay) weekDisplay.textContent = currentWeek;
        // The week-999 "everything unlocked" sandbox sentinel is gone — the
        // Default Class sandbox follows the teacher's week pointer like any
        // real class — so the badge/hidden-note branch it drove is dead.
        const weekNote = document.getElementById('week-note');
        const sandboxBadge = document.getElementById('sandbox-badge');
        // The demo opens every week on purpose (getCurrentWeek), but the bar
        // still read "Current week: 6 (Scenarios for future weeks are
        // locked)" while the visitor's class was on Week 1. In the demo it
        // says what is true instead: every week is open.
        const demoAllOpen = this._isDemoMode();
        const weekEyebrow = weekDisplay ? weekDisplay.closest('.t-eyebrow') : null;
        if (weekEyebrow) weekEyebrow.style.display = demoAllOpen ? 'none' : '';
        if (weekNote) weekNote.style.display = demoAllOpen ? 'none' : '';
        if (sandboxBadge) {
            sandboxBadge.style.display = demoAllOpen ? '' : 'none';
            if (demoAllOpen) {
                sandboxBadge.style.marginLeft = '0';
                sandboxBadge.textContent = window.i18nT('scenarios.demoAllOpen', 'Demo: every week is open');
            }
        }
        this.refreshClassWeek();

        // Add header showing selected subject (bilingual via the registry;
        // falls back to the SCENARIOS_DATA bucket name for buckets the
        // registry doesn't know).
        const subjectLabel = (window.SubjectsRegistry && window.SubjectsRegistry.get(this.currentSpecialization))
            ? window.SubjectsRegistry.labelFor(this.currentSpecialization, this.currentLanguage || 'en')
            : (specData.name || this.currentSpecialization);
        const header = document.createElement('div');
        header.className = 'scenario-list-header';
        header.innerHTML = `<h3 style="margin-bottom: 15px; color: #121A24;"><span class="micon micon-book-open-text" aria-hidden="true"></span> ${this.escapeHTML(subjectLabel)}</h3>`;
        container.appendChild(header);

        // Library extension scenarios (scenarios-shared.js isExtensionScenario)
        // have no week, so no week pointer unlocks them. A card is listed only
        // when it can be opened: the live session names it, or no teacher
        // runs the device (guest, demo), or the course is finished (revision).
        // Listed ones follow the six weeks.
        const isLibrary = (s) => typeof window.isExtensionScenario === 'function' && window.isExtensionScenario(s);
        const libraryOpen = (s) => this._isGuestSolo() || this._isDemoMode() || this._revisionMode === true
            || !!(this._liveSession && this._liveSession.scenarioId === s.id);
        const orderOf = (s) => (isLibrary(s) ? 1000 : (s.week || 0));

        // Sort scenarios by week
        const sortedScenarios = [...specData.scenarios]
            .filter(s => !isLibrary(s) || libraryOpen(s))
            .sort((a, b) => orderOf(a) - orderOf(b));

        let completed = [];
        try {
            const raw = JSON.parse(localStorage.getItem('marsvet-completed-scenarios') || '[]');
            if (Array.isArray(raw)) completed = raw;
        } catch (e) { /* ignore corrupt localStorage */ }

        // show .ms-state-empty when no scenarios are unlocked
        // yet for the class. The scenario list with all-locked
        // cards still works, but if every scenario is locked we render
        // the designed empty state instead so the student knows what's
        // happening ("your teacher will unlock scenarios in class").
        const unlockedCount = sortedScenarios.filter(s => isLibrary(s) || (s.week ?? 1) <= currentWeek).length;
        if (unlockedCount === 0 && window.MarsStates) {
            const emptyHost = document.createElement('div');
            emptyHost.style.cssText = 'padding:32px 16px;';
            container.appendChild(emptyHost);
            const tt = (k, f) => this._statesT(k, f);
            window.MarsStates.renderStateCard(emptyHost, 'empty', {
                eyebrow: tt('state-empty.eyebrow', 'Nothing here'),
                title:   tt('state-empty.title', 'No scenarios unlocked'),
                body:    tt('state-empty.body',
                    "Your teacher will unlock scenarios in class. They will appear here as soon as week 1 begins.")
            });
            return;
        }

        // The open demo lists scenarios by subject, the hotel complaint
        // first ("Start here"), each card a title, one line and Play (see
        // _demoScenarioGroups): its start page promises a hotel complaint, so the
        // HVAC training mission does not lead. A real class
        // keeps its own cards: one card per scenario, built below.
        // `spec` is the card's subject, `demo` its place in the demo list.
        const renderCard = (scenario, host = container, spec = this.currentSpecialization, demo = null) => {
            // ?? (not ||): the Week 0 training scenario has week: 0, which is
            // falsy — `|| 1` would relabel it Week 1 and wrongly lock it
            // whenever the class pointer sits at week 0.
            const scenarioWeek = scenario.week ?? 1;
            // The training course is always open — it teaches the app itself,
            // so no curriculum-week pointer should ever lock it.
            // A listed library card is open (see libraryOpen above).
            const isLocked = (scenario.practice === true || isLibrary(scenario)) ? false : scenarioWeek > currentWeek;
            const weekLabel = isLibrary(scenario)
                ? window.i18nT('scenarios.library', 'Library')
                : scenarioWeek === 0
                ? window.i18nT('scenarios.week0', 'Training')
                : `${window.i18nT('scenarios.week', 'Week')} ${scenarioWeek}`;
            const isCompleted = completed.includes(scenario.id);
            // During a lesson the class works on the lesson's scenario. The
            // study runs one scenario per weekly session, and other weeks
            // are not retaken actively (revision after the course is
            // read-only), so another open week starts nothing until the
            // lesson is over; a finished one keeps its review card.
            const lessonScenarioId = !demo ? this._lessonScenarioId() : null;
            const notThisLesson = !!lessonScenarioId && scenario.id !== lessonScenarioId && !isLocked && !isCompleted;
            const card = document.createElement('div');
            card.className = 'scenario-card'
                + (isLocked ? ' locked' : '')
                + (notThisLesson ? ' not-this-lesson' : '')
                + (isCompleted ? ' completed' : '');
            // the .ms-unlock-seal is absolutely positioned
            // relative to its scenario-card; the legacy card may default
            // to position:static so make sure newly-unlocked cards can
            // host the seal.
            card.style.position = 'relative';
            card.setAttribute('data-scenario-id', scenario.id);
            // Card eyebrow tag + track dot come from the subjects registry
            // (shortCode + trackColor) so teacher-created subjects get the
            // same designed treatment as the built-ins.
            const domLabel = window.SubjectsRegistry
                ? (typeof window.SubjectsRegistry.shortLabelFor === 'function'
                    ? window.SubjectsRegistry.shortLabelFor(spec, this.currentLanguage)
                    : window.SubjectsRegistry.shortCodeFor(spec))
                : (spec === 'tourism' ? 'Tourism' : 'HVAC');
            const domColor = window.SubjectsRegistry
                ? window.SubjectsRegistry.colorFor(spec)
                : '';
            // 160x100 thumb of the scene illustration. The
            // .scene-thumb container constrains the same 800x500 SVG to
            // the card-sized box. Completed cards get the corner check.
            // Registry subjects have no built-in scene → getSceneIdForLocation
            // returns null and the card renders without a thumb.
            // Prefer the scenario's actual location-0 scene illustration (unique +
            // representative) over the generic placeholder thumbnails; registry/custom
            // subjects fall back to the placeholder, then to no thumb.
            const realScene = window.ARHotspots && typeof window.ARHotspots.getRealSceneThumbId === 'function'
                ? window.ARHotspots.getRealSceneThumbId(scenario.id)
                : null;
            const sceneId = window.ARHotspots && typeof window.ARHotspots.getSceneIdForLocation === 'function'
                ? window.ARHotspots.getSceneIdForLocation(spec, scenario.week)
                : null;
            const thumbSrc = realScene ? `images/scenes/${realScene}.svg`
                : (sceneId ? `assets/scenes/${sceneId}.svg` : null);
            const thumbHtml = thumbSrc
                ? `<div class="scene-thumb${isCompleted ? ' done' : ''}" aria-hidden="true"><img src="${thumbSrc}" alt="" loading="lazy"></div>`
                : '';
            if (demo) card.className += ' demo-card' + (demo.start ? ' demo-start' : '');
            card.innerHTML = demo ? this._demoCardHTML(scenario, {
                demo, weekLabel, domColor, isLocked, isCompleted,
                thumbHtml: demo.start ? thumbHtml : ''
            }) : `
                ${thumbHtml}
                ${isLocked ? '<div class="lock-badge"><span class="micon micon-lock" aria-hidden="true"></span> ' + weekLabel + '</div>' : ''}
                ${isCompleted ? '<div class="completed-badge"><span class="micon micon-check" aria-hidden="true"></span> ' + window.i18nT('scenarios.completed', 'Completed') + '</div>' : ''}
                ${scenario.practice === true
                    ? `<div class="scenario-eyebrow"><span class="dom-dot" style="background:#3E4A57"></span> ${weekLabel}</div>`
                    : `<div class="scenario-eyebrow"><span class="dom-dot"${domColor ? ` style="background:${domColor}"` : ''}></span> ${this.escapeHTML(domLabel)} · ${weekLabel}</div>`}
                <h3>${this.escapeHTML(this.getText(scenario.name))}</h3>
                <p>${this.escapeHTML(this.getText(scenario.description))}</p>
                <div class="scenario-meta">
                    <span><span class="micon micon-clock" aria-hidden="true"></span> ${scenario.estimatedDuration || 45} ${window.i18nT('scenarios.minutes', 'min')}</span>
                    <span><span class="micon micon-users" aria-hidden="true"></span> ${this._teamSizeRange()} ${window.i18nT('scenarios.students', 'students')}</span>
                </div>
            `;
            if (isLocked) {
                card.addEventListener('click', () => {
                    const tpl = window.i18nT('app.scenarioLockedUntilWeek',
                        'The scenario is locked until Week {week}. Your teacher will unlock it when ready.');
                    mvAlert(tpl.replace('{week}', scenario.week));
                });
            } else if (notThisLesson) {
                card.addEventListener('click', () => {
                    mvAlert(this._notThisLessonText(lessonScenarioId));
                });
            } else if (isCompleted) {
                // A finished scenario must not be re-startable — a second
                // run would overwrite the team's submitted responses with
                // empty blanks on submit. Render the designed
                // .ms-state-completed card inline instead of an alert so
                // the student sees the route, the team roles, and the
                // "review submissions" action.
                card.addEventListener('click', () => {
                    if (!window.MarsStates) {
                        mvAlert(window.i18nT('app.alreadyCompletedScenario', 'You\'ve already completed "{scenario}". Your teacher will unlock the next week when ready.').replace('{scenario}', this.getText(scenario.name)));
                        return;
                    }
                    // Dismissing the card and STAYING on the picker must not depend on
                    // clicking the thin dark margin around it: a keyboard user would
                    // otherwise have one focusable control, "Review submissions", which
                    // navigates away. So "I tapped the wrong card" has an undo that keeps
                    // you where you were.
                    const returnTo = document.activeElement;
                    const closeCompleted = () => {
                        const h = document.getElementById('completed-state-host');
                        if (!h) return;
                        document.removeEventListener('keydown', onCompletedKey, true);
                        h.remove();
                        // Back to the scenario card that opened it, so the
                        // student does not restart at the top of the list.
                        if (returnTo && returnTo.focus && (!document.activeElement ||
                            document.activeElement === document.body ||
                            h.contains(document.activeElement))) {
                            returnTo.focus();
                        }
                    };
                    const onCompletedKey = (e) => {
                        const h = document.getElementById('completed-state-host');
                        if (!h) return;
                        if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); closeCompleted(); return; }
                        if (e.key !== 'Tab') return;
                        const f = Array.from(h.querySelectorAll('button:not([disabled]), [href]'));
                        if (!f.length) { e.preventDefault(); return; }
                        const first = f[0], last = f[f.length - 1];
                        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
                        else if (!h.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
                    };
                    const host = document.getElementById('completed-state-host')
                        || (() => {
                            const h = document.createElement('div');
                            h.id = 'completed-state-host';
                            h.setAttribute('role', 'dialog');
                            h.setAttribute('aria-modal', 'true');
                            h.style.cssText = 'position:fixed; inset:0; background:rgba(11,16,24,0.72); z-index:9000; display:flex; align-items:center; justify-content:center; padding:24px;';
                            document.body.appendChild(h);
                            h.addEventListener('click', (e) => { if (e.target === h) closeCompleted(); });
                            return h;
                        })();
                    host.innerHTML = '';
                    const tt = (k, f) => this._statesT(k, f);
                    const card = window.MarsStates.renderStateCard(host, 'completed', {
                        eyebrow: tt('state-completed.eyebrow', 'Already complete'),
                        title:   tt('state-completed.title', 'Your team finished the scenario') +
                                 ' · ' + this.getText(scenario.name),
                        body:    tt('state-completed.body',
                            'You can re-read your submissions and revisit the vocabulary, but the responses are locked.'),
                        ctaLabel: tt('state-completed.cta', 'Review submissions'),
                        ctaHandler: () => {
                            host.remove();
                            document.removeEventListener('keydown', onCompletedKey, true);
                            // Try to deep-link to the progress page; fall
                            // through to closing if it doesn't exist on
                            // the current build.
                            try { window.location.href = 'student-progress.html?scenario=' + encodeURIComponent(scenario.id); }
                            catch (_) { /* noop */ }
                        },
                        // A visible way out that keeps you on the picker.
                        // renderStateCard already supported the pair; the call
                        // site simply never passed it.
                        secondaryLabel: tt('state-completed.close', 'Close'),
                        secondaryHandler: closeCompleted
                    });
                    document.addEventListener('keydown', onCompletedKey, true);
                    // Focus goes into the overlay, not left on the card behind
                    // it. Prefer "Close" so the first thing a keyboard user
                    // meets is the exit, not the control that leaves the page.
                    const secondary = card && card.querySelector('[data-ms-secondary]');
                    (secondary || card && card.querySelector('[data-ms-cta]') || host).focus?.();
                });
            } else {
                card.addEventListener('click', () => {
                    // A demo card of another subject plays in its subject.
                    if (demo && spec) this.currentSpecialization = spec;
                    this.startScenario(scenario);
                });
            }
            // A scenario card is the student's primary navigation and
            // was a plain <div> with a click handler: no tab stop, no role,
            // no name, no Enter/Space. A keyboard or screen-reader student
            // could not open ANY scenario. Make every card a real button in
            // the accessibility tree, whatever its state — the locked and
            // completed cards must be reachable too, since their handlers
            // are how the student learns why they cannot start.
            card.setAttribute('role', 'button');
            card.setAttribute('tabindex', '0');
            const cardStateLabel = isLocked
                ? window.i18nT('scenarios.a11y.locked', 'locked')
                : (notThisLesson ? window.i18nT('scenarios.a11y.notThisLesson', 'not in the lesson now')
                    : (isCompleted ? window.i18nT('scenarios.a11y.completed', 'completed') : ''));
            card.setAttribute('aria-label',
                (demo && !isLocked && !isCompleted ? window.i18nT('scenarios.play', 'Play') + ': ' : '')
                + this.getText(scenario.name) + ', '
                + (demo && demo.start ? window.i18nT('scenarios.startHere', 'Start here: a hotel complaint') : weekLabel)
                + (cardStateLabel ? ', ' + cardStateLabel : ''));
            if (isLocked || notThisLesson) card.setAttribute('aria-disabled', 'true');
            card.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
                e.preventDefault();          // Space must not scroll the list
                card.click();
            });
            host.appendChild(card);

            // tag cards that were unlocked since the student last
            // visited. localStorage tracks the "seen" state per scenario, so
            // the tag disappears once they tap into it. Skip it entirely for
            // the verification sandbox: there every week is permanently
            // unlocked, which would stamp every card forever. The demo opens
            // every week on purpose: no card is new there.
            if (!demo && !isLocked && !isCompleted && !this._isVerificationTeam() && window.MarsStates) {
                window.MarsStates.markUnlockSeal(card, scenario.id);
            }
        };

        const demoList = demoAllOpen ? this._demoScenarioGroups(isLibrary) : null;
        if (demoList) {
            container.classList.add('demo-list');
            header.remove();
            const section = (title) => {
                const h = document.createElement('div');
                h.className = 'scenario-list-header';
                const h3 = document.createElement('h3');
                h3.textContent = title;
                h.appendChild(h3);
                container.appendChild(h);
            };
            const labelOf = (k) => ((window.SubjectsRegistry && window.SubjectsRegistry.get(k))
                ? window.SubjectsRegistry.labelFor(k, this.currentLanguage || 'en')
                : this.getText((SCENARIOS_DATA[k] && SCENARIOS_DATA[k].name) || k));
            if (demoList.start) renderCard(demoList.start.scenario, container, demoList.start.spec, { start: true });
            demoList.groups.forEach((g) => {
                section(labelOf(g.spec));
                g.scenarios.forEach((s) => renderCard(s, container, g.spec, {}));
            });
            if (demoList.training) {
                section(window.i18nT('scenarios.week0', 'Training'));
                renderCard(demoList.training.scenario, container, demoList.training.spec, { training: true });
            }
            return;
        }
        container.classList.remove('demo-list');
        sortedScenarios.forEach((scenario) => renderCard(scenario));
    }

    /**
     * The open demo's scenario list, by subject. The start page promises
     * a hotel complaint, so "Four Out of Ten" (a guest's 4/10 review of a
     * hotel) leads as "Start here"; then each subject's weeks and library,
     * its subject first; the training mission, which every subject carries,
     * once at the end. Null when there is nothing to list.
     * @private
     */
    _demoScenarioGroups(isLibrary) {
        if (typeof SCENARIOS_DATA === 'undefined' || !SCENARIOS_DATA) return null;
        const START = 'tourism-x1';
        const keys = Object.keys(SCENARIOS_DATA)
            .filter((k) => SCENARIOS_DATA[k] && Array.isArray(SCENARIOS_DATA[k].scenarios));
        let start = null;
        for (const k of keys) {
            const s = SCENARIOS_DATA[k].scenarios.find((x) => x && x.id === START);
            if (s) { start = { scenario: s, spec: k }; break; }
        }
        const orderOf = (s) => (isLibrary(s) ? 1000 : (s.week || 0));
        const subjects = start ? [start.spec].concat(keys.filter((k) => k !== start.spec)) : keys;
        let training = null;
        const groups = [];
        subjects.forEach((k) => {
            const list = SCENARIOS_DATA[k].scenarios.filter((s) => {
                if (!s || (start && s.id === start.scenario.id)) return false;
                if (s.practice === true) {
                    if (!training || k === this.currentSpecialization) training = { scenario: s, spec: k };
                    return false;
                }
                return true;
            }).sort((a, b) => orderOf(a) - orderOf(b));
            if (list.length) groups.push({ spec: k, scenarios: list });
        });
        if (!start && !groups.length && !training) return null;
        return { start, groups, training };
    }

    /**
     * A short demo card: the eyebrow, the title, one line and Play. The
     * title is the name up to its colon and the line the rest ("The VIP
     * Check-In" / "Hotel Guest Arrival Protocol"); a name with no colon gets
     * the description's first sentence, cut to one line by the stylesheet.
     * @private
     */
    _demoCardHTML(scenario, o) {
        const esc = (s) => this.escapeHTML(String(s == null ? '' : s));
        const name = this.getText(scenario.name) || '';
        const cut = name.indexOf(': ');
        const title = cut > 0 ? name.slice(0, cut) : name;
        const desc = this.getText(scenario.description || '') || '';
        const line = o.demo.training
            ? window.i18nT('scenarios.trainingLine', 'A practice round: learn how the app works.')
            : (cut > 0 ? name.slice(cut + 2) : (desc.match(/^[^.!?]*[.!?]?/) || [''])[0]);
        const dot = `<span class="dom-dot"${o.domColor ? ` style="background:${o.domColor}"` : ''}></span>`;
        // The training card sits under its own "Training" heading: no eyebrow.
        const eyebrow = o.demo.start
            ? `${dot} ${esc(window.i18nT('scenarios.startHere', 'Start here: a hotel complaint'))}`
            : (o.demo.training ? '' : `${dot} ${o.weekLabel}`);
        const play = o.isLocked
            ? `<span class="micon micon-lock" aria-hidden="true"></span> ${o.weekLabel}`
            : (o.isCompleted
                ? `<span class="micon micon-check" aria-hidden="true"></span> ${esc(window.i18nT('scenarios.completed', 'Completed'))}`
                : `<span class="scenario-play-icon" aria-hidden="true">▶</span> ${esc(window.i18nT('scenarios.play', 'Play'))}`);
        return `
                ${o.thumbHtml || ''}
                ${eyebrow ? `<div class="scenario-eyebrow">${eyebrow}</div>` : ''}
                <h3>${esc(title)}</h3>
                <p class="scenario-line">${esc(line)}</p>
                <span class="scenario-play" aria-hidden="true">${play}</span>
            `;
    }

    /**
     * Resolve an MS-states i18n key against the LoginI18n map. Mirrors
     * the pattern used in session-resume.js but local to the app so we
     * don't have to plumb LoginI18n through every module.
     * @private
     */
    _statesT(key, fallback) {
        return MV.i18n.makeT(MV.i18n.loginMap, {
            lang: () => this.currentLanguage || window.LoginI18n.getLanguage() || 'en',
        })(key, fallback);
    }

    getText(obj) {
        if (typeof obj === 'string') return obj;
        return obj[this.currentLanguage] || obj.en || '';
    }

    setLanguage(lang) {
        const fromLang = this.currentLanguage;
        this.currentLanguage = lang;
        localStorage.setItem('marsvet_language', lang);

        // Research telemetry: the same language_changed record the scene
        // viewer makes for its own EN/EL button. The student shell's toggle
        // was the one switch nothing recorded, so a student who read a brief
        // or wrote the report in the other language left no trace of it, and
        // the AR arm's use of the second language could not be measured
        // against the paper arm's single printed language. Logged before the
        // re-render below, so a repaint that throws cannot lose the record;
        // only a real change counts, and the record can never break the toggle.
        if (fromLang !== lang) {
            try {
                if (window.LA && typeof window.LA.logEvent === 'function') {
                    const shown = document.querySelector('.screen.active');
                    window.LA.logEvent('language_changed', {
                        from: fromLang, to: lang, surface: 'app',
                        screen: (shown && shown.id) || null,
                        scenario: (this.currentScenario && this.currentScenario.id) || null,
                        location: this.currentScenario ? this.currentLocationIndex : null,
                        role: this.currentRole || null,
                        condition: (window.ConditionSystem && typeof window.ConditionSystem.getCondition === 'function')
                            ? (window.ConditionSystem.getCondition() || null) : null
                    });
                }
            } catch (e) { /* analytics must never break the toggle */ }
        }

        // Re-apply every static [data-i18n] translation live.
        // LoginI18n owns the attribute walker; its setLanguage also re-stamps
        // <html lang> and dispatches marsvet-language-changed for the shell's
        // smaller widgets (help button, Me panel). Without the setLanguage call, all
        // static copy on the open screen stayed in the old language until a
        // full reload. (No recursion: LoginI18n never calls back into app.)
        if (window.LoginI18n && typeof window.LoginI18n.setLanguage === 'function') {
            try { window.LoginI18n.setLanguage(lang); } catch (e) { /* non-fatal */ }
        }

        // tell MarsVocab so the popover translation + tray
        // heading re-render. English terms in the narrative and on chips
        // stay English — that's the learning goal.
        if (window.MarsVocab && typeof window.MarsVocab.setLang === 'function') {
            window.MarsVocab.setLang(lang);
        }

        // And LivingStory: its language was set only at init, so the
        // asymmetric condition's NPC nudge toasts stayed in the session's
        // ORIGINAL language after every mid-session toggle.
        if (window.LivingStory && typeof window.LivingStory.setLanguage === 'function') {
            try { window.LivingStory.setLanguage(lang); } catch (e) { /* non-fatal */ }
        }

        // And RashomonNarrative, whose setLanguage() existed but was
        // called from nowhere in the app, so its _language sat on the 'en'
        // default for the whole study.
        //
        // It resolves perspective text to a STRING before putting it on the
        // perspective-shared event, and dialogue-system's getText passes a
        // string straight through — so its own language never got a say. A
        // Greek student in the asymmetric arm read the NPC acknowledgement as
        // «Καλά, τώρα η ομάδα ξέρει για the morning routine check από τον
        // Πλοηγό»: a Greek sentence with an English fragment in the middle.
        // Same for the writing prompt and the assembled timeline.
        if (window.RashomonNarrative
            && typeof window.RashomonNarrative.setLanguage === 'function') {
            try { window.RashomonNarrative.setLanguage(lang); } catch (e) { /* non-fatal */ }
        }

        // Re-render current view if a scenario is active
        const completionActive = (() => {
            const el = document.getElementById('completion-screen');
            return !!(el && el.classList.contains('active'));
        })();
        if (this.currentScenario && !completionActive) {
            // renderCurrentLocation → showRoleActions rebuilds the station
            // page from scratch. What a student opened on it (a word's
            // meaning, a teammate's piece in the demo) is held by
            // js/briefing-v3.js per station and drawn open again, and the
            // page keeps its height, so the reader stays where they were.
            //
            // A translation pass, not a lifecycle event. The guard is the same
            // shape as the completion-screen fix twelve lines below: tapping
            // EN/EL must repaint the copy, not re-enter the station.
            //
            // renderCurrentLocation drives the station's lifecycle — it flushes
            // location_duration, closes the phase, logs location_visit and
            // starts a fresh phase clock. Running all of that on a language tap
            // meant the exported record of one station arrived split into
            // fragments: research-analytics-export takes the FIRST
            // location_duration, so station_duration_seconds reported only the
            // pre-toggle piece, and the duration array is used elsewhere as the
            // station COUNT, inflating locations_visited while deflating
            // avg_dwell_time. Those are 2x2 analysis variables, and the error
            // lands only on bilingual students who use the toggle — which is
            // the population the app exists to serve.
            this._retranslating = true;
            try {
                this.renderCurrentLocation();
            } finally {
                this._retranslating = false;
            }
        } else if (this.currentScenario && completionActive) {
            // The completion screen's language toggle must not re-render the
            // hidden AR location (re-writing the resume pointer showCompletion
            // has cleared and re-emitting a location_visit for a finished
            // scenario). Retranslate the screen from cached state instead: no
            // re-fetch, no analytics, no resume-pointer writes.
            try {
                // The closing line is repainted with the summary
                // (_renderClosingLine), from the same cached team records.
                this._renderCompletionStamp(this._completionTeamTruth || null);
                this._renderCompletionSummary(this._completionTeamTruth || null);
            } catch (e) { /* a failed retranslate must never break the toggle */ }
        }

        // Re-render scenario list if on scenario screen
        const scenarioScreen = document.getElementById('scenario-screen');
        if (scenarioScreen && scenarioScreen.classList.contains('active')) {
            this.loadScenarioList();
        }

        // Re-render the subject picker so registry-driven options (custom
        // subjects have no data-i18n key) flip language too.
        this.populateSubjectPicker();

        // Re-render the role picker so the taken / already-played suffixes
        // follow the language switch (they're appended to option labels).
        this._applyRoleAvailability();

        // JS-rendered shell surfaces that don't run through the [data-i18n]
        // walker: the waiting room, the landing resume banner and the guest
        // Team Setup copy all repaint in the new language.
        const waitingScreen = document.getElementById('waiting-room-screen');
        if (waitingScreen && waitingScreen.classList.contains('active')) {
            this._renderWaitingRoom(this._waitingRoomState || 'waiting');
        }
        this._renderResumeBanner();
        this.refreshGuestLandingState();
        // The captain's team-size panel is innerHTML built once from i18nT, so
        // it froze in whatever language was active when the team was verified.
        // It is the FIRST thing a rostered student does, and it had no way to
        // follow the toggle.
        this._retranslateTeamSizePanel();
        // Its sibling paragraph, which holds one of two messages and cannot be
        // recovered by reading it back — see _setTeamMembersInfo.
        this._retranslateTeamMembersInfo();
        // The writing page's "Report 2 of 2" strip is written when the page
        // opens: switched to Greek on the page, it stayed in English (Codex QA
        // on ff6500c).
        try {
            const ws = document.getElementById('writing-screen');
            if (ws && ws.classList.contains('active')) this.updateWritingProgressStrip();
        } catch (e) { /* drawn again when the page next opens */ }
        // The team's name above it: the demo's team reads in the student's
        // language (_teamLabel).
        if (this._verifiedTeamName) {
            const vt = document.getElementById('verified-team-name');
            if (vt) vt.textContent = this._teamLabel(this._verifiedTeamName);
        }

        // The consent line on the landing screen ("Data collection is active." /
        // the guest variant) is written from i18nT but by a function nothing
        // re-ran on a toggle, so it stayed in the old language next to buttons
        // that had already flipped. It is also the copy a participant is most
        // likely to want in their own language.
        try { updateConsentManagementUI(); } catch (e) { /* non-fatal */ }

        // The writing screen's genre badge is stamped by showWritingTask, which
        // does not re-run on a toggle — so a student who switched mid-task kept
        // the old language's label above a form that had flipped around it.
        if (this._taskTypeShown) this._renderTaskTypeBadge(this._taskTypeShown);

        // …and the same was true of the task INSTRUCTION and the scaffold
        // hints — the two pieces of authored guidance on the graded
        // deliverable surface — leaving a mixed-language writing screen.
        // Both re-render from current state; preserveWork keeps the team's
        // typed answer untouched.
        if (this._taskTypeShown) {
            try {
                const wLoc = this.currentScenario &&
                    this.currentScenario.locations[this.currentLocationIndex];
                const wTask = wLoc && wLoc.writingTask;
                if (wTask && this.currentScaffolding && this._activeScaffoldLevel) {
                    this.switchScaffoldLevel(this._activeScaffoldLevel, { preserveWork: true });
                }
                // Same as showWritingTask: the task line, the role marks and
                // the demo's team lines, in the new language.
                if (wTask) {
                    this._renderTaskInstruction();
                    this._renderToldTicks();
                    this._renderDemoTeamShared();
                }
                // «Γράψε στα αγγλικά» comes with Greek and goes with English;
                // the count beside Submit follows the language too.
                this._applyWriteInEnglishNote();
                this._updateFillCount();
            } catch (e) { /* a failed re-render must never break the toggle */ }
        }

        // Update the toggle button UI
        updateLanguageToggleUI(lang);
    }

    /**
     * Normalize a scenario's shape so that weeks 5 and 6 (Branching
     * Consequences and Multi-Stakeholder Convergence templates), which were
     * authored before the canonical field layout was finalised, match the
     * same schema the rendering code expects for weeks 1–4. Operates on a
     * per-location basis and leaves already-canonical scenarios untouched.
     *
     * Normalisations applied (only when the canonical field is missing):
     *   • location.vocabulary               → location.content.vocabulary
     *   • location.roleSpecificInstructions → location.content.roleInstructions
     *   • writingTask.prompt                → writingTask.instruction
     *   • writingTask.genre (slugified)     → writingTask.type (if missing)
     *   • writingTask.lowScaffolding        → writingTask.scaffolding.low
     *   • writingTask.highScaffolding       → writingTask.scaffolding.high
     */
    /**
     * The body moved to js/scenario-normalize.js so hub.html can run the
     * SAME repair. It only ever ran here, and hub.html does not load app.js,
     * so the paper arm's printed kit for hvac-05/06 was generated from
     * un-normalised locations: no writing task, no hints, no role steps, no
     * word bank. Kept as a thin delegate rather than replacing ~20 call sites.
     */
    // The version of the station texts the current scenario carries
    // (seam PRESCENE-TEXT-V2 in analytics/export-seams.js): the built-in
    // scenarios say `textVersion: 2` for the texts cut to the limits of the
    // reading cut's review. null for a scenario
    // without the field (a teacher's own, or a copy saved before the cut), so
    // the row then carries no `text`.
    _textVersion() {
        const v = this.currentScenario && this.currentScenario.textVersion;
        return Number.isInteger(v) ? v : null;
    }

    _normalizeScenarioShape(scenario) {
        if (typeof window.MARSVET_normalizeScenarioShape === 'function') {
            return window.MARSVET_normalizeScenarioShape(scenario);
        }
        // The module is precached and parser-blocking, so absence means a
        // broken deploy rather than a slow one — return the scenario untouched
        // instead of throwing a student out of their lesson.
        console.warn('[App] scenario-normalize.js missing — legacy shapes will not be repaired');
        return scenario;
    }

    startScenario(scenario) {
        // Where to land. Re-opening the scenario the student is ALREADY in —
        // "← Scenarios", then tapping the same card again — resumes at the
        // current index, not the start, so a student does not
        // re-read content they had finished. Only a re-entry into the SAME scenario resumes;
        // picking a different card must still begin at its first location, or
        // the index of one scenario would leak into another (loc 3 of a 4-stop
        // scenario opening a 2-stop one out of range).
        //
        // Both an in-memory position (same page life) and the persisted
        // pointer (survives the reload that maybeResumeARScene resumes from)
        // count as "their progress", and the pointer is only ever written for
        // the scenario currently being played and cleared on completion, so a
        // finished scenario re-opened for review still starts at the top.
        const priorId = this.currentScenario && this.currentScenario.id;
        const savedPointer = this._readActiveScenario();
        let resumeAt = 0;
        if (priorId === scenario.id && Number.isInteger(this.currentLocationIndex)) {
            resumeAt = this.currentLocationIndex;
        } else if (savedPointer && savedPointer.scenarioId === scenario.id &&
                   Number.isInteger(savedPointer.locationIndex)) {
            resumeAt = savedPointer.locationIndex;
        }

        this._cancelSubmitReview?.();
        this.currentScenario = this._normalizeScenarioShape(scenario);
        // Clamp, for the same reason loadScenarioById clamps: a remembered
        // index can outlive an edit that removes locations, and an
        // out-of-range one makes renderCurrentLocation read `location.name`
        // of undefined and blank the screen.
        const _locCount = (this.currentScenario.locations || []).length;
        this.currentLocationIndex = _locCount > 0
            ? Math.min(Math.max(resumeAt, 0), _locCount - 1)
            : 0;
        // Only initialise the bucket if it doesn't exist — wiping it
        // unconditionally would discard drafts the constructor just hydrated
        // from localStorage (a Report 2/2 would reappear empty after an F5
        // mid-scenario).
        if (!this.responses[scenario.id]) {
            this.responses[scenario.id] = {};
        }
        this.locationStartTime = Date.now();
        this.sessionStartTime = Date.now();

        // Track session start with LA (including specialization and condition)
        if (window.LA) {
            // Get condition from ConditionSystem
            const condition = window.ConditionSystem ?
                window.ConditionSystem.getCondition() : null;

            window.LA.trackSessionStart(
                this.teamName,
                this.currentRole,
                scenario.id,
                this.currentSpecialization,
                condition
            );
            this._trackClassCefrLevel();
        }

        // Initialize CASES Framework for the scenario (shared with the
        // loadScenarioById resume/QR path — see _initCasesForScenario).
        this._initCasesForScenario(this.currentScenario);

        // Initialize Collaboration UI
        if (window.CollabUI && this.collaborationEnabled) {
            window.CollabUI.init(this.currentRole);
        }

        // Initialize Narrative Branching
        if (window.NarrativeBranch) {
            window.NarrativeBranch.initialize(scenario.id);
        }

        // Initialize Rashomon Narrative for the scenario
        if (window.RashomonNarrative) {
            // The language FIRST. A student whose app is already Greek
            // never toggles, so setLanguage() on the toggle alone would still
            // leave them reading English perspective text all lesson.
            if (typeof window.RashomonNarrative.setLanguage === 'function') {
                try { window.RashomonNarrative.setLanguage(this.currentLanguage); }
                catch (e) { /* non-fatal */ }
            }
            // With the team and the week. The options argument was added
            // for scene-viewer and never given to the two shell call sites,
            // so _teamId and _sessionNumber stayed null here — and every
            // rashomon_sharing row logged from index.html carried
            // team_id: null, session_number: null. Measured on the emulator:
            // one share by one student in a real team wrote exactly that,
            // while the event ENVELOPE beside it had teamId "T001". The
            // Rashomon table is the AR_ASYMMETRIC arm's own instrument and
            // the team is its unit of analysis, so a null there is the column
            // that matters most.
            window.RashomonNarrative.init(scenario, this.currentRole,
                this.currentLocationIndex, this._rashomonOptions());
        }

        // Start Living Story session (ONLY for AR_ASYMMETRIC condition)
        if (window.LivingStory && window.ConditionSystem?.isAsymmetric()) {
            window.LivingStory.startSession(scenario.id);
        }

        this.showScreen('ar-screen');
        this.renderCurrentLocation();

        // Shared class clock during a live session, else per-device fallback.
        this._startSessionClock();
    }

    /**
     * Initialize the CASES framework and register every location's
     * role-integration requirements for a scenario.
     *
     * MUST run on EVERY path that makes a scenario current: startScenario(),
     * and also loadScenarioById() (QR scan, ?scenario=…&resume=ar reload,
     * live-session join). A path that skips it registers no requirements, so
     * the location would be graded with requiredInfoElements = {} and fall
     * into the length-only fallback ("Good Teamwork! 50%" with the
     * template's own prose counted as words).
     */
    _initCasesForScenario(scenario) {
        if (!window.CASES || !this.casesEnabled || !scenario) return;

        // Don't wipe collaboration tracking if the scenario is already the
        // one CASES is tracking (e.g. re-entry into the same scene).
        if (window.CASES.scenarioId !== scenario.id || !window.CASES.initialized) {
            window.CASES.initializeScenario(scenario.id, {
                currentRole: this.currentRole,
                teamName: this.teamName,
                specialization: this.currentSpecialization
            });
        }

        // Set required info elements for each location
        (scenario.locations || []).forEach((loc, idx) => {
            const requirements = this.extractRequiredInfoElements(loc);
            if (Object.keys(requirements).length > 0) {
                window.CASES.setRequiredInfoElements(idx, requirements);
            }
        });
    }

    /**
     * Extract required info elements from role-exclusive info for integration
     * validation.
     *
     * Each role holds a different slice of the jigsaw (its `roleExclusiveInfo`).
     * A well-integrated report should weave in the CONCRETE details every role
     * contributed. We register one requirement per role — "key information" —
     * whose match terms are the distinctive tokens of that role's own info text
     * (proper nouns, numbers/times/codes/measurements, quoted phrases, listed
     * vocabulary), drawn from BOTH the English and Greek copy.
     *
     * The keys are not sniffed from each role's English text for hardcoded
     * HVAC keywords ("temperature"/"°C"/"reading" …): tourism
     * locations would match nothing and register zero requirements (so reports
     * would fall back to a length-only score), and a team writing in Greek
     * would be matched against English terms. The
     * distinctive tokens we now key on (names, room numbers, references, times,
     * "24°C") are largely language-invariant, so the check works for either
     * writing language. Returns { role: [{ id, terms }] }.
     */
    extractRequiredInfoElements(location) {
        const requirements = {};
        // Check both content.roleExclusiveInfo and location.roleExclusiveInfo
        const roleInfo = location.content?.roleExclusiveInfo || location.roleExclusiveInfo;

        if (!roleInfo) return requirements;

        Object.entries(roleInfo).forEach(([role, info]) => {
            const en = typeof info === 'string' ? info : (info?.en || '');
            const el = typeof info === 'object' ? (info?.el || '') : '';
            const terms = this._extractKeyTerms(en, el);
            if (terms.length > 0) {
                requirements[role] = [{ id: 'key_information', terms }];
            }
        });

        return requirements;
    }

    /**
     * Mine the distinctive, largely language-invariant tokens from a role's
     * exclusive-info text (English + Greek), used as the ground truth for
     * "did the report integrate the role's contribution?". Deliberately
     * conservative — favours high-signal tokens (proper-noun phrases, numbers,
     * codes, quoted phrases, listed vocabulary) over generic words so a match
     * is meaningful and not coincidental.
     */
    _extractKeyTerms(en, el) {
        const terms = new Set();
        // Function/sentence-starter words that get capitalised mid-text but
        // carry no scenario detail (EN + EL). Keeps single-word capitals honest.
        const STOP = new Set([
            // short function words
            'the', 'you', 'your', 'this', 'that', 'they', 'them', 'next', 'then',
            'first', 'total', 'form', 'when', 'start', 'look', 'check', 'use',
            'good', 'here', 'must', 'need', 'have', 'been', 'with', 'from', 'into',
            // common ≥5-char words that get capitalised at sentence/list starts
            // (standard stopword filtering so rule-5 only keeps real key terms)
            'these', 'those', 'their', 'there', 'where', 'which', 'while', 'after',
            'before', 'during', 'between', 'around', 'through', 'because', 'about',
            'could', 'would', 'should', 'every', 'other', 'another', 'being',
            'having', 'again', 'common', 'please', 'inform', 'welcome', 'evening',
            'morning', 'signal', 'finally', 'everything', 'something', 'anything',
            'nothing', 'someone', 'however', 'response', 'complete', 'ensure',
            'provide', 'include', 'required', 'following', 'important', 'different',
            'available', 'location', 'customer', 'remember', 'finished', 'overall',
            'today', 'looked',
            // Greek function words / common sentence starters
            'και', 'για', 'στην', 'στο', 'στη', 'τον', 'την', 'τις', 'τους', 'του',
            'της', 'που', 'πριν', 'μετά', 'πρώτα', 'τότε', 'όταν', 'πρέπει', 'είναι',
            'αυτό', 'αυτή', 'αυτά', 'σύνολο', 'καλησπέρα', 'καλημέρα', 'επίσης',
            'ωστόσο', 'επειδή', 'όλα', 'όλες', 'κάθε', 'αυτές', 'αυτοί'
        ]);
        const add = (s) => {
            const t = (s || '').replace(/[.,;:!?'"“”«»]+$/, '').replace(/^[.,;:!?'"“”«»]+/, '').trim();
            if (t.length >= 2 && !STOP.has(t.toLowerCase())) terms.add(t);
        };

        [en, el].forEach((raw) => {
            if (!raw) return;
            // Drop the "ROLE ONLY:" / "ΡΟΛΟΣ ΜΟΝΟ:" header so its all-caps words
            // aren't mined as key terms.
            const body = raw.replace(/^[\s\S]*?(?:ONLY|ΜΟΝΟ)\s*:/i, '');

            // 1) Numbers, times, codes, measurements (e.g. 23:15, 401, 24°C,
            //    HRG-20247891, 18:00, 5-night) — keep ≥2-char or unit-bearing.
            (body.match(/\b[A-Za-zΑ-Ωα-ω]*\d[\w:°.\-/]*/g) || []).forEach((tok) => {
                const clean = tok.replace(/[.\-/]+$/, '');
                if (/\d/.test(clean) && (clean.length >= 2 || /[°%]/.test(clean))) add(clean);
            });

            // (Distinctive tokens inside quoted speech — names and numbers — are
            //  already captured by rules 1 and 3 below, which scan the whole
            //  body. We deliberately do NOT mine generic lowercase quoted words
            //  like "service"/"running", which depress precision: an off-topic
            //  report mentioning "service" would falsely earn a role's credit.)

            // 3) Multi-word proper nouns (Latin + Greek): runs of ≥2 capitalised
            //    words (David Harrington, Aegean Breeze Resort, Property
            //    Management System, Superior Sea-View).
            (body.match(/\b[A-ZΑ-Ω][a-zα-ωά-ώ]+(?:[\s-][A-ZΑ-Ω][a-zα-ωά-ώ]+)+/g) || []).forEach(add);

            // 4) Listed vocabulary ("Key vocabulary to use: a, b, c" / "λεξιλόγιο: …").
            const vocabM = body.match(/(?:vocabulary[^:]*|λεξιλόγιο[^:]*):\s*([^\n]+)/i);
            if (vocabM) {
                vocabM[1].split(/[,;]/).forEach((v) => {
                    const t = v.trim();
                    if (t.length >= 4 && t.split(/\s+/).length <= 3) add(t);
                });
            }

            // 5) Single capitalised content words ≥5 chars (Evaporator,
            //    Temperature, Diagnosis, Passport …), minus the stoplist.
            (body.match(/\b[A-ZΑ-Ω][a-zα-ωά-ώ]{4,}/g) || []).forEach(add);
        });

        return Array.from(terms);
    }

    renderCurrentLocation() {
        // The writer's own copy of this station's report missing or blank
        // while the team's draft holds answers: put them back on the device
        // once per station, so the end can hand them in without the report
        // being reopened (_recoverDraftFromTeam; Codex QA on 81b3c3d).
        if (!this._retranslating && typeof this._recoverDraftFromTeam === 'function') {
            try {
                const at = this._draftLocationKey();
                if (!this._draftRecoveryTried) this._draftRecoveryTried = new Set();
                if (!this._draftRecoveryTried.has(at)) {
                    this._draftRecoveryTried.add(at);
                    this._recoverDraftFromTeam();
                }
            } catch (e) { /* the writing page restores it when opened */ }
        }
        // Track time spent at previous location. We log against
        // _timedLocationIndex (the location that was actually being timed)
        // rather than currentLocationIndex-1 — they diverge when the
        // student navigates backwards, when the scenario re-starts at
        // index 0, etc. Without the timed index the LA Dashboard's "Avg Time /
        // Location" KPI stays at 0m because the events either drop (no
        // previous index) or target the wrong location.
        // `_retranslating` marks a repaint driven by the EN/EL toggle
        // rather than an arrival at a station. Everything in the guarded block is a
        // LIFECYCLE side effect: it closes one station's records and opens the
        // next one's. Re-running it for a language tap split a single station
        // into fragments in the exported data (see setLanguage). The rendering
        // below is unconditional — the copy really does need repainting.
        if (!this._retranslating) {
            if (this.locationStartTime &&
                window.LA &&
                typeof this._timedLocationIndex === 'number' &&
                this._timedLocationIndex >= 0) {
                const duration = this._stationElapsedSec(this._timedLocationIndex);
                if (duration > 2) { // Only track if > 2 seconds
                    window.LA.trackLocationDuration(this._timedLocationIndex, duration);
                }
            }
            // Close out the previous location's phase tracking (if any). The call
            // emits phase_complete for the in-flight phase and a
            // location_phase_summary event to LA.
            if (window.PhaseTimer && window.PhaseTimer.isActive()) {
                window.PhaseTimer.endLocation();
            }
            this._openStationClock();
        }

        const scenario = this.currentScenario;
        const location = scenario && scenario.locations && scenario.locations[this.currentLocationIndex];
        // A malformed scenario (no locations, or an index past the end) would
        // otherwise throw on location.name just below and leave a blank AR
        // screen. Bail to the scenarios list instead of crashing the resume /
        // QR path.
        if (!location) { this.showScreen('scenario-screen'); return; }

        // Remember where the student is, so a reopened tab / reload resumes
        // the scene+location instead of dropping back to team-setup.
        this._persistActiveScenario();

        // Follow teammates' "Mark shared with my team" clicks for the CURRENT
        // location in real time (re-keys the teamShares listener).
        this._armTeamShareSync();

        // Check in at the station for the Recorder's seat (js/recorder-seat.js).
        this._enterSeat(false);

        // Training scenarios (Week 0) open with an explicit "how the
        // session works" strip — the whole point of the practice week is
        // teaching the observe → share → write → check → submit loop.
        this._renderTrainingGuide(scenario);

        // Track location visit — arrivals only, not repaints.
        if (window.LA && !this._retranslating) {
            window.LA.trackLocationVisit(
                this.currentLocationIndex,
                this.getText(location.name),
                scenario.id
            );
        }

        // Start passive phase tracking for the location. Uses the
        // canonical 3-phase metadata from scenarios-data.js and logs
        // phase transitions to LA for research analysis. NON-PUNITIVE:
        // the phase timer is a tracker, not an enforcer — students are never
        // blocked or redirected by phase boundaries.
        if (window.PhaseTimer && !this._retranslating &&
            Array.isArray(scenario.phases) && scenario.phases.length > 0) {
            window.PhaseTimer.startLocation(
                scenario.id,
                this.currentLocationIndex,
                scenario.phases
            );
        }

        // Update header
        document.getElementById('location-badge').textContent =
            window.i18nT('ar.locationBadge', 'Location {n}/{total}')
                .replace('{n}', this.currentLocationIndex + 1)
                .replace('{total}', scenario.locations.length);
        document.getElementById('location-name').textContent = this.getText(location.name);

        // Render content
        const content = location.content;

        // render the scene illustration above the intro panel.
        // The (specialisation, week) tuple picks one of the 6 shipped
        // scenes from scenes-spec.json; teacher-authored customScenes
        // cover the miss. Locations without any matching scene leave the
        // host empty — text-only intro still works.
        try { this._renderLocationScene(scenario, location); }
        catch (err) { console.warn('[v3] scene render failed:', err); }

        // Scenario narrative — wrap dictionary terms in tappable .vocab-word
        // spans so students can tap-translate without leaving the page.
        document.getElementById('scenario-text').innerHTML =
            this._wrapVocabTargets(this.getText(content.scenario));

        // Key Information (shown to students before AR) - hide panel if empty
        const keyInfoContent = this.renderKeyInformation(location);
        const keyInfoPanel = document.getElementById('key-info-panel');
        const keyInfoList = document.getElementById('key-info-list');
        if (keyInfoContent && keyInfoContent.trim() !== '') {
            keyInfoList.innerHTML = keyInfoContent;
            if (keyInfoPanel) keyInfoPanel.style.display = 'block';
        } else {
            if (keyInfoPanel) keyInfoPanel.style.display = 'none';
        }

        // Info Overlay (AR content - what to observe) - hide if no content
        const infoOverlayPanel = document.getElementById('info-overlay');
        const infoContent = this.renderInfoOverlay(content.arObjects);
        const infoContentEl = document.getElementById('info-content');

        if (infoContent && infoContent.trim() !== '') {
            infoContentEl.innerHTML = infoContent;
            if (infoOverlayPanel) infoOverlayPanel.style.display = 'block';
        } else {
            if (infoOverlayPanel) infoOverlayPanel.style.display = 'none';
        }

        // Vocabulary: the station's words as chips, each opening its meaning
        // on a tap (renderVocabulary). Nothing folds and nothing is counted
        // here; the open word survives a language repaint.
        const vocabContent = this.renderVocabulary(content.vocabulary);
        document.getElementById('vocab-content').innerHTML = vocabContent;

        // Update navigation buttons
        this._refreshLocationNav();
        this._renderLocationDots(scenario);

        // Show role-specific actions
        this.showRoleActions();
        // The student's own card up the page, in the demo and in
        // a class without a research arm; a study class keeps its page.
        if (typeof this._placeRoleCard === 'function') this._placeRoleCard();

        // ====================================================================
        // MARS-VET: Load AR hotspots for the location — the step that makes
        // AR load-bearing in the research design.
        // The hotspot set defined in scenarios-data.js for the location is
        // activated; in AR conditions, students must tap them in 3D space; in
        // PAPER conditions the same observation list is exposed through the
        // writing-form checklist as a printed-worksheet emulation.
        //
        // NOTE: ar-hotspots.js was historically NOT loaded by index.html —
        // the block below has been inert here since the initial commit (the
        // observation tool runs in scene-viewer.html). The module is now
        // present for renderSceneIllustration (custom scenes), so the gate
        // is kept inert EXPLICITLY behind the flag below: flipping it on
        // mid-study would change submission requirements for the live
        // built-in conditions.
        // ====================================================================
        if (window.ARHotspots && window.MARSVET_INDEX_OBSERVATION_GATE === true) {
            const hotspots = (content && Array.isArray(content.hotspots)) ? content.hotspots : [];
            const condition = (window.ConditionSystem && window.ConditionSystem.getCondition)
                ? window.ConditionSystem.getCondition()
                : 'AR_ASYM';
            window.ARHotspots.loadLocation(
                scenario.id,
                location.id || `loc_${this.currentLocationIndex}`,
                hotspots,
                this.currentRole || 'navigator',
                condition
            );
        }
    }

    renderInfoOverlay(arObjects) {
        if (!arObjects || arObjects.length === 0) return '';

        const textAnnotations = arObjects.filter(obj => obj.type === 'text_annotation');

        if (textAnnotations.length === 0) {
            return ''; // No text annotations - hide the panel
        }

        // Authored plain text (custom scenarios replace the whole built-in
        // object) — escape at the sink, as createARInfoCard does.
        return textAnnotations.map(obj => {
            return `<div class="info-item">${this.escapeHTML(this.getText(obj.content))}</div>`;
        }).join('<hr style="margin: 15px 0; border-color: #D0D7DE;">');
    }

    renderKeyInformation(location) {
        // Surface ONLY the author-curated keyInformation array.
        //
        // Previously the function also merged arContent.info_panel items
        // (style === 'warning') and location.description into the same panel.
        // That created two problems:
        //   1. Research validity — pre-loading AR overlay facts on the intro
        //      page spoils the AR observation step and inflates the AR
        //      group's information volume vs the control group.
        //   2. Visible duplication — facts already stated in `scenario` and
        //      `location.description` got re-shown as bullets, e.g.
        //      "Temperature Reading: Current: 6°C Target: 2-4°C" sitting
        //      directly next to "Target temperature for walk-in coolers: 2-4°C".
        //
        // If a location has no authored keyInformation array, the panel
        // auto-hides via the caller's empty-string check — AR-specific
        // facts still appear inside AR, where they belong.
        if (!location.keyInformation) return '';

        const items = Array.isArray(location.keyInformation)
            ? location.keyInformation
            : [location.keyInformation];

        const keyItems = items
            .map(item => this.getText(item))
            .filter(text => text && text.trim() !== '')
            .map(text => ({ icon: '<span class="micon micon-map-pin" aria-hidden="true"></span>', text }));

        if (keyItems.length === 0) {
            return ''; // Return empty - panel will be hidden
        }

        return `<ul class="key-info-list" style="list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 10px;">
            ${keyItems.map(item => `
                <li style="display: flex; gap: 10px; line-height: 1.5;">
                    <span style="font-size: 1.1em; flex-shrink: 0;">${item.icon}</span>
                    <span style="flex: 1;">${this.escapeHTML(item.text)}</span>
                </li>
            `).join('')}
        </ul>`;
    }

    getRoleIcon(role) {
        const icons = {
            'navigator': '<span class="micon micon-compass" aria-hidden="true"></span>',
            'narrator': '<span class="micon micon-mic" aria-hidden="true"></span>',
            'recorder': '<span class="micon micon-square-pen" aria-hidden="true"></span>',
            'critic': '<span class="micon micon-search" aria-hidden="true"></span>',
            'inspector': '<span class="micon micon-search" aria-hidden="true"></span>'
        };
        return icons[role] || '<span class="micon micon-user-round" aria-hidden="true"></span>';
    }

    renderVocabulary(vocabulary) {
        // The station's words as chips (js/briefing-v3.js): a tap shows the
        // word's meaning under the row, in the language in use; a second tap
        // closes it. Each chip keeps the .vocab-item class, its
        // data-vocab-idx and the onclick that counts the tap
        // (trackVocabTapAt), as the grid had.
        return window.MarsBriefingV3 ? window.MarsBriefingV3.words(this, vocabulary) : '';
    }

    /**
     * Inline-handler shim: resolve the tapped term from the rendered node
     * instead of serialising it into the onclick attribute.
     */
    trackVocabTapAt(el) {
        // A word chip (js/briefing-v3.js) opens its meaning on one tap and
        // closes it on the next: only the opening is a look-up. The chip's
        // own listener flips aria-expanded after this handler runs, so "true"
        // here means the tap is closing it.
        if (el && typeof el.getAttribute === 'function' && el.getAttribute('aria-expanded') === 'true') return;
        const termEl = el && el.querySelector('.vocab-term');
        const idx = el ? Number(el.getAttribute('data-vocab-idx')) : -1;
        this.trackVocabTap(termEl ? termEl.textContent : '', idx);
    }

    /**
     * Track vocabulary term tap/interaction
     */
    trackVocabTap(term, index) {
        if (window.LA) {
            window.LA.trackVocabularyInteraction(term, 'tap');
        }
    }

    /**
     * Track a checklist tick: its own event (checklist_tick), never a hint.
     */
    trackChecklistItem(index, checked) {
        if (window.LA && typeof window.LA.trackChecklistTick === 'function') {
            window.LA.trackChecklistTick(this.currentLocationIndex, index, checked);
        }
    }

    /**
     * render the .ms-completion stamp into the completion
     * screen so the student sees a designed wax-seal moment instead of
     * just the legacy `<span class="micon micon-party-popper">` icon +
     * heading. Idempotent — calling it twice on the same screen replaces
     * the existing stamp rather than appending.
     * @param {object|null} [teamTruth]  the team's records, once read
     * @private
     */
    _renderCompletionStamp(teamTruth) {
        if (!window.MarsStates) return;
        const content = document.querySelector('#completion-screen .completion-content');
        if (!content) return;
        // Remove any previous stamp so we don't stack on re-entry
        content.querySelector('.ms-completion')?.remove();
        const host = document.createElement('div');
        content.insertBefore(host, content.firstChild);
        // Hide the legacy icon + h2 now that the .ms-completion stamp
        // carries the same beat with a designed seal.
        const legacyIcon = content.querySelector('.completion-icon');
        const legacyH2 = content.querySelector('h2');
        if (legacyIcon) legacyIcon.style.display = 'none';
        if (legacyH2) legacyH2.style.display = 'none';

        // Pull team roles for the identity card. The student's pseudonymised
        // ID is the only stable label we can show — never display real
        // names, in line with the backup and privacy contract.
        //
        // Primary source: the live role-claims map (role → S###) that every
        // teammate mirrors via the roleRotationHistory onSnapshot — it is the
        // coordination truth for who holds which role in the current week. Fallback:
        // team.members[].role, which _syncMemberRole now keeps in step with
        // the claims. The old code defaulted every member's missing role to
        // 'navigator' and roleOrder-deduped, so with join-time role:null
        // everyone rendered as "Navigator · <one id>".
        let roles = [];
        const roleOrder = ['navigator', 'narrator', 'recorder', 'critic'];
        const label = (id) => (id ? String(id).split('_').pop() : 'team');
        try {
            const claims = this._roleClaims || {};
            roles = roleOrder
                .filter(r => claims[r])
                .map(r => ({ role: r, studentLabel: label(claims[r]) }));
        } catch (e) { /* fall through to the roster copy */ }
        try {
            if (!roles.length && window.TeamManager && this.studentId) {
                const team = window.TeamManager.getStudentTeam(this.studentId);
                if (team && team.members && team.members.length) {
                    const filled = team.members
                        .filter(m => m && m.role)   // no default role — unclaimed seats stay empty
                        .map(m => ({
                            role: String(m.role).toLowerCase(),
                            studentLabel: label(m.id)
                        }));
                    roles = roleOrder
                        .map(r => filled.find(m => m.role === r))
                        .filter(Boolean);
                }
            }
        } catch (e) { /* TeamManager unavailable — fall through */ }
        // Last resort: show at least the CURRENT student's own role + id.
        if (!roles.length && this.currentRole) {
            roles = [{
                role: String(this.currentRole).toLowerCase(),
                studentLabel: label(this.studentId) || 'you'
            }];
        }
        // The open demo: the team card shows the whole team, the visitor and
        // the three simulated teammates. It listed the visitor
        // alone, beside "All 4 role seats filled" and "4/4 perspectives shared".
        if (window.MARSVET_DEMO_SIMULATED_TEAM === true) {
            const tr = (k, f) => (window.i18nT ? window.i18nT(k, f) : f);
            const mine = (typeof this._getEffectiveRoles === 'function' && this._getEffectiveRoles()) || [this.currentRole];
            const you = String(tr('leaderboard.you', ' (You)')).replace(/[()]/g, '').trim();
            const simulated = tr('completion.demoSimulated', 'simulated');
            roles = roleOrder.map((r) => ({ role: r, studentLabel: mine.indexOf(r) !== -1 ? you : simulated }));
        }

        // Build route labels from the location list
        const route = (this.currentScenario.locations || [])
            .slice(0, 3) // SVG diagram supports up to 3 dots
            .map((loc, idx) => this.getText(loc.name) || `Location ${idx + 1}`);

        // Totals — minutes from session, vocabulary word count from the
        // location vocabulary lists summed across the scenario.
        const totalTimeSec = this.sessionStartTime
            ? Math.round((Date.now() - this.sessionStartTime) / 1000)
            : 0;
        const minutes = Math.max(1, Math.round(totalTimeSec / 60));
        let vocabCount = 0;
        try {
            (this.currentScenario.locations || []).forEach(loc => {
                const v = loc?.content?.vocabulary || loc?.vocabulary;
                if (Array.isArray(v)) vocabCount += v.length;
            });
        } catch (e) { /* noop */ }

        // Pluralised totals ("1 minute", not "1 minutes") — formatted here and
        // dropped into the neutral '{locations} · {minutes} · {vocab}'
        // summary template, EN and EL alike.
        const UNIT_FALLBACK = {
            location: ['{n} location', '{n} locations'],
            minute: ['{n} minute', '{n} minutes'],
            vocab: ['{n} vocabulary word', '{n} vocabulary words']
        };
        const nUnit = (kind, n) => window.i18nT(
            `completion.n.${kind}.${n === 1 ? 'one' : 'other'}`,
            UNIT_FALLBACK[kind][n === 1 ? 0 : 1]
        ).replace('{n}', n);

        // A total of "8 new words" must not stand after none was used.
        // When the reports can be read, the total says how many
        // of the word lists' words they used ("2 of 8 new words in your
        // reports"): this device's copies first, then the team's, once read
        // (showCompletion paints the stamp again with them).
        const vocabUsed = vocabCount ? this._completionVocabUsed(teamTruth || null) : null;
        const vocabLine = vocabUsed === null ? nUnit('vocab', vocabCount)
            : window.i18nT(`completion.n.vocabUsed.${vocabCount === 1 ? 'one' : 'other'}`,
                vocabCount === 1 ? '{used} of {n} new word in your reports' : '{used} of {n} new words in your reports')
                .replace('{used}', String(vocabUsed)).replace('{n}', String(vocabCount));

        window.MarsStates.showCompletionScreen(host, {
            title: this.getText(this.currentScenario.name),
            locations: nUnit('location', this.currentScenario.locations?.length || 1),
            minutes: nUnit('minute', minutes),
            vocab: vocabLine,
            roles,
            route
        });
        // The demo's four cards carry "simulated", wider than a student's
        // S-number: at 390 px the fourth card ran off the stamp. On a phone
        // they sit two a row (app-styles.css, .ms-completion-roles--demo).
        if (window.MARSVET_DEMO_SIMULATED_TEAM === true) {
            const roleList = host.querySelector('.ms-completion-roles');
            if (roleList) roleList.classList.add('ms-completion-roles--demo');
        }
    }

    /**
     * render the scene illustration into the
     * #scene-illustration-host container above the intro panel. Pulls
     * the scene by (specialisation, week) via ARHotspots.getSceneIdForLocation
     * and ARHotspots.renderSceneIllustration. Re-bound on every
     * language flip via the existing data-i18n-aria-label walker.
     * @private
     */
    _renderLocationScene(scenario, location) {
        // The scene doorway (js/briefing-v3.js): the station's scene picture
        // as the button into the AR view, under the role card. It calls
        // openARCameraView like the bottom bar's AR View, so each entry logs
        // one ar_view_opened.
        if (window.MarsBriefingV3 && typeof window.MarsBriefingV3.doorway === 'function') {
            try { window.MarsBriefingV3.doorway(this, scenario, location); }
            catch (e) { console.warn('[v3] scene doorway failed:', e); }
        }
        if (!window.ARHotspots || typeof window.ARHotspots.renderSceneIllustration !== 'function') return;
        const host = document.getElementById('scene-illustration-host');
        if (!host) return;
        // Subject id maps 1:1 to the scenes-spec specialisation for the two
        // built-ins. On a miss (registry subjects), fall back to the
        // teacher-authored customScenes doc for the scenario location and
        // render it through the SAME renderSceneIllustration path (photo
        // instead of SVG). No scene anywhere → empty host, text-only intro.
        // A ready station whose picture the teacher replaced is no miss either:
        // the photo stands for the drawing here as it does in the AR view.
        const sceneId = window.ARHotspots.getSceneIdForLocation(this.currentSpecialization, scenario.week);
        if (sceneId && !(location && location.customSceneId)) {
            // Built-in subjects: intentionally NOT rendered on index.html.
            // ar-hotspots.js was never loaded here before, so built-in
            // intro screens have always been text-only — drawing the spec
            // illustration now would change what the live study conditions
            // see. Custom scenes below are new content, no such constraint.
            host.innerHTML = '';
            return;
        }
        host.innerHTML = '';
        if (!window.CustomScenes || !location) return;
        // Gate on the scenario's own pointer, the way scene-viewer.html
        // always has. Without it the lookup asks customScenes for EVERY
        // location and takes whatever answers, including a doc the scenario no
        // longer references: delete a scene and the location's customSceneId
        // is unwired, but the intro screen went on resurrecting the image
        // straight from the collection. That is the deletion the teacher was
        // promised was permanent.
        if (!location.customSceneId) return;
        const renderToken = this._sceneRenderToken = (this._sceneRenderToken || 0) + 1;
        window.CustomScenes.getForLocation(scenario.id, location.id).then((doc) => {
            // A newer render (location change / language flip) wins.
            if (renderToken !== this._sceneRenderToken) return;
            const inline = doc && window.CustomScenes.toSpecScene(doc);
            if (!inline) return;
            window.ARHotspots.renderSceneIllustration(host, inline, {
                lang: this.currentLanguage
            });
        });
    }

    /**
     * load the vocabulary spec from /js/vocab-spec.json and
     * hand it to MarsVocab. The spec stays on window.__vocabSpec so the
     * legacy VocabPopup shim can resolve slugs by English term.
     *
     * Per-location vocabulary that already lives in scenario JSON is
     * merged into the spec at load time so existing scenarios surface
     * vocab affordances without waiting on the canonical dictionary
     * being grown by hand for every term.
     * @private
     */
    _loadVocabSpec() {
        if (!window.MarsVocab) return;
        const lang = this.currentLanguage || 'en';
        fetch('js/vocab-spec.json', { cache: 'force-cache' })
            .then(r => r.ok ? r.json() : null)
            .then(spec => {
                if (!spec) return;
                window.__vocabSpec = spec;
                window.MarsVocab.init({ dict: spec.dict || {}, lang: lang });
            })
            .catch(err => console.warn('[v6] vocab spec load failed:', err));
    }

    /**
     * wrap the first case-insensitive occurrence of each
     * dictionary slug's English or Greek form (per paragraph) in a tappable
     * .vocab-word span. Preserves the original casing.
     *
     * Each term is found in the text itself, never in a span already put
     * in: "late check-in" holds "check-in", and so does its span's
     * data-term="late-check-in", so a search of the marked-up string would
     * put a span inside that attribute and show its code as text. A term
     * that overlaps one already marked takes its next occurrence, or none.
     *
     * Returns an HTML string safe to drop into innerHTML — caller-provided
     * text is HTML-escaped; only the wrapping spans contain markup.
     * @private
     */
    _wrapVocabTargets(text) {
        if (!text) return '';
        const spec = window.__vocabSpec;
        if (!spec || !spec.dict) return this._escapeHtml(text);

        // Sort terms longest-first so "service panel" wins over "service"
        // when both are in the dictionary.
        // BOTH surfaces: matching was English-only, so a student
        // reading the GREEK narrative got zero tappable terms — the whole
        // tap-to-translate feature silently existed on one side of a
        // bilingual app. The spec ships complete el surfaces.
        const entries = [];
        Object.keys(spec.dict).forEach(slug => {
            const en = (spec.dict[slug].en || '').trim();
            const el = (spec.dict[slug].el || '').trim();
            if (en) entries.push({ slug, surface: en });
            if (el) entries.push({ slug, surface: el });
        });
        entries.sort((a, b) => b.surface.length - a.surface.length);
        if (!entries.length) return this._escapeHtml(text);

        // JS \b is ASCII-word-based and never matches adjacent to Greek
        // letters, so Greek surfaces need explicit boundaries: a leading
        // capture group plus a trailing lookahead (no lookbehind — the
        // deliberate iOS Safari < 16.4 compatibility below).
        const WORDCH = 'A-Za-z0-9_\\u0370-\\u03FF\\u1F00-\\u1FFF';

        return text.split(/(\n\s*\n)/).map(segment => {
            if (/^\n/.test(segment)) return this._escapeHtml(segment);
            const seenSlugs = new Set();
            const marks = [];   // { start, end, slug }: places in the segment's own text
            entries.forEach(({ slug, surface }) => {
                if (seenSlugs.has(slug)) return;
                const escaped = surface.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                // \b works for both single-word ("evaporator") and hyphenated
                // ("check-in") ASCII terms; a Greek surface takes its leading
                // boundary in the first group. Group 2 is the term.
                const re = /^[\x00-\x7F]+$/.test(surface)
                    ? new RegExp('()\\b(' + escaped + ')\\b', 'gi')
                    : new RegExp('(^|[^' + WORDCH + '])(' + escaped + ')(?=$|[^' + WORDCH + '])', 'gi');
                let m;
                while ((m = re.exec(segment))) {
                    const start = m.index + m[1].length, end = start + m[2].length;
                    if (!marks.some(k => start < k.end && end > k.start)) {
                        marks.push({ start, end, slug });
                        seenSlugs.add(slug);
                        return;
                    }
                }
            });
            marks.sort((a, b) => a.start - b.start);
            let safe = '', at = 0;
            marks.forEach(k => {
                safe += this._escapeHtml(segment.slice(at, k.start)) +
                    `<span class="vocab-word" data-term="${k.slug}" tabindex="0" role="button">` +
                    this._escapeHtml(segment.slice(k.start, k.end)) + '</span>';
                at = k.end;
            });
            return safe + this._escapeHtml(segment.slice(at));
        }).join('');
    }

    // HTML-escape for innerHTML: MV.html.escape (js/shared/mv-core.js).
    _escapeHtml(s) {
        return MV.html.escape(s);
    }

    showRoleActions() {
        // Hide all role actions first, and empty every block but the current
        // role's: a block left from a role chosen earlier on this page kept
        // its content, a second share-info-btn-N (getElementById found the
        // hidden one first) and the Story Timeline panel, which went on being
        // painted out of sight. The current role's block is rebuilt below.
        document.querySelectorAll('.role-action-group').forEach(el => {
            el.classList.add('hidden');
            if (el.id !== `${this.currentRole}-actions`) el.innerHTML = '';
        });

        // Show current role's actions
        const roleElement = document.getElementById(`${this.currentRole}-actions`);
        if (roleElement) {
            roleElement.classList.remove('hidden');

            const location = this.currentScenario.locations[this.currentLocationIndex];
            const roleNames = { navigator: window.i18nT('role.navigator', 'Navigator'), narrator: window.i18nT('role.narrator', 'Narrator'), recorder: window.i18nT('role.recorder', 'Recorder'), critic: window.i18nT('role.critic', 'Critic') };
            const roleName = roleNames[this.currentRole] || this.currentRole;

            // RESEARCH: Get condition-aware content. The arm decides; with no
            // arm, the class's Information setting may make it shared (see
            // _sharedInformation).
            const condition = window.ConditionSystem ? window.ConditionSystem.getCondition() : null;
            const isSymmetricCondition = this._sharedInformation(condition);

            // AR_SYMMETRIC CONDITION: Show ALL information combined (no asymmetry)
            let innerContent;
            if (isSymmetricCondition) {
                innerContent = this.renderSymmetricConditionContent(location);

                // Track content delivery for research.
                //
                // Not on a language repaint. renderCurrentLocation wraps
                // its whole lifecycle block in `if (!this._retranslating)`
                // because an EN/EL tap is "A TRANSLATION
                // PASS, NOT A LIFECYCLE EVENT" — but showRoleActions() is
                // called from OUTSIDE that block, so the delivery tracker ran again on
                // every tap. Greek-preferring students, which is the whole
                // population, inflated their own station-delivery counts by
                // toggling.
                if (window.LA && window.LA.isActive && !this._retranslating) {
                    window.LA.trackStationContentDelivery(
                        this.currentLocationIndex,
                        this.getText(location.name),
                        'shared',
                        // The arm when there is one (AR_SYMMETRIC here), else
                        // not_assigned: shared content from the class setting
                        // must not be labelled with an arm it never had.
                        condition || 'not_assigned',
                        this.currentRole,
                        // The station page drawn (seam BRIEF-V3): rows
                        // without it were shown the earlier page. `reading`
                        // (seams READING-LOAD, SAID-ONCE, GENERIC-JOBS-GONE,
                        // ONE-LAYER): 'cut1' is the reading-load cut; 'cut2' adds things
                        // said once, the Decide page and the untimed report; 'cut3' adds no
                        // general job lines and no Vocabulary in the AR view; 'cut4' adds
                        // justified text and one thing at a time under the AR scene. Each
                        // keeps the cuts before.
                        // `text` (seam PRESCENE-TEXT-V2): 2 where the station's
                        // texts are the built-in ones as cut; absent for a scenario
                        // without the marker.
                        { brief: 'v3', reading: 'cut4', text: this._textVersion() }
                    );
                }
            }
            // AR_ASYMMETRIC CONDITION: Role-specific content (information asymmetry)
            else {
                innerContent = this.renderAsymmetricConditionContent(location, roleName);

                // Track content delivery for research
                // Same _retranslating guard as the symmetric branch
                // above; see there.
                if (window.LA && window.LA.isActive && !this._retranslating) {
                    window.LA.trackStationContentDelivery(
                        this.currentLocationIndex,
                        this.getText(location.name),
                        'role-specific',
                        // Never fabricate an arm label: a null condition is
                        // logged as not_assigned, matching the session-level
                        // label in analytics/la-module.js.
                        condition || 'not_assigned',
                        this.currentRole,
                        { brief: 'v3', reading: 'cut4', text: this._textVersion() }
                    );
                }
            }
            innerContent = innerContent || '';

            // The role card and the shared brief draw their own frame and
            // heading (js/briefing-v3.js), so the wrapper is a plain box; a
            // location with nothing role-specific leaves it empty.
            const roleContent = '<div class="role-card">' + innerContent + '</div>';

            // Insert role content
            let roleContentContainer = roleElement.querySelector('.role-specific-content');
            if (!roleContentContainer) {
                roleContentContainer = document.createElement('div');
                roleContentContainer.className = 'role-specific-content';
                roleElement.appendChild(roleContentContainer);
            }
            roleContentContainer.innerHTML = roleContent;

            // The team's four pieces, drawn with the card so a station opens
            // with its count ("0 of 4 told") and a revisit with the shares it
            // has. renderTimelineAssembly decides whether this class has them
            // (the asymmetric arm, not a guest) and clears them otherwise.
            // Display only: it files nothing.
            this.renderTimelineAssembly();
        }
    }

    /**
     * AR_ASYMMETRIC CONDITION (and a role-divided class without an arm, a
     * guest, the demo): the student's own role card, drawn by
     * js/briefing-v3.js (MarsBriefingV3.roleCard). Who they are and where,
     * the clue only their role holds as a list (the opening role marker
     * stripped: role-marker.js stripLeading), its key detail, their job and
     * the share button, with no tabs. A seat that holds two roles gets both
     * pieces and one button. The card files cases_exclusive_info_viewed once
     * per held role per render, never on a language repaint.
     */
    renderAsymmetricConditionContent(location, roleName) {
        return window.MarsBriefingV3 ? window.MarsBriefingV3.roleCard(this, location) : '';
    }

    /**
     * Format role instructions into a scannable list
     */
    formatRoleInstructions(text) {
        if (!text) return '';

        // Check if text has numbered items (1., 2., etc.) or bullet points.
        // A step marker is a whole 1-2 digit token at the text start or after
        // whitespace — so a number that merely ends a sentence ("…fittings
        // for 207. Help…") is prose, not steps 2, 0 and 07. No lookbehind
        // (iOS Safari < 16.4); the split consumes the whitespace before the
        // marker, which the per-step trim() below discards anyway.
        const hasNumberedSteps = /(?:^|\s)\d{1,2}[\.\)]\s/.test(text);

        if (hasNumberedSteps) {
            // Split by numbered patterns and format as steps
            const steps = text.split(/(?:^|\s)(?=\d{1,2}[\.\)]\s)/).filter(s => s.trim());
            if (steps.length > 1) {
                return `<div style="display: flex; flex-direction: column; gap: 8px;">
                    ${steps.map(step => {
                        const cleaned = step.trim();
                        const match = cleaned.match(/^(\d+)[\.\)]\s*(.*)$/s);
                        if (match) {
                            return `<div style="display: flex; gap: 10px; align-items: baseline; padding: 2px 0;">
                                <span style="font-family: 'JetBrains Mono', monospace; color: #0D5DC1; font-weight: 700; font-size: max(0.75rem, 0.72rem); flex-shrink: 0; min-width: 20px;">${String(match[1]).padStart(2, '0')}</span>
                                <span>${this._escapeHtml(match[2].trim())}</span>
                            </div>`;
                        }
                        return `<div>${this._escapeHtml(cleaned)}</div>`;
                    }).join('')}
                </div>`;
            }
        }

        // If no numbered steps, just return cleaned text with line breaks
        // preserved. Escape BEFORE inserting <br> so the tags survive.
        return this._escapeHtml(text).replace(/\n/g, '<br>');
    }

    /**
     * Format exclusive info for better readability
     */
    formatExclusiveInfo(text) {
        if (!text) return '';

        // Check for numbered items or colons indicating structured data
        const hasStructure = /\d+[\.\)]\s|:\s/.test(text);

        if (hasStructure && text.includes('\n')) {
            // Format multi-line structured content
            const lines = text.split('\n').filter(l => l.trim());
            return lines.map(line => {
                const trimmed = line.trim();
                // Check if it's a header line (ends with colon or is all caps)
                if (trimmed.endsWith(':') || /^[A-Z\s]+:?$/.test(trimmed)) {
                    return `<div style="font-weight: 600; color: #3E4A57; margin-top: 8px; margin-bottom: 4px;">${this._escapeHtml(trimmed)}</div>`;
                }
                // Check if it's a numbered item
                const numMatch = trimmed.match(/^(\d+)[\.\)]\s*(.*)$/);
                if (numMatch) {
                    return `<div style="display: flex; gap: 8px; margin-left: 4px;">
                        <span style="color: #5B6573; font-weight: 500;">${numMatch[1]}.</span>
                        <span>${this._escapeHtml(numMatch[2])}</span>
                    </div>`;
                }
                return `<div style="margin-left: 4px;">${this._escapeHtml(trimmed)}</div>`;
            }).join('');
        }

        // Escape BEFORE inserting <br> so the tags survive.
        return this._escapeHtml(text).replace(/\n/g, '<br>');
    }

    /**
     * AR_SYMMETRIC CONDITION (and a Shared class, and Week 0 in every arm):
     * the team brief, the same page for every role, drawn by
     * js/briefing-v3.js (MarsBriefingV3.teamBrief). Every role's piece in the
     * station's time order, each with its clock, who and scene line, clue and
     * key detail, then every role's job, the student's own role marked. The
     * role markers go wherever they stand (role-marker.js stripAll): every
     * role's evidence is on one page, as the printed symmetric kit prints it.
     * Nothing is folded, in any class (before, the demo and a class without an
     * arm folded two sections on a phone); there the pieces keep decision
     * 11's team wording (_teamWordedPiece), and the study's shared arm keeps
     * the words it had.
     */
    renderSymmetricConditionContent(location) {
        return window.MarsBriefingV3 ? window.MarsBriefingV3.teamBrief(this, location) : '';
    }

    /**
     * Get the effective roles for the current student.
     * In a full 4-person team, the result is just [currentRole].
     * In smaller teams, combined roles are returned via TeamComposition.
     */
    _getEffectiveRoles() {
        if (window.TeamComposition && this.currentRole) {
            // CAPACITY, not the joined-so-far member count (the
            // rule: an absent teammate counts against the team; their
            // briefing is not handed to someone else). Sized from
            // members.length, a capacity-4 team with two joined members
            // paired roles up, so "I shared this" logged an irreversible
            // perspective-shared (teamShares is add-only by rule) for a
            // role a real, not-yet-joined teammate holds.
            let teamSize = 4;
            if (window.TeamSize && this.teamId) {
                teamSize = window.TeamSize.capacity(this.teamId) || 4;
            } else if (window.TeamManager && this.teamId) {
                const team = window.TeamManager.getTeamById(this.teamId);
                if (team) teamSize = team.maxSize || team.members.length;
            } else {
                // Fallback: check saved data
                try {
                    const saved = localStorage.getItem('marsvet-team');
                    if (saved) {
                        const data = JSON.parse(saved);
                        const members = data.teamMembers || [];
                        if (members.length > 0) teamSize = members.length;
                    }
                } catch (e) { /* ignore */ }
            }

            return window.TeamComposition.getCombinedRoles(this.currentRole, teamSize);
        }
        return [this.currentRole];
    }

    // Simple method to mark info as shared — supports combined roles
    markInfoShared() {
        const btn = event.target;
        btn.textContent = window.i18nT('panel.sharedDone', '✓ Shared!');
        btn.style.background = '#1F7A4D';
        btn.style.borderColor = '#15613B';
        btn.disabled = true;

        // Track in CASES for ALL held roles (combined role support)
        const allRoles = this._getEffectiveRoles();
        if (window.CASES && this.casesEnabled) {
            allRoles.forEach(role => {
                // Signature is (role, method, infoId, locationIndex). The args were
                // shifted, logging method=<locationIndex number> and
                // locationIndex="shared", so every event was dropped by the
                // location-keyed analytics filters. Order them correctly.
                window.CASES.trackInfoSharing(
                    role,
                    'described_it',
                    `exclusive_${role}`,
                    this.currentLocationIndex
                );
            });
        }

        // Also mark perspective shared in Rashomon Narrative for ALL held roles
        if (window.ConditionSystem && window.ConditionSystem.isAsymmetric() &&
            window.RashomonNarrative && window.RashomonNarrative.isActive()) {
            allRoles.forEach(role => {
                window.RashomonNarrative.markPerspectiveShared(role, 'described_it');
            });
        }

        // Publish to Firestore so TEAMMATES' devices ungrey the shared roles in
        // their Story Timeline in real time (each device only saw its own
        // shares before — see _armTeamShareSync).
        this._publishTeamShares(allRoles);
    }

    // ── Cross-device share sync (teamShares collection) ─────────────────────
    // One doc per team+scenario+location holding a `shares` map
    // (role → {method, at, by}). markInfoShared() merges the device's own roles
    // in; every teammate's listener applies the rest via
    // RashomonNarrative.applyRemoteShare, which fires the same UI events as a
    // local share (timeline assembly, completeness badge, collaboration UI)
    // without double-logging the research record.
    _teamShareDocRef() {
        const db = this._getDb();
        if (!db || !this.teamId || !this.currentScenario) return null;
        const scenarioId = this.currentScenario.id || 'scenario';
        const locIndex = this.currentLocationIndex || 0;
        // `__` between the parts, which firestore.rules split on to bind the id
        // to its team (scene-viewer.html builds the same id). The old
        // single-underscore id let a stranger create a look-alike doc under a
        // fake legacy channel; old docs are left as they are.
        return db.collection('teamShares').doc(this.teamId + '__' + scenarioId + '__loc' + locIndex);
    }

    async _publishTeamShares(roles) {
        try {
            const ref = this._teamShareDocRef();
            if (!ref || !Array.isArray(roles) || !roles.length) return;
            await this._ensureAuth();
            const now = new Date().toISOString();
            const shares = {};
            // A student who has withdrawn still shares with the team, so the
            // team's page shows it, but the record does not name them.
            const by = this._collectionWithdrawn() ? null : (this.studentId || null);
            roles.forEach((r) => {
                if (r) shares[r] = { method: 'described_it', at: now, by };
            });
            await ref.set({
                teamId: this.teamId,
                scenarioId: (this.currentScenario && this.currentScenario.id) || null,
                locationIndex: this.currentLocationIndex || 0,
                updatedAt: now,
                shares: shares
            }, { merge: true });
        } catch (e) {
            // Non-fatal: the local share already landed; teammates just miss
            // the live update (they still converge via their own shares).
            console.warn('[teamShares] publish failed:', e);
        }
    }

    // (Re)subscribe the share listener for the CURRENT location. Called from
    // renderCurrentLocation, so moving station re-keys the doc automatically;
    // the previous location's listener is torn down first.
    _armTeamShareSync() {
        try {
            if (typeof this._teamShareUnsub === 'function') {
                try { this._teamShareUnsub(); } catch (e) { /* no-op */ }
                this._teamShareUnsub = null;
            }
            const ref = this._teamShareDocRef();
            if (!ref) return;
            this._teamShareUnsub = ref.onSnapshot((snap) => {
                if (!snap.exists) return;
                this._pendingRemoteShares = (snap.data() || {}).shares || {};
                this._applyRemoteTeamShares(0);
            }, (e) => console.warn('[teamShares] listener:', e));
        } catch (e) {
            console.warn('[teamShares] arm failed:', e);
        }
    }

    // Feed the latest teamShares snapshot into the Rashomon engine. The first
    // snapshot often lands BEFORE RashomonNarrative.init() has run on the
    // device (the briefing initialises it lazily), so retry briefly instead
    // of dropping the teammates' catch-up state on the floor. applyRemoteShare
    // is idempotent, so re-applying an already-marked role is a no-op.
    _applyRemoteTeamShares(attempt) {
        const shares = this._pendingRemoteShares;
        if (!shares) return;
        const rn = window.RashomonNarrative;
        const ready = rn && typeof rn.applyRemoteShare === 'function' &&
            typeof rn.isActive === 'function' && rn.isActive();
        if (!ready) {
            clearTimeout(this._remoteShareRetryTimer);
            if ((attempt || 0) < 10) {
                this._remoteShareRetryTimer = setTimeout(
                    () => this._applyRemoteTeamShares((attempt || 0) + 1), 1000);
            }
            return;
        }
        // Own roles are re-applied too, NOT skipped: RashomonNarrative resets
        // its per-location tracking every time the student navigates back to
        // a station, so "already local" stops being true on a revisit. The
        // engine's apply is idempotent and records no research data, so the re-apply
        // only restores UI state (timeline ticks + the share button).
        Object.keys(shares).forEach((role) => {
            const info = shares[role] || {};
            const ts = info.at ? Date.parse(info.at) : Date.now();
            rn.applyRemoteShare(role, info.method, isNaN(ts) ? Date.now() : ts);
        });
        this._trackDemoTeammateShares(shares);
        this._refreshShareButton();
    }

    /**
     * The open demo only: the simulated teammates' shares count as the
     * team's. In class each teammate's own device tracks its
     * share; the demo's teammates have no device, so the visitor's tracks
     * theirs, once per role and station (CASES dedupes), and the Scenario
     * Complete card's teamwork score counts the team that took part. Only
     * shares the simulation wrote (by a demo-student-* teammate); real
     * classes never get here.
     * @private
     */
    _trackDemoTeammateShares(shares) {
        if (window.MARSVET_DEMO_SIMULATED_TEAM !== true || !shares) return;
        if (!window.CASES || !this.casesEnabled || typeof window.CASES.trackInfoSharing !== 'function') return;
        const mine = (typeof this._getEffectiveRoles === 'function' && this._getEffectiveRoles()) || [this.currentRole];
        Object.keys(shares).forEach((role) => {
            const info = shares[role] || {};
            if (mine.indexOf(role) !== -1 || !/^demo-student-/.test(String(info.by || ''))) return;
            try {
                window.CASES.trackInfoSharing(role, info.method || 'described_it', `exclusive_${role}`, this.currentLocationIndex || 0);
            } catch (e) { /* a count, never a reason to break the station */ }
        });
    }

    // Repaint the "Mark shared with my team" button as done when every role
    // the student holds is already marked shared at the current location —
    // the button is re-created in its default state on every station render,
    // which read as the share being "reset" after navigating back.
    _refreshShareButton() {
        const btn = document.getElementById('share-info-btn-' + this.currentLocationIndex);
        if (!btn || btn.disabled) return;
        const rn = window.RashomonNarrative;
        if (!rn || !rn.isActive() || typeof rn.isPerspectiveShared !== 'function') return;
        const roles = this._getEffectiveRoles() || [];
        if (roles.length && roles.every((r) => rn.isPerspectiveShared(r))) {
            btn.textContent = window.i18nT('panel.sharedDone', '✓ Shared!');
            btn.style.background = '#1F7A4D';
            btn.style.borderColor = '#15613B';
            btn.disabled = true;
        }
    }

    /**
     * The team block under the scene doorway, drawn by js/briefing-v3.js
     * (MarsBriefingV3.renderStrip): the "Mark shared with my team" button
     * (read, see, then tell: it is no longer under the card) and the four
     * pieces, one tile per role in the station's time order, told or not
     * yet, the student's own marked, with the count ("2 of 4 told"). Called
     * with every render of the station (showRoleActions) and when
     * 'perspective-shared' fires.
     *
     * A seat that reads the role-divided card and has a team gets the block;
     * the shared brief and a guest do not (there is nobody to tell, or
     * nothing private to tell). The tiles are the asymmetric arm's, as the
     * Story Timeline was: the Rashomon engine keeps who has told. A class
     * without an arm gets the button alone, as its card had it. A tile shows
     * the role and a tick and nothing the sharer holds: the block is on every
     * teammate's device, and in the asymmetric arm the piece is the sharer's
     * to say. Only the open demo, whose teammates are simulated and cannot
     * speak, opens a told teammate's tile to the piece.
     */
    renderTimelineAssembly() {
        const strip = window.MarsBriefingV3;
        if (!strip || !this.currentScenario) return;
        const location = this.currentScenario.locations[this.currentLocationIndex];
        const condition = window.ConditionSystem ? window.ConditionSystem.getCondition() : null;
        if (!location || this._sharedInformation(condition)
            || (typeof this._isGuestSolo === 'function' && this._isGuestSolo())) {
            strip.clearStrip();
            return;
        }

        // Timeline assembly is ONLY for AR_ASYMMETRIC condition
        let pieces = null;
        if (window.ConditionSystem && window.ConditionSystem.shouldShowTimelineAssembly()
            && window.RashomonNarrative && window.RashomonNarrative.isActive()) {
            const assembled = window.RashomonNarrative.assemblePerspectives(this.currentLanguage || 'en');
            if (assembled) {
                // PRESENCE, not capacity. The team size decides which roles a
                // paired seat covers when only one of the pair was shared,
                // which is "can the perspective ever arrive?" — a GATE, and gates
                // take presence (js/team-size.js: capacity for scoring, presence
                // for gating). The same question is answered in _rashomonOptions,
                // on the same page, for the same count; the two must agree:
                //
                //   maxSize 4, three joined              capacity 4  forGating 3
                //   maxSize 4, three joined, roster 4    capacity 4  forGating 4
                //   maxSize 4, nobody joined yet         capacity 4  forGating 4
                //
                // A teammate the teacher has rostered still counts. Only a seat
                // nobody was ever assigned to stops being demanded.
                const teamSize = window.TeamSize
                    ? window.TeamSize.forGating(this._rosterMembers(), this.teamId)
                    : (this._getTeamSize ? this._getTeamSize() : 4);
                // Teams of two and three keep the combined-role coverage: a
                // share by the paired seat covers both of its roles.
                const shared = assembled.timeline.map(t => t.role);
                const coveredBySharing = new Set(shared);
                if (window.TeamComposition && (teamSize === 2 || teamSize === 3)) {
                    shared.forEach(role => {
                        window.TeamComposition.getCombinedRoles(role, teamSize).forEach(r => coveredBySharing.add(r));
                    });
                }
                pieces = {
                    order: window.MARSVET_BriefModel.order(location),
                    shared: shared,
                    covered: [...coveredBySharing].filter(r => shared.indexOf(r) === -1),
                    mine: (typeof this._getEffectiveRoles === 'function' && this._getEffectiveRoles()) || [this.currentRole],
                    demo: window.MARSVET_DEMO_SIMULATED_TEAM === true
                };
            }
        }
        strip.renderStrip(this, location, pieces);
    }


    navigateLocation(direction) {
        const newIndex = this.currentLocationIndex + direction;
        if (newIndex >= 0 && newIndex < this.currentScenario.locations.length) {
            this._cancelSubmitReview?.();
            this._flushDraftAutosave();
            // Track navigation
            if (window.LA) {
                window.LA.trackNavigation(
                    this.currentLocationIndex,
                    newIndex,
                    direction > 0 ? 'next' : 'previous'
                );
            }
            this.currentLocationIndex = newIndex;

            // Advance Rashomon Narrative to new location
            if (window.RashomonNarrative && window.RashomonNarrative.isActive()) {
                window.RashomonNarrative.advanceLocation(newIndex);
            }

            this.renderCurrentLocation();
        }
    }

    // Station progress dots between the content and the Previous/Next bar:
    // one pill per location, filled once visited, the current one stretched.
    // Purely decorative wayfinding (aria-hidden) — the buttons remain the
    // accessible navigation.
    _renderLocationDots(scenario) {
        const host = document.getElementById('location-dots');
        if (!host) return;
        const total = scenario && scenario.locations ? scenario.locations.length : 0;
        if (total < 2) { host.innerHTML = ''; host.style.display = 'none'; return; }
        host.style.display = '';
        let html = '';
        for (let i = 0; i < total; i++) {
            let cls = 'ld-dot';
            if (i === this.currentLocationIndex) cls += ' ld-current';
            else if (i < this.currentLocationIndex) cls += ' ld-done';
            html += `<span class="${cls}"></span>`;
        }
        host.innerHTML = html;
    }

    // Swipe left/right anywhere on the AR screen to change station — the
    // gesture mirrors the Previous/Next buttons and respects their disabled
    // state, so it can never navigate somewhere the buttons couldn't.
    _initSwipeNavigation() {
        const host = document.getElementById('ar-screen');
        if (!host || host._swipeNavBound) return;
        host._swipeNavBound = true;
        let startX = 0, startY = 0, startT = 0, tracking = false;
        host.addEventListener('touchstart', (e) => {
            if (e.touches.length !== 1) { tracking = false; return; }
            const t = e.target;
            // Don't hijack touches meant for controls or text entry, or
            // panels that scroll sideways themselves (e.g. vocab chips).
            if (t.closest('button, a, input, textarea, select, [contenteditable]')) { tracking = false; return; }
            let el = t;
            while (el && el !== host) {
                if (el.scrollWidth > el.clientWidth + 4) { tracking = false; return; }
                el = el.parentElement;
            }
            tracking = true;
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
            startT = performance.now();
        }, { passive: true });
        host.addEventListener('touchend', (e) => {
            if (!tracking) return;
            tracking = false;
            const touch = e.changedTouches && e.changedTouches[0];
            if (!touch) return;
            const dx = touch.clientX - startX;
            const dy = touch.clientY - startY;
            // A deliberate horizontal flick: long enough sideways, not a
            // vertical scroll, and quick (slow drags are usually reading).
            if (Math.abs(dx) < 64 || Math.abs(dy) > 48 || performance.now() - startT > 600) return;
            const btn = document.getElementById(dx < 0 ? 'next-location-btn' : 'prev-location-btn');
            if (btn && !btn.disabled) btn.click();
        }, { passive: true });
    }

    // Text-to-Speech DISABLED - Students must read aloud themselves
    speakCurrentContent() {
        // Digital voice removed - students should practice reading aloud
    }

    // Show the student's own AR Finding-Builder observations on the report
    // screen as a read-only reference. Each role logs only its role-visible
    // clues, so the list is naturally role-specific. We deliberately do NOT
    // inject the findings into the measured answer fields: the writing task
    // measures whether the student integrates observations into the report, so
    // auto-writing them would confound that. (Merging all four roles' findings
    // into one shared team report needs cloud team sync — tracked as follow-up.)
    renderSceneObservations() {
        const host = document.getElementById('scene-observations');
        if (!host) return;
        const sid = this.currentScenario && this.currentScenario.id;
        const role = this.currentRole || '';
        const idx = this.currentLocationIndex;
        let findings = [];
        try {
            const raw = localStorage.getItem('marsvet:findings:' + sid + '::' + idx + '::' + role);
            if (raw) {
                const data = JSON.parse(raw);
                const f = (data && data.findings) || {};
                findings = Object.keys(f).map(k => f[k]).filter(x => x && x.text);
            }
        } catch (e) { /* storage unavailable — non-fatal */ }
        if (!findings.length) { host.style.display = 'none'; host.innerHTML = ''; return; }
        const lang = this.currentLanguage || 'en';
        const title = lang === 'el' ? 'Παρατηρήσεις που κατέγραψες στη σκηνή' : 'Observations you logged in the scene';
        const openWriting = document.getElementById('structured-response')?.style.display === 'none';
        const sub = openWriting
            ? (lang === 'el' ? 'Σκέψου ποιος θα διαβάσει το κείμενο και διάλεξε μόνο τις κατάλληλες λεπτομέρειες.'
                : 'Choose only the details that are appropriate for your reader.')
            : (lang === 'el' ? 'Χρησιμοποίησέ τες για να συμπληρώσεις την αναφορά σου.'
                : 'Use the observations to fill in your report below.');
        const rows = findings.map((x) =>
            `<li style="margin: 4px 0; line-height: 1.5;">${this.escapeHTML(x.text)}</li>`).join('');
        host.innerHTML = `
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px; font-weight:700; color:#1B5E3C;">
                <span class="micon micon-clipboard-check" aria-hidden="true"></span> ${this.escapeHTML(title)}
            </div>
            <ol style="margin: 0 0 8px 20px; padding: 0; color:#121A24; font-size: 0.92em;">${rows}</ol>
            <div style="font-size: 0.82em; color:#5b6470;">${this.escapeHTML(sub)}</div>`;
        host.style.display = '';
    }

    // ── Week 0 training guide ───────────────────────────────────────────────
    // A numbered "how the session works" strip pinned above the role
    // briefing, rendered ONLY for practice scenarios (scenario.practice).
    // Week 0 exists to teach the app's loop; the real weeks assume it.
    _renderTrainingGuide(scenario) {
        const host = document.getElementById('ar-content');
        const prior = document.getElementById('training-guide');
        if (!host) return;
        if (!scenario || scenario.practice !== true) { if (prior) prior.remove(); return; }

        const t = (k, f) => (window.i18nT ? window.i18nT(k, f) : f);
        // The last step names the Critic in every team: four roles operate
        // in every team of two, three or four (a team of two holds the Critic
        // with the Recorder), so the step no longer has a Critic-less variant.
        // Steps 1 and 3 name UI that only the asymmetric briefing card has
        // (the “Your job” tab, the share button); in the symmetric condition
        // every role reads the same brief, so those steps get neutral wording.
        // Must mirror the briefing dispatch in showRoleActions exactly, which
        // is why both call _sharedInformation: an arm other than AR_SYMMETRIC
        // renders the ASYMMETRIC card, and so does a null/unassigned
        // condition unless the class's Information setting is Shared, so the
        // guide has to describe that UI (isAsymmetric() is false for null and
        // would describe chrome the student doesn't have).
        //
        // The guide renders on practice scenarios only, and _sharedInformation
        // answers shared for every practice scenario in every arm (the
        // training scenario is identical across conditions), so every arm
        // reads the same, shared-brief wording.
        const _guideCond = (window.ConditionSystem
            && typeof window.ConditionSystem.getCondition === 'function')
            ? window.ConditionSystem.getCondition() : null;
        const asym = !this._sharedInformation(_guideCond);
        const steps = [
            ['micon-book-open-text', asym
                ? t('train.s1', 'Read your card below. It is different for every role, on purpose')
                : t('train.s1.sym', 'Everyone sees all four report pieces below; read yours aloud when it is your turn')],
            ['micon-camera',         t('train.s2', 'Open AR View and tap each numbered circle. Make the call, choose a word in the Finding Builder, then record the finding.')],
            ['micon-mic',            asym
                ? t('train.s3', 'Tell the team what your report piece says, then press “Mark shared with my team”')
                : t('train.s3.sym', 'Talk through what you observed with your team before writing')],
            ['micon-square-pen',     t('train.s4', 'The Recorder types the form — everyone else watches it fill in live')],
            ['micon-circle-check',   t('train.s5', 'The Critic checks every field, then the Recorder submits')]
        ];
        // Once per station list: in the demo and in a class
        // without a research arm the box is in full at the first station and one
        // folded line after it; a study class keeps it at every station.
        const folded = this.currentLocationIndex > 0
            && typeof this._hasResearchArm === 'function' && !this._hasResearchArm();
        const title = this.escapeHTML(t('train.title', 'Training mission — how the session works'));
        const list = '<ol>'
            + steps.map(([icon, txt]) =>
                '<li><span class="micon ' + icon + '" aria-hidden="true"></span><span>' + this.escapeHTML(txt) + '</span></li>').join('')
            + '</ol>';
        const wanted = folded ? 'DETAILS' : 'DIV';
        const keep = prior && String(prior.tagName || 'DIV').toUpperCase() === wanted;
        if (prior && !keep) prior.remove();
        const box = keep ? prior : document.createElement(folded ? 'details' : 'div');
        box.id = 'training-guide';
        box.className = folded ? 'training-guide training-guide--folded' : 'training-guide';
        box.innerHTML = folded
            ? '<summary class="training-guide-title"><span class="micon micon-compass" aria-hidden="true"></span> ' + title + '</summary>' + list
            : '<div class="training-guide-title"><span class="micon micon-compass" aria-hidden="true"></span> ' + title + '</div>' + list;
        if (!keep) host.insertBefore(box, host.firstChild);
    }

    /**
     * Where the student's own role card sits on the station page: first, in
     * every class, right under the station line (and the training guide on
     * Week 0), before the scene doorway, the team block and the words.
     *
     * The card comes first in the demo and in a class without a
     * research arm. The station page (briefing-v3, seam BRIEF-V3) is one
     * page for every class, so the card is first there too. index.html
     * already holds the card in its column (#bv3-main); this puts it back if
     * anything moved it.
     * @private
     */
    _placeRoleCard() {
        const actions = document.getElementById('role-actions');
        const content = document.getElementById('ar-content');
        if (!actions || !content) return;
        const main = document.getElementById('bv3-main');
        if (main && content.contains(main)) {
            if (main.firstElementChild !== actions) main.insertBefore(actions, main.firstChild);
        } else {
            const line = document.getElementById('scenario-panel');
            const guide = document.getElementById('training-guide');
            const after = (line && line.parentNode === content) ? line
                : ((guide && guide.parentNode === content) ? guide : null);
            const before = after ? after.nextSibling : content.firstChild;
            if (before !== actions) content.insertBefore(actions, before);
        }
        actions.classList.add('role-actions--first');
    }

    /**
     * A role's piece worded for the whole team, for the shared brief in the
     * demo and in a class without a research arm. The pieces
     * speak to their holder ("Your torn piece of the calibration report
     * reads: … Share this with your team."), which is right on the holder's
     * own card and wrong on a page that every role reads, under the heading
     * "Navigator info". The opening loses its "Your" and the closing line
     * goes; the piece itself is the same. The study's shared arm keeps the
     * words it had.
     * @private
     */
    static _teamWordedPiece(text) {
        return String(text || '')
            .replace(/\n\s*\n\s*(Share this with your team\.|Μοιραστείτε το με την ομάδα σας\.|Μοιράσου το με την ομάδα σου\.)\s*$/, '')
            .replace(/^Your torn piece of /, 'The torn piece of ')
            .replace(/^Το κομμάτι (.+?) σας γράφει:/, 'Το κομμάτι $1 γράφει:')
            .trim();
    }

    // Writing Task
    // ── Recorder-only writing ───────────────────────────────────────────────
    // The team's written response is the Recorder's deliverable. Other roles
    // share their (asymmetric) findings verbally / via the contribution buttons,
    // but they do NOT type or submit the response — only the Recorder does.
    // Enforced in the UI (read-only response surfaces for non-recorders) and in
    // submitWritingTask (non-recorders advance without submitting).

    // Is the current student allowed to type/submit the team response?
    _isDesignatedWriter(station = this.currentLocationIndex) {
        if (!this.currentRole) return true;             // no role assigned → don't block (degenerate/solo)
        // No team channel at all (no id AND no code) → a true solo session
        // (e.g. the guest path): there is no Recorder to wait for, so any
        // role writes. Mirrors the decision gate's `if (!teamId) allow`.
        if (this._teamChannelKey() === 'noteam') return true;
        // The end hands in for the teammate in the seat (_readReportAtTheEnd).
        if (this._atTheEnd && this.currentScenario
            && this._atTheEnd.forTheSeat.has(this._teamDraftIdFor(this.currentScenario.id, station))) return true;
        // EFFECTIVE roles, not just the picked one: in a 2-member team the
        // Critic is merged into the Recorder (TeamComposition.seatsFor),
        // so the critic-picker IS the acting Recorder. Checking only
        // currentRole told that student in the briefing "you hold Recorder"
        // while the writing form stayed locked (or vice versa).
        try {
            const roles = (typeof this._getEffectiveRoles === 'function')
                ? (this._getEffectiveRoles() || [this.currentRole])
                : [this.currentRole];
            // The Recorder's seat (js/recorder-seat.js): once the scenario's
            // record hands this station's seat to a teammate because the Recorder is
            // not there, that teammate writes, and a Recorder whose phone comes back
            // watches like everyone else.
            const seat = this._seatHolder(station);
            if (seat && seat !== 'recorder') return roles.indexOf(seat) !== -1;
            return roles.indexOf('recorder') !== -1;
        } catch (e) {
            return this.currentRole === 'recorder';
        }
    }

    /** One line with the pen icon, built as nodes (no markup from text). @private */
    _penLine(text, css) {
        const row = document.createElement('div');
        row.style.cssText = css;
        const icon = document.createElement('span');
        icon.className = 'micon micon-square-pen';
        icon.setAttribute('aria-hidden', 'true');
        const words = document.createElement('span');
        words.textContent = text;
        // Running text is justified: on a phone the line wraps.
        words.style.textAlign = 'justify';
        row.appendChild(icon);
        row.appendChild(words);
        return row;
    }

    /**
     * The writer of a class team who is not taking part in the research: the
     * report from their device is refused (SessionLock), so nothing they
     * submit reaches the team or the teacher. @private
     */
    _writerNotInResearch() {
        return !!this.teamId && this._teamChannelKey() !== 'noteam'
            && this._collectionWithdrawn() && this._isDesignatedWriter();
    }

    /**
     * At the lesson's end, reopen the writing page on the station's saved
     * draft so the end's capture (session-timer.js autoSubmitWriting) can
     * send it. After a pause and Unlock the team is taken back to the
     * station page, and a fully drafted report stayed there unsent at End:
     * the capture read only an open writing page (Codex QA on ff6500c).
     *
     * Only the station's own saved draft (responses[scenario][scenario-locN]),
     * never another station's text; only on the device that writes, in the
     * research; only when the draft holds real content and nothing for the
     * station was sent yet. Quiet: no reading time, no writing start.
     * @returns {boolean} whether the page is open on such a draft
     * @private
     */
    _openSavedReportForCapture() {
        try {
            // Not on the lesson's station in memory (back from the AR view,
            // a reload, browser Back to Team Setup): the station the device
            // was at, from its own record of it, and only for the lesson that
            // is ending (_captureAtLessonEnd, _restoreStationForCapture).
            const late = this._openedAfterTheLesson();
            if (!this._restoreStationForCapture(!late)) return false;
            const scen = this.currentScenario;
            const loc = scen && scen.locations && scen.locations[this.currentLocationIndex];
            if (!loc || !loc.writingTask) return false;
            if (this._revisionReadOnly() || this._isScenarioCompleted(scen.id)) return false;
            if (!this._isDesignatedWriter() || this._writerNotInResearch()) return false;
            if (typeof this._outsideTheLesson === 'function' && this._outsideTheLesson()) return false;
            const saved = (this.responses && this.responses[scen.id]) || {};
            const key = scen.id + '-loc' + this.currentLocationIndex;
            const text = String(saved[key] || '');
            if (!text || !this._hasRealWrittenContent(text, saved[key + '__structured'] || null)) return false;
            if (this._stationReportSent()) return false;
            if (late) this._restoreStationForCapture();   // a report to hand in: logged after all
            this._openingForCapture = true;
            try { this.showWritingTask(); } finally { this._openingForCapture = false; }
            const screen = document.getElementById('writing-screen');
            return !!(screen && screen.classList && screen.classList.contains('active'));
        } catch (e) { return false; }
    }

    /**
     * The lesson's end hands in the station's report however the Recorder
     * left it. Codex QA on ff6500c and 81b3c3d: the end captured only the
     * writing page or the station page in a running lesson; the AR view
     * (the AR page sends the student back to the app at End, where the
     * clock had not restarted), a reload of the writing page and browser
     * Back to Team Setup ("Continue where you left off") all left a filled
     * draft unsent while the page said the work was saved.
     *
     * One-shot (warnings.expiredShown). Not gated on a running clock. The
     * station comes from memory, or from the device's own record of it,
     * only for the ending lesson's scenario (`lockedDoc.scenarioId`).
     * @private
     */
    _captureAtLessonEnd(reason, lockedDoc) {
        const t = window.SessionTimer;
        if (!t || !t.warnings || t.warnings.expiredShown || typeof t.handleExpiration !== 'function') return;
        this._endingLessonScenarioId = (lockedDoc && lockedDoc.scenarioId) || null;
        // A page loaded in the pause has the lesson from its record alone.
        if (!this._liveSession && lockedDoc && lockedDoc.sessionId) this._liveSession = lockedDoc;
        try { t.handleExpiration(reason); } finally { this._endingLessonScenarioId = null; }
    }

    /**
     * The end hands the reports in: the one of the station on screen
     * (`capture`, session-timer.js autoSubmitWriting), then those left open
     * at other stations (_handInReportsLeftOpen).
     *
     * At once from the Recorder's phone, in touch all along: its copy is the
     * team's report. Any other device that may hand one in asks the server
     * first, for 10 s at most: one that may not know who holds the station's
     * seat (dark or offline until now, or its page has only just opened), the
     * teammate the seat passed to, who may hold no copy, or whose phone may
     * wake long after the end, and a writer whose words still wait for the
     * team's draft (_holdDraftUntil). What the record says decides
     * (_readReportAtTheEnd).
     *
     * A Recorder's phone woken after the lesson handed in its own, older copy
     * over the report of the teammate in the seat, or over what the Recorder
     * had gone on with on a tablet; and a teammate who had taken the seat in
     * the AR view handed in nothing. The Recorder whose seat passed is there
     * for a teammate whose phone died too: a report still not sent 8 s after
     * goes from theirs.
     * @returns {Promise|undefined} where it asks first: done with it
     * @private
     */
    _handInAtTheEnd(capture) {
        const seat = window.MARSVET_RecorderSeat;
        const asking = !!seat && typeof seat.unsure === 'function' && this._restoreStationForCapture(false);
        const here = this.currentLocationIndex || 0;
        const left = asking ? this._reportsLeftOpen() : [];
        const wasRecorder = asking && !this._collectionWithdrawn() && this._getEffectiveRoles().indexOf('recorder') !== -1;
        const words = asking && this._teamDraftComing && this._teamDraftComing.words ? this._teamDraftComing.over : null;
        const asks = (i) => asking && (seat.unsure(i) || (i === here && !!words)
            || ((this._seatHolder(i) || 'recorder') !== 'recorder' && (wasRecorder || this._isDesignatedWriter(i))));
        const waits = asks(here);
        if (!waits) capture();
        if (!waits && !left.some(asks)) { this._handInReportsLeftOpen(); return; }
        const live = this._liveSession;
        const lesson = this._endingLessonScenarioId;
        const after = (ms) => new Promise((go) => setTimeout(go, ms));
        const theirs = wasRecorder ? after(8000) : null;
        this._atTheEnd = { sent: new Set(), forTheSeat: new Set() };
        const read = Promise.all([seat.whenRead(8000), words]).then(() => Promise.all(
            (waits ? [here] : []).concat(left).map((i) => this._readReportAtTheEnd(i, theirs))));
        return Promise.race([read, after(10000)]).catch(() => { /* by what the device knows */ }).then(() => {
            if (this._liveSession !== live) return;   // the class goes on, and its end hands in
            this._endingLessonScenarioId = lesson;
            if (waits) capture();
            this._handInReportsLeftOpen();
        }).catch((e) => console.warn('[Writing] the end did not hand the report in:', e)).then(() => {
            this._endingLessonScenarioId = null;
            this._atTheEnd = null;
            this._runDeferredRoleRekey();
        });
    }

    /**
     * What the server's record says of a station's report as the lesson ends.
     * Sent, by another device or by the team itself, it stays as it is
     * (_endCaptureTakenElsewhere), unless it was sent in an earlier lesson and
     * opened again here since, or the teammate in the seat wrote more than the
     * device that sent it had. Else the newer of the team's draft and the
     * device's copy goes (_recoverDraftFromTeam); without an answer, the
     * writer's own copy.
     * @param {number} loc the station
     * @param {Promise|null} theirs on the Recorder's phone, the time the
     *   teammate in the seat has to hand their report in
     * @private
     */
    async _readReportAtTheEnd(loc, theirs) {
        const end = this._atTheEnd;
        const scen = this.currentScenario.id;
        const docId = this._teamDraftIdFor(scen, loc);
        const writes = this._isDesignatedWriter(loc);
        if (!writes && !theirs) return;            // a teammate's page: nothing of theirs goes
        if (!writes) await theirs;
        // A phone just woken has its network a moment later.
        const ask = () => this._readTeamDraft(scen, loc, true).catch(() => new Promise((go) => setTimeout(go, 1000))
            .then(() => (this._atTheEnd === end ? ask() : undefined)));
        const data = await ask();
        if (data === undefined) return;
        const start = Number(this._liveSession && this._liveSession.liveStartTimeMs) || 0;
        const sentAt = data && data.submitted === true ? Number(data.submittedAt) || 1 : 0;
        if (this._teamSentItself(this._writingSubmitKeyFor(scen, loc))
            || (sentAt && (sentAt >= start || !this._openedAgainHere(docId)))) {
            const own = (this.responses && this.responses[scen]) || {};
            const key = scen + '-loc' + loc;
            if (sentAt && writes && (this._seatHolder(loc) || 'recorder') !== 'recorder' && this._writtenInTheLesson(loc)
                && !this._sameAnswers(data, own[key], own[key + '__structured'])) return;
            end.sent.add(docId);
            if (sentAt && !this._reportReceipt(docId)) this._noteReportSentElsewhere(docId, sentAt);
            return;
        }
        if (!writes) end.forTheSeat.add(docId);
        await this._recoverDraftFromTeam({ loc, intoForm: true });
    }

    /**
     * Does the team's record hold the same answers? A slip's are compared
     * blank by blank: its text is in the language of the phone that sent it.
     * @private
     */
    _sameAnswers(record, text, stash) {
        const flat = (s) => JSON.stringify([s.fields.map((v) => String(v || '')), (s.checks || []).map(Boolean)]);
        if (stash && Array.isArray(stash.fields) && Array.isArray(record.fields)) return flat(stash) === flat(record);
        return String(record.text || '') === String(text || '').slice(0, 48000);
    }

    /** Does the device hold a copy of a station's report from the running lesson: typed, or the team's, taken over? @private */
    _writtenInTheLesson(loc) {
        const start = Number(this._liveSession && this._liveSession.liveStartTimeMs) || Infinity;
        const scen = this.currentScenario.id;
        return this._responseSavedAt(scen, scen + '-loc' + loc) >= start;
    }

    /**
     * The other stations of the scenario whose report was written in on this
     * device in the lesson and is not sent.
     * @private
     */
    _reportsLeftOpen() {
        const scen = this.currentScenario;
        if (!this._liveSession || !this._liveSession.sessionId || !scen) return [];
        return (scen.locations || []).map((loc, i) => i).filter((i) => i !== (this.currentLocationIndex || 0)
            && !this._stationReportSent(i)
            && (this._openedAgainHere(this._teamDraftIdFor(scen.id, i)) || this._writtenInTheLesson(i)));
    }

    /**
     * The reports of other stations written in in the lesson
     * (_reportsLeftOpen), handed in by its end. The capture takes the station
     * the device is at. A report left unsent on the way to another station
     * stayed a draft: Next waits for it, but the station pages behind it are
     * open, and so are all of them in a later lesson, where the writer had
     * opened it again (_reopenReportFromEarlierLesson).
     * After the capture (session-timer.js handleExpiration), and in its way.
     *
     * The send itself is called, and not submitWritingTask: the capture of the
     * station on screen still holds that guard. An automatic send waits for
     * nothing, so each is over before the next begins, and no station already
     * sent comes this far (_openSavedReportForCapture).
     * @private
     */
    _handInReportsLeftOpen() {
        try {
            if (!this._restoreStationForCapture(false)) return;
            const here = this.currentLocationIndex || 0;
            const left = this._reportsLeftOpen();
            if (!left.length) return;
            const screen = (document.querySelector('.screen.active') || {}).id;
            this._flushDraftPublish();
            try {
                for (const i of left) {
                    this.currentLocationIndex = i;
                    if (this._otherTabWritingHere() || this._endCaptureTakenElsewhere()
                        || !this._openSavedReportForCapture() || !this._takeEndCapture()) continue;
                    this._submitWritingTaskInner(true)
                        .catch((e) => console.warn('[Writing] a station left open was not handed in:', e));
                }
            } finally {
                // Back to the station and the page the student was at.
                this.currentLocationIndex = here;
                if (screen === 'writing-screen') {
                    this._openingForCapture = true;
                    try { this.showWritingTask(); } finally { this._openingForCapture = false; }
                } else {
                    this._enterSeat(false);
                    if (screen) this.showScreen(screen);
                }
            }
        } catch (e) { console.warn('[Writing] the stations left open were not handed in:', e); }
    }

    /**
     * Put the device on the station whose report the end may send: the one
     * in memory, or the one its record names (marsvet-active-scenario),
     * never another lesson's. The role is the device's, or the one that
     * record kept for the station. Starts the analytics session for it when
     * none runs, so the report's writing_submission reaches Grading (as the
     * finalize rescue arms it).
     * @param {boolean} [sends] false: the caller only asks, and starts none. A
     *   second tab, on Team Setup, would record a session without any work.
     * @returns {boolean} whether there is such a station
     * @private
     */
    _restoreStationForCapture(sends = true) {
        const lesson = this._endingLessonScenarioId;
        const saved = this._readActiveScenario();
        const away = !this.currentScenario || (lesson && this.currentScenario.id !== lesson);
        if (away) {
            if (!saved || (lesson && saved.scenarioId !== lesson)) return false;
            const scen = this._scenarioDataById(saved.scenarioId);
            if (!scen || !Array.isArray(scen.locations)) return false;
            this.currentScenario = scen;
            this.currentLocationIndex = Math.max(0, Math.min(scen.locations.length - 1, Number(saved.locationIndex) || 0));
        }
        if (lesson && this.currentScenario.id !== lesson) return false;
        if (!this.currentRole && saved && saved.scenarioId === this.currentScenario.id && saved.role) {
            this.currentRole = saved.role;
        }
        if (!this.currentRole) return false;   // no role, no writer: nothing is sent
        // Whom the station's seat names, as the device last read it: the
        // waiting room, which a pause can bring up, leaves the seat.
        if (away || !this._seatHolder()) this._enterSeat(false);
        if (!sends) return true;
        try {
            if (window.LA && !window.LA.isActive && this.teamName &&
                typeof window.LA.trackSessionStart === 'function') {
                window.LA.trackSessionStart(this.teamName, this.currentRole, this.currentScenario.id,
                    this.currentSpecialization, window.ConditionSystem ? window.ConditionSystem.getCondition() : null);
            }
        } catch (e) { /* the team draft still records the report */ }
        return true;
    }

    /**
     * Does the form being broadcast hold nothing the team wrote? The
     * template's blanks all empty and no box ticked, or the free-writing
     * box empty.
     * @private
     */
    _formHoldsNoWork(fields, checks, text) {
        if (Array.isArray(fields)) {
            return !fields.some((v) => String(v || '').trim())
                && !(Array.isArray(checks) && checks.some(Boolean));
        }
        return !String(text || '').trim();
    }

    /**
     * The team's draft document of a station, read once and shared for a few
     * seconds by everything that asks while a page opens (the broadcast
     * check, the restore on the station page and on the writing page).
     * Resolves with its data, or null when there is none; rejects when the
     * read fails. `now`: from the server, whatever was read a moment ago (the
     * lesson's end, _readReportAtTheEnd).
     * @private
     */
    _readTeamDraft(scenarioId, locationIndex, now = false) {
        const db = this._getDb();
        if (!db) return Promise.reject(new Error('no-db'));
        const id = this._teamDraftIdFor(scenarioId, locationIndex);
        if (!this._teamDraftReads) this._teamDraftReads = {};
        const hit = this._teamDraftReads[id];
        if (hit && !now && Date.now() - hit.at < 3000) return hit.read;
        const read = db.collection('teamDrafts').doc(id).get(now ? { source: 'server' } : undefined)
            .then((snap) => ((snap && snap.exists) ? (snap.data() || {}) : null));
        this._teamDraftReads[id] = { at: Date.now(), read };
        read.catch(() => { if (this._teamDraftReads[id] && this._teamDraftReads[id].read === read) delete this._teamDraftReads[id]; });
        return read;
    }

    /**
     * Has the team's draft for the station on screen been written at all?
     * An empty one counts: answers taken out by the writer are the team's
     * draft too (Codex QA on 9a5aa64). Fails safe: a read that cannot be
     * made counts as yes, so nothing goes out over the team's draft on a
     * guess.
     * @returns {Promise<boolean>}
     * @private
     */
    _teamDraftWritten() {
        const scen = this.currentScenario;
        if (!scen) return Promise.resolve(true);
        return this._readTeamDraft(scen.id, this.currentLocationIndex || 0).then((d) => !!d).catch(() => true);
    }

    /**
     * When the device last saved a station's draft (saveDraft), or took it
     * from the team's draft: the time the two copies are compared by.
     * Kept beside the drafts (marsvet-response-times), not in them, so
     * nothing that reads the drafts meets a new key. 0 when unknown.
     * @private
     */
    _responseSavedAt(scenarioId, key) {
        if (!this._responseTimes) {
            try { this._responseTimes = JSON.parse(localStorage.getItem('marsvet-response-times') || '{}') || {}; } catch (e) { this._responseTimes = {}; }
        }
        const t = this._responseTimes[scenarioId] && this._responseTimes[scenarioId][key];
        return Number(t) || 0;
    }

    /** @private */
    _noteResponseSaved(scenarioId, key, at) {
        this._responseSavedAt(scenarioId, key);   // loads the map
        if (!this._responseTimes[scenarioId]) this._responseTimes[scenarioId] = {};
        this._responseTimes[scenarioId][key] = Number(at) || Date.now();
        try { localStorage.setItem('marsvet-response-times', JSON.stringify(this._responseTimes)); } catch (e) { /* the memory copy serves this page */ }
    }

    /**
     * Put the team's draft for a station on the writer's device when the
     * device's own copy holds none, or an older one. Codex QA on 81b3c3d and
     * 9a5aa64: a reload within a second of typing left the phone with no copy
     * (End from Team Setup then sent nothing) or with the version before the
     * last edit, which then replaced the newer shared answer on reopening
     * and at End.
     *
     * Newer is by time: the device's last save of the station's draft
     * (_responseSavedAt) against the draft's `updatedAt`. A copy kept before
     * save times were recorded stays the device's.
     *
     * The report the team sent comes with its answers too, to whichever
     * device writes: on another tablet, or for the teammate in the
     * Recorder's seat, the form came up blank, and the first answer typed
     * there replaced the team's report, in a second lesson with the scenario
     * above all. It counts as sent there as on the device that sent it
     * (_reopenReportFromEarlierLesson). So it does, in a later lesson, on a
     * teammate's device: Next stayed closed there at a station whose report
     * the earlier lesson's end had handed in.
     *
     * Answers only for the device that writes, in the research, on the
     * lesson's station, never from another station's or scenario's draft, and
     * never over anything typed since the writing page opened. A writer who
     * types while the draft is still being read keeps what they typed, and
     * the rest of the form follows the draft (_joinTeamAnswers); nothing goes
     * out before that (_sendDraftNow). On Team Setup (`opts.station`, the
     * station the device recorded) only for the Recorder's own record of it,
     * and only a draft that was not sent.
     *
     * Saves the answers as the device's draft, so the end's capture hands
     * them in; with `intoForm` the open, untouched writing page shows them.
     * `loc`: a station of the scenario, the one on screen by default.
     * @param {{intoForm?: boolean, loc?: number, station?: {scenarioId: string, locationIndex: number, role?: string}}} [opts]
     * @returns {Promise<boolean>} whether the device's draft was replaced
     * @private
     */
    _recoverDraftFromTeam(opts = {}) {
        const st = opts.station || null;
        const scenId = st ? st.scenarioId : (this.currentScenario && this.currentScenario.id);
        if (!scenId) return Promise.resolve(false);
        const loc = Number(st ? st.locationIndex : (opts.loc === undefined ? this.currentLocationIndex : opts.loc)) || 0;
        const key = scenId + '-loc' + loc;
        const at = scenId + '__loc' + loc;   // _draftLocationKey's shape
        const onScreen = () => this._draftLocationKey() === at;
        const docId = this._teamDraftIdFor(scenId, loc);
        let lessonStart = 0;
        let writes = true;
        const own = () => {
            const held = (this.responses && this.responses[scenId]) || {};
            // A teammate's report, kept as its text and word count once it
            // was accepted (_onPendingSubmissionFinalized), is no draft of
            // this device's.
            const theirs = held[key + '__userWords'] !== undefined && !this._responseSavedAt(scenId, key);
            return { text: theirs ? '' : held[key], stash: held[key + '__structured'] || null };
        };
        const ownHas = () => { const o = own(); return this._hasRealWrittenContent(o.text, o.stash); };
        const intoForm = (got) => (opts.intoForm && this._fillFormFromOwnCopy(at)) || got;
        // Typed into the station's form since the report opened. The form stays
        // as the student leaves for another station, until the next one opens.
        const typed = () => !!(!st && this._editedSinceOpen && this.currentScenario && this._formStation === at);
        // What the form opened with.
        const base = { ...own(), at: this._responseSavedAt(scenId, key) };
        if (ownHas() && !base.at) return Promise.resolve(false);
        try {
            if (this._revisionReadOnly()) return Promise.resolve(false);
            if (this._teamChannelKey() === 'noteam') return Promise.resolve(false);
            if (st) {
                if (this._collectionWithdrawn()) return Promise.resolve(false);
                if ((st.role || this.currentRole) !== 'recorder') return Promise.resolve(false);
                if (this._reportReceipt(docId)) return Promise.resolve(false);
                const lesson = this._lessonScenarioId();
                if (lesson && lesson !== scenId) return Promise.resolve(false);
            } else if (this._outsideTheLesson() || this._isScenarioCompleted(scenId)) return Promise.resolve(false);
        } catch (e) { return Promise.resolve(false); }
        const read = (st ? Promise.resolve() : this._whenTeamRead()).then(() => {
            if (st) return this._readTeamDraft(scenId, loc);
            if (!this.currentScenario || this.currentScenario.id !== scenId) return null;
            lessonStart = Number(this._liveSession && this._liveSession.liveStartTimeMs) || 0;
            writes = !this._collectionWithdrawn() && this._isDesignatedWriter(loc);
            return (writes || (lessonStart && !this._reportReceipt(docId))) ? this._readTeamDraft(scenId, loc) : null;
        }).then((data) => {
            if (!data) return false;
            if (data.scenarioId && data.scenarioId !== scenId) return false;
            if ((data.locationIndex ?? 0) !== loc) return false;
            const fields = Array.isArray(data.fields) ? data.fields.map((v) => String(v || '')) : null;
            const checks = Array.isArray(data.checks) ? data.checks.map(Boolean) : [];
            const text = String(data.text || '');
            const stash = fields ? { fields, checks, fieldCount: fields.length, checkCount: checks.length } : null;
            const teamAt = Number(data.updatedAt) || 0;
            const receipt = st ? 0 : this._reportReceipt(docId);
            const sentAt = data.submitted === true ? Number(data.submittedAt) || 0 : 0;
            // Not sent by the team itself, it was handed in by the end of a
            // lesson before the running one, whatever the clock of the phone
            // that handed it in says.
            const since = (sentAt && lessonStart && this._teamSentItself(this._writingSubmitKeyFor(scenId, loc)) === false)
                ? Math.min(sentAt, lessonStart - 1) : sentAt;
            if (!writes) {
                if (since && since < lessonStart) this._noteReportSentElsewhere(docId, since);
                return false;
            }
            if (data.submitted === true) {
                if (st || !sentAt) return false;
                if (!this._teamReports) this._teamReports = new Map();
                this._teamReports.set(docId, { text, fields, checks });
                // A report sent before its blanks were kept with it (until 23
                // Dec 2026): its text cannot fill the form.
                const station = this.currentScenario && this.currentScenario.locations && this.currentScenario.locations[loc];
                if (!stash && station && this._reportInputMode(station, loc, data) === 'structured') return false;
            } else if (!st && this._stationReportSent(loc) && !(receipt > 1 && teamAt > receipt)) {
                // Sent from this device, sent it stays, unless the team has
                // written on in it since, on another device.
                return false;
            }
            // Sent, it counts as sent here too. A receipt that repeats the
            // record's time was noted from it, before the lesson was known.
            // Not one the writer has opened again in the running lesson.
            const noteSent = () => {
                if (!sentAt || (receipt && receipt !== sentAt)) return;
                if (since < lessonStart && this._openedAgainHere(docId)) return;
                this._noteReportSentElsewhere(docId, since);
            };
            // Does it hold what the form had opened without? Asked for twice
            // (the station page, then the report), it is taken once.
            const had = this._hasRealWrittenContent(base.text, base.stash);
            const same = had && String(base.text || '') === text;
            const without = !same && (had ? teamAt > base.at : this._hasRealWrittenContent(text, stash));
            const draft = docId + '@' + teamAt;
            if (!this._joinedDrafts) this._joinedDrafts = new Set();
            if (typed()) {
                if (same || without) noteSent();
                if (!without || this._joinedDrafts.has(draft)) return false;
                this._joinedDrafts.add(draft);
                return this._joinTeamAnswers(base, text, stash, key);
            }
            if (ownHas()) {
                const ownAt = this._responseSavedAt(scenId, key);
                if (ownAt && String(own().text || '') === text) { noteSent(); return false; }   // the same answers
                if (!ownAt || !(teamAt > ownAt)) {                      // the device's copy is as new
                    // Typed before the draft came, and another station's form
                    // is open by now: the answers join the report as it opens
                    // again (showWritingTask).
                    if (!st && without && ownAt > base.at && !this._joinedDrafts.has(draft)) {
                        this._joinedDrafts.add(draft);
                        if (!this._lateDrafts) this._lateDrafts = new Map();
                        this._lateDrafts.set(docId, { base, text, stash });
                    }
                    return false;
                }
                // A newer team draft with answers taken out, or all of them,
                // is the writer's deletion and wins: only typing empties the
                // team's draft, as a form nobody typed into never goes out
                // over it (_sendDraftNow). Codex QA on 9a5aa64.
            } else if (!this._hasRealWrittenContent(text, stash)) {
                return false;                                           // nothing on either side
            }
            if (!this.responses[scenId]) this.responses[scenId] = {};
            this.responses[scenId][key] = text;
            if (stash) this.responses[scenId][key + '__structured'] = stash;
            else delete this.responses[scenId][key + '__structured'];
            delete this.responses[scenId][key + '__userWords'];   // counted from the answers now
            try { localStorage.setItem('marsvet-responses', JSON.stringify(this.responses)); } catch (e) { /* the memory copy serves the end */ }
            this._noteResponseSaved(scenId, key, teamAt || Date.now());
            if (!sentAt && receipt) this._forgetReportSent(scenId, loc);
            noteSent();
            return true;
        }).catch(() => false).then(intoForm).then((got) => {
            // Typed into before it was known that an earlier lesson's end had
            // handed the report in: it opens again now, and the words go out.
            if (typed() && onScreen() && this._reopenReportFromEarlierLesson()) this._publishDraft();
            return got;
        });
        if (!st && onScreen()) this._holdDraftUntil(read, at);
        return read;
    }

    /**
     * What is typed while the team's draft is being read goes out once it is
     * (_sendDraftNow asks), or after half a minute without an answer. Submit
     * and the lesson's end wait for it too (`over`), for a shorter time.
     * @private
     */
    _holdDraftUntil(read, at) {
        const coming = { at, words: false };
        coming.over = new Promise((done) => {
            const go = () => {
                clearTimeout(limit);
                if (this._teamDraftComing === coming) this._teamDraftComing = null;
                if (coming.words && this._draftLocationKey() === at) this._sendDraftNow();
                done();
            };
            const limit = setTimeout(go, 30000);
            read.then(go);
        });
        this._teamDraftComing = coming;
    }

    /**
     * Submit, pressed while the team's draft is still being read, waits for
     * it, 5 s at most: the report went for good with nothing but the words
     * typed since the page had opened. The lesson's end calls it off, as it
     * does a review left open (submitWritingTask), and hands the report in.
     * @returns {Promise<boolean>} whether to go on with the submit
     * @private
     */
    async _waitForTeamDraft() {
        const coming = this._teamDraftComing;
        const goesOn = await new Promise((done) => {
            this._cancelSubmitReview = () => done(false);
            setTimeout(() => done(true), 5000);
            coming.over.then(() => done(true));
        });
        this._cancelSubmitReview = null;
        return goesOn && coming.at === this._draftLocationKey();
    }

    /**
     * The team's draft came after the writer had begun to type, on another
     * tablet or a slow connection: what they typed stays, every blank and
     * every question they have not touched since the report opened follows the
     * draft, and so does a free text around what they typed (_typedInto).
     * The first word typed there replaced all of it.
     * @param {{text?: string, stash?: Object}} base what the form opened with
     * @param {string} key the station's, in the device's responses
     * @returns {boolean} whether the form took the team's answers
     * @private
     */
    _joinTeamAnswers(base, text, stash, key) {
        const structured = document.getElementById('structured-response');
        if (structured && structured.style.display !== 'none') {
            const inputs = Array.from(structured.querySelectorAll('input.template-field'));
            const boxes = Array.from(structured.querySelectorAll('input[type="checkbox"]'));
            const fits = (s) => !!s && Array.isArray(s.fields) && Array.isArray(s.checks)
                && s.fields.length === inputs.length && s.checks.length === boxes.length;
            if (!fits(stash)) return false;
            const was = fits(base.stash) ? base.stash : { fields: [], checks: [] };
            inputs.forEach((inp, i) => { if (inp.value === (was.fields[i] || '')) inp.value = stash.fields[i]; });
            // The boxes of one question go together.
            const question = (box, i) => box.dataset.group || i;
            const touched = new Set(boxes.map((box, i) => (box.checked !== !!was.checks[i] ? question(box, i) : null)));
            boxes.forEach((box, i) => { if (!touched.has(question(box, i))) box.checked = stash.checks[i]; });
        } else {
            const ta = document.getElementById('team-response');
            if (!ta || stash || !text.trim() || ta.value.includes(text)) return false;
            ta.value = this._typedInto(text, String(base.text || ''), ta.value);
        }
        if (typeof this._updateFillCount === 'function') this._updateFillCount();
        this.saveDraft(true, key);
        if (this._formStation === this._draftLocationKey() && this.collectWritingResponse() !== text) this._publishDraft();
        return true;
    }

    /**
     * The team's newer free text with what the writer changed in the one the
     * report opened with: added at its end, it follows the team's; changed
     * further up, it stands in the same place, or in whole words after the
     * team's text where that place is gone.
     * @param {string} text the team's
     * @param {string} was  what the report opened with
     * @param {string} now  what stands in the box
     * @returns {string}
     * @private
     */
    _typedInto(text, was, now) {
        let from = 0;                                                 // alike so far
        while (from < was.length && was[from] === now[from]) from++;
        if (from === was.length) return text + (was ? '' : '\n') + now.slice(from);
        let end = 0;                                                  // and from here on, counted from the end
        while (end < was.length - from && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
        const to = now.length - end;
        const before = was.slice(0, was.length - end);
        if (text.startsWith(before)) return now.slice(0, to) + text.slice(before.length);
        if (to <= from) return text;                                  // only taken out
        const start = now.slice(0, from).replace(/\S+$/, '').length;
        return text + '\n' + now.slice(start, to) + /^\S*/.exec(now.slice(to))[0];
    }

    /**
     * The Recorder back on Team Setup ("Continue where you left off"): the
     * device's copy of the station's draft is brought up to the team's,
     * as above, so the end hands the report in without Continue. Once per
     * station a page, when the team and the database are there to ask.
     * @private
     */
    _prefetchSetupDraft() {
        try {
            if (this.currentScenario) return;            // a station in memory restores itself
            const saved = this._readActiveScenario();
            if (!saved || !saved.scenarioId || (saved.role || this.currentRole) !== 'recorder') return;
            if (!this._getDb() || this._teamChannelKey() === 'noteam') return;
            const at = saved.scenarioId + '__loc' + (Number(saved.locationIndex) || 0);
            if (!this._draftRecoveryTried) this._draftRecoveryTried = new Set();
            if (this._draftRecoveryTried.has('setup:' + at)) return;
            this._draftRecoveryTried.add('setup:' + at);
            this._recoverDraftFromTeam({ station: saved });
        } catch (e) { /* the station page and the writing page restore it too */ }
    }

    /**
     * Show the device's own copy of the station's draft on the open writing
     * page, when the page is still that station's and nothing has been typed
     * into it since it opened (a newer copy came from the team's draft). By
     * index, under the same shape guard as the restore on opening
     * (_rehydrateStructuredFromText).
     * @returns {boolean} whether the page changed
     * @private
     */
    _fillFormFromOwnCopy(at) {
        const screen = document.getElementById('writing-screen');
        if (!screen || !screen.classList.contains('active') || this._editedSinceOpen) return false;
        if (!this.currentScenario || this._draftLocationKey() !== at) return false;
        const scen = this.currentScenario.id;
        const key = scen + '-loc' + (this.currentLocationIndex || 0);
        const held = (this.responses && this.responses[scen]) || {};
        const text = held[key];
        const stash = held[key + '__structured'] || null;
        // Any copy the device holds, an emptied one included (the writer's
        // newer deletion); none, and the page stays as it opened.
        if (text === undefined && !stash) return false;
        const structured = document.getElementById('structured-response');
        let changed = false;
        if (structured && structured.style.display !== 'none') {
            if (!stash || !Array.isArray(stash.fields)) return false;
            const inputs = Array.from(structured.querySelectorAll('input.template-field'));
            const before = inputs.map((i) => String(i.value || ''));
            this._rehydrateStructuredFromText(structured, text);
            changed = inputs.some((i, n) => String(i.value || '') !== before[n]);
        } else {
            const ta = document.getElementById('team-response');
            if (!ta || stash || String(ta.value || '') === String(text || '')) return false;
            ta.value = String(text || '');
            changed = true;
        }
        if (changed && typeof this._updateFillCount === 'function') this._updateFillCount();
        return changed;
    }

    /**
     * Tabs of one browser share the student's drafts and receipts, and each
     * met the lesson's end on its own. Codex QA on 9a5aa64: two tabs on the
     * Recorder's writing page logged two writing_submission and two
     * location_consensus events for one report; a tab on the writing page and
     * one on Team Setup logged a submission and a session_expired_no_submission
     * for the same station. Each tab says where it is (`marsvet-tab-<id>`,
     * refreshed while open, removed as it closes), and at the end:
     *   - a tab off the writing page leaves the station to a tab on its
     *     writing page, and logs nothing (_otherTabWritingHere);
     *   - the first tab to hand the station's report in takes it for the
     *     lesson (`marsvet-end-capture-<draft id>`), and a second sends
     *     nothing (_takeEndCapture).
     * @private
     */
    _tabKey() {
        if (!this._tabId) this._tabId = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        return 'marsvet-tab-' + this._tabId;
    }

    /** Record where this tab is (on every screen change, and every 15 s while open). @private */
    _noteTabState() {
        try {
            const ws = document.getElementById('writing-screen');
            const writing = !!(ws && ws.classList.contains('active') && this.currentScenario);
            localStorage.setItem(this._tabKey(), JSON.stringify({
                at: Date.now(),
                writing,
                station: this.currentScenario ? this._draftLocationKey() : null,
                team: this._teamChannelKey(),
            }));
            if (!this._tabStateWired) {
                this._tabStateWired = true;
                setInterval(() => this._noteTabState(), 15000);
                window.addEventListener('pagehide', () => { try { localStorage.removeItem(this._tabKey()); } catch (e) {} });
            }
        } catch (e) { /* no storage: the tab decides alone, as before */ }
    }

    /** Is another open tab of this browser on the writing page of the station this tab would capture? @private */
    _otherTabWritingHere() {
        try {
            let station = this.currentScenario ? this._draftLocationKey() : null;
            if (!station) {
                const saved = this._readActiveScenario();
                if (saved && saved.scenarioId) station = saved.scenarioId + '__loc' + (Number(saved.locationIndex) || 0);
            }
            if (!station) return false;
            const team = this._teamChannelKey();
            const mine = this._tabKey();
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (!k || k === mine || k.indexOf('marsvet-tab-') !== 0) continue;
                let t = null;
                try { t = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { t = null; }
                if (!t || !(Date.now() - Number(t.at) < 70000)) continue;
                if (t.writing && t.station === station && t.team === team) return true;
            }
        } catch (e) { /* no storage */ }
        return false;
    }

    /**
     * Take the lesson's end capture of the station on screen for this tab.
     * False when another tab took it in the same lesson.
     * @private
     */
    _takeEndCapture() {
        try {
            if (!this.currentScenario) return true;
            const key = 'marsvet-end-capture-' + this._teamDraftId();
            const lesson = (this._liveSession && this._liveSession.sessionId) || '';
            const mine = this._tabKey();
            let held = null;
            try { held = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { held = null; }
            if (held && held.tab !== mine && held.lesson === lesson && Date.now() - Number(held.at) < 10 * 60000) return false;
            localStorage.setItem(key, JSON.stringify({ tab: mine, lesson, at: Date.now() }));
        } catch (e) { /* no storage: this tab captures, as before */ }
        return true;
    }

    /**
     * Did another tab take the end capture of the station on screen in this
     * lesson, or another device send the report (_readReportAtTheEnd)?
     * @private
     */
    _endCaptureTakenElsewhere() {
        try {
            if (!this.currentScenario) return false;
            if (this._atTheEnd && this._atTheEnd.sent.has(this._teamDraftId())) return true;
            const held = JSON.parse(localStorage.getItem('marsvet-end-capture-' + this._teamDraftId()) || 'null');
            const lesson = (this._liveSession && this._liveSession.sessionId) || '';
            return !!(held && held.tab !== this._tabKey() && held.lesson === lesson && Date.now() - Number(held.at) < 10 * 60000);
        } catch (e) { return false; }
    }

    /**
     * The end of a lesson hands the station's report in as it stands. In a
     * later lesson with the same scenario the team writes on in that report,
     * so the writer's first edit there opens it again on the device: the
     * teammates' pages and the teacher's live lesson follow the typing
     * (_publishDraft), and Submit or that lesson's end hands the report in
     * once more, with what was added. Counted as sent for good, it said
     * "Auto-saving as you type" while nothing typed left the phone, and the
     * later lesson's end handed in nothing.
     *
     * Not one the team sent itself, in any lesson: a report whose Undo has
     * passed is final, and the server keeps it as it was sent (firestore.rules,
     * pendingSubmissions). Opened again, it stood in the team's record as a
     * draft that no end handed in. Until the app is told which those are, a
     * moment after the page opens, no edit opens a report; one typed into by
     * then opens as soon as it knows (_recoverDraftFromTeam). Only an edit
     * does: opening the page sends nothing.
     * @returns {boolean|undefined} true when it opened the report again
     * @private
     */
    _reopenReportFromEarlierLesson() {
        try {
            const live = this._liveSession;
            if (!live || !live.sessionId || !this.currentScenario || !this._stationReportSent()) return;
            const scen = this.currentScenario.id;
            if (this._revisionReadOnly() || this._isScenarioCompleted(scen)
                || this._outsideTheLesson() || this._writerNotInResearch()) return;
            const key = this._writingSubmitKey();
            if (this._teamSentItself(key) !== false) return;
            const docId = this._teamDraftId();
            const sentAt = this._reportReceipt(docId);
            // Handed in by the end of another lesson: its receipt follows the
            // capture's record within seconds (_takeEndCapture), and the record
            // names the lesson, whatever the device's clock says.
            const held = JSON.parse(localStorage.getItem('marsvet-end-capture-' + docId) || 'null');
            const after = sentAt - Number(held && held.at);
            const byItsEnd = !!held && held.lesson !== live.sessionId && after >= 0 && after < 10000;
            if (!byItsEnd && !(sentAt > 1 && sentAt < Number(live.liveStartTimeMs))) return;
            this._forgetReportSent(scen, this.currentLocationIndex || 0);
            // Left for another station, the end hands it in from there too
            // (_handInReportsLeftOpen), and Submit reaches Grading again.
            localStorage.setItem('marsvet-reopened-' + docId, live.sessionId);
            this._markWritingAnalyticsCommitted(key);   // loads the kept marks
            this._writingAnalyticsCommitted.delete(key);
            this._persistWritingCommitted();
            return true;
        } catch (e) { return false; /* the report stays sent, and Submit sends it again */ }
    }

    /** Opened again on this device in the running lesson (_reopenReportFromEarlierLesson)? @private */
    _openedAgainHere(docId) {
        const lesson = this._liveSession && this._liveSession.sessionId;
        try { return !!lesson && localStorage.getItem('marsvet-reopened-' + docId) === lesson; } catch (e) { return false; }
    }

    /**
     * Did the team send a station's report itself, with Submit? By the
     * team's submissions, which the app follows (_noteTeamReportSent); null
     * while it has not been told of them yet.
     * @private
     */
    _teamSentItself(key) {
        if (this._teamReportsSent && this._teamReportsSent.has(key)) return true;
        const lock = window.SessionLock;
        return (lock && typeof lock.pendingUnread === 'function' && lock.pendingUnread()) ? null : false;
    }

    /**
     * What the station page does not know as it opens, and what the report on
     * it depends on: whom the Recorder's seat names (js/recorder-seat.js) and
     * which reports the team sent itself (js/session-lock.js). Resolves once
     * both are read, or after 3 s without them (offline).
     * @private
     */
    _whenTeamRead() {
        const seat = window.MARSVET_RecorderSeat;
        const lock = window.SessionLock;
        // The seat is asked for by the page that is opening (_enterSeat).
        return Promise.resolve().then(() => Promise.all([
            seat && typeof seat.whenRead === 'function' ? seat.whenRead(3000) : null,
            lock && typeof lock.whenPendingRead === 'function' ? lock.whenPendingRead(3000) : null,
        ])).catch(() => { /* as far as the device knows */ });
    }

    /** The team sent the report on screen from another device: it counts as sent here too, and Next opens. @private */
    _noteReportSentElsewhere(docId, sentAt) {
        try { localStorage.setItem('marsvet-submitted-' + docId, String(sentAt)); } catch (e) { /* no storage: as before */ }
        try { this._refreshLocationNav(); } catch (e) { /* nav not on screen */ }
    }

    /** When a station's report was sent, by this device's receipt: 0 for none, 1 for one kept without its time. @private */
    _reportReceipt(docId) {
        const here = this._submissionReceipts && this._submissionReceipts.get(docId);
        if (here) return Number(here) || 0;
        try { return Number(localStorage.getItem('marsvet-submitted-' + docId)) || 0; } catch (e) { return 0; }
    }

    /**
     * Does the team's record hold, as sent, exactly what stands on the
     * writing page (_recoverDraftFromTeam reads it)? An earlier lesson's end
     * handed it in, or the writer did before a reload, and the lesson's end
     * (session-timer.js autoSubmitWriting) has nothing new to hand in.
     * @private
     */
    _teamHasTheReport() {
        try {
            if (!this._stationReportSent()) return false;
            // One the team sent itself stays as it was sent.
            if (this._teamSentItself(this._writingSubmitKey())) return true;
            const sent = this._teamReports && this._teamReports.get(this._teamDraftId());
            return !!sent && this._sameAnswers(sent, this.collectWritingResponse(), this._formState());
        } catch (e) { return false; }
    }

    /**
     * Take back on this device that a station's report was sent, so it is
     * drafted, shared and sent again: an Undo (_retractTeamSubmission), or
     * writing on in a later lesson (_reopenReportFromEarlierLesson).
     * @private
     */
    _forgetReportSent(scenarioId, locationIndex) {
        const key = this._writingSubmitKeyFor(scenarioId, locationIndex);
        if (key && this._submittedLocations) this._submittedLocations.delete(key);
        const docId = this._teamDraftIdFor(scenarioId, locationIndex);
        this._submissionReceipts?.delete(docId);
        localStorage.removeItem('marsvet-submitted-' + docId);
        if (this.currentScenario?.id === scenarioId && this.currentLocationIndex === locationIndex) this._refreshLocationNav();
    }

    /** A scenario's data by id, built-in or the teacher's own. @private */
    _scenarioDataById(id) {
        try {
            for (const spec of Object.values(SCENARIOS_DATA || {})) {
                const s = ((spec && spec.scenarios) || []).find((x) => x && x.id === id);
                if (s) return s;
            }
        } catch (e) { /* no data */ }
        return null;
    }

    /** Was a station's report, the one on screen by default, already sent from this device? @private */
    _stationReportSent(loc = this.currentLocationIndex) {
        const scen = this.currentScenario && this.currentScenario.id;
        const key = this._writingSubmitKeyFor(scen, loc);
        if (key && this._submittedLocations && this._submittedLocations.has(key)) return true;
        try {
            const docId = this._teamDraftIdFor(scen, loc);
            if (this._submissionReceipts && this._submissionReceipts.get(docId)) return true;
            if (localStorage.getItem('marsvet-submitted-' + docId)) return true;
        } catch (e) { /* no receipt to read */ }
        return false;
    }

    /** What that writer is told, on the page and at Submit. @private */
    _reportNotSentText() {
        return window.i18nT('writing.notInResearchWriter',
            'You are not taking part in the research, so your device does not send the team\'s report. ' +
            'It passes to a teammate who takes part, and they write and send it. ' +
            'If nobody in your team takes part, tell your teacher.');
    }

    /** Who holds the Recorder's seat at a station, the one on screen by default ('recorder' or a teammate's role), or null. @private */
    _seatHolder(station = this.currentLocationIndex) {
        try {
            const S = window.MARSVET_RecorderSeat;
            const st = (S && typeof S.state === 'function') ? S.state(station || 0) : null;
            return (st && typeof st.holder === 'string') ? st.holder : null;
        } catch (e) { return null; }
    }

    /**
     * Check in for the Recorder's seat (js/recorder-seat.js), at the station
     * on screen: the scenario's record learns where this device is, and the
     * Recorder's device keeps checking in on the clock, so the app can tell
     * when the Recorder is not there; `listen` where the seat decides what
     * the student can do (the writing page). Never in the open demo, whose
     * Recorder is simulated, nor without a team id.
     * @private
     */
    _enterSeat(listen) {
        try {
            const S = window.MARSVET_RecorderSeat;
            if (!S || typeof S.enter !== 'function') return;
            // The team's own id, as the AR page's and the Decide gate's: the
            // rules let a roster member check in for a team they are on, so
            // a channel made of the team code alone has no seat to pass.
            const team = this.teamId ? String(this.teamId) : '';
            if (!team || !this.currentScenario || window.MARSVET_DEMO_SIMULATED_TEAM === true) {
                S.leave();
                return;
            }
            const roles = (typeof this._getEffectiveRoles === 'function' && this._getEffectiveRoles()) || [this.currentRole];
            S.enter({
                team,
                scenarioId: this.currentScenario.id,
                locationIndex: this.currentLocationIndex || 0,
                roles,
                listen: !!listen,
                // Not in the research: the device follows the seat and keeps
                // none, so a Recorder's seat passes to a teammate in the
                // research, whose report reaches the team and the teacher.
                watchOnly: this._collectionWithdrawn(),
                over: () => this._liveSessionEnded() || this._liveWindowSpent()
            });
            if (!this._seatFollowing && typeof document.addEventListener === 'function') {
                this._seatFollowing = true;
                // The seat moved while the writing page is open: the
                // teammate it passed to can now write, everyone else's
                // banner names them.
                document.addEventListener('recorder-seat-changed', () => {
                    const screen = document.getElementById('writing-screen');
                    if (!screen || !screen.classList.contains('active')) return;
                    this._applyWritingRoleGate();
                    // Whoever writes from here on has the team's report as it
                    // stands, and one an earlier lesson's end handed in counts
                    // as sent: untouched, the end does not hand it in again.
                    if (this._isDesignatedWriter()) this._recoverDraftFromTeam({ intoForm: true });
                });
            }
        } catch (e) { /* the seat is best-effort: the Recorder keeps it */ }
    }

    _roleLabel(role) {
        const el = (this.currentLanguage === 'el');
        const map = el
            ? { navigator: 'Πλοηγός', narrator: 'Αφηγητής', recorder: 'Καταγραφέας', critic: 'Κριτικός' }
            : { navigator: 'Navigator', narrator: 'Narrator', recorder: 'Recorder', critic: 'Critic' };
        return map[role] || (role ? role.charAt(0).toUpperCase() + role.slice(1) : '');
    }

    /**
     * The demo's writing task follows the class rule: the Recorder writes,
     * and every other role watches the form fill in.
     *
     * The demo's three teammates are simulated (js/demo-mode.js), and tell
     * their facts, one line each, above the form (_renderDemoTeamShared). A
     * visitor who holds the Recorder's role writes the report; in any other
     * role the simulated Recorder writes it and sends it (js/demo-mode.js,
     * 7.), and the visitor watches it fill in. The earlier orange note that
     * explained the simulation, its "Go to the form" button and the box of
     * the team's whole pieces are gone; this only takes away a note an older
     * build may have left. Real classes never had it.
     * @private
     */
    _applyDemoWriterNote(show) {
        const old = document.getElementById('writing-demo-note');
        if (old) old.remove();
    }

    // ── The open demo's simulated teammates tell one fact each ─────────────
    //
    // In class, a teammate who presses "Mark shared" has told the team their
    // piece out loud, and the screen only ticks the role: the piece is theirs
    // to say. The demo's three teammates are simulated and cannot speak, so
    // the demo writes what each one says, as one line: the piece itself when
    // it is short (the training mission's pinned pieces, and every station
    // once the shorter station texts land), else the role's key detail
    // (MarsBriefingV3.saidLine, the same line the station page's team block
    // opens to). The report never asks
    // for a piece the visitor could not hear. Teammates tell one key fact
    // each, never a block of text, and the lines
    // arrive one at a time while the visitor writes.

    /**
     * One teammate's line at the current station, in English (the report is
     * written in English). '' when the role has nothing to say.
     * @private
     */
    _demoSaidLine(role) {
        try {
            const loc = this.currentScenario && Array.isArray(this.currentScenario.locations)
                ? this.currentScenario.locations[this.currentLocationIndex] : null;
            const BM = window.MARSVET_BriefModel;
            const BV = window.MarsBriefingV3;
            if (!loc || !role || !BM || typeof BM.forRole !== 'function' || !BV || typeof BV.saidLine !== 'function') return '';
            // The pieces worded for the team, as the station page's team
            // block words them (the class's static _teamWordedPiece).
            const reword = (this.constructor && typeof this.constructor._teamWordedPiece === 'function')
                ? this.constructor._teamWordedPiece : null;
            return BV.saidLine(BM.forRole(loc, role, 'en', { transform: reword })) || '';
        } catch (e) {
            return '';
        }
    }

    /**
     * The open demo's team lines, right above the form: "Demo: you write for
     * the team." for a visitor who holds the Recorder's role, "What your
     * teammates told you" for one who watches the simulated Recorder write
     * (the banner under it says who writes), and, under it, each teammate who
     * has told, in the station's time order, as who + what they said. On the
     * first arrival at a station the lines come one at a time
     * (_demoTellStaggerMs apart, 0 for at once), with the next teammate shown
     * as speaking; a teammate who tells later
     * joins when they do (the perspective-shared listener). Only where the
     * team's pieces are divided by role (the Story Timeline runs): in a
     * Shared class every brief already carries all four pieces.
     * @private
     */
    _renderDemoTeamShared() {
        const old = document.getElementById('writing-demo-shared');
        const drop = () => { if (old) old.remove(); this._clearDemoTellTimer(); };
        if (window.MARSVET_DEMO_SIMULATED_TEAM !== true) return drop();
        const rn = window.RashomonNarrative;
        const cs = window.ConditionSystem;
        if (!rn || typeof rn.isActive !== 'function' || !rn.isActive() || typeof rn.getStoryCompleteness !== 'function'
            || !cs || typeof cs.shouldShowTimelineAssembly !== 'function' || !cs.shouldShowTimelineAssembly()) return drop();
        const area = document.querySelector('#writing-screen .writing-area');
        if (!area || !area.parentNode) return drop();
        const loc = this.currentScenario && Array.isArray(this.currentScenario.locations)
            ? this.currentScenario.locations[this.currentLocationIndex] : null;
        const BM = window.MARSVET_BriefModel;
        const mine = (typeof this._getEffectiveRoles === 'function' && this._getEffectiveRoles()) || [this.currentRole];
        const completeness = rn.getStoryCompleteness() || {};
        const told = (completeness.sharedRoles || []).filter((r) => mine.indexOf(r) === -1);
        const order = (BM && loc && typeof BM.order === 'function') ? BM.order(loc) : ['navigator', 'narrator', 'recorder', 'critic'];
        const roles = order.filter((r) => told.indexOf(r) !== -1 && this._demoSaidLine(r));
        // Which lines are on screen at this station: the first arrival
        // reveals them one at a time; a repaint (a language toggle, a new
        // share) keeps what is already there.
        const key = (this.currentScenario && this.currentScenario.id) + '::' + this.currentLocationIndex;
        if (!this._demoTells || this._demoTells.key !== key) {
            this._clearDemoTellTimer();
            this._demoTells = { key, shown: [], timer: null };
        }
        const st = this._demoTells;
        const stagger = (typeof this._demoTellStaggerMs === 'number') ? this._demoTellStaggerMs : 2500;
        const queued = roles.filter((r) => st.shown.indexOf(r) === -1);
        if (queued.length && (stagger <= 0 || !st.shown.length)) {
            // The first line comes at once; with no stagger, all of them.
            (stagger <= 0 ? queued : queued.slice(0, 1)).forEach((r) => st.shown.push(r));
        }
        const pending = roles.filter((r) => st.shown.indexOf(r) === -1);
        if (pending.length && !st.timer) {
            st.timer = setTimeout(() => {
                st.timer = null;
                if (this._demoTells !== st) return;
                st.shown.push(pending[0]);
                this._renderDemoTeamShared();
            }, stagger);
        }
        const t = (k, f) => (window.i18nT ? window.i18nT(k, f) : f);
        const BV = window.MarsBriefingV3;
        const meta = (r) => (BV && BV.ROLE && BV.ROLE[r]) || { icon: 'micon-user-round', ink: '#1E2936' };
        const row = (r, line) => {
            const m = meta(r);
            const who = `<span class="wd-tell-who" style="color:${m.ink}"><span class="micon ${m.icon}" aria-hidden="true"></span><span>${this.escapeHTML(this._roleLabel(r))}</span></span>`;
            return line
                ? `<li class="wd-tell">${who}<q class="wd-tell-line" lang="en">${this.escapeHTML(line)}</q></li>`
                : `<li class="wd-tell is-speaking" aria-hidden="true">${who}<span class="wd-tell-dots">…</span></li>`;
        };
        const items = order.filter((r) => st.shown.indexOf(r) !== -1).map((r) => row(r, this._demoSaidLine(r)));
        if (pending.length) items.push(row(pending[0], ''));
        const box = old || document.createElement('section');
        box.id = 'writing-demo-shared';
        box.className = 'wd-tells';
        box.setAttribute('aria-label', t('writing.demoTeamShared', 'What your teammates told you'));
        box.setAttribute('aria-live', 'polite');
        const lead = this._isDesignatedWriter()
            ? t('writing.demoNote', 'Demo: you write for the team.')
            : t('writing.demoTeamShared', 'What your teammates told you');
        box.innerHTML = `<p class="wd-tells-lead">${this.escapeHTML(lead)}</p>`
            + (items.length ? `<ul class="wd-tells-list">${items.join('')}</ul>` : '');
        if (!old) area.parentNode.insertBefore(box, area);
    }

    /** Stop a pending line of the demo's team (a new station, a page that left the demo). @private */
    _clearDemoTellTimer() {
        if (this._demoTells && this._demoTells.timer) {
            clearTimeout(this._demoTells.timer);
            this._demoTells.timer = null;
        }
    }

    /**
     * Who has told, as four small role marks beside the task, in a class
     * whose pieces are divided by role (the asymmetric arm, Story Timeline
     * running, not the training mission). It replaces the sentence that
     * RashomonNarrative getWritingPrompt would add under the task
     * ("Perspectives shared so far: …. Still to gather: …"): the same news,
     * without the reading. The marks carry the names for a screen reader. The
     * open demo shows its teammates' lines instead (_renderDemoTeamShared).
     * @private
     */
    _renderToldTicks() {
        const old = document.getElementById('writing-told');
        const drop = () => { if (old) old.remove(); };
        const host = document.getElementById('task-instruction');
        if (!host || !host.parentNode) return drop();
        if (window.MARSVET_DEMO_SIMULATED_TEAM === true) return drop();
        const rn = window.RashomonNarrative;
        const cs = window.ConditionSystem;
        if (!rn || typeof rn.isActive !== 'function' || !rn.isActive()
            || !cs || typeof cs.isAsymmetric !== 'function' || !cs.isAsymmetric()
            || (typeof this._isPracticeRun === 'function' && this._isPracticeRun())
            || typeof rn.getStoryCompleteness !== 'function') return drop();
        const c = rn.getStoryCompleteness();
        if (!c) return drop();
        const shared = c.sharedRoles || [];
        const all = shared.concat((c.missingRoles || []).filter((r) => shared.indexOf(r) === -1));
        if (!all.length) return drop();
        const loc = this.currentScenario && Array.isArray(this.currentScenario.locations)
            ? this.currentScenario.locations[this.currentLocationIndex] : null;
        const BM = window.MARSVET_BriefModel;
        const order = (BM && loc && typeof BM.order === 'function') ? BM.order(loc) : ['navigator', 'narrator', 'recorder', 'critic'];
        const roles = order.filter((r) => all.indexOf(r) !== -1);
        const BV = window.MarsBriefingV3;
        const meta = (r) => (BV && BV.ROLE && BV.ROLE[r]) || { icon: 'micon-user-round', ink: '#1E2936', tint: '#EDF1F5' };
        const t = (k, f) => (window.i18nT ? window.i18nT(k, f) : f);
        const names = (list) => list.map((r) => this._roleLabel(r)).join(', ');
        const told = roles.filter((r) => shared.indexOf(r) !== -1);
        const waiting = roles.filter((r) => shared.indexOf(r) === -1);
        const label = t('writing.toldTicks', 'Told: {told}. Not yet: {waiting}.')
            .replace('{told}', told.length ? names(told) : '—')
            .replace('{waiting}', waiting.length ? names(waiting) : '—');
        const box = old || document.createElement('ul');
        box.id = 'writing-told';
        box.className = 'wt-ticks';
        box.setAttribute('role', 'list');
        box.setAttribute('aria-label', label);
        box.innerHTML = roles.map((r) => {
            const m = meta(r);
            const done = shared.indexOf(r) !== -1;
            return `<li class="wt-tick${done ? ' is-told' : ''}" style="--ink:${m.ink};--tint:${m.tint || '#EDF1F5'}">`
                + `<span class="micon ${m.icon}" aria-hidden="true"></span>`
                + (done ? '<span class="wt-check micon micon-check" aria-hidden="true"></span>' : '')
                + `<span class="sr-only">${this.escapeHTML(this._roleLabel(r))}</span></li>`;
        }).join('');
        if (!old) host.parentNode.insertBefore(box, host.nextSibling);
    }

    /**
     * The task above the form. Where the full template is on screen (Full
     * Support with a template), it already lists everything the task asks
     * for, so the task shows its first sentence: "Write the hotel's public
     * reply to Ms Brennan's review." The form does not carry the language the
     * task asks for, so the task's language aim (writingTask.languageAim, "Use
     * past tense for events that already happened.") stays on a line of its
     * own under that sentence. Elsewhere (Minimal Support, no template) the
     * whole instruction stays, as the research design gives it (Minimal
     * Support's text is kept whole), and no aim line is added.
     * @private
     */
    _renderTaskInstruction() {
        const el = document.getElementById('task-instruction');
        const loc = this.currentScenario && Array.isArray(this.currentScenario.locations)
            ? this.currentScenario.locations[this.currentLocationIndex] : null;
        const task = loc && loc.writingTask;
        if (!el || !task) return;
        const full = String(this.getText(task.instruction) || '').trim();
        const sr = document.getElementById('structured-response');
        const templateOnScreen = !!(this._writingSupports && this._writingSupports.template)
            && !!(sr && sr.style.display !== 'none' && typeof sr.querySelector === 'function' && sr.querySelector('input, textarea'));
        let text = full;
        if (templateOnScreen) {
            const m = full.match(/^([\s\S]+?[.!?])(\s|$)/);
            if (m) text = m[1].trim();
            // .task-instruction keeps line breaks (white-space: pre-line).
            const aim = task.languageAim ? String(this.getText(task.languageAim) || '').trim() : '';
            if (aim && text.indexOf(aim) === -1) text += '\n' + aim;
        }
        el.textContent = text;
    }

    // Toggle the writing surfaces between editable (Recorder / unlocked) and
    // read-only (other roles). The form itself is ALWAYS visible to every
    // role from the start; for non-recorders its inputs are read-only and
    // mirror the Recorder's keystrokes live (see _subscribeTeamDraft /
    // _applyDraftToReadOnlyForm).
    /**
     * The response box's placeholder has to match who is looking at it.
     *
     * #team-response is authored with "Work together as a team to complete
     * the writing task. Use the checklist above to guide your response." That
     * is the WRITER's instruction, and it was shown to everyone — including
     * the 2-3 watchers whose copy of the box is read-only and mirrors the
     * Recorder's typing.
     *
     * So before the Recorder's first keystroke, a watcher met an empty box
     * telling them to complete a writing task, and could not type a character
     * into it. The role banner above says the Recorder writes; the box
     * directly below contradicted it. Of the two, students believe the one
     * they are trying to type into.
     *
     * The placeholder only shows while the box is EMPTY, which is exactly the
     * window the method is about: once the mirror carries the Recorder's text there
     * is nothing to misread.
     * @private
     */
    _applyResponsePlaceholder(canWrite) {
        const ta = document.getElementById('team-response');
        if (!ta) return;
        const noList = document.getElementById('writing-checklist')?.style.display === 'none';
        const [key, fallback] = !canWrite
            ? ['writing.teamResponse.watching', 'Your Recorder writes here. Their answer appears as they type — share what you found so it goes in.']
            : noList ? ['writing.teamResponse.noList', 'Write your team’s response here.']
            : ['writing.teamResponse.placeholder', 'Work together as a team to complete the writing task. Use the checklist above to guide your response.'];
        if (ta.dataset) ta.dataset.i18nPlaceholder = key;
        ta.placeholder = window.i18nT(key, fallback);
    }

    _applyWritingRoleGate() {
        this._ensureWritingGateStyle();
        this._ensureDraftInputWired();
        // Fire-and-forget: converge a stale cached team id on the canonical
        // team doc so writer and watchers share one live-draft channel.
        try { this._healTeamIdFromRoster(); } catch (e) {}
        // The demo (the open demo and its camera stations) follows the same
        // rule: a visitor who holds the Recorder's role writes, any other role
        // watches the simulated Recorder fill the form in (js/demo-mode.js, 7.).
        const canWrite = this._isDesignatedWriter();
        const el = (this.currentLanguage === 'el');
        // A watcher types nothing, so nothing saves as they type: the strip's
        // "Auto-saving as you type" is the writer's line only, as the box's
        // instruction is (_applyResponsePlaceholder).
        const saving = document.getElementById('writing-autosave-indicator');
        if (saving) saving.style.display = canWrite ? '' : 'none';

        const writingArea = document.querySelector('.writing-area');
        const submitBtn = document.getElementById('submit-btn');
        const priorGate = document.getElementById('writing-role-gate');
        if (priorGate) priorGate.remove();
        // The old separate "Live: what your Recorder is writing" preview box is
        // gone (the form itself mirrors the draft now); remove any leftover.
        const priorPreview = document.getElementById('writing-live-preview');
        if (priorPreview) priorPreview.remove();

        if (canWrite) {
            this._applyDemoWriterNote(false);    // an older build's note goes
            if (writingArea) writingArea.classList.remove('wa-readonly');
            this._setWritingSurfacesReadOnly(false);
            this._applyResponsePlaceholder(true);
            this._unsubscribeTeamDraft();        // recorder writes, doesn't watch
            // The Recorder's seat passed to this student (js/recorder-seat.js):
            // one line says so, and the Recorder's last broadcast is carried
            // into the now-editable form, kept visible as a read-only
            // reference, so nothing the team already wrote is lost.
            const seat = this._seatHolder();
            const seated = !!(seat && seat !== 'recorder');
            const priorSeatNote = document.getElementById('writing-seat-note');
            if (priorSeatNote && !seated) priorSeatNote.remove();
            if (seated && writingArea) {
                if (!priorSeatNote) {
                    // Said without a reason: the seat also passes from a
                    // Recorder who is there but not in the research
                    // (js/recorder-seat.js), which is theirs to keep.
                    const note = this._penLine(el
                        ? 'Γράφεις εσύ την αναφορά της ομάδας εδώ, στη θέση του Καταγραφέα.'
                        : "You write the team's report here, in place of the Recorder.",
                        'display:flex; align-items:center; gap:8px; background:#E4EEF3; border-left:4px solid #11657D; border-radius:8px; padding:10px 14px; margin-bottom:12px; color:#1F4A55; font-size:0.95rem; line-height:1.45; font-weight:600;');
                    note.id = 'writing-seat-note';
                    note.setAttribute('role', 'status');
                    writingArea.insertBefore(note, writingArea.firstChild);
                }
                this._seedFallbackFromRecorder(writingArea, el);
            }
            // A writer not in the research: their device sends no report
            // (SessionLock refuses it), so the page says so before they type.
            // Their seat passes to a teammate in the research (_enterSeat);
            // until it does, or where nobody can take it, the form is theirs
            // and nothing leaves it.
            const priorUnsent = document.getElementById('writing-unsent-note');
            if (priorUnsent) priorUnsent.remove();
            if (this._writerNotInResearch() && writingArea) {
                const unsent = this._penLine(this._reportNotSentText(),
                    'display:flex; align-items:center; gap:8px; background:#FFF4E0; border-left:4px solid #A15C00; border-radius:8px; padding:10px 14px; margin-bottom:12px; color:#5A3A00; font-size:0.95rem; line-height:1.45; font-weight:600;');
                unsent.id = 'writing-unsent-note';
                unsent.setAttribute('role', 'status');
                writingArea.insertBefore(unsent, writingArea.firstChild);
            }
            if (submitBtn) {
                submitBtn.innerHTML = '<span class="micon micon-circle-check" aria-hidden="true"></span> <span>'
                    + (window.i18nT ? window.i18nT('writing.submitBtn', 'Submit Response') : 'Submit Response') + '</span>';
            }
            // Broadcast the current state immediately (debounced), so teammates
            // who subscribed before the first keystroke — and any text carried
            // over when the Recorder's seat passed — appear without waiting for
            // the writer to type again.
            if (!this._pendingSubmissions?.has(this._teamDraftId())) this._publishDraft();
            return;
        }

        // Not the writer: the form stays fully visible but read-only,
        // mirroring the writer's typing live; Submit is relabelled Continue.
        if (writingArea) {
            const priorSeatNote = document.getElementById('writing-seat-note');
            if (priorSeatNote) priorSeatNote.remove();
            const priorUnsent = document.getElementById('writing-unsent-note');
            if (priorUnsent) priorUnsent.remove();
            writingArea.classList.add('wa-readonly');
            this._setWritingSurfacesReadOnly(true);
            this._applyResponsePlaceholder(false);
            const banner = document.createElement('div');
            banner.id = 'writing-role-gate';
            // The banner is the only thing that tells a student they are
            // watching rather than writing. As a plain div it was never
            // announced, so a screen-reader watcher met a form that would not
            // accept their typing and was told nothing about why.
            banner.setAttribute('role', 'status');
            banner.style.cssText = 'background:#E4EEF3; border-left:4px solid #11657D; border-radius:8px; padding:13px 15px; margin-bottom:14px; color:#1F4A55;';
            // One line: who writes, and what this
            // student does. The form under it fills as the writer types. The
            // writer is whoever holds the Recorder's seat: the Recorder, or
            // the teammate it passed to when the Recorder was not there
            // (js/recorder-seat.js). No link asks the team to take it over:
            // the app hands the seat on by itself.
            const seat = this._seatHolder();
            const who = this._roleLabel(seat && seat !== 'recorder' ? seat : 'recorder');
            const lead = el
                ? 'Ο ' + who + ' γράφει. Πες του τι βρήκες.'
                : 'The ' + who + ' is writing. Tell them what you found.';
            banner.appendChild(this._penLine(lead, 'display:flex; align-items:center; gap:8px; font-size:0.95rem; line-height:1.45; font-weight:600;'));
            // Not in the research: why this student watches, on their own
            // device only.
            if (this.teamId && this._collectionWithdrawn()) {
                const why = document.createElement('p');
                why.style.cssText = 'margin:6px 0 0; font-size:0.9rem; line-height:1.45;';
                why.textContent = window.i18nT('writing.notInResearchWatcher',
                    'You are not taking part in the research, so your device does not send the report.');
                banner.appendChild(why);
            }
            writingArea.insertBefore(banner, writingArea.firstChild);
            // No demo note here: in the demo a watcher watches the simulated
            // Recorder, as a teammate watches the Recorder in class.
            this._applyDemoWriterNote(false);

            this._subscribeTeamDraft();
        }
        if (submitBtn) {
            submitBtn.innerHTML = '<span class="micon micon-arrow-right" aria-hidden="true"></span> <span>'
                + (el ? 'Συνέχεια' : 'Continue') + '</span>';
        }
    }

    // ── Live Recorder broadcast (real-time, read-only for other roles) ───────
    // The Recorder publishes their in-progress text to a deterministic
    // teamDrafts doc as they type (debounced, at most every few seconds —
    // see DRAFT_PUBLISH_DEBOUNCE_MS); non-recorder teammates
    // subscribe and render it live. Doc id matches the pendingSubmissions
    // pattern so it's stable per (team, scenario, location).
    _teamChannelKey() {
        return marsvetTeamChannelKey(this.teamId, this.teamCode);
    }

    _teamDraftId() {
        const team = this._teamChannelKey();
        const scen = (this.currentScenario && this.currentScenario.id) || 'noscen';
        const loc = (this.currentLocationIndex || 0);
        return this._teamDraftIdFor(scen, loc);
    }

    /**
     * The same id, for a scenario/location that is NOT the one on screen.
     *
     * Undo can be tapped by any teammate for up to 30 seconds, and the
     * Recorder does not wait around — proceedAfterWriting moves them to
     * location N+1 immediately when no feedback panel is shown. So a
     * retraction has to address the doc the REMOVED submission belongs to,
     * never `this.currentLocationIndex`. That is the location-guard lesson applied to the
     * shared doc rather than to the textarea.
     * @private
     */
    _teamDraftIdFor(scenarioId, locationIndex) {
        const team = this._teamChannelKey();
        const scen = String(scenarioId || 'noscen');
        const loc = Number.isFinite(Number(locationIndex)) ? Number(locationIndex) : 0;
        return `${team}__${scen}__loc${loc}`;
    }

    /**
     * The signed-in account a teamDrafts write goes out as.
     *
     * firestore.rules pins `writerUid` to the caller and uses it to bind the
     * live draft to the team: creating the draft or taking it over from
     * another writer needs the caller on the roster (one read), while the same
     * writer carrying on needs no read at all. Every write to the collection
     * must therefore carry it, merges included (a merge is validated on the
     * merged document, which would otherwise keep the previous writer's uid).
     * @private
     */
    _draftWriterUid() {
        try {
            const u = (typeof firebase !== 'undefined' && firebase.auth) ? firebase.auth().currentUser : null;
            return (u && u.uid) || null;
        } catch (e) { return null; }
    }

    // The team id is minted per-device and re-minted when a teacher re-creates
    // a team, so a device that cached the OLD id (e.g. a tab opened before a
    // re-seed) would publish/watch a different teamDrafts doc than its
    // teammates — the live view then stays empty forever. Re-resolve the
    // canonical team at writing-task entry and adopt its id (and code) on
    // both the writer and watcher side, then re-point the live channel.
    //
    // QUERY SHAPE MATTERS: firestore.rules only authorises a signed-in
    // student to read teams via where('roster','array-contains', <their OWN
    // token email>) — the exact shape _armRosterWatch uses. A code-based
    // teams query (TeamManager.fetchTeamFromFirebase) is permission-denied
    // for every student, so it must never be used here. Anonymous students
    // have no token email and no roster entry, so the read is skipped
    // outright instead of issuing a query that is guaranteed to be denied;
    // their live channel still converges via the shared team-CODE fallback
    // in marsvetTeamChannelKey when a team id is missing.
    async _healTeamIdFromRoster() {
        if (this._teamHealInFlight) return;
        const db = this._getDb();
        if (!db) return;
        let email = null;
        try {
            const user = (typeof firebase !== 'undefined' && firebase.auth) ? firebase.auth().currentUser : null;
            email = (user && user.email) ? user.email.trim().toLowerCase() : null;
        } catch (e) { /* auth unavailable */ }
        if (!email) return;   // anonymous / signed out — a roster read would be denied
        this._teamHealInFlight = true;
        try {
            const snap = await db.collection('teams')
                .where('roster', 'array-contains', email)
                .get();
            const active = (snap && snap.docs ? snap.docs : [])
                .map((d) => d.data() || {})
                .filter((t) => t.isActive !== false && t.id);
            if (!active.length) return;
            const codeNow = (this.teamCode || '').trim().toUpperCase();
            // Prefer the team whose code the device knows; after a re-seed
            // with a NEW code the old one matches nothing, so fall back to
            // the student's single active team. Two or more active teams with
            // no code match is ambiguous — keep the local state.
            const team = active.find((t) => String(t.code || '').trim().toUpperCase() === codeNow)
                || (active.length === 1 ? active[0] : null);
            if (!team) return;
            const canonCode = String(team.code || '').trim().toUpperCase();
            const idChanged = team.id !== this.teamId;
            const codeChanged = !!canonCode && canonCode !== codeNow;
            if (!idChanged && !codeChanged) return;
            console.warn('[Writing] Cached team state diverged from the canonical team doc:',
                this.teamId, '→', team.id, '— adopting the canonical team.');
            this.teamId = team.id;
            if (team.code) this.teamCode = team.code;
            // Cache the canonical team doc locally BEFORE saveTeamData(), which
            // resolves members/maxSize via TeamManager.getTeamById — otherwise a
            // team the device has never stored would persist an empty roster.
            try {
                if (window.TeamManager) {
                    const stored = TeamManager.getStoredData();
                    const idx = stored.teams.findIndex((t) => t.id === team.id);
                    if (idx === -1) stored.teams.push(team); else stored.teams[idx] = team;
                    TeamManager.setStoredData(stored);
                }
            } catch (e) { /* non-fatal */ }
            try { this.saveTeamData(); } catch (e) { /* non-fatal */ }
            try { if (window.LA && LA.logEvent) LA.logEvent('team_id_healed', { code: canonCode, teamId: team.id }); } catch (e) {}
            // Re-point the live channel at the canonical doc: watchers
            // re-subscribe, the writer re-publishes what it has.
            if (this._draftUnsub) this._subscribeTeamDraft();
            if (this._isDesignatedWriter()) this._publishDraft();

            // The draft channel was the ONLY thing re-pointed. Every
            // other live subscription the device holds is keyed on the team
            // id captured when it was armed, so after adopting the canonical
            // team they all kept watching a team the student is no longer in:
            //
            //   pendingSubmissions  the teammate undo strip never appeared and
            //                       _onPendingSubmissionFinalized never fired,
            //                       so a submission stayed pending on-screen
            //   hints / nudges      the dashboard showed "Hint sent" and the
            //                       student's device stayed silent — exactly
            //                       the failure _initTeacherHintsListener exists
            //                       to prevent, brought back by a stale team id
            //   interventions       a scaffolding bump never reached the
            //                       student it was pushed to
            //
            // One call re-arms all three: they are bound together in
            // _initPendingSubmissionsListener, and each tears its predecessor
            // down first (SessionLock.initPendingSubmissionsListener calls
            // teardownPendingListener; the other two call their own teardowns),
            // so the re-arm cannot leave a duplicate subscription behind.
            //
            try { this._initPendingSubmissionsListener(); } catch (e) {
                console.warn('[Writing] Could not re-arm team listeners after heal:', e);
            }

            // Role coordination is stale after the heal too: its
            // onSnapshot is keyed on roleRotationHistory/{teamId}_w{week} with
            // the team id captured when it was armed, so the device keeps
            // watching claims for a team the student just left.
            //
            // The draft-channel fix left it alone on purpose, and that caution was right:
            // _initRoleCoordination CLAIMS a role, and claiming mid-writing-task
            // can flip the device's recorder gate and change who is allowed to
            // type. Re-arming unconditionally trades a stale listener for a
            // student's work being taken away from them mid-sentence.
            //
            // So: re-arm when it is safe, defer when it is not. The deferred
            // case is picked up by showScreen the moment the writing screen is
            // left, which is the earliest point where claiming can no longer
            // disturb anyone.
            if (this._writingTaskInProgress()) {
                this._roleCoordStaleAfterHeal = true;
            } else {
                try { this._initRoleCoordination(); } catch (e) {
                    console.warn('[Writing] Could not re-arm role coordination after heal:', e);
                }
            }
        } catch (e) {
            // Offline / rules blip — keep the local id, but leave a trace so
            // a broken heal is never invisible again.
            console.warn('[Writing] Team-channel heal failed (keeping the local team id):', e);
        } finally {
            this._teamHealInFlight = false;
        }
    }

    _ensureDraftInputWired() {
        if (this._draftInputWired) return;
        const wa = document.querySelector('.writing-area');
        if (!wa) return;
        this._draftInputWired = true;
        // Delegated: fires for the textarea AND the structured-template inputs,
        // and survives the scaffold rebuilding the form's children.
        wa.addEventListener('input', () => { this._publishDraft(); });
        // The broadcast waits for a pause in the typing now (see
        // DRAFT_PUBLISH_DEBOUNCE_MS), so send what is queued the moment the
        // writer's attention leaves the form. Moving between the template's
        // own fields is still typing, not leaving.
        wa.addEventListener('focusout', (e) => {
            const next = e && e.relatedTarget;
            if (next && wa.contains(next)) return;
            this._flushDraftPublish();
        });
        // …and before the page can be frozen, backgrounded or unloaded: a
        // phone locked mid-sentence, a tab switch, the AR round trip.
        if (!this._draftLifecycleWired && typeof document !== 'undefined') {
            this._draftLifecycleWired = true;
            // The phone's own copy too: its save waits a second after the
            // last key, and a reload inside that second left the phone with
            // no copy, or the one before the last edit (Codex QA on 9a5aa64).
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'hidden') { this._flushDraftAutosave(); this._flushDraftPublish(); }
            });
            try { window.addEventListener('pagehide', () => { this._flushDraftAutosave(); this._flushDraftPublish(); }); } catch (e) { /* no window */ }
        }
    }

    /**
     * Has the student withdrawn from data collection?
     *
     * Same two sources SessionLock._consentWithdrawn reads, and the same
     * posture: fails CLOSED on a withdrawal it can see, OPEN on not being
     * able to tell. A withdrawal repaints the landing screen rather than
     * reloading the page, so nothing else in the app object's state changes and
     * every write has to ask for itself.
     * @private
     */
    _collectionWithdrawn() {
        try {
            if (typeof ConsentManager !== 'undefined'
                && typeof ConsentManager.isGuestMode === 'function') {
                return ConsentManager.isGuestMode() === true;
            }
            if (window.ConsentManager && typeof window.ConsentManager.isGuestMode === 'function') {
                return window.ConsentManager.isGuestMode() === true;
            }
        } catch (e) { /* fall through to the raw record */ }
        try {
            const raw = localStorage.getItem('marsvet_research_consent');
            if (!raw) return false;
            const c = JSON.parse(raw);
            return !!(c && (c.withdrawn === true || c.consented === false));
        } catch (e) { return false; }
    }

    /**
     * How often the Recorder's live draft reaches Firestore.
     *
     * Every teamDrafts write is one write against the free plan's 20k/day
     * and one READ for every listener on the doc: the 2-3 watching
     * teammates and every open teacher hub (attention-queue.js subscribes
     * to the class's drafts). Broadcasting after every short pause (roughly
     * every word on a phone) would cost about one write
     * a second per typing Recorder, times four or five reads, for the whole
     * writing phase of every station: one class could spend a day's quota.
     *
     * The broadcast goes out after a 2.5 s pause, and at least every 10 s while the typing
     * never pauses that long, so watchers still see the answer grow and the
     * teacher's word count and idle-writer clock stay honest (the takeover
     * link's quiet window is 90 s, the idle-writer card 5 min). Anything
     * that could strand the last few seconds of text flushes at once
     * instead of waiting: leaving the form (focus, Save Draft), leaving the
     * writing screen or the station, the page going hidden or away. Submit
     * cancels the queued broadcast because _finalizeTeamDraft writes the
     * final text itself.
     */
    static get DRAFT_PUBLISH_DEBOUNCE_MS() { return 2500; }
    static get DRAFT_PUBLISH_MAX_WAIT_MS() { return 10000; }

    _publishDraft() {
        if (!this._isDesignatedWriter()) return;     // only the (acting) Recorder broadcasts
        // Sent already: a broadcast now overwrites the submitted team draft
        // and strips its flag. Back from the AR view the seat settles after
        // the end's capture and repainted the writing page, which queued one
        // (Codex QA on 81b3c3d: graded once, flag unset). An Undo clears the
        // receipt, so drafting resumes.
        if (this._stationReportSent()) return;
        // CONSENT. writePendingSubmission was closed against a
        // withdrawal ("THE ONE WRITER THAT ASKED NOBODY") and left its twin
        // open: _publishDraft uploads the same report text on a debounce after every
        // keystroke, and _finalizeTeamDraft uploads the final text, word
        // count and teamMetrics. "Writing samples" and "Collaboration
        // metrics" are two of the four bullets the consent screen enumerates
        // as collected, and a student who withdraws is told "no data will be
        // collected" — while withdrawal only repaints the landing screen, so
        // teamId / studentId / currentScenario all survive it and the broadcast kept
        // firing. Fails closed, matching SessionLock._consentWithdrawn.
        if (this._collectionWithdrawn()) return;
        // And revision is read-only. The submit entry already refuses,
        // but the broadcast fires on a DEBOUNCE after every keystroke, so a student
        // typing into a revisited week's form would broadcast a draft to
        // teammates without ever pressing anything.
        if (this._revisionReadOnly()) return;
        // A true solo session (guest path) has no watchers on the 'noteam'
        // channel — don't spray meaningless docs (or rules noise) for it.
        if (this._teamChannelKey() === 'noteam') return;
        const db = this._getDb();
        if (!db) return;
        // NOTE: no `!this.teamId` gate — a missing/stale team id must NOT
        // silently kill the broadcast; _teamChannelKey() falls back to the
        // team code (and 'noteam' for solo sessions) so the writer and its
        // watchers still converge on the same doc.
        //
        // Debounce with a ceiling (see DRAFT_PUBLISH_DEBOUNCE_MS): each call
        // pushes the broadcast back by the debounce, but never past
        // MAX_WAIT after the first change it is carrying.
        const now = Date.now();
        if (!this._draftPublishTimer || !this._draftPublishSince) this._draftPublishSince = now;
        // The station the queued text belongs to; _sendDraftNow refuses to
        // file it under another one.
        this._draftPublishFor = this._draftLocationKey();
        clearTimeout(this._draftPublishTimer);
        const wait = Math.max(0, Math.min(MARSVETApp.DRAFT_PUBLISH_DEBOUNCE_MS,
            this._draftPublishSince + MARSVETApp.DRAFT_PUBLISH_MAX_WAIT_MS - now));
        this._draftPublishTimer = setTimeout(() => this._sendDraftNow(), wait);
    }

    /** Scenario + station a draft is about, as a comparable key. @private */
    _draftLocationKey() {
        const scen = (this.currentScenario && this.currentScenario.id) || '';
        return scen + '__loc' + (this.currentLocationIndex || 0);
    }

    /**
     * Send a queued draft broadcast NOW, if one is queued. Called wherever
     * waiting out the debounce could strand the last seconds of typing:
     * the form losing focus, Save Draft, leaving the writing screen or the
     * station, the page going hidden or away. A no-op when nothing is
     * queued, so callers need no guard of their own.
     * @private
     */
    _flushDraftPublish() {
        if (!this._draftPublishTimer) return false;
        this._sendDraftNow();
        return true;
    }

    /** Drop a queued broadcast without sending it (the submit path). @private */
    _cancelDraftPublish() {
        clearTimeout(this._draftPublishTimer);
        this._draftPublishTimer = null;
        this._draftPublishSince = 0;
        this._draftPublishFor = null;
    }

    /**
     * The template's blanks and ticks as they stand on the page, in template
     * order (saveDraft keeps the same on the device), or null on the
     * free-writing box.
     * @private
     */
    _formState() {
        try {
            const structured = document.getElementById('structured-response');
            if (!structured || structured.style.display === 'none') return null;
            const fields = Array.from(structured.querySelectorAll('input.template-field'))
                .map((inp) => String(inp.value || '').slice(0, 2000));
            if (!fields.length) return null;
            const checks = Array.from(structured.querySelectorAll('input[type="checkbox"]')).map((c) => !!c.checked);
            return { fields, checks, fieldCount: fields.length, checkCount: checks.length };
        } catch (e) { return null; }
    }

    /**
     * The broadcast itself: read the form, write the teamDrafts doc.
     * @private
     */
    _sendDraftNow(opts = {}) {
        const queuedFor = this._draftPublishFor;
        this._cancelDraftPublish();
        // The queue is seconds long now, so ask again: a withdrawal, a
        // switch to read-only revision or a handed-back writer seat inside
        // it must win over text typed before it.
        if (!this._isDesignatedWriter() || this._collectionWithdrawn() || this._revisionReadOnly()) return;
        if (this._teamChannelKey() === 'noteam') return;
        // Another week's form during a live lesson shares nothing with the
        // team: the draft would reach the dashboard as the lesson's work.
        if (this._outsideTheLesson()) return;
        // Never file one station's text under another. Every path that moves
        // the station flushes first (showScreen, proceedAfterWriting), so this
        // only trips if one is missed — and then the form may already hold
        // the next station's content, or be half rebuilt.
        if (queuedFor && queuedFor !== this._draftLocationKey()) return;
        // Nor a form still in the page from the station before.
        if (this._formStation && this._formStation !== this._draftLocationKey()) return;
        if (this._stationReportSent()) return;   // as in _publishDraft
        // The team's draft is still being read: what is typed meanwhile goes
        // out together with the answers it holds (_recoverDraftFromTeam).
        const coming = this._teamDraftComing;
        if (coming && coming.at === this._draftLocationKey()) { coming.words = true; return; }
        const db = this._getDb();
        if (!db) return;
        let text = '';
        try { text = (typeof this.collectWritingResponse === 'function') ? (this.collectWritingResponse() || '') : ''; } catch (e) { text = ''; }
        // Broadcast per-field state too, so watchers can mirror the
        // Recorder's values into their own (read-only) template inputs
        // instead of a flat-text preview.
        const form = this._formState();
        // Opening a report sends nothing that could overwrite the team's
        // work. Codex QA on 81b3c3d: a reload, Continue and the report
        // reopened with no edits came up blank on the Recorder's phone, and
        // the broadcast on opening replaced the team's 17 answers with the
        // bare template. A blank form the writer has not typed into goes out
        // only once the team's draft is known to hold no work (a fresh
        // station: the teacher's idle-writer card counts from it); one they
        // typed into (cleared their own answers, say) goes out as typed.
        // Codex QA on 9a5aa64: an untouched form showing an older copy did the
        // same to a newer shared answer, and to answers the writer had taken
        // out. So a form the writer has not typed into since it opened goes
        // out only where the team has no draft yet (a fresh station); the
        // team's draft is otherwise the newer word.
        if (!opts.teamDraftChecked && !this._editedSinceOpen) {
            const at = this._draftLocationKey();
            this._teamDraftWritten().then((written) => {
                if (written || this._draftLocationKey() !== at) return;
                this._sendDraftNow({ teamDraftChecked: true });
            });
            return;
        }
        try {
            const payload = {
                teamId: String(this._teamChannelKey()),
                scenarioId: String((this.currentScenario && this.currentScenario.id) || ''),
                locationIndex: this.currentLocationIndex || 0,
                text: String(text).slice(0, 48000),
                role: 'recorder',
                updatedAt: Date.now()
            };
            const writerUid = this._draftWriterUid();
            if (writerUid) payload.writerUid = writerUid;
            if (form) Object.assign(payload, form);
            db.collection('teamDrafts').doc(this._teamDraftId()).set(payload).catch((err) => {
                // A silent write failure makes the live view look idle
                // forever — always leave a trace.
                console.warn('[Writing] Live draft publish failed:', err);
                if (!this._draftPublishFailLogged) {
                    this._draftPublishFailLogged = true;
                    try {
                        if (window.LA && LA.logEvent) {
                            LA.logEvent('draft_publish_failed', {
                                draftId: this._teamDraftId(),
                                code: (err && err.code) || 'unknown'
                            });
                        }
                    } catch (e) {}
                }
            });
        } catch (e) { /* offline / no db — non-fatal */ }
    }

    _subscribeTeamDraft() {
        this._unsubscribeTeamDraft();
        const db = this._getDb();
        if (!db) return;
        // NOTE: no `!this.teamId` gate — see _publishDraft. The watcher must
        // attach to the same fallback channel the writer publishes on.
        try {
            this._draftUnsub = db.collection('teamDrafts').doc(this._teamDraftId())
                .onSnapshot(
                    (snap) => {
                        const data = (snap && snap.exists) ? (snap.data() || {}) : null;
                        this._applyDraftToReadOnlyForm(data);
                    },
                    (err) => {
                        // A silent listener failure would leave the mirrored
                        // form frozen — always leave a trace.
                        console.warn('[Writing] Live draft listener failed:', err);
                    }
                );
        } catch (e) { /* no db — preview stays on its placeholder */ }
    }

    _unsubscribeTeamDraft() {
        if (typeof this._draftUnsub === 'function') { try { this._draftUnsub(); } catch (e) {} }
        this._draftUnsub = null;
    }

    // Mark every response surface read-only (or editable again). CSS alone
    // (pointer-events) can't block keyboard input, so the attributes are the
    // real gate; the .wa-readonly class only handles the visual treatment.
    _setWritingSurfacesReadOnly(on) {
        const structured = document.getElementById('structured-response');
        if (structured) {
            structured.querySelectorAll('input.template-field').forEach((inp) => { inp.readOnly = !!on; });
            // The checkboxes are not set with `box.disabled = !!on`, which drops a
            // control out of the tab order AND out of the accessibility tree.
            // The text fields beside them stay announced (readOnly keeps
            // them there); disabled checkboxes would vanish, so a watcher using
            // a screen reader could not perceive half the template at all.
            //
            // NOT `readOnly`, the more obvious alternative: the HTML
            // readonly attribute has no effect on a checkbox. Setting it
            // would have left the watcher able to tick boxes — changes that
            // never reach the team and are wiped by the Recorder's next
            // broadcast.
            //
            // aria-disabled keeps the box focusable and announced ("dimmed"),
            // and _guardReadOnlyChecks below is what actually stops the tick.
            structured.querySelectorAll('input[type="checkbox"]').forEach((box) => {
                box.disabled = false;
                box.setAttribute('aria-disabled', on ? 'true' : 'false');
            });
            this._guardReadOnlyChecks(structured);
        }
        const ta = document.getElementById('team-response');
        if (ta) ta.readOnly = !!on;
    }

    /**
     * Stop a watcher toggling a mirrored checkbox, now that the box is
     * no longer `disabled`. Delegated and installed once: the template is
     * re-rendered on every scaffold switch, so a per-box listener would be
     * lost or duplicated.
     * @private
     */
    _guardReadOnlyChecks(structured) {
        if (structured._msReadOnlyGuard) return;
        structured._msReadOnlyGuard = true;
        const blocked = (e) => {
            const box = e.target;
            return box && box.type === 'checkbox' &&
                box.getAttribute('aria-disabled') === 'true';
        };
        structured.addEventListener('click', (e) => {
            if (blocked(e)) e.preventDefault();
        });
        structured.addEventListener('keydown', (e) => {
            // Space is what toggles a focused checkbox. Everything else —
            // Tab, arrows, screen-reader navigation — must still work, which
            // is the whole point of keeping the box focusable.
            if (blocked(e) && (e.key === ' ' || e.key === 'Spacebar')) e.preventDefault();
        });
    }

    /**
     * The watcher's "you can see it fill in live" promise was silent.
     * The mirror writes values straight into the fields, and a value set from
     * script fires no event a screen reader reports, so nothing was spoken.
     *
     * A live region wrapped around the whole form would be worse than
     * nothing: it would re-read every field on every keystroke the Recorder
     * makes. The announcement is a short debounced status instead — enough
     * to know the form is moving, at which point the (now reachable) fields
     * can be read on demand.
     * @private
     */
    _announceWatchUpdate(kind) {
        const host = document.getElementById('writing-area') ||
            document.getElementById('writing-screen');
        if (!host) return;
        let live = document.getElementById('writing-watch-live');
        if (!live) {
            live = document.createElement('div');
            live.id = 'writing-watch-live';
            live.setAttribute('role', 'status');
            live.setAttribute('aria-live', 'polite');
            live.setAttribute('aria-atomic', 'true');
            live.style.cssText = 'position:absolute; left:-9999px; top:auto;' +
                ' width:1px; height:1px; overflow:hidden;';
            host.appendChild(live);
        }
        clearTimeout(this._watchAnnounceTimer);
        this._watchAnnounceTimer = setTimeout(() => {
            const msg = (kind === 'text')
                ? (window.i18nT ? window.i18nT('watch.live.text', 'Your Recorder updated the response.')
                                : 'Your Recorder updated the response.')
                : (window.i18nT ? window.i18nT('watch.live.form', 'Your Recorder updated the form.')
                                : 'Your Recorder updated the form.');
            // Same text twice in a row is not re-announced by most screen
            // readers, so nudge it with a trailing space that alternates.
            live.textContent = (live.textContent === msg) ? msg + ' ' : msg;
        }, 1500);
    }

    // Mirror the Recorder's broadcast into the watcher's read-only form so
    // every role sees the actual template filling up live. Structured mode
    // maps per-field values by index (same count guard as
    // _rehydrateStructuredFromText); LOW scaffolding mirrors the flat text
    // into the textarea.
    _applyDraftToReadOnlyForm(data) {
        if (this._isDesignatedWriter()) return;   // watchers only
        // Never replay a broadcast from another location/scenario into the current
        // form (e.g. a stale _lastDraftData after advancing to the next
        // location — the fresh template must stay blank until the Recorder
        // types here).
        if (data) {
            const scen = (this.currentScenario && this.currentScenario.id) || '';
            if ((data.locationIndex ?? 0) !== (this.currentLocationIndex || 0)) return;
            if (data.scenarioId && scen && data.scenarioId !== scen) return;
        }
        const text = data ? (data.text || '') : '';
        if (text && text.trim()) {
            // Remember the latest broadcast so it can be carried over if the
            // Recorder's seat passes to this student (_applyWritingRoleGate).
            this._lastDraftText = text;
        }
        this._lastDraftData = data || null;

        const structured = document.getElementById('structured-response');
        const structuredVisible = structured && structured.style.display !== 'none';
        if (structuredVisible) {
            if (!data || !Array.isArray(data.fields)) return; // nothing broadcast yet
            const inputs = structured.querySelectorAll('input.template-field');
            // Track whether anything actually moved, so the watcher is
            // not told "updated" on a re-broadcast of identical content.
            let changed = false;
            if (inputs.length && data.fields.length === inputs.length) {
                inputs.forEach((inp, i) => {
                    const v = data.fields[i] || '';
                    if (inp.value !== v) { inp.value = v; changed = true; }
                });
            }
            const boxes = structured.querySelectorAll('input[type="checkbox"]');
            if (Array.isArray(data.checks) && boxes.length && data.checks.length === boxes.length) {
                boxes.forEach((box, i) => {
                    const next = !!data.checks[i];
                    if (box.checked !== next) { box.checked = next; changed = true; }
                });
            }
            if (changed) this._announceWatchUpdate('form');
            // Values set from script fire no input event: the count beside
            // the button follows the Recorder's typing here.
            if (changed && typeof this._updateFillCount === 'function') this._updateFillCount();
            return;
        }

        const guided = document.getElementById('guided-freeform');
        const guidedVisible = guided && guided.style.display !== 'none';
        const ta = document.getElementById('team-response');
        // No readOnly gate here: the designated-writer early return above is
        // the real guard, and transient unlock states (e.g. right after an
        // Undo) must not freeze the mirror.
        if (guidedVisible && ta && ta.value !== text) {
            ta.value = text;
            this._announceWatchUpdate('text');
            if (typeof this._updateFillCount === 'function') this._updateFillCount();
        }
    }

    // When a non-recorder takes over writing via the manual fallback, don't lose
    // what the Recorder already broadcast: prefill the (now editable) free-form
    // textarea if it's empty, and surface the carried text as a read-only
    // reference so it's visible regardless of which scaffold surface is active.
    _seedFallbackFromRecorder(writingArea, el) {
        const text = (this._lastDraftText || '').trim();
        if (!text || !writingArea) return;

        // Prefill the free-form textarea when it's the active, still-empty surface.
        const ta = document.getElementById('team-response');
        const guided = document.getElementById('guided-freeform');
        const guidedVisible = guided && guided.style.display !== 'none';
        if (ta && guidedVisible && !ta.value.trim()) {
            ta.value = this._lastDraftText;
            try { ta.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
        }

        // Read-only reference of what the Recorder had written, so it's never
        // hidden by the fallback (structured templates can't be auto-filled).
        if (!document.getElementById('writing-carried-draft')) {
            const ref = document.createElement('div');
            ref.id = 'writing-carried-draft';
            ref.className = 'mv-live-preview';
            ref.innerHTML = `<h4>${el ? 'Από τον Καταγραφέα (αντιγράφηκε)' : "Carried over from your Recorder"}</h4>`
                + `<div class="mv-live-text"></div>`;
            ref.querySelector('.mv-live-text').textContent = this._lastDraftText;
            writingArea.insertBefore(ref, writingArea.firstChild);
        }
    }

    _ensureWritingGateStyle() {
        if (document.getElementById('mv-writing-gate-style')) return;
        const st = document.createElement('style');
        st.id = 'mv-writing-gate-style';
        st.textContent = [
            // The form stays VISIBLE for every role — non-Recorders just can't
            // interact with it (readOnly/disabled are set on the inputs too,
            // so keyboard access is blocked as well as pointer access).
            '.writing-area.wa-readonly #structured-response input,',
            '.writing-area.wa-readonly #guided-freeform textarea,',
            '.writing-area.wa-readonly #guided-freeform input { pointer-events:none; background:#F5F7F9 !important; color:#374151; }',
            '.mv-live-preview { background:#F1F6F9; border:1px solid #BFD7E0; border-left:4px solid #11657D; border-radius:10px; padding:14px 16px; margin-bottom:14px; }',
            '.mv-live-preview h4 { margin:0 0 8px; font-size:0.9rem; color:#11657D; display:flex; align-items:center; gap:8px; font-weight:700; }',
            '.mv-live-preview .mv-live-dot { width:8px; height:8px; border-radius:50%; background:#1F7A4D; flex:none; animation:mvpulse 1.6s infinite; }',
            '.mv-live-preview .mv-live-text { white-space:pre-wrap; font-size:0.98rem; line-height:1.5; color:#1F2A37; min-height:2.4em; }',
            '.mv-live-preview .mv-live-text.empty { color:#8A94A0; font-style:italic; }',
            '@keyframes mvpulse { 0%{box-shadow:0 0 0 0 rgba(31,122,77,.5)} 70%{box-shadow:0 0 0 7px rgba(31,122,77,0)} 100%{box-shadow:0 0 0 0 rgba(31,122,77,0)} }'
        ].join('\n');
        document.head.appendChild(st);
    }

    /**
     * Paint the deliverable's genre badge above the writing form.
     *
     * The badge shows a label for the closed set of type slugs. `task.type`
     * is a slug the scenario author writes — 'guest_incident_report' — and
     * the raw field would read "GUEST INCIDENT REPORT" in both languages, on
     * a screen whose every other word is translated. Each slug has a proper
     * label in both languages; an unknown slug falls back to the
     * de-slugged English.
     *
     * The label is not uppercased in JavaScript: `.task-badge` already carries
     * text-transform:uppercase, and String.prototype.toUpperCase keeps the tonos
     * ("Έκθεση" → "ΈΚΘΕΣΗ"), whereas Greek orthography drops accents in
     * all-caps. Browsers implement that language-specific rule for CSS
     * text-transform, so the casing is left to the stylesheet.
     *
     * The type is remembered so a mid-task language switch can re-stamp it —
     * showWritingTask does not re-run on a toggle.
     */
    _renderTaskTypeBadge(type) {
        const el = document.getElementById('task-type');
        if (!el) return;
        this._taskTypeShown = type;
        const slug = String(type == null ? '' : type).trim();
        const fallback = slug.replace(/_/g, ' ');
        const key = 'taskType.' + slug.toLowerCase();
        el.textContent = (slug && window.i18nT) ? window.i18nT(key, fallback) : fallback;
    }

    /**
     * Open (or re-open) the clock for the station now on screen.
     *
     * station_duration_sec reported only the post-AR fragment.
     * locationStartTime was an in-memory field, stamped Date.now() on every
     * render, and the trip into the AR view is a FULL PAGE NAVIGATION
     * (openARCameraView ends in window.location.href, scene-viewer's "Begin
     * inspection report" navigates back). Nothing flushed on the way out and
     * scene-viewer emits no location_duration at all, so the pre-launch
     * briefing time and the entire AR segment were dropped and only the
     * post-return remainder was logged.
     *
     * That made one exported column mean two things: where a location_duration
     * event exists research-analytics-export prefers it, and where one does
     * not it falls back to max-minus-min over the station's events — the FULL
     * span, AR included. The truncated number is the one that shipped.
     *
     * Persisting the start makes the emitted event mean what the column says.
     * Scoped to scenario + station so a different station cannot inherit it,
     * and aged out so a clock left open yesterday cannot turn into a
     * ten-hour station.
     * @private
     */
    _openStationClock() {
        const idx = this.currentLocationIndex;
        const scenarioId = (this.currentScenario && this.currentScenario.id) || null;
        this._timedLocationIndex = idx;

        // A render before the scenario is known — the resume path does one on
        // boot. It has nothing to scope a clock by, so it takes an in-memory
        // start and LEAVES THE STORED RECORD ALONE. Writing a scenario-less
        // clock here is what destroyed the real one on the way back from the
        // AR view, measured as a 0-second station.
        if (!scenarioId) {
            this.locationStartTime = Date.now();
            return;
        }

        const resumed = this._readStationClock();
        if (resumed && resumed.locationIndex === idx
            && (resumed.scenarioId === scenarioId || resumed.scenarioId === null)) {
            this.locationStartTime = resumed.startedAt;
            // Re-stamp the scenario now that it is known, so the next render
            // matches on the id rather than on the null tolerance above.
            if (resumed.scenarioId === null) this._writeStationClock(resumed.startedAt, idx, scenarioId);
            return;
        }
        this.locationStartTime = Date.now();
        this._writeStationClock(this.locationStartTime, idx, scenarioId);
    }

    /**
     * How long the student has been at the station, in seconds.
     *
     * Reads the PERSISTED start in preference to the in-memory one, and that
     * ordering is the whole fix. The return from the AR view is a fresh page:
     * the resume path renders before the scenario id is known, so the
     * in-memory clock is re-stamped at boot and would report a 0-second
     * station. The stored record is scoped to the station and still holds the
     * arrival time from before the AR trip.
     * @private
     */
    _stationElapsedSec(locationIndex) {
        const stored = this._readStationClock();
        const startedAt = (stored && stored.locationIndex === locationIndex)
            ? Math.min(stored.startedAt, this.locationStartTime || stored.startedAt)
            : this.locationStartTime;
        if (!startedAt) return 0;
        return Math.round((Date.now() - startedAt) / 1000);
    }

    /** @private */
    _writeStationClock(startedAt, locationIndex, scenarioId) {
        try {
            localStorage.setItem(MV_STATION_CLOCK_KEY,
                JSON.stringify({ startedAt, locationIndex, scenarioId: scenarioId || null }));
        } catch (e) { /* storage full or blocked — the clock just won't survive */ }
    }

    /** @private */
    _readStationClock() {
        try {
            const raw = localStorage.getItem(MV_STATION_CLOCK_KEY);
            if (!raw) return null;
            const c = JSON.parse(raw);
            if (!c || typeof c.startedAt !== 'number') return null;
            const age = Date.now() - c.startedAt;
            if (!(age >= 0 && age < MV_STATION_CLOCK_MAX_AGE_MS)) return null;
            return c;
        } catch (e) { return null; }
    }

    /** @private */
    _clearStationClock() {
        try { localStorage.removeItem(MV_STATION_CLOCK_KEY); } catch (e) { /* nothing to do */ }
    }

    /**
     * The student typed into the team's report — on EITHER writing surface.
     *
     * Both instruments below live on both surfaces, not only on the
     * #team-response textarea. switchScaffoldLevel hides that textarea and
     * shows the structured template whenever the level is HIGH, and the level
     * is HIGH for weeks 0-3 (ResearchConfig.getScaffoldingLevel), so:
     *
     *   - time_to_first_input_sec must be measured for every AR station in the
     *     training week and the first three intervention weeks. The exporter
     *     reserves null in that column for the non-AR arms ("the metric does
     *     not exist at all" there), so a blank would make an AR team read
     *     exactly like a PAPER team;
     *   - the Living Story health must not decay to "idle" while a
     *     HIGH-scaffolding team is writing.
     *
     * Idempotent: firstInputTracked makes the measurement once per station,
     * whichever surface the student typed into first.
     * @private
     */
    _noteWritingInput() {
        // The writer has typed into this report (see _editedSinceOpen).
        this._editedSinceOpen = true;
        // Sent in an earlier lesson: it is open again.
        this._reopenReportFromEarlierLesson();
        // Typing the team's report is on-task work.
        if (window.LivingStory && typeof window.LivingStory.noteActivity === 'function') {
            window.LivingStory.noteActivity();
        }
        // 'type_response' means the Recorder TYPED. Its own flag rather
        // than firstInputTracked below: that one is only set when LA and a
        // writingStartTime exist, so borrowing it would log on every keystroke
        // whenever analytics is off.
        if (!this._typeResponseLogged && window.RoleCompliance && this.currentRole === 'recorder') {
            this._typeResponseLogged = true;
            window.RoleCompliance.logAction('type_response', {
                locationIndex: this.currentLocationIndex
            });
        }
        if (this.firstInputTracked || !this.writingStartTime || !window.LA) return;
        const timeToFirstInput = Date.now() - this.writingStartTime;
        window.LA.trackTimeToFirstInput(
            this.currentLocationIndex,
            timeToFirstInput,
            this.currentScenario?.locations?.[this.currentLocationIndex]?.writingTask?.type
        );
        this.firstInputTracked = true;
    }

    showWritingTask() {
        const location = this.currentScenario.locations[this.currentLocationIndex];
        const task = location.writingTask;
        // Quiet: reopened by the lesson's end to send the station's saved
        // draft (_openSavedReportForCapture sets the flag around the call),
        // not by the student: no reading time and no writing start are logged.
        const quiet = this._openingForCapture === true;

        if (!task) {
            mvAlert(window.i18nT('app.noWritingTask', 'No writing task for the current location'));
            return;
        }

        // Track reading time (time spent before opening writing task)
        if (!quiet && this.locationStartTime && window.LA) {
            const readingTime = Math.round((Date.now() - this.locationStartTime) / 1000);
            window.LA.trackTaskPhaseTime(this.currentLocationIndex, 'reading', readingTime);
        }

        // Track writing task start
        this.writingStartTime = Date.now();
        // Nothing typed into this report since it opened: until the writer
        // types, a blank form is never broadcast over the team's draft
        // (_sendDraftNow, _formHoldsNoWork).
        this._editedSinceOpen = false;
        this._formStation = this._draftLocationKey();   // whose form it is, on screen or left
        this.firstInputTracked = false; // Reset first input tracking
        this.lastTextLength = 0; // For text change tracking
        this.lastProgressUpdate = Date.now(); // For periodic progress tracking

        // A new location = a new live-draft channel. Drop the previous
        // location's cached broadcast so the scaffold re-lock can never
        // mirror old answers into the fresh template. The cached broadcast
        // TEXT goes with it: it feeds _seedFallbackFromRecorder, and a
        // teammate who writes again at the next station (the Recorder still
        // away, so the seat passes there too) would otherwise find the new
        // location's fresh textarea silently pre-filled — then autosaved and
        // re-broadcast under the NEW location's key — with the old location's
        // draft.
        this._lastDraftData = null;
        this._lastDraftText = '';
        // The takeover's "Carried over from your Recorder" reference box is
        // that same stale text; the writing screen persists across
        // locations, so drop any leftover here too.
        const staleCarried = document.getElementById('writing-carried-draft');
        if (staleCarried) staleCarried.remove();

        if (!quiet && window.LA) {
            window.LA.trackWritingEvent('start', {
                locationIndex: this.currentLocationIndex,
                taskType: task.type
            });
        }

        this._renderTaskTypeBadge(task.type);

        // The scenario's authored task instruction is the deliverable and the
        // source of truth (each location's writingTask.instruction, bilingual).
        // In the asymmetric (jigsaw) condition we APPEND a dynamic reminder of
        // which teammates' perspectives are still unshared — the one piece of
        // guidance the static task can't give. We must never REPLACE the task:
        // the task: a generic, HVAC-flavoured "reconstruct the timeline of
        // events" prompt would tell a tourism team to interview "witnesses"
        // instead of writing the hospitality report the scenario actually
        // defines.
        // Drawn here in full so the screen is never empty, and again after
        // the scaffolding loads (_renderTaskInstruction), which knows whether
        // the template is on screen. Who has told shows as four role marks
        // under it in the asymmetric arm (_renderToldTicks), not as an
        // appended sentence (RashomonNarrative getWritingPrompt).
        document.getElementById('task-instruction').textContent = this.getText(task.instruction);
        this._renderToldTicks();

        // (Removed) the collapsible "Story Context" panel. Students have already
        // read the scenario and done the AR experience by the writing step, so the
        // writing screen no longer re-surfaces the narrative — keeps their time
        // and attention on writing the response.

        // The open demo: what the simulated teammates say, above the form.
        this._renderDemoTeamShared();

        // Load scaffolding
        this.loadScaffolding(task.scaffolding);
        // The note under the logged findings follows the actual writing surface.
        this.renderSceneObservations();
        // The task line, now that the template's place is known.
        this._renderTaskInstruction();
        // «Γράψε στα αγγλικά» over an English form in the Greek app, and
        // "Help me write" open or folded as the class's design says.
        if (typeof this._applyWriteInEnglishNote === 'function') this._applyWriteInEnglishNote();
        if (typeof this._setWritingHelpOnArrival === 'function') this._setWritingHelpOnArrival();

        // Update the progress strip so the student can see how many writing
        // tasks the scenario has and which one they're on now.
        this.updateWritingProgressStrip();

        // Re-enable the submit button in case a previous location left it
        // in the "✓ Submitted" disabled state. Clearing inline styles lets
        // the .primary-btn CSS take over again.
        const submitBtnReset = document.getElementById('submit-btn');
        if (submitBtnReset) {
            submitBtnReset.disabled = false;
            // '' not 'false': the release guard in submitWritingTask's
            // finally block tests `!btn.dataset.submitted`, and the string
            // 'false' is truthy, so after any refused submit (empty
            // template, hotspot gate, "Keep editing" on the review)
            // the button would stay disabled with no message until the student
            // left and re-opened the writing screen.
            submitBtnReset.dataset.submitted = '';
            // dataset.pending is set when a submission is awaiting its
            // confirmation listener (line ~3747, and the offline path at
            // ~9878) and cleared in only two places — the affordance restore
            // and the click handler's rejection catch. If neither runs (an
            // offline submit whose listener never confirms, a tab closed
            // mid-flight), the flag survives into the NEXT location, where the
            // guard at ~9513 reads `!btn.dataset.pending` and refuses to arm
            // the button ever again: Submit is dead for the rest of the
            // lesson, silently, on a screen the student can still type into.
            submitBtnReset.dataset.pending = '';
            submitBtnReset.textContent = window.i18nT('writing.submitBtn', 'Submit Response');
            submitBtnReset.style.background = '';
            submitBtnReset.style.color = '';
            submitBtnReset.style.cursor = '';
        }

        // Load saved draft if exists. Only prefill the textarea when
        // LOW-scaffolding mode is active — the serialized structured-
        // template text would look like gibberish in a freeform textarea.
        // HIGH-scaffolding restoration happens in
        // _rehydrateStructuredFromText below, via the __structured stash.
        const draftKey = `${this.currentScenario.id}-loc${this.currentLocationIndex}`;
        const savedDraft = this.responses[this.currentScenario.id]?.[draftKey];
        const textareaEl = document.getElementById('team-response');
        const guidedEl = document.getElementById('guided-freeform');
        const guidedActive = guidedEl && guidedEl.style.display !== 'none';
        if (textareaEl) {
            textareaEl.value = (savedDraft && guidedActive) ? savedDraft : '';
        }

        // ====================================================================
        // MARS-VET: Render the required-observations checklist above the
        // writing textarea. The panel mirrors ARHotspots state and updates
        // live as students tap in the AR scene. In paper conditions the
        // items are directly clickable on the panel (emulating a printed
        // observation sheet).
        // ====================================================================
        this.renderHotspotChecklist();

        // Collaboration tracking. The "Collaborative Writing - Turn Taking" info
        // panel and a "Track Your Contribution" panel are not shown: the CASES
        // turn-taking and collaborative_contribution analytics come from the
        // typing listener below.
        if (window.CollabUI && this.collaborationEnabled) {
            // Track typing activity on textarea
            const textarea = document.getElementById('team-response');
            if (textarea) {
                textarea.addEventListener('input', (e) => {
                    // Collaboration UI tracking
                    if (window.CollabUI) {
                        window.CollabUI.trackTypingActivity(this.currentRole, textarea.value);
                    }
                    // Activity and time-to-first-input, shared with the
                    // HIGH-scaffolding structured surface — see the note on
                    // _noteWritingInput.
                    this._noteWritingInput();

                    // Text change tracking (mobile-friendly)
                    const currentLength = textarea.value.length;
                    const lengthDiff = currentLength - (this.lastTextLength || 0);

                    if (window.LA && Math.abs(lengthDiff) > 0) {
                        // Detect rapid large additions (possible paste on mobile)
                        if (lengthDiff > 50) {
                            window.LA.trackTextChange(this.currentLocationIndex, 'rapid_addition', {
                                charsAdded: lengthDiff,
                                possiblePaste: true
                            });
                        } else if (lengthDiff < -20) {
                            // Significant deletion
                            window.LA.trackTextChange(this.currentLocationIndex, 'deletion', {
                                charsDeleted: Math.abs(lengthDiff)
                            });
                        }
                    }
                    this.lastTextLength = currentLength;

                    // Periodic progress tracking (every 30 seconds)
                    const now = Date.now();
                    if (window.LA && (!this.lastProgressUpdate || now - this.lastProgressUpdate > 30000)) {
                        const text = textarea.value;
                        const wordCount = text.trim().split(/\s+/).filter(w => w).length;
                        window.LA.trackWritingProgress(
                            this.currentLocationIndex,
                            text.length,
                            wordCount
                        );
                        this.lastProgressUpdate = now;
                    }

                    // Debounced autosave so progress is preserved even if the
                    // student never clicks Save Draft (or never gets through
                    // the hotspot gate to formally submit). 1 s after the
                    // last keystroke we silently persist to localStorage.
                    if (this._autosaveTimer) clearTimeout(this._autosaveTimer);
                    const saveKey = `${this.currentScenario.id}-loc${this.currentLocationIndex}`;
                    this._autosaveTimer = setTimeout(() => {
                        this._autosaveTimer = null;
                        try { this.saveDraft(true, saveKey); } catch (err) {
                            console.warn('[autosave] saveDraft failed:', err);
                        }
                    }, 1000);
                });
            }
        }

        // Autosave when the student edits the HIGH-scaffolding structured
        // template too. Delegated input listener on #structured-response —
        // re-attaching is safe because a stable id means addEventListener
        // installs the handler once even if showWritingTask runs again.
        const structuredEl = document.getElementById('structured-response');
        if (structuredEl && !structuredEl._autosaveBound) {
            structuredEl.addEventListener('input', () => {
                // The same two instruments the freeform textarea carries. The
                // textarea is hidden whenever the level is HIGH (weeks 0-3), so they
                // must live here too: time_to_first_input_sec would otherwise be blank
                // for every AR station in those weeks, in a column whose own convention
                // reserves null for the non-AR arms, and the Living Story
                // health would decay to "idle" while a HIGH-scaffolding team was
                // typing.
                this._noteWritingInput();
                // A typing turn, as in the free-writing box. The template is
                // where the team types in the full-support weeks and after a
                // teacher's support bump, and the typing turns are the main
                // stream of turn_balance, so the measure means the same on both
                // surfaces only if both count them. The words are the ones
                // typed into the blanks (userText), never the template's
                // printed labels, which CASES would add to wordsContributed.
                if (window.CollabUI && this.collaborationEnabled) {
                    try {
                        const stats = this._getWritingResponseStats();
                        const typed = (stats && typeof stats.userText === 'string')
                            ? stats.userText : (this.collectWritingResponse() || '');
                        window.CollabUI.trackTypingActivity(this.currentRole, typed);
                    } catch (e) { /* a turn not counted must not stop the autosave below */ }
                }
                if (this._structuredAutosaveTimer) clearTimeout(this._structuredAutosaveTimer);
                const saveKey = `${this.currentScenario.id}-loc${this.currentLocationIndex}`;
                this._structuredAutosaveTimer = setTimeout(() => {
                    this._structuredAutosaveTimer = null;
                    try { this.saveDraft(true, saveKey); } catch (err) {
                        console.warn('[autosave] structured saveDraft failed:', err);
                    }
                }, 1000);
            });
            structuredEl.addEventListener('change', (e) => {
                if (e.target && e.target.matches('input[type="checkbox"]')) {
                    const group = e.target.dataset.group;
                    if (group && e.target.checked) {
                        structuredEl.querySelectorAll('input[type="checkbox"]').forEach(box => {
                            if (box !== e.target && box.dataset.group === group) box.checked = false;
                        });
                    }
                    try { this.saveDraft(true); } catch (err) {
                        console.warn('[autosave] checkbox saveDraft failed:', err);
                    }
                }
            });
            structuredEl._autosaveBound = true;
        }

        // Re-hydrate structured template fields from saved draft, if any.
        // The text-area path (LOW scaffolding) is already hydrated above.
        const draftKeyForRehydrate = `${this.currentScenario.id}-loc${this.currentLocationIndex}`;
        const savedDraftForRehydrate = this.responses[this.currentScenario.id]?.[draftKeyForRehydrate];
        const savedStashForRehydrate = this.responses[this.currentScenario.id]?.[draftKeyForRehydrate + '__structured'];
        if ((savedDraftForRehydrate || savedStashForRehydrate) && structuredEl && structuredEl.style.display !== 'none') {
            this._rehydrateStructuredFromText(structuredEl, savedDraftForRehydrate);
        }
        // Typed here before the team's answers had come, and left for another
        // station's report by then (_recoverDraftFromTeam): they join it now,
        // and what was typed, which has reached nobody, goes out with them.
        const late = this._lateDrafts && this._lateDrafts.get(this._teamDraftId());
        if (late) {
            this._lateDrafts.delete(this._teamDraftId());
            this._editedSinceOpen = true;
            this._joinTeamAnswers(late.base, late.text, late.stash, draftKeyForRehydrate);
        }

        // Clear feedback section
        const feedbackSection = document.getElementById('feedback-section');
        if (feedbackSection) {
            feedbackSection.style.display = 'none';
            feedbackSection.innerHTML = '';
        }

        this.showScreen('writing-screen');

        // In revision, what the student came for is the answers.
        // After showScreen so the container exists and the scaffold has been
        // rendered; the mirror is appended to the built form rather than
        // replacing it, because seeing the blanks BESIDE the expected answers
        // is the comparison that teaches.
        if (this._revisionReadOnly()) {
            try { this._setWritingSurfacesReadOnly(true); } catch (e) { /* no form */ }
            this._renderRevisionAnswers(location);
        }

        // No report clock: the team writes for as long as it needs, and the
        // lesson clock ends the lesson (session-timer.js sends a report in
        // progress, autoSubmitWriting, at its end). WritingTaskTimer is not
        // started; a deadline a tab parked earlier is dropped here, so none
        // comes back.
        try {
            if (window.WritingTaskTimer && typeof window.WritingTaskTimer.stop === 'function') {
                window.WritingTaskTimer.stop();
            }
        } catch (e) { /* non-fatal */ }

        // Log role compliance action.
        //
        // The logAction call lives in _noteWritingInput(), which the input
        // listeners call: opening the writing panel alone must not record "Type
        // Response" for a Recorder who typed nothing. The line below
        // re-arms the once-per-writing-session flag it uses.
        this._typeResponseLogged = false;
        if (window.RoleCompliance && this.currentRole) {
            window.RoleCompliance.setRole(this.currentRole);
        }

        // Recorder-only writing: lock the response surfaces for non-recorders.
        // Applied last so it wins over the submit-button reset above; targets the
        // containers so it holds even after scaffolding rebuilds their contents.
        // The writing page follows the Recorder's seat (js/recorder-seat.js),
        // so the gate knows who writes when the Recorder is not there.
        this._enterSeat(true);
        this._applyWritingRoleGate();
        // The writer's form came up blank while the team's draft for this
        // station holds answers (this device's own copy is missing or was
        // saved blank): put the team's answers back. Never over a typed one.
        if (!quiet) this._recoverDraftFromTeam({ intoForm: true });
        this._hideUndoStrips();
        const pending = this._pendingSubmissions?.get(this._teamDraftId());
        if (pending) this._showPendingSubmission(pending);

        // "4 of 10 blanks filled" beside Submit, kept up to date as the form
        // fills (from either surface, a word-bank chip, or the Recorder's
        // mirrored typing).
        if (typeof this._bindFillCount === 'function') this._bindFillCount();
        if (typeof this._updateFillCount === 'function') this._updateFillCount();
    }

    /**
     * Does the student's class carry a research arm? The team record is the
     * student app's authority for the arm and ConditionSystem can still be
     * null while it resolves, so either counts (the same two places
     * _applyClassSettings and _visibilityCondition look). The open demo has
     * none. Reads only.
     * @private
     */
    _hasResearchArm() {
        try {
            const cs = window.ConditionSystem;
            if (cs && typeof cs.getCondition === 'function' && cs.getCondition()) return true;
        } catch (e) { /* fall through to the team record */ }
        try {
            const team = (this.teamId && window.TeamManager
                && typeof window.TeamManager.getTeamById === 'function')
                ? window.TeamManager.getTeamById(this.teamId) : null;
            return !!(team && team.condition);
        } catch (e) {
            return false;
        }
    }

    /**
     * "Help me write" (#scaffolding-section, a <details>) on arrival at a
     * station's writing task: open in a class with a research arm, so every
     * support the week shows on arrival is in view there as before (only
     * below the form); folded in a class without an
     * arm and in the demo, so the form comes first. Set once per station: a return from the station page finds
     * it as the student left it.
     * @private
     */
    _setWritingHelpOnArrival() {
        const help = document.getElementById('scaffolding-section');
        if (!help || !('open' in help)) return;
        const key = [(this.currentScenario && this.currentScenario.id) || '', this.currentLocationIndex].join('|');
        if (this._writingHelpKey === key) return;
        this._writingHelpKey = key;
        help.open = this._hasResearchArm();
    }

    /**
     * «Γράψε στα αγγλικά» above the form while the app is in Greek and the
     * form is English. A Greek student met an all-English slip with nothing
     * saying the report is written in English;
     * the authored templates are English, a teacher's own may be Greek.
     * Greek only, so one language stays on screen (AR_SCENE_PLAYBOOK.md §8).
     * @private
     */
    _applyWriteInEnglishNote() {
        const note = document.getElementById('writing-lang-note');
        if (!note) return;
        let show = false;
        try {
            if ((this.currentLanguage || 'en') === 'el' && !this._revisionReadOnly()) {
                const loc = (this.currentScenario && Array.isArray(this.currentScenario.locations))
                    ? this.currentScenario.locations[this.currentLocationIndex] : null;
                const task = loc && loc.writingTask;
                const high = task && task.scaffolding && task.scaffolding.high;
                const tpl = (high && typeof high.template === 'string') ? high.template : '';
                show = !!task && MARSVETApp._isEnglishText(tpl || task.instruction?.en);
            }
        } catch (e) { show = false; }
        note.textContent = show ? window.i18nT('writing.writeInEnglish', 'Write in English') : '';
        note.hidden = !show;
    }

    /** More Latin letters than Greek ones: the text is English. @private */
    static _isEnglishText(s) {
        const text = String(s || '');
        const latin = (text.match(/[A-Za-z]/g) || []).length;
        const greek = (text.match(/[Ͱ-Ͽἀ-῿]/g) || []).length;
        return latin > 0 && latin > greek;
    }

    /**
     * "4 of 10 blanks filled" (a fill-in form) or "35 words" (free writing)
     * beside Submit. Read off the live form, as the submit gate reads it
     * (_getWritingResponseStats); display only.
     * @private
     */
    _updateFillCount() {
        const el = document.getElementById('writing-fill-count');
        if (!el) return;
        const t = (k, f) => (window.i18nT ? window.i18nT(k, f) : f);
        let text = '';
        try {
            const stats = this._getWritingResponseStats();
            if (stats.mode === 'structured' && stats.totalFields > 0) {
                text = (stats.totalFields === 1
                    ? t('writing.fillCount.one', '{filled} of {total} blank filled')
                    : t('writing.fillCount', '{filled} of {total} blanks filled'))
                    .replace('{filled}', String(stats.filledFields))
                    .replace('{total}', String(stats.totalFields));
            } else if (stats.mode === 'textarea') {
                const words = String(stats.userText || '').split(/\s+/).filter(Boolean).length;
                text = (words === 1 ? t('writing.wordCount.one', '{n} word') : t('writing.wordCount', '{n} words'))
                    .replace('{n}', String(words));
            }
        } catch (e) { text = ''; }
        el.textContent = text;
    }

    /** One delegated listener for the count, on both writing surfaces. @private */
    _bindFillCount() {
        if (this._fillCountBound) return;
        const area = document.querySelector('#writing-screen .writing-area');
        if (!area || typeof area.addEventListener !== 'function') return;
        this._fillCountBound = true;
        const update = () => { try { this._updateFillCount(); } catch (e) { /* display only */ } };
        area.addEventListener('input', update);
        area.addEventListener('change', update);
    }

    /**
     * The vocabulary words a report uses, for the review before sending.
     *
     * The review said "Used 0 vocabulary words" to students who had used
     * them: it knew only the stations' word
     * lists, matched only the exact form ("signature" missed "signatures",
     * "calibration" missed "calibrated"), and not the words the scene itself
     * taught ("perished", "jammed"), which the Finding Builder shows as
     * vocabulary with a gloss. Now a word counts in any form of its family
     * (_sameWordFamily), and the scene's words the student logged count too
     * (the findings the scene viewer keeps on the device). A term of two
     * words counts when both are there. A word on a list and the scene's
     * word in another form ("signature", "signatures") count once, in the
     * list's form. Display only: the vocabUsed the pending submission
     * carries is counted as before.
     * @returns {string[]} the terms used, as authored, each once
     * @private
     */
    _vocabularyUsed(text) {
        const stems = new Set(String(text || '').toLowerCase().split(/[^a-z]+/)
            .filter(w => w.length >= 2).map(w => MARSVETApp._wordStem(w)));
        if (!stems.size) return [];
        const terms = [];
        const kept = [];
        const family = (s) => s.toLowerCase().split(/[^a-z]+/).filter(w => w.length >= 2).map(w => MARSVETApp._wordStem(w));
        const add = (term) => {
            const s = String(term || '').trim();
            const words = s ? family(s) : [];
            if (!words.length) return;
            const again = kept.some(k => k.length === words.length && k.every((w, i) => MARSVETApp._sameWordFamily(w, words[i])));
            if (!again) { kept.push(words); terms.push(s); }
        };
        try {
            (this.currentScenario && Array.isArray(this.currentScenario.locations) ? this.currentScenario.locations : [])
                .forEach(loc => ((loc && ((loc.content && loc.content.vocabulary) || loc.vocabulary)) || [])
                    .forEach(v => { if (v && typeof v.term === 'string') add(v.term); }));
        } catch (e) { /* no word lists */ }
        this._sceneTermsLogged().forEach(add);
        const stemList = Array.from(stems);
        return terms.filter((term) => {
            const words = term.toLowerCase().split(/[^a-z]+/).filter(w => w.length >= 2);
            return words.length > 0 && words.every((w) => {
                const ws = MARSVETApp._wordStem(w);
                return stemList.some(s => MARSVETApp._sameWordFamily(ws, s));
            });
        });
    }

    /**
     * The scene's words (the Finding Builder's term, in English: the report's
     * language) in the findings the student logged at the scenario's
     * stations, as the scene viewer stores them on the device
     * (scene-viewer.html persistVerdicts). Read only.
     * @private
     */
    _sceneTermsLogged() {
        const out = [];
        const sid = this.currentScenario && this.currentScenario.id;
        if (!sid) return out;
        const roles = ((typeof this._getEffectiveRoles === 'function' && this._getEffectiveRoles()) || [])
            .concat([this.currentRole || '']);
        const count = Array.isArray(this.currentScenario.locations) ? this.currentScenario.locations.length : 0;
        for (let idx = 0; idx < count; idx++) {
            new Set(roles).forEach((role) => {
                try {
                    const raw = localStorage.getItem('marsvet:findings:' + sid + '::' + idx + '::' + (role || ''));
                    const findings = raw ? ((JSON.parse(raw) || {}).findings || {}) : {};
                    Object.keys(findings).forEach((k) => {
                        const term = findings[k] && findings[k].term;
                        const en = term && (typeof term === 'string' ? term : term.en);
                        if (en) out.push(en);
                    });
                } catch (e) { /* storage unavailable */ }
            });
        }
        return out;
    }

    /**
     * A word's stem, for "the same word in another form": lower case, a
     * common ending off (-ation, -ing, -ies/-ied, -er, -es, -ed, -s), a
     * doubled last consonant halved (jammed → jam) and a final e dropped.
     * @private
     */
    static _wordStem(word) {
        let s = String(word || '').toLowerCase();
        const rules = [['ations', ''], ['ation', ''], ['ings', ''], ['ing', ''], ['ies', 'y'], ['ied', 'y'],
            ['ers', ''], ['er', ''], ['es', ''], ['ed', ''], ['s', '']];
        for (const [suffix, put] of rules) {
            if (s.length > suffix.length + 2 && s.endsWith(suffix)) { s = s.slice(0, -suffix.length) + put; break; }
        }
        if (/([b-df-hj-np-tv-z])\1$/.test(s)) s = s.slice(0, -1);
        if (s.length > 3 && s.endsWith('e')) s = s.slice(0, -1);
        return s;
    }

    /**
     * The checked blanks of a report graded against its answer key, each
     * with its label (the words before it, its aria-label), the student's
     * value and the grade: 'correct', 'wrong' or 'empty'. Graded by the same
     * CASES.gradeAnswerBlank, on the same values, as the score itself
     * (cases-framework.js _validateStructuredWithAnswers), so the list and
     * the count can never disagree. Nothing is stored or logged. Each blank
     * carries one answer its key accepts, in English (AnswerKey.firstAnswer),
     * which the result shows beside a wrong or empty blank.
     * @returns {Array<{label: string, value: string, status: string, expected: string}>}
     * @private
     */
    _checkedBlanks(stats, result) {
        try {
            if (!result || result.graded !== 'answers' || !stats || !Array.isArray(stats.answers)) return [];
            const cases = window.CASES;
            if (!cases || typeof cases.gradeAnswerBlank !== 'function') return [];
            const values = Array.isArray(stats.fieldValues) ? stats.fieldValues : [];
            const labels = Array.isArray(stats.fieldLabels) ? stats.fieldLabels : [];
            const key = window.AnswerKey;
            const expected = (spec) => (key && typeof key.firstAnswer === 'function' ? key.firstAnswer(spec) : '');
            const out = [];
            stats.answers.forEach((spec, i) => {
                if (spec === null || spec === undefined) return;
                out.push({ label: labels[i] || '', value: String(values[i] || ''), status: cases.gradeAnswerBlank(spec, values[i]), expected: expected(spec) });
            });
            return out;
        } catch (e) {
            return [];
        }
    }

    /** Two stems of one word family: equal, or a stem of 5+ letters that starts the other. @private */
    static _sameWordFamily(a, b) {
        if (!a || !b) return false;
        if (a === b) return true;
        const short = a.length <= b.length ? a : b;
        const long = a.length <= b.length ? b : a;
        return short.length >= 5 && long.startsWith(short);
    }

    async loadScaffolding(scaffolding) {
        if (!scaffolding) {
            document.getElementById('scaffolding-section').classList.add('hidden');
            return;
        }

        document.getElementById('scaffolding-section').classList.remove('hidden');

        // Scaffolding level is week-based: HIGH for weeks 1-3, LOW for weeks 4-6
        // (ResearchConfig.getScaffoldingLevel is the canonical rule). There is no
        // MEDIUM level in the study. The class's CEFR level never changes the
        // level: it decides which of the supports the level allows start shown
        // (switchScaffoldLevel -> _resolveWritingSupports).
        // A library extension scenario has no week of its own and runs at the
        // level of the week the class is on (getScaffoldingWeekForScenario);
        // every sequence scenario runs at its own week.
        let defaultLevel;
        const week = (typeof window.getScaffoldingWeekForScenario === 'function')
            ? window.getScaffoldingWeekForScenario(this.currentScenario, this.getCurrentWeek())
            : this.currentScenario.week;
        if (window.ResearchConfig) {
            defaultLevel = window.ResearchConfig.getScaffoldingLevel(week).toLowerCase();
        } else {
            defaultLevel = (week <= 3) ? 'high' : 'low';
        }

        // Teacher "Add scaffolding" intervention overrides the week/CEFR
        // default for the team (see _initTeacherInterventionsListener). Only
        // raises support — a bump always means full ('high') scaffolding.
        const scaffoldOverride = this._getScaffoldOverride();
        if (scaffoldOverride) {
            defaultLevel = scaffoldOverride;
        }

        // Store scaffolding data for tab switching
        this.currentScaffolding = scaffolding;
        this.switchScaffoldLevel(defaultLevel);
    }

    /**
     * Render the writing screen for a scaffolding level.
     *
     * The teacher's "Add scaffolding" bump re-renders the writing screen while
     * the team is mid-sentence, and BOTH re-renders must keep the work:
     *
     *   LOW → HIGH   hides #guided-freeform and shows the structured template.
     *                The Recorder's paragraphs sit in the (now
     *                hidden) textarea, but collectWritingResponse() picks its
     *                source by which surface is VISIBLE — so the submission,
     *                the graded response and the broadcast team draft all
     *                became the blank template, and _finalizeTeamDraft then
     *                skipped the empty form, leaving every teammate on
     *                "Not completed".
     *
     *   HIGH → HIGH  renderStructuredTemplate() rewrites innerHTML, so every
     *                blank the Recorder had already filled came back empty.
     *                (A week 1-3 team is on HIGH by default, so HIGH → HIGH is the
     *                common case.)
     *
     * `opts.preserveWork` keeps whatever surface is on screen when it holds
     * the team's work, and carries filled template blanks across a re-render.
     * We do NOT migrate free prose into named template blanks: which sentence
     * belongs in which blank is a guess, and a wrong guess reads as the team's
     * own answer. Keeping their paragraphs and adding the HIGH hints gives
     * them the support the teacher asked for without inventing content.
     *
     * Only _applyScaffoldingBump passes it. On the normal load path the
     * textarea still holds the PREVIOUS location's draft when the method runs
     * (showWritingTask clears it a few lines later), so preserving
     * unconditionally would strand a fresh location in freeform mode.
     */
    switchScaffoldLevel(level, opts = {}) {
        // Remembered so a mid-task language toggle can re-render the hints
        // in place (setLanguage re-invokes the same level with preserveWork).
        this._activeScaffoldLevel = level;
        // Track scaffolding selection
        if (window.LA) {
            window.LA.trackScaffoldingSelection(level, this.currentLocationIndex);
        }

        // Update scaffolding level indicator (replaces old tabs)
        const labelEl = document.getElementById('scaffolding-level-label');
        const descEl = document.getElementById('scaffolding-level-desc');
        const indicatorEl = document.getElementById('scaffolding-level-indicator');

        if (labelEl && descEl && indicatorEl) {
            // NOTE: Only HIGH and LOW scaffolding levels exist in the study
            // MEDIUM has been removed per research design
            const levelInfo = {
                'high': { label: window.i18nT('writing.fullSupport', 'Full Support'), color: '#121A24' },
                'low': { label: window.i18nT('writing.minimalSupport', 'Minimal Support'), color: '#A8612C' }
            };
            const info = levelInfo[level] || levelInfo['high'];
            labelEl.textContent = info.label;
            // Descriptor subtitle intentionally removed — the level name is
            // enough; the mechanics are visible in the worksheet itself.
            descEl.textContent = '';
            descEl.style.display = 'none';
            indicatorEl.style.background = `${info.color}`;
        }

        // Get scaffolding data
        const scaffold = this.currentScaffolding?.[level];
        const container = document.getElementById('scaffold-content');
        const structuredResponse = document.getElementById('structured-response');
        const guidedFreeform = document.getElementById('guided-freeform');
        const sentenceStarters = document.getElementById('sentence-starters');

        if (!scaffold) {
            // The early `return` fired BEFORE the block below that reveals a
            // writing surface, and #guided-freeform (which holds the
            // #team-response textarea) defaults to display:none. So a student
            // whose team was bumped on a scenario with no highScaffolding —
            // hvac-refrigeration-05 and -06 carry lowScaffolding only — got an
            // error string and NO WAY TO WRITE AT ALL. They could not compose
            // or submit the team's response.
            //
            // Fall back to whatever level the scenario does have. The teacher
            // asked for more support; the honest answer when there is none to
            // give is the support that exists, not a dead screen.
            const fallbackLevel = ['high', 'low'].find(l => l !== level && this.currentScaffolding?.[l]);
            if (fallbackLevel) {
                console.warn('[Writing] No ' + level + ' scaffolding for this scenario — using ' + fallbackLevel);
                // Forward opts: a bump that lands here is still a bump, and
                // the team's in-progress writing must survive the fallback.
                return this.switchScaffoldLevel(fallbackLevel, opts);
            }
            // Neither level exists. Say so in the hints area, but REVEAL THE
            // TEXTAREA regardless — a student with no template must still be
            // able to write.
            container.innerHTML = '<p>' + window.i18nT('writing.noScaffolding', 'No scaffolding available for the current level') + '</p>';
            // A previous task's closed hints must not hide the notice.
            if (container.style) container.style.display = '';
            if (structuredResponse) structuredResponse.style.display = 'none';
            if (guidedFreeform) guidedFreeform.style.display = 'block';
            if (sentenceStarters) sentenceStarters.style.display = 'none';
            if (typeof this._renderWritingSupports === 'function') this._renderWritingSupports(null);
            return;
        }

        // The writing supports: what the week's level allows (the fade) and
        // which of them start shown (the class's CEFR level). See
        // _resolveWritingSupports. Null only where the resolver is absent,
        // which keeps the plain render: every hint shown, the template by level.
        const supports = (typeof this._resolveWritingSupports === 'function')
            ? this._resolveWritingSupports(level, scaffold) : null;
        const hintsShown = !supports || supports.shown.hints;

        // Show hints in scaffold-content area. No heading: the "Hints"
        // toggle above names the panel (each support is named once), and
        // the list carries the name for
        // a screen reader.
        let html = '';
        if (scaffold.hints && scaffold.hints.length) {
            const hintsName = window.i18nT ? window.i18nT('writing.supports.hints', 'Hints') : 'Hints';
            html += `
                <ul class="hints-list" aria-label="${this.escapeHTML(hintsName)}" style="margin: 0; padding-left: 0; font-size: 0.9em;">
                    ${scaffold.hints.map(h => `<li style="margin-bottom: 6px;">${this.escapeHTML(this.getText(h))}</li>`).join('')}
                </ul>
            `;

            // No hint use is logged here. Rendering the hints is not a
            // student's request: the list paints on arrival, on a language
            // flip and on a teacher's "Add scaffolding", and it painted a
            // hint_usage event each time, so hints_used counted screens, not
            // requests. Every hint_usage is a student's request for help:
            // opening the hints (toggleWritingSupport), a word-bank term or a
            // sentence starter (insertStarter). A checklist tick is not one:
            // it logs checklist_tick (trackChecklistItem).
        }
        container.innerHTML = html || '';
        if (supports && container.style) container.style.display = hintsShown ? '' : 'none';

        // === SMART SCAFFOLDING: Show appropriate response area based on level ===

        // Decide which surface to render BEFORE touching either one.
        // When preserving, the surface the team is writing on wins over the
        // level's default surface; the hints above have already been swapped,
        // which is the support the bump was actually for.
        const structuredVisibleNow = structuredResponse && structuredResponse.style.display !== 'none';
        const workSnapshot = (opts.preserveWork && structuredVisibleNow)
            ? this._snapshotStructuredFields(structuredResponse)
            : null;
        const hasStructuredWork = !!workSnapshot
            && (workSnapshot.fields.some(v => String(v || '').trim()) || workSnapshot.checks.some(Boolean));
        const freeformValue = (() => {
            const ta = document.getElementById('team-response');
            return ta ? String(ta.value || '') : '';
        })();
        const hasFreeformWork = !structuredVisibleNow && !!freeformValue.trim();
        const keepSurface = !!opts.preserveWork && (structuredVisibleNow ? hasStructuredWork : hasFreeformWork);
        // A kept structured surface still needs a template to re-render from;
        // without one the branch below would replace the team's filled blanks
        // with a "not available" notice, which is the loss preserveWork guards against.
        // The level's own surface is the fade's: the full template under HIGH
        // (fullSentenceTemplates), withdrawn under LOW.
        let renderStructured = keepSurface
            ? (structuredVisibleNow && !!scaffold.template)
            : (supports ? supports.template : level === 'high');

        if (renderStructured) {
            // FULL SUPPORT: Show structured fill-in-the-blank template
            structuredResponse.style.display = 'block';
            guidedFreeform.style.display = 'none';

            if (scaffold.template) {
                // Parse template into fillable fields
                structuredResponse.innerHTML = this.renderStructuredTemplate(scaffold.template);
            } else {
                const noTpl = window.i18nT ? window.i18nT('writing.noTemplate', 'The response template is not available for the current scenario.') : 'The response template is not available for the current scenario.';
                structuredResponse.innerHTML = `<p>${this.escapeHTML(noTpl)}</p>`;
            }
            if (!structuredResponse.querySelectorAll('input.template-field').length &&
                !structuredResponse.querySelectorAll('input[type="checkbox"]').length) renderStructured = false;
        }
        if (!renderStructured) {
            // LOW scaffolding (level === 'low'): Minimal support with checklist only
            // NOTE: MEDIUM scaffolding does not exist in the study
            // Also reached for level === 'high' when a bump is preserving a
            // freeform surface the team is already writing on — the
            // HIGH hints are rendered above either way.
            structuredResponse.style.display = 'none';
            guidedFreeform.style.display = 'block';

            // With a full prompt but no form, the task above already gives
            // the instruction. Don't add a second, generic instruction.
            const template = this.currentScaffolding?.high?.template;
            const task = this.currentScenario?.locations?.[this.currentLocationIndex]?.writingTask;
            const checklistItems = !template && task?.instruction ? '' : this.extractChecklistFromTemplate(template);
            document.getElementById('checklist-items').innerHTML = checklistItems;
            // The fade's checklistEnabled (true at both levels in the study).
            const checklistBox = document.getElementById('writing-checklist');
            if (checklistBox) checklistBox.style.display = checklistItems && (!supports || supports.checklist) ? '' : 'none';

            // Reset here; _renderWritingSupports below shows the sentence
            // starters, the word bank and the hints as the supports say.
            // Hints remain available for tracking (hints_used metric).
            sentenceStarters.style.display = 'none';
        }

        // renderStructuredTemplate() rewrote innerHTML, so the blanks the
        // Recorder had filled came back empty. Put them back. Runs before the
        // watcher re-lock below so a watcher's mirrored broadcast still wins.
        if (renderStructured && workSnapshot) {
            this._restoreStructuredFields(workSnapshot, structuredResponse);
        }

        // The rebuild above wiped the readOnly/disabled attributes and any
        // mirrored draft values. Re-lock the fresh inputs for non-writers and
        // re-apply the Recorder's last broadcast (the step also covers the
        // teacher's mid-task "Add scaffolding" intervention re-render).
        if (typeof this._isDesignatedWriter === 'function' && !this._isDesignatedWriter()) {
            this._setWritingSurfacesReadOnly(true);
            if (this._lastDraftData) {
                try { this._applyDraftToReadOnlyForm(this._lastDraftData); } catch (e) { /* non-fatal */ }
            }
        }

        if (supports) this._renderWritingSupports(supports);
        if (opts.preserveWork) this.renderSceneObservations?.();
        // The form was rebuilt (a new level, a teacher's bump, a language
        // switch): the count beside Submit follows it.
        if (typeof this._updateFillCount === 'function') this._updateFillCount();
    }

    /**
     * The writing supports one task offers, from the two coupled mechanisms
     * of the CEFR content model (scenarios-shared.js, CEFR CONTENT MODEL):
     *
     *   the FADE   the week's scaffolding level (HIGH weeks 1-3, LOW weeks 4-6,
     *              identical across conditions; a teacher bump raises it to
     *              HIGH) decides what is allowed, read from
     *              ResearchConfig.getScaffoldingFeatures: the template
     *              (fullSentenceTemplates), the worked example (examplesShown),
     *              the hints (hintsAvailable), the LOW checklist
     *              (checklistEnabled), and the word bank's starting state
     *              (wordBankAlwaysVisible: visible under HIGH, hidden under LOW,
     *              where the student can reveal it);
     *   the LEVEL  the class's CEFR variant (getStudentCEFRLevel ->
     *              getCEFRVariant) decides which of the allowed sentence
     *              starters, worked example and hints start shown, and the
     *              vocabulary tier the word bank lists.
     *
     * A support is allowed only when it has content: a word bank with terms,
     * an example the task carries (writingTask.scaffolding.high.example),
     * hints. The student's toggles are kept while the same task stays on the
     * same level, so a language re-render does not undo them; a new task or a
     * new level starts from its defaults, and that delivery is logged once
     * (LA scaffolding_intensity_delivered).
     * @private
     */
    _resolveWritingSupports(level, scaffold) {
        const fadeLevel = level === 'low' ? 'LOW' : 'HIGH';
        const RC = window.ResearchConfig;
        const features = (RC && typeof RC.getScaffoldingFeatures === 'function')
            ? RC.getScaffoldingFeatures(fadeLevel)
            : { fullSentenceTemplates: fadeLevel === 'HIGH', wordBankAlwaysVisible: fadeLevel === 'HIGH',
                hintsAvailable: true, checklistEnabled: true, examplesShown: fadeLevel === 'HIGH' };
        const cefrLevel = this.getStudentCEFRLevel();
        const variant = (typeof window.getCEFRVariant === 'function')
            ? window.getCEFRVariant(this.currentScenario, cefrLevel) : null;
        // No content model on the page (an older cached scenarios-shared.js):
        // B1's defaults, which show the hints as before.
        const prefer = (variant && variant.supports)
            || { wordBank: true, sentenceStarters: false, examples: false, hints: true };
        const location = (this.currentScenario && Array.isArray(this.currentScenario.locations))
            ? this.currentScenario.locations[this.currentLocationIndex] : null;
        const terms = (typeof window.getCEFRWordBankTerms === 'function')
            ? window.getCEFRWordBankTerms(location, variant && variant.vocabularyTier) : [];
        const starters = this.getSentenceStarters();
        const example = (scaffold && typeof scaffold.example === 'string') ? scaffold.example.trim() : '';
        const hints = (scaffold && Array.isArray(scaffold.hints)) ? scaffold.hints : [];

        const allowed = {
            wordBank: terms.length > 0,
            sentenceStarters: starters.length > 0,
            examples: !!features.examplesShown && !!example,
            hints: !!features.hintsAvailable && hints.length > 0
        };
        // The fade fixes the word bank's starting state in both phases; the
        // rest start as the class's level says.
        const start = {
            wordBank: !!features.wordBankAlwaysVisible,
            sentenceStarters: !!prefer.sentenceStarters,
            examples: !!prefer.examples,
            hints: !!prefer.hints
        };

        const key = [this.currentScenario && this.currentScenario.id, this.currentLocationIndex, level].join('|');
        const prev = this._writingSupports;
        const keep = !!(prev && prev.key === key && prev.shown);
        const shown = {};
        Object.keys(allowed).forEach(k => {
            shown[k] = allowed[k] && (keep ? !!prev.shown[k] : start[k]);
        });

        const state = {
            key, fadeLevel, cefrLevel,
            vocabularyTier: (variant && variant.vocabularyTier) || null,
            scaffoldingMode: (variant && variant.scaffoldingMode) || 'collapsed',
            template: !!features.fullSentenceTemplates,
            checklist: features.checklistEnabled !== false,
            allowed, shown, terms, starters, example, hints
        };
        this._writingSupports = state;
        if (!keep && window.LA && typeof window.LA.trackScaffoldingIntensityDelivered === 'function') {
            try {
                window.LA.trackScaffoldingIntensityDelivered(this.currentLocationIndex, {
                    wordBankShown: shown.wordBank,
                    sentenceStartersShown: shown.sentenceStarters,
                    templateShown: state.template,
                    checklistShown: !state.template && state.checklist,
                    examplesShown: shown.examples,
                    hintsShown: shown.hints,
                    scaffoldingMode: state.scaffoldingMode,
                    autoExpanded: true,
                    hintsCount: hints.length,
                    wordBankTermsCount: terms.length,
                    sentenceStartersCount: starters.length,
                    fadeLevel,
                    cefrLevel
                });
            } catch (e) { /* analytics must never break the writing screen */ }
        }
        return state;
    }

    /**
     * Draw the writing supports: one toggle per allowed support (aria-pressed
     * says whether it is open), the word bank's terms, the sentence starters
     * and the worked example; then show each panel as the state says. Null
     * hides the whole block (a task with no scaffolding).
     * @private
     */
    _renderWritingSupports(state) {
        const box = document.getElementById('writing-supports');
        if (!box) return;
        if (!state) {
            box.hidden = true;
            const list = document.getElementById('writing-help-list');
            if (list) list.textContent = '';
            return;
        }
        const t = (k, d) => (window.i18nT ? window.i18nT(k, d) : d);
        const names = {
            wordBank: t('writing.supports.wordBank', 'Word bank'),
            sentenceStarters: t('writing.supports.starters', 'Sentence starters'),
            examples: t('writing.supports.example', 'Worked example'),
            hints: t('writing.supports.hints', 'Hints')
        };
        const panels = { wordBank: 'ws-word-bank', sentenceStarters: 'sentence-starters', examples: 'ws-example', hints: 'scaffold-content' };
        const offered = ['wordBank', 'sentenceStarters', 'examples', 'hints'].filter(k => state.allowed[k]);
        const toggles = document.getElementById('ws-toggles');
        if (toggles) {
            toggles.innerHTML = offered.map(k =>
                `<button type="button" class="ws-toggle" data-support="${k}" aria-pressed="${state.shown[k] ? 'true' : 'false'}" aria-controls="${panels[k]}" data-on-click="window.app && window.app.toggleWritingSupport(this.dataset.support)">${this.escapeHTML(names[k])}</button>`
            ).join('');
        }
        // mousedown is cancelled so a tap does not take the caret out of the
        // field the student is writing in: the term goes where the caret is.
        const terms = document.getElementById('ws-word-bank-terms');
        if (terms) {
            terms.innerHTML = state.terms.map((v, i) =>
                `<button type="button" class="ws-chip" title="${this.escapeHTML(this.getText(v.definition) || '')}" data-on-mousedown="event.preventDefault()" data-index="${i}" data-on-click="window.app && window.app.insertWordBankTerm(Number(this.dataset.index))">${this.escapeHTML(v.term)}</button>`
            ).join('');
        }
        const starters = document.getElementById('starter-buttons');
        if (starters) {
            starters.innerHTML = state.starters.map((s, i) =>
                `<button type="button" class="ws-chip" data-on-mousedown="event.preventDefault()" data-index="${i}" data-on-click="window.app && window.app.insertSentenceStarter(Number(this.dataset.index))">${this.escapeHTML(s)}</button>`
            ).join('');
        }
        const example = document.getElementById('ws-example-text');
        if (example) example.textContent = state.example;
        box.hidden = offered.length === 0;
        // What "Help me write" holds, on its fold: "· Word bank, Hints".
        const list = document.getElementById('writing-help-list');
        if (list) list.textContent = offered.length ? '· ' + offered.map(k => names[k]).join(', ') : '';
        this._applyWritingSupportVisibility(state);
        this._bindWritingFieldFocus();
    }

    /** Show or hide each support's panel, and press its toggle, as the state says. @private */
    _applyWritingSupportVisibility(state) {
        const panels = { wordBank: 'ws-word-bank', sentenceStarters: 'sentence-starters', examples: 'ws-example', hints: 'scaffold-content' };
        Object.keys(panels).forEach(k => {
            const el = document.getElementById(panels[k]);
            // The hints panel also carries the "no scaffolding" notice, so it
            // is only hidden for a level that offers hints to toggle.
            if (el && (k !== 'hints' || state.allowed.hints)) el.style.display = state.shown[k] ? '' : 'none';
        });
        const toggles = document.getElementById('ws-toggles');
        if (toggles && typeof toggles.querySelectorAll === 'function') {
            toggles.querySelectorAll('.ws-toggle').forEach(btn => {
                const k = btn.getAttribute('data-support');
                btn.setAttribute('aria-pressed', state.shown[k] ? 'true' : 'false');
            });
        }
    }

    /**
     * The student turns one allowed support on or off. Logged as
     * writing_support_toggled, with the fade level and the class's CEFR
     * level; opening the hints is also a hint use, the student's request
     * (hints shown on arrival are not one: nothing logs a render).
     */
    toggleWritingSupport(name) {
        const state = this._writingSupports;
        if (!state || !state.allowed || !state.allowed[name]) return;
        state.shown[name] = !state.shown[name];
        this._applyWritingSupportVisibility(state);
        if (window.LA) {
            if (name === 'hints' && state.shown.hints && state.hints.length) {
                window.LA.trackHintUsage(this.currentLocationIndex, 'scaffold_hint',
                    state.hints.map(h => this.getText(h)).join('; '));
            }
            if (typeof window.LA.trackWritingSupportToggled === 'function') {
                window.LA.trackWritingSupportToggled(this.currentLocationIndex, name, state.shown[name],
                    { fadeLevel: state.fadeLevel, cefrLevel: state.cefrLevel });
            }
        }
    }

    /** A word-bank chip: the term goes where the student is writing. */
    insertWordBankTerm(index) {
        const state = this._writingSupports;
        const entry = state && state.terms && state.terms[index];
        if (entry && entry.term) this.insertStarter(entry.term, 'word_bank');
    }

    /** A sentence-starter chip. */
    insertSentenceStarter(index) {
        const state = this._writingSupports;
        const starter = state && state.starters && state.starters[index];
        if (starter) this.insertStarter(starter, 'sentence_starter');
    }

    /**
     * Remember the field the student last wrote in (a template blank or the
     * team textarea), so a chip inserts there. Bound once, delegated.
     * @private
     */
    _bindWritingFieldFocus() {
        if (this._writingFocusBound) return;
        const area = document.querySelector('.writing-area');
        if (!area || typeof area.addEventListener !== 'function') return;
        this._writingFocusBound = true;
        area.addEventListener('focusin', (e) => {
            const el = e.target;
            if (el && typeof el.matches === 'function' && el.matches('input.template-field, #team-response')) {
                this._lastWritingField = el;
            }
        });
    }

    renderStructuredTemplate(template) {
        // Convert template text into styled HTML with fillable sections.
        // The wiring of inputs back to saveDraft/submit is in
        // collectWritingResponse() — keep field markup in sync with that.
        //
        // We walk the template line-by-line so each input can pick up
        // an aria-label from the prose immediately before it on the
        // same line (e.g. "Compressor status: ___" → aria-label
        // "Compressor status"). Without that, screen-reader users hear
        // an undifferentiated stream of "edit text · edit text · …".
        //
        // The layout: the form sat in a
        // 400 px scroll box of its own, in a monospace font, with 25 px blanks
        // and 13 px checkboxes. Each line is now a block (.tpl-line), each
        // blank sits in a <label class="tpl-field"> with the words before it,
        // and each checkbox in a <label class="tpl-check"> with its option's
        // words, so app-styles.css can give every blank 44 px and a row of its
        // own on a phone, and every checkbox line one 44 px tap target. The
        // wrappers add no text: the line breaks stay <br> (now at the end of
        // each line's block) and the labels, inputs and prose are the same,
        // so _serializeStructuredTemplate returns the same report, character
        // for character, and the hub's answer key (js/answer-key.js) still
        // finds every blank in it. The parse below, and so every aria-label,
        // is unchanged: the grouping happens after it (groupParts).
        const lines = template.split('\n');
        let lastLabel = '';
        let fieldOrdinal = 0;
        let groupOrdinal = 0;
        const HR_HTML = '<hr style="border: 1px solid #D0D7DE;">';
        const rendered = lines.map(rawLine => {
            // Parse the RAW line. Substituting the <hr> before parsing
            // meant every prose segment was emitted unescaped, so a teacher's
            // angle-bracket placeholder ("Recipient: <head of department>")
            // opened a bogus tag and silently ate the rest of the line —
            // often including a generated input, corrupting the worksheet the
            // team submits from. Prose is escaped at emission via emitProse
            // below; aria-labels keep deriving from the raw line.
            const line = rawLine;
            // Replace blanks and checkboxes left-to-right. A single
            // cursor through `line` lets each control derive its label
            // from the prose around it: blanks read the segment before
            // them on the same line; checkboxes read the option name that
            // follows them ("[ ] Normal" → label "Normal"). Falls back
            // to the most-recent label on the template, then to a
            // numbered "Fill in the blank N" so nothing reaches the
            // screen reader bare.
            // Kept local, not MV.html.escape: it leaves ' alone and throws on a
            // non-string, and the report form's markup must not change.
            const escape = (s) => s.replace(/&/g, '&amp;')
                                   .replace(/"/g, '&quot;')
                                   .replace(/</g, '&lt;')
                                   .replace(/>/g, '&gt;');
            // Visible prose: escape first, THEN re-introduce the separator
            // rule so the injected <hr> survives escaping.
            const emitProse = (str) => escape(str).replace(/═+/g, HR_HTML);
            let cursor = 0;
            // The line's pieces in order: prose, then a control, then prose…
            // (groupParts puts each control in its label).
            const parts = [];
            let preBoxLabel = '';
            let group = '';
            const controlRe = /(___+|\[ \]|\[X\])/g;
            let m;
            while ((m = controlRe.exec(line)) !== null) {
                const prefix = line.slice(cursor, m.index);
                parts.push({ k: 'prose', html: emitProse(prefix) });
                const token = m[1];

                if (token.startsWith('_')) {
                    group = '';
                    // Quotes are stripped so a blank wrapped in literal
                    // quotation marks ("___") doesn't end up labelled with a
                    // lone quote character — it falls through to the heading
                    // line above it instead (see prose tracking below).
                    const labelSrc = prefix
                        .replace(/^\s*[•\-\*]\s*/, '')
                        .replace(/[:\-]\s*$/, '')
                        .replace(/^[\s"'«»„“”]+|[\s"'«»„“”]+$/g, '')
                        .replace(/\s+/g, ' ')
                        .trim();
                    const ariaLabel = labelSrc || lastLabel || ('Fill in the blank ' + (fieldOrdinal + 1));
                    if (labelSrc) {
                        lastLabel = labelSrc;
                        preBoxLabel = labelSrc;
                    }
                    fieldOrdinal++;
                    // A long blank ("09:00 — ______…") is drawn wide on a wide
                    // screen: the author's line length says a sentence goes there.
                    const long = token.length >= 20 ? ' data-size="long"' : '';
                    parts.push({ k: 'field', html: `<input type="text" class="template-field" aria-label="${escape(ariaLabel)}" placeholder="..."${long}>` });
                } else {
                    // Checkbox: look ahead to the next option text — the
                    // chunk between the current token and the next control (or
                    // end of line), stripped of separator whitespace.
                    const restStart = m.index + token.length;
                    const remainder = line.slice(restStart);
                    const nextControl = remainder.search(/___+|\[ \]|\[X\]/);
                    const chunk = (nextControl === -1 ? remainder : remainder.slice(0, nextControl))
                        .replace(/\s+/g, ' ')
                        .replace(/^[\s:•\-\*]+/, '')
                        .replace(/[\s,;]+$/, '')
                        .trim();
                    // For the FIRST checkbox on a line we want the
                    // category text (e.g. "Temperature status") that
                    // precedes it; for the 2nd/3rd checkboxes on the
                    // same row ("[ ] Normal  [ ] Warning") we want the
                    // SAME category, not the previous option. So only
                    // promote prefix→preBoxLabel when the prefix ends
                    // in a colon (the canonical "category: option…"
                    // shape in the templates).
                    if (/[:\-]\s*$/.test(prefix)) {
                        const prefixLabel = prefix
                            .replace(/^\s*[•\-\*]\s*/, '')
                            .replace(/[:\-]\s*$/, '')
                            .replace(/\s+/g, ' ')
                            .trim();
                        if (prefixLabel) preBoxLabel = prefixLabel;
                    }
                    const compound = preBoxLabel && chunk
                        ? `${preBoxLabel}: ${chunk}`
                        : (chunk || preBoxLabel || lastLabel || 'option');
                    if (/\S.*:\s*$/.test(prefix)) {
                        group = remainder[nextControl] === '[' ? ` data-group="${++groupOrdinal}"` : '';
                    }
                    const checked = token === '[X]' ? ' checked' : '';
                    parts.push({ k: 'check', html: `<input type="checkbox" class="template-checkbox" aria-label="${escape(compound)}"${group}${checked}>` });
                }
                cursor = m.index + token.length;
            }
            // Prose-only lines become label context for the NEXT blank, so a
            // blank on its own line (e.g. the quoted motto under a "SECTION 4
            // — THE MINISTRY MOTTO" heading) inherits the heading as its
            // label instead of an unrelated earlier one.
            if (cursor === 0) {
                const proseLabel = line
                    .replace(/<[^>]*>/g, '')
                    .replace(/═+/g, ' ')
                    .replace(/^\s*[•\-\*]\s*/, '')
                    .replace(/^(SECTION|ΕΝΟΤΗΤΑ)\s+\d+\s*[—–\-:]\s*/i, '')
                    .replace(/[:\-–—]\s*$/, '')
                    .replace(/\s+/g, ' ')
                    .trim();
                if (proseLabel) lastLabel = proseLabel;
            }
            parts.push({ k: 'prose', html: emitProse(line.slice(cursor)) });
            return MARSVETApp._groupTemplateParts(parts);
        });
        // One block per line, its <br> at its end: the same text, line for
        // line, as the old rendered.join('<br>'), and no whitespace between
        // the tags (a text node there would reach the serialized report).
        const html = rendered.map((line, i) =>
            '<div class="tpl-line">' + line + (i < rendered.length - 1 ? '<br>' : '') + '</div>').join('');
        // No fixed height and no scroll box of its own: the form flows in the
        // page (app-styles.css, "The report form, every class").
        return `<div class="structured-template" role="group"${MARSVETApp._isEnglishText(template) ? ' lang="en"' : ''} aria-label="${window.i18nT('writing.templateAria', 'Fill in the team response template')}">${html}</div>`;
    }

    /**
     * Put each control of a template line in its label.
     *
     * `parts` is the line in order, prose / control / prose / control /
     * prose (a prose piece may be ''), each already escaped HTML. A blank
     * takes the words just before it ("Coil condition: ") into
     * <label class="tpl-field">, so on a phone the words stand over a
     * full-width blank; a checkbox takes the words after it ("Normal") into
     * <label class="tpl-check">, so the whole line toggles it, unless a blank
     * follows those words ("[ ] Other: ___"), which keeps them as its label.
     * Only tags are added: the text, in order, is the line's own.
     * @private
     */
    static _groupTemplateParts(parts) {
        let html = '';
        for (let i = 0; i < parts.length; i++) {
            const p = parts[i];
            const next = parts[i + 1];
            if (p.k === 'prose') {
                if (next && next.k === 'field') {
                    html += '<label class="tpl-field">'
                        + (p.html ? '<span class="tpl-words">' + p.html + '</span>' : '')
                        + next.html + '</label>';
                    i++;
                } else {
                    html += p.html;
                }
            } else if (p.k === 'field') {
                html += '<label class="tpl-field">' + p.html + '</label>';
            } else {
                const after = parts[i + 2];
                if (next && next.k === 'prose' && next.html && !(after && after.k === 'field')) {
                    html += '<label class="tpl-check">' + p.html + '<span class="tpl-words">' + next.html + '</span></label>';
                    i++;
                } else {
                    html += '<label class="tpl-check">' + p.html + '</label>';
                }
            }
        }
        return html;
    }

    // Single source of truth for "what did the student actually write?".
    // HIGH scaffolding shows a structured fill-in-the-blank template — its
    // values live on .template-field <input>s, not on the freeform textarea.
    // LOW scaffolding shows the textarea. saveDraft, submitWritingTask, and
    // the completion summary all go through collectWritingResponse() so the
    // answer stays consistent regardless of mode.
    /**
     * Identity of the submission currently on the writing screen.
     * Scenario + location, because a location index alone repeats across
     * scenarios and would block a legitimate submit in the next one.
     * @private
     */
    /**
     * Has the writing analytics for the submission already been committed?
     *
     * The offline fallback and the online finalize can BOTH reach the
     * same submission: the fallback fires on a write timeout, and the write it
     * timed out on may still land minutes later when the network returns. One
     * marker, checked by both, is what stops that becoming two
     * writing_submission events for one piece of work.
     * @private
     */
    /**
     * Commit a writing submission locally when the server write cannot be
     * confirmed.
     *
     * Same shape the rejected-write path always had: the local undo strip, so
     * the student still gets the 30 seconds they are used to, and the
     * analytics on expiry. The difference is that it is now REACHABLE — an
     * offline Firestore write never settles, so only this path covers it.
     * @private
     */
    _localSubmitFallback(ctx, here = true) {
        const sid = ctx.scenarioId || (this.currentScenario && this.currentScenario.id) || null;
        const docId = (this.teamId && sid)
            ? `${this.teamId}__${sid}__loc${ctx.locationIndex}` : null;
        const commit = () => {
            if (!this._markWritingAnalyticsCommitted(ctx.key)) return;
            if (!window.LA) return;
            // Stamp the same deterministic pendingSubmissions doc id
            // the online path carries (teamId__scenarioId__locN, computable
            // offline). Consumers dedupe by pendingSubmissionId and fall
            // back to the per-event id when absent — so without the stamp
            // the local-offline event and the finalize-path event for the
            // SAME work could never collapse, double-counting the station.
            const sid = (this.currentScenario && this.currentScenario.id) || null;
            const pendingId = (this.teamId && sid)
                ? `${this.teamId}__${sid}__loc${ctx.locationIndex}` : null;
            window.LA.trackWritingSubmission(
                ctx.locationIndex, ctx.response, ctx.wordCount, ctx.timeSpent,
                { userText: ctx.userText, teamId: this.teamId || null,
                  pendingSubmissionId: pendingId,
                  finalizedVia: 'local-offline' }
            );
            window.LA.trackLocationConsensus(ctx.locationIndex, true);
        };
        if (!window.MarsStates) {
            // No undo UI available — commit straight away rather than lose it.
            commit();
            return;
        }
        this._localFallbackUndo = this._localFallbackUndo || new Map();
        this._localFallbackUndo.get(docId)?.strip?.dispose?.();
        const strip = window.MarsStates.showUndoWindow({
            seconds: 30,
            onUndo: () => {
                this._localFallbackUndo.delete(docId);
                if (window.LA && typeof window.LA.logEvent === 'function') {
                    window.LA.logEvent('writing_submission_undone', {
                        locationIndex: ctx.locationIndex,
                        scenarioId: this.currentScenario?.id,
                        timestamp: new Date().toISOString()
                    });
                }
                // An undone submission must not be marked committed — the
                // student may write more and submit again. (Persisted too,
                // or a reload would resurrect the retracted commit.)
                if (this._writingAnalyticsCommitted) {
                    this._writingAnalyticsCommitted.delete(ctx.key);
                    this._persistWritingCommitted();
                }
                // The submit path had already queued the pendingSubmissions
                // doc and the finalized teamDrafts doc before the local strip
                // opened; offline, both are still waiting to flush. Retract
                // them the way the online Undo does, so the report the
                // student took back is not filed once the network returns:
                // wait for the pending write before checking its version, plus the shared
                // teamDrafts roll-back and the local submitted-location
                // release. The id leaves _localFallbackDocIds so a later
                // resubmit of the same location renders its strip normally.
                try {
                    if (docId && this._localFallbackDocIds) this._localFallbackDocIds.delete(docId);
                    if (docId && ctx.pendingWrite && ctx.version != null && window.SessionLock?.db) {
                        const db = window.SessionLock.db;
                        const coll = window.SessionLock.PENDING_COLLECTION || 'pendingSubmissions';
                        ctx.pendingWrite.then(writtenId => {
                            if (writtenId !== docId) return;
                            const ref = db.collection(coll).doc(docId);
                            return db.runTransaction(async tx => {
                                const snap = await tx.get(ref);
                                const data = snap.exists && snap.data();
                                if (data && data.status === 'pending' && data.version === ctx.version) return tx.delete(ref);
                            });
                        })
                            .catch((err) => {
                                // The rules refuse the delete for one reason
                                // only: the doc is already 'final' (a doc that
                                // was never written deletes as a no-op). That
                                // happens when the local strip races a commit the
                                // listener has not delivered yet, or retracts
                                // a resubmit the week-lock refused over an
                                // earlier final report. Either way the report
                                // stands and has been logged as submitted, so
                                // say that rather than "could not retract",
                                // which reads as a retry-worthy failure.
                                if (err && err.code === 'permission-denied') {
                                    console.warn('[Writing] Local undo refused: ' + docId +
                                        ' was already final on the server, so the team\'s report stands.');
                                    return;
                                }
                                console.warn('[Writing] Local undo could not retract the queued submission:', err);
                            });
                    }
                    if (sid) this._retractTeamSubmission({ scenarioId: sid, locationIndex: ctx.locationIndex });
                } catch (e) { /* the local marker above is already cleared */ }
            },
            onExpire: commit,
        });
        if (!here) strip?.hide?.();
        // Remember the live local strip so a TEAMMATE's Undo (arriving
        // via the pending-doc removal on a slow-but-working connection) can
        // retract the device's local fallback too: without the handle, the
        // teammate's retraction deleted the shared doc while the device's
        // local commit stood, silently diverging its analytics and truth.
        this._localFallbackUndo.set(docId, { strip, key: ctx.key });
    }

    _markWritingAnalyticsCommitted(key) {
        if (!key) return false;
        if (!this._writingAnalyticsCommitted) {
            // Persisted: the in-memory-only set forgot an offline
            // commit the moment the tab closed; when the queued
            // pendingSubmissions doc flushed on a later reopen, the
            // finalize path logged a SECOND writing_submission for the
            // same work.
            let saved = [];
            try { saved = JSON.parse(localStorage.getItem('marsvet-writing-committed') || '[]'); } catch (_) {}
            this._writingAnalyticsCommitted = new Set(Array.isArray(saved) ? saved : []);
        }
        if (this._writingAnalyticsCommitted.has(key)) return false;
        this._writingAnalyticsCommitted.add(key);
        this._persistWritingCommitted();
        return true;
    }

    _persistWritingCommitted() {
        try {
            localStorage.setItem('marsvet-writing-committed',
                JSON.stringify([...this._writingAnalyticsCommitted].slice(-200)));
        } catch (_) { /* quota — the in-memory set still guards the current run */ }
    }

    _saveSubmissionReceipt(docId) {
        const at = Date.now();
        this._submissionReceipts = this._submissionReceipts || new Map();
        this._submissionReceipts.set(docId, at);
        localStorage.setItem('marsvet-submitted-' + docId, String(at));
    }

    _writingSubmitKey() {
        const sid = (this.currentScenario && this.currentScenario.id) || null;
        if (!sid) return null;
        const loc = (typeof this.currentLocationIndex === 'number') ? this.currentLocationIndex : 0;
        return this._writingSubmitKeyFor(sid, loc);
    }

    /**
     * The same key for a location that is NOT on screen, so the Undo
     * retraction clears the entry the SUBMIT added. One builder rather than
     * two copies of `sid + ':' + loc`: a retraction keyed one character
     * differently would silently clear nothing, and nothing would report it.
     * @private
     */
    _writingSubmitKeyFor(scenarioId, locationIndex) {
        if (!scenarioId) return null;
        const loc = Number.isFinite(Number(locationIndex)) ? Number(locationIndex) : 0;
        return String(scenarioId) + ':' + loc;
    }

    collectWritingResponse() {
        const structured = document.getElementById('structured-response');
        const isStructured = structured && structured.style.display !== 'none';

        if (isStructured) {
            const tpl = structured.querySelector('.structured-template');
            if (tpl) {
                return this._serializeStructuredTemplate(tpl);
            }
            // Structured mode is active but the template hasn't rendered yet
            // (scaffold.template missing, or showScaffolding not yet called).
            // Fall through to the textarea instead of silently returning '' —
            // otherwise the Words Written KPI drops any submission made in
            // that window.
        }

        const textarea = document.getElementById('team-response');
        return textarea ? textarea.value : '';
    }

    // Flatten the structured template DOM back to plain text. Input values
    // come from the LIVE element (cloneNode drops .value, keeping only
    // .defaultValue), checkboxes use live .checked, and <br>/<hr> become
    // the whitespace the completion summary expects.
    _serializeStructuredTemplate(tplEl) {
        const clone = tplEl.cloneNode(true);

        const liveFields = tplEl.querySelectorAll('input.template-field');
        clone.querySelectorAll('input.template-field').forEach((node, i) => {
            const value = liveFields[i] ? liveFields[i].value : '';
            node.replaceWith(document.createTextNode(value || '___'));
        });

        const liveChecks = tplEl.querySelectorAll('input[type="checkbox"]');
        clone.querySelectorAll('input[type="checkbox"]').forEach((node, i) => {
            const checked = !!(liveChecks[i] && liveChecks[i].checked);
            node.replaceWith(document.createTextNode(checked ? '[X]' : '[ ]'));
        });

        clone.querySelectorAll('br').forEach(br => br.replaceWith(document.createTextNode('\n')));
        clone.querySelectorAll('hr').forEach(hr => hr.replaceWith(document.createTextNode('\n---\n')));

        return (clone.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
    }

    /** A story a teacher wrote in the hub (the Scenario editor gives it a custom- id), not a built-in one, edited or not. */
    _isTeacherStory() {
        return String((this.currentScenario && this.currentScenario.id) || '').indexOf('custom-') === 0;
    }

    // Look at the writing screen and count how much of the team's response
    // is actual student content vs. blank template scaffolding. The submit
    // gate uses the stats to refuse an empty submission, and the integration
    // scorer uses it to skip its keyword heuristic when nothing was filled.
    //
    // Returns:
    //   { mode: 'structured' | 'textarea' | 'none',
    //     totalFields, filledFields,   // .template-field inputs
    //     totalChecks, checkedChecks } // .template-checkbox inputs
    //
    // The stats are read directly off the live <input>s, not by parsing the
    // serialized response and counting "___" markers: the template's own prose
    // ("CHAIN OF EVENTS:", "RECOMMENDED:", etc.) easily blows past the 20-char
    // "no content" cap.
    // Reading directly off the live <input>s is the only source of truth.
    _getWritingResponseStats() {
        const structured = document.getElementById('structured-response');
        const isStructured = structured && structured.style.display !== 'none';
        const tpl = isStructured ? structured.querySelector('.structured-template') : null;

        if (tpl) {
            const fields = tpl.querySelectorAll('input.template-field');
            const checks = tpl.querySelectorAll('input.template-checkbox, input[type="checkbox"]');
            let filledFields = 0;
            // Ordered per-blank values + labels: the field-level grader in
            // cases-framework.js aligns fieldValues[i] with the location's
            // authored scaffolding.high.answers[i]; fieldLabels feed the
            // per-blank "re-check" feedback (the aria-label is the prose
            // right before the blank, e.g. "Coil condition").
            const fieldValues = [];
            const fieldLabels = [];
            fields.forEach((f) => {
                const v = f.value || '';
                if (v.trim().length > 0) filledFields++;
                fieldValues.push(v);
                fieldLabels.push(f.getAttribute('aria-label') || '');
            });
            let checkedChecks = 0;
            checks.forEach((c) => { if (c.checked) checkedChecks++; });
            // userText = ONLY what the team typed, joined. Every word count
            // downstream (scoring, feedback) must use userText, never the
            // serialized template with its own prose.
            const userText = fieldValues
                .map((v) => v.trim())
                .filter((v) => v.length > 0)
                .join('\n');
            const stats = {
                mode: 'structured',
                totalFields: fields.length,
                filledFields,
                totalChecks: checks.length,
                checkedChecks,
                fieldValues,
                fieldLabels,
                userText,
            };
            // Attach the authored answer key when it aligns with the live
            // template (blank-count === field-count). Templates without an
            // answers array (teacher-authored custom scenes) simply fall
            // back to presence/ratio scoring in cases-framework.js.
            try {
                const loc = this.currentScenario?.locations?.[this.currentLocationIndex];
                const authored = loc?.writingTask?.scaffolding?.high?.answers;
                if (Array.isArray(authored) && authored.length === fields.length) {
                    stats.answers = authored;
                } else if (this._isTeacherStory()) {
                    stats.noAnswerKey = true;
                }
            } catch (e) { /* answers stay absent — fallback scoring applies */ }
            return stats;
        }

        const textarea = document.getElementById('team-response');
        if (textarea) {
            const value = (textarea.value || '').trim();
            return {
                mode: 'textarea',
                totalFields: 1,
                filledFields: value.length > 0 ? 1 : 0,
                totalChecks: 0,
                checkedChecks: 0,
                fieldValues: [value],
                fieldLabels: [''],
                userText: value,
            };
        }

        return {
            mode: 'none',
            totalFields: 0,
            filledFields: 0,
            totalChecks: 0,
            checkedChecks: 0,
        };
    }

    extractChecklistFromTemplate(template) {
        if (!template) {
            const followTask = window.i18nT ? window.i18nT('writing.checklistFollowTask', 'Follow the task instruction to complete your response.') : 'Follow the task instruction to complete your response.';
            return `<p style="font-size: 0.9em; color: #3E4A57;">${this.escapeHTML(followTask)}</p>`;
        }
        // Templates can include ASCII/Unicode box art (┌─┐, │ … │, └─┘) to lay
        // out status panels. Those rows are decoration, not checklist content —
        // skip any line containing box-drawing chars before picking section
        // headers. Section headers are either ALL CAPS or "Label: …" lines.
        const BOX_CHARS = /[┌┐└┘─│┬┴├┤┼═║╔╗╚╝]/;
        const lines = template.split('\n').filter(line => !BOX_CHARS.test(line) && !/^\s*\|/.test(line));
        // Assign the original event index before removing divider rows.
        // Only the original first eight slots ever had tick events.
        const sections = lines.filter(line =>
            (line === line.toUpperCase() && line.trim().length > 3) ||
            (line.includes(':') && !line.includes('___'))
        ).map((line, idx) => ({ line, idx }))
            .filter(({ line }) => !/^(?:[-•]|\d+[.)])?_+$/.test(line.replace(/\s/g, '')))
            .slice(0, 8);

        if (sections.length === 0) {
            const includeAll = window.i18nT ? window.i18nT('writing.checklistIncludeAll', 'Include all required information from the task.') : 'Include all required information from the task.';
            return `<p style="font-size: 0.9em; color: #3E4A57;">${this.escapeHTML(includeAll)}</p>`;
        }

        // The HIGH template is teacher-authored (content editor / story
        // wizard → customScenarios), so the section text is escaped at the
        // sink, as renderStructuredTemplate already does for the same text.
        return sections.map(({ line, idx }) => {
            const title = line.replace(/:\s*$/, '').trim();
            if (idx >= 8) return `<div style="font-size: 0.9em; margin-bottom: 6px;">${this.escapeHTML(title)}</div>`;
            return `
                <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px; font-size: 0.9em; cursor: pointer;">
                    <input type="checkbox" style="width: 16px; height: 16px;" data-index="${idx}" data-on-change="window.app.trackChecklistItem(Number(this.dataset.index), this.checked)">
                    <span>${this.escapeHTML(title)}</span>
                </label>`;
        }).join('');
    }

    getSentenceStarters() {
        // The sentence starters the writing supports offer (#starter-buttons,
        // filled by _renderWritingSupports; insertStarter adds one where the
        // student writes): the list for the task's genre, or the general list
        // (scenarios-shared.js getSentenceStartersForTask, the one place the
        // lists are kept; the printed kit prints the same). English, the
        // target language. The shared bundle is precached with this file, so
        // the helper is there; without it no starters are offered.
        const loc = this.currentScenario && Array.isArray(this.currentScenario.locations)
            ? this.currentScenario.locations[this.currentLocationIndex] : null;
        return (typeof window.getSentenceStartersForTask === 'function')
            ? window.getSentenceStartersForTask(loc && loc.writingTask) : [];
    }

    /**
     * Add a sentence starter or a word-bank term where the student writes:
     * the last focused template blank or the team textarea. A read-only surface (a watcher, see
     * _applyWritingRoleGate) takes nothing. Logged as a hint use of its type,
     * as sentence starters always were. Returns whether text went in.
     */
    insertStarter(starter, hintType = 'sentence_starter') {
        const structured = document.getElementById('structured-response');
        const structuredVisible = !!structured && structured.style.display !== 'none';
        let target = null;
        if (structuredVisible) {
            const fields = Array.from(structured.querySelectorAll('input.template-field'));
            const last = this._lastWritingField;
            if (!last || !fields.includes(last)) {
                mvToast(window.i18nT('writing.supports.tapBlank', 'Tap a blank first'));
                return false;
            }
            target = last;
        } else {
            target = document.getElementById('team-response');
        }
        if (!target || target.readOnly || target.disabled) return false;

        const value = String(target.value || '');
        // The caret, where the student was writing; the end of a field they
        // have not been in yet.
        const wasHere = target === this._lastWritingField || target === document.activeElement;
        const cursorPos = (wasHere && typeof target.selectionStart === 'number')
            ? target.selectionStart : value.length;
        const textBefore = value.substring(0, cursorPos);
        const textAfter = value.substring(cursorPos);
        const lead = (textBefore && !/\s$/.test(textBefore)) ? ' ' : '';
        const added = lead + starter + ' ';
        target.value = textBefore + added + textAfter;
        try { target.focus(); } catch (e) {}
        try { target.selectionStart = target.selectionEnd = cursorPos + added.length; } catch (e) {}
        this._lastWritingField = target;

        // Programmatic value changes don't fire 'input', so dispatch one:
        // the autosave AND the live team-draft broadcast both hang off it.
        try { target.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}

        if (window.LA) {
            window.LA.trackHintUsage(this.currentLocationIndex, hintType, starter);
        }
        return true;
    }

    // Persist the writing-task text to localStorage. `silent=true` skips
    // the user-facing confirmation alert — used by the debounced autosave
    // and by submitWritingTask() (the submit toast is enough). The legacy
    // explicit "💾 Save Draft" button is hidden by default but still
    // wired, so leaving silent=false keeps the alert if anything re-shows
    // the button.
    // Whether the scenario is in the localStorage "done" list — used to
    // lock out re-entry/overwrite of a finished scenario's responses.
    _isScenarioCompleted(scenarioId) {
        if (!scenarioId) return false;
        try {
            const done = JSON.parse(localStorage.getItem('marsvet-completed-scenarios') || '[]');
            return Array.isArray(done) && done.includes(scenarioId);
        } catch (e) {
            return false;
        }
    }

    // The scenario of the live lesson the device is in, or null outside one
    // (LESSON-SCENARIO-ONLY). After a round trip through the AR page the
    // follow is re-armed from marsvet-live-cache, which keeps no scenario
    // (_rearmLiveFollowAfterNavigation), and the snapshot does not replace a
    // session it already holds; the class-session link written by the same
    // admission keeps it, so it answers when it names the same session.
    _lessonScenarioId() {
        const live = this._liveSession;
        if (!live) return null;
        if (live.scenarioId) return live.scenarioId;
        try {
            const link = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
            if (link && link.scenarioId && live.sessionId && link.sessionId === live.sessionId) {
                return link.scenarioId;
            }
        } catch (e) { /* no link — no lesson scenario known */ }
        return null;
    }

    // Is the open scenario another week's, during a live lesson? The picker
    // closes other weeks, but a form can still be open on one (a tab kept
    // from before, or a way in that does not pass the picker), and nothing of
    // it is filed as the lesson's work.
    _outsideTheLesson() {
        const lesson = this._lessonScenarioId();
        const id = this.currentScenario && this.currentScenario.id;
        return !!lesson && !!id && id !== lesson;
    }

    // What a student is told when another week will not open, or not send,
    // during a lesson: the lesson's scenario by name.
    _notThisLessonText(lessonScenarioId) {
        let name = '';
        try {
            const spec = SCENARIOS_DATA[this.currentSpecialization];
            const lesson = ((spec && spec.scenarios) || []).find((x) => x && x.id === lessonScenarioId);
            if (lesson) name = this.getText(lesson.name);
        } catch (e) { /* no scenario data — the line reads without the name */ }
        const tpl = window.i18nT('app.scenarioNotThisLesson',
            'Your class is working on "{scenario}" in the lesson now. You can look back at other weeks when the course is finished.');
        return tpl.replace('{scenario}', name);
    }

    _flushDraftAutosave() {
        if (!this._autosaveTimer && !this._structuredAutosaveTimer) return;
        clearTimeout(this._autosaveTimer);
        clearTimeout(this._structuredAutosaveTimer);
        this._autosaveTimer = this._structuredAutosaveTimer = null;
        try { this.saveDraft(true); } catch (err) {
            console.warn('[autosave] saveDraft failed:', err);
        }
    }

    saveDraft(silent = false, draftKey = `${this.currentScenario.id}-loc${this.currentLocationIndex}`) {
        // Never overwrite submitted responses from a later re-open of a
        // completed scenario — autosave runs on every keystroke, so without
        // the guard a stray click on an old scenario card would wipe the
        // original fills.
        if (this.currentScenario && this._isScenarioCompleted(this.currentScenario.id)) {
            return;
        }

        const response = this.collectWritingResponse();

        if (!this.responses[this.currentScenario.id]) {
            this.responses[this.currentScenario.id] = {};
        }
        this.responses[this.currentScenario.id][draftKey] = response;
        // When this copy was saved: compared with the team draft's time
        // (_recoverDraftFromTeam).
        this._noteResponseSaved(this.currentScenario.id, draftKey, Date.now());

        // For HIGH-scaffolding structured templates also stash raw field
        // values so a reload can repopulate the actual <input>s instead of
        // showing blank fields next to the saved answer text.
        //
        // We also stash the COUNT of fields/checks so _rehydrate can
        // detect a template change between save and reload. Without it,
        // when scaffold.template gains or loses a field across a deploy,
        // restoring by index puts old values in the wrong slots.
        const structured = document.getElementById('structured-response');
        if (structured && structured.style.display !== 'none') {
            const fieldEls = structured.querySelectorAll('input.template-field');
            const checkEls = structured.querySelectorAll('input[type="checkbox"]');
            const fields = Array.from(fieldEls).map(i => i.value || '');
            const checks = Array.from(checkEls).map(c => !!c.checked);
            this.responses[this.currentScenario.id][draftKey + '__structured'] = {
                fields,
                checks,
                fieldCount: fieldEls.length,
                checkCount: checkEls.length,
            };
        }

        // localStorage.setItem can throw QuotaExceededError (mobile
        // Safari especially) or SecurityError (Safari private mode).
        // Unhandled, the student types past a full disk and is never
        // shown that anything went wrong; the silent autosave indicator
        // still flashes "✓ Saved". Surface the failure so they know
        // their draft isn't actually persisted.
        let writeOk = true;
        try {
            localStorage.setItem('marsvet-responses', JSON.stringify(this.responses));
        } catch (e) {
            writeOk = false;
            console.warn('[saveDraft] localStorage write failed:', e);
            if (window.LA && typeof window.LA.logEvent === 'function') {
                window.LA.logEvent('autosave_quota_failed', {
                    scenarioId: this.currentScenario?.id,
                    locationIndex: this.currentLocationIndex,
                    errorName: e && e.name,
                    timestamp: new Date().toISOString(),
                });
            }
        }

        // An explicit Save Draft also sends the queued live broadcast, so
        // the team sees exactly what was saved. Not the silent autosave: it
        // runs a second after every keystroke and would undo the debounce.
        if (!silent) {
            try { this._flushDraftPublish(); } catch (e) { /* non-fatal */ }
        }

        if (silent) {
            if (writeOk) {
                this._flashAutosaveIndicator();
            } else {
                this._flashAutosaveIndicator('error');
            }
        } else if (writeOk) {
            mvToast(window.i18nT('app.draftSaved', 'Draft saved!'));
        } else {
            mvAlert(window.i18nT('app.draftSaveQuotaFull',
                'Could not save your draft — your device storage may be full. ' +
                'Free up some space or copy your response somewhere safe.'));
        }
    }

    // Repopulate a freshly-rendered structured template with previously-saved
    // field values + checkbox states. Called from showWritingTask() so a
    // reload mid-task doesn't make students retype everything.
    //
    // Bails (with a console warning) when the saved count disagrees with
    // the live template — that almost certainly means the template was
    // changed between save and load (deploy, scenario edit, scaffolding
    // level toggle) and restoring by index would put values in the wrong
    // slots. The student gets a fresh template instead of misaligned
    // pre-fills.
    /**
     * Read the live structured template's field values and checkbox states.
     * Used by switchScaffoldLevel to carry the Recorder's work across a
     * re-render. Returns null when there is no structured surface.
     * @private
     */
    _snapshotStructuredFields(structuredEl) {
        const el = structuredEl || document.getElementById('structured-response');
        if (!el) return null;
        return {
            fields: Array.from(el.querySelectorAll('input.template-field')).map(i => i.value || ''),
            checks: Array.from(el.querySelectorAll('input[type="checkbox"]')).map(b => !!b.checked),
        };
    }

    /**
     * Put a _snapshotStructuredFields() capture back into a freshly rendered
     * template. Restores only non-empty values, so a re-render that legitimately
     * produces different defaults is never overwritten with blanks.
     * @private
     */
    _restoreStructuredFields(snapshot, structuredEl) {
        if (!snapshot) return;
        const el = structuredEl || document.getElementById('structured-response');
        if (!el) return;
        const fieldEls = el.querySelectorAll('input.template-field');
        const checkEls = el.querySelectorAll('input[type="checkbox"]');
        // Same shape guard as _rehydrateStructuredFromText: if the template's
        // field count changed, restoring by index would put an answer in the
        // wrong blank — which reads as the team's own mistake. Skip instead.
        if (Array.isArray(snapshot.fields) && snapshot.fields.length === fieldEls.length) {
            snapshot.fields.forEach((v, i) => { if (v) fieldEls[i].value = v; });
        } else {
            console.warn('[scaffold] template shape changed — cannot restore fields by index');
        }
        if (Array.isArray(snapshot.checks) && snapshot.checks.length === checkEls.length) {
            snapshot.checks.forEach((v, i) => { if (v) checkEls[i].checked = true; });
        }
    }

    _rehydrateStructuredFromText(structuredEl, _savedText) {
        const draftKey = `${this.currentScenario.id}-loc${this.currentLocationIndex}`;
        const stash = this.responses[this.currentScenario.id]?.[draftKey + '__structured'];
        if (!stash) return;

        const fieldEls = structuredEl.querySelectorAll('input.template-field');
        const checkEls = structuredEl.querySelectorAll('input[type="checkbox"]');

        const fieldCountChanged = typeof stash.fieldCount === 'number'
            && stash.fieldCount !== fieldEls.length;
        const checkCountChanged = typeof stash.checkCount === 'number'
            && stash.checkCount !== checkEls.length;
        if (fieldCountChanged || checkCountChanged) {
            console.warn('[rehydrate] template shape changed since save — skipping prefill', {
                savedFields: stash.fieldCount, liveFields: fieldEls.length,
                savedChecks: stash.checkCount, liveChecks: checkEls.length,
            });
            return;
        }

        if (Array.isArray(stash.fields)) {
            stash.fields.forEach((v, i) => { if (fieldEls[i]) fieldEls[i].value = v; });
        }
        if (Array.isArray(stash.checks)) {
            stash.checks.forEach((v, i) => { if (checkEls[i]) checkEls[i].checked = !!v; });
        }
    }

    // Briefly pulse the writing-screen autosave indicator so the student
    // sees a heartbeat each time the debounced autosave fires. Pass
    // 'error' to surface a localStorage failure instead — the indicator
    // turns into a persistent warning the student has to acknowledge
    // (refresh / clear-storage) before the heartbeat returns to normal.
    _flashAutosaveIndicator(mode) {
        const el = document.getElementById('writing-autosave-indicator');
        if (!el) return;
        if (!this._autosaveDefaultText) {
            // Capture once; subsequent flashes restore to the default rather
            // than the previous flash's text.
            this._autosaveDefaultText = el.textContent || ('✓ ' + window.i18nT('writing.autosaving', 'Auto-saving as you type'));
        }
        if (this._autosaveFlashTimer) clearTimeout(this._autosaveFlashTimer);

        if (mode === 'error') {
            el.textContent = window.i18nT ? window.i18nT('writing.autosaveError', 'Could not save — storage full') : 'Could not save — storage full';
            el.style.color = '#8A5210';
            // Leave the error visible for 4 s, then restore — that's
            // long enough to read but short enough that the next
            // successful save resets it.
            this._autosaveFlashTimer = setTimeout(() => {
                const live = document.getElementById('writing-autosave-indicator');
                if (live) {
                    live.textContent = this._autosaveDefaultText;
                    live.style.color = '';
                }
            }, 4000);
            return;
        }

        el.textContent = window.i18nT('writing.autosaved', '✓ Saved');
        el.style.color = '';
        this._autosaveFlashTimer = setTimeout(() => {
            const live = document.getElementById('writing-autosave-indicator');
            if (live) live.textContent = this._autosaveDefaultText;
        }, 900);
    }

    // Renders the "Report N of M" header on the writing screen so the
    // student knows there is more than one report per scenario. The
    // count comes from the number of locations whose writingTask is
    // defined (locations without one don't add to the report total).
    updateWritingProgressStrip() {
        const labelEl = document.getElementById('writing-progress-label');
        const indicatorEl = document.getElementById('writing-autosave-indicator');
        if (!labelEl || !this.currentScenario || !this.currentScenario.locations) return;

        const writingLocations = this.currentScenario.locations
            .map((loc, idx) => ({ idx, hasTask: !!(loc && loc.writingTask) }))
            .filter(x => x.hasTask);
        const total = writingLocations.length;
        const positionInList = writingLocations.findIndex(x => x.idx === this.currentLocationIndex);
        const current = positionInList >= 0 ? positionInList + 1 : 1;

        if (total <= 1) {
            labelEl.textContent = window.i18nT('writing.reportSingle', 'Report (1 of 1)');
        } else {
            labelEl.textContent = window.i18nT('writing.reportFmt', 'Report {current} of {total}')
                .replace('{current}', current).replace('{total}', total);
        }
        if (indicatorEl) indicatorEl.textContent = '✓ ' + window.i18nT('writing.autosaving', 'Auto-saving as you type');
    }

    // ========================================================================
    // MARS-VET: Hotspot checklist panel for the writing task.
    // The panel is the UI side of the "AR is load-bearing" mechanism. It renders
    // the required observations for the current location, updates live as
    // the student taps in AR, and drives the submission gate in
    // submitWritingTask() below. Shared across 2x2 arms; paper arms use the
    // same panel but with clickable items (no AR tap required).
    // ========================================================================
    renderHotspotChecklist() {
        if (!window.ARHotspots) return;
        const writingArea = document.querySelector('.writing-area');
        if (!writingArea) return;

        // Remove any previous panel so re-entries don't stack.
        const existing = document.getElementById('mars-hotspot-panel');
        if (existing) existing.remove();

        const snap = window.ARHotspots.getObservationState();
        if (!snap || !snap.items || snap.items.length === 0) return;

        const panel = document.createElement('section');
        panel.id = 'mars-hotspot-panel';
        panel.className = 'mars-hotspot-panel';
        panel.setAttribute('role', 'region');
        panel.setAttribute('aria-label', window.i18nT('obs.panelAria', 'Required observations'));
        panel.innerHTML = this.buildHotspotPanelHTML(snap);
        writingArea.insertBefore(panel, writingArea.firstChild);

        // Wire up paper-condition clicks (AR conditions ignore the clicks because
        // ARHotspots.markByIdFromPaperForm returns early for AR).
        panel.querySelectorAll('[data-hotspot-toggle]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-hotspot-toggle');
                window.ARHotspots.markByIdFromPaperForm(id);
            });
        });

        // Subscribe once per panel so live updates on tap re-render the checklist.
        if (this._hotspotUnsub) {
            this._hotspotUnsub();
            this._hotspotUnsub = null;
        }
        this._hotspotUnsub = window.ARHotspots.subscribe((newSnap) => {
            const p = document.getElementById('mars-hotspot-panel');
            if (!p) return;
            p.innerHTML = this.buildHotspotPanelHTML(newSnap);
            p.querySelectorAll('[data-hotspot-toggle]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const id = btn.getAttribute('data-hotspot-toggle');
                    window.ARHotspots.markByIdFromPaperForm(id);
                });
            });
            // Also toggle the submit-block visual state live. The submit
            // button's id is #submit-btn (#submit-writing-btn never existed),
            // so the live "you still have observations to mark" state had
            // never actually updated.
            const submitBtn = document.getElementById('submit-btn');
            if (submitBtn) {
                const blocked = !newSnap.complete;
                submitBtn.classList.toggle('hotspot-gated', blocked);
                submitBtn.setAttribute('aria-disabled', blocked ? 'true' : 'false');
            }
        });
    }

    buildHotspotPanelHTML(snap) {
        const condition = snap.condition || 'AR_ASYM';
        const isAR = condition.indexOf('AR_') === 0;
        const lang = this.currentLanguage || 'en';
        const getText = (obj) => {
            if (!obj) return '';
            if (typeof obj === 'string') return obj;
            return obj[lang] || obj.en || obj.el || '';
        };

        const headerText = (isAR
            ? window.i18nT('obs.requiredAR', 'Required Observations ({m}/{t}) — tap each one in AR to mark it')
            : window.i18nT('obs.requiredPaper', 'Required Observations ({m}/{t}) — check each one after reviewing the printed scene'))
            .replace('{m}', snap.markedTotal).replace('{t}', snap.total);

        const statusClass = snap.complete ? 'complete' : 'incomplete';
        const items = snap.items.map((item) => {
            const marked = item.marked ? 'marked' : 'unmarked';
            const required = item.required ? 'required' : 'optional';
            const checkIcon = item.marked ? '✓' : (item.required ? '○' : '·');
            const label = getText(item.label);
            const prompt = getText(item.observationPrompt);
            const orderBadge = item.markOrder ? `<span class="order-badge">#${item.markOrder}</span>` : '';
            const toggleAttr = isAR ? '' : `data-hotspot-toggle="${item.id}"`;
            const tag = isAR ? 'div' : 'button';
            return `
                <${tag} class="hotspot-item hotspot-${marked} hotspot-${required}" ${toggleAttr}>
                    <span class="hotspot-check">${checkIcon}</span>
                    <span class="hotspot-body">
                        <span class="hotspot-label">${this.escapeHTML(label)}</span>
                        ${prompt ? `<span class="hotspot-prompt">${this.escapeHTML(prompt)}</span>` : ''}
                    </span>
                    ${orderBadge}
                </${tag}>
            `;
        }).join('');

        return `
            <header class="mars-hotspot-header hotspot-status-${statusClass}">
                <strong>${this.escapeHTML(headerText)}</strong>
                <span class="mars-hotspot-status">${snap.complete
                    ? window.i18nT('obs.statusComplete', 'All required observations marked')
                    : window.i18nT('obs.statusPending', 'Still pending')}</span>
            </header>
            <div class="mars-hotspot-list">${items}</div>
        `;
    }

    // HTML-escape for innerHTML: MV.html.escape (js/shared/mv-core.js).
    escapeHTML(s) {
        return MV.html.escape(s);
    }

    /**
     * Re-entrancy guard around the real submit.
     *
     * submitWritingTask suspends on `await showSubmitReview(...)` while the
     * student confirms. THREE callers can fire it: the Submit button, the
     * writing timer's onExpire, and session-timer.js on the class clock. Any
     * of the automatic ones landing while a manual submit was parked on that
     * await ran the whole submit a second time — advancing the location, then
     * letting the parked call resume and file the previous location's DOM text
     * under the new index.
     *
     * A thin wrapper rather than a `try` around the 250-line body: the guard is
     * the whole change, and re-indenting the body would bury it in the diff.
     * `finally` clears the flag on every exit path, including the feedback
     * panel's early return, so a later submit is never blocked by a completed
     * one.
     */
    async submitWritingTask(isAutoSubmit = false) {
        if (this._submitting) {
            // The lesson's end (the deadline, the teacher's End) while the
            // student's own Submit waits on its review ("Submit your team's
            // response?"): nothing has been sent, and the end returned here
            // and captured nothing; the Session Complete page then hid the
            // review, which never resolved, so _submitting stayed true (Codex
            // QA on ff6500c). The review is closed as "keep editing", its
            // submit ends, and the end's own capture runs. A submission past
            // its review (the student confirmed, the write is on its way) has
            // no review to close: the end leaves it be, so nothing is filed
            // twice.
            if (isAutoSubmit && typeof this._cancelSubmitReview === 'function') {
                const cancel = this._cancelSubmitReview;
                this._cancelSubmitReview = null;
                try { cancel(); } catch (e) { /* already closed */ }
                try { await this._submitInFlight; } catch (e) { /* it ended either way */ }
                if (this._submitting) return;
            } else {
                return;
            }
        }
        this._submitting = true;
        // Lock the control on the SAME TICK as the tap.
        //
        // _submitting alone was not enough, and the reason is the manual path:
        // writePendingSubmission is deliberately FIRE-AND-FORGET, so the inner
        // function returns almost immediately and the `finally` clears
        // _submitting long before the write is acknowledged. The thing that
        // actually locks the UI — _onPendingSubmissionAppeared, which renders
        // the review strip and greys the button — runs off the Firestore
        // listener, a round trip away.
        //
        // Between the two there was a window with the button live and enabled.
        // A second tap in it ran the whole submit again: a second
        // writePendingSubmission for the same location, and a second review
        // strip popping over the first. On a school tablet a double-tap is the
        // default way to press anything.
        const btn = document.getElementById('submit-btn');
        const alreadyLocked = !!(btn && btn.disabled);
        if (btn) btn.disabled = true;
        try {
            this._submitInFlight = this._submitWritingTaskInner(isAutoSubmit);
            return await this._submitInFlight;
        } finally {
            this._submitInFlight = null;
            this._submitting = false;
            // Hand the button back ONLY if nothing downstream claimed it. The
            // pending path sets dataset.pending and the auto-submit path sets
            // dataset.submitted, both synchronously; a path that did neither
            // (a watcher's Continue, the hotspot gate's refusal) never
            // submitted anything and must stay usable.
            if (btn && !alreadyLocked && !btn.dataset.pending && !btn.dataset.submitted) {
                btn.disabled = false;
            }
        }
    }

    async _submitWritingTaskInner(isAutoSubmit = false) {
        // Revision is read-only. "NOT TO RETAKE THE WEEKLY COURSES PER
        // SE ACTIVELY": a student revisiting a finished week may read it and
        // see the answers, but a replay must not enter the research dataset as
        // ordinary work. Refused at the single entry every submission goes
        // through — the auto-submit timer reaches here too — rather than at
        // each of the writes below it.
        if (this._revisionReadOnly()) {
            this._showRevisionRefusal();
            return;
        }
        // An AUTO-submit must never re-file a location that has already
        // been submitted. A submit (the Recorder's own, or the report timer's
        // while it ran) can show, with CASES + CollabUI enabled,
        // integration feedback, render a Continue button and RETURN —
        // leaving the Recorder on the writing screen with the inputs still
        // filled and the submit already committed. If they do not tap
        // Continue, the 45-minute session clock expires and calls it AGAIN:
        // a second writing_submission, a second location_consensus and a
        // second _finalizeTeamDraft for the same location, inflating the
        // analytics and grading datasets and double-writing the team's shared
        // doc. _submitting only covers a call that is still IN FLIGHT; the
        // two calls are minutes apart.
        //
        // Manual re-submission is deliberately still allowed: the pending
        // window's Undo-then-resubmit is a real flow, and the rules' pending
        // submission validator exists for "both the initial create and a
        // resubmit overwrite". Only the timer-driven path is blocked.
        const submitKey = this._writingSubmitKey();
        if (isAutoSubmit && submitKey && this._submittedLocations &&
            this._submittedLocations.has(submitKey)) {
            return;
        }

        // Defense-in-depth: if the student somehow re-entered a finished
        // scenario (stale URL, back-button, etc.), refuse the submission
        // instead of overwriting the original responses with empty blanks.
        // The scenarios list already hides completed scenarios behind a
        // read-only badge (see loadScenarioList).
        if (this.currentScenario && this._isScenarioCompleted(this.currentScenario.id)) {
            mvAlert(window.i18nT('app.scenarioAlreadyComplete',
                'The scenario is already complete. Returning to the scenarios list so you don\'t overwrite your team\'s work.'));
            this.showScreen('scenario-screen');
            return;
        }

        // During a live lesson only the lesson's scenario is filed as work
        // (LESSON-SCENARIO-ONLY). The picker closes other weeks; a form still
        // open on one sends nothing, and the student goes back to the list,
        // where the lesson's scenario is. The timer's auto-submit returns
        // without a word: the lesson's own end has its own screen.
        if (this._outsideTheLesson()) {
            if (!isAutoSubmit) {
                mvAlert(this._notThisLessonText(this._lessonScenarioId()));
                this.showScreen('scenario-screen');
            }
            return;
        }

        // Recorder-only writing: a non-Recorder role does not submit the team
        // response — the Recorder does. Their "Continue" button just advances
        // past the writing step without creating a competing team submission.
        // The lesson's end moves nobody on.
        if (!this._isDesignatedWriter()) {
            if (!isAutoSubmit) this.proceedAfterWriting();
            return;
        }

        // A writer not in the research sends nothing. SessionLock refuses the
        // report, and the offline fallback then said "Response sent · your
        // team can still undo" while no teammate and no teacher ever received
        // it, and the writer's own device marked the station done. Their
        // seat passes to a teammate in the research (_enterSeat, watchOnly),
        // who sends the team's report; until then the writer is told so, and
        // the form keeps their text. The bell's auto-submit returns quietly.
        if (this._writerNotInResearch()) {
            if (!isAutoSubmit) {
                mvAlert(window.i18nT('writing.reportNotSent', 'Your report is not sent.') + ' ' + this._reportNotSentText());
            }
            return;
        }

        // The team's answers are still on their way: the report goes with them.
        if (!isAutoSubmit && this._teamDraftComing && !(await this._waitForTeamDraft())) return;

        // ====================================================================
        // MARS-VET: Hotspot observation gate.
        // Students cannot submit the writing task until required hotspots
        // are marked. The gate is the mechanism that makes AR (and the paper
        // control's equivalent worksheet) a prerequisite to writing — NOT
        // a decoration alongside it. Auto-submit (timer-driven) bypasses
        // the gate so we still capture end-of-phase data but logs the
        // blocked state for later analysis.
        // ====================================================================
        if (window.ARHotspots && !isAutoSubmit) {
            const snap = window.ARHotspots.getObservationState();
            if (snap && snap.total > 0 && !snap.complete) {
                if (window.LA && typeof window.LA.logHotspotSubmissionBlocked === 'function') {
                    window.LA.logHotspotSubmissionBlocked({
                        locationKey: snap.locationKey,
                        markedTotal: snap.markedTotal,
                        markedRequired: snap.markedRequired,
                        requiredTotal: snap.requiredTotal,
                        role: snap.role,
                        condition: snap.condition,
                    });
                }
                const isAR = (snap.condition || '').indexOf('AR_') === 0;
                const remaining = snap.total - snap.markedTotal;
                const msg = (isAR
                    ? window.i18nT('app.obsRemainingAR', 'You still have {n} observation(s) to mark in the AR scene before you can submit the report. Open AR View and tap each pending item.')
                    : window.i18nT('app.obsRemainingPaper', 'You still have {n} observation(s) to confirm on the observation sheet before you can submit the report.')
                ).replace('{n}', remaining);
                mvAlert(msg);
                return;
            }
        }

        // Check session lock before allowing submission
        if (window.SessionLock && window.SessionLock.isInitialized) {
            const canSubmitResult = window.SessionLock.canSubmit();
            if (!canSubmitResult.allowed) {
                // Log the late submission attempt. Use collectWritingResponse
                // so a HIGH-scaffolding student's structured-template content
                // actually gets logged instead of an empty textarea value.
                const response = this.collectWritingResponse();
                window.SessionLock.logLateSubmissionAttempt({
                    text: response,
                    locationIndex: this.currentLocationIndex,
                    scenarioId: this.currentScenario?.id,
                    isAutoSubmit: isAutoSubmit
                });
                // A timer-driven auto-submit is the DEADLINE capture,
                // not a student sneaking work past the lock. The lock and the
                // deadline land in the same second by design, so refusing it
                // here throws away exactly the end-of-session report the timer
                // exists to record. The attempt is still logged above, so the
                // dataset shows the capture landed after the lock rather than
                // hiding that it did.
                if (!isAutoSubmit) {
                    window.SessionLock.showLockedMessage();
                    return;
                }
            }
        }

        // Empty-submission gate. An earlier heuristic tried to catch the case in
        // CASES.validateInfoIntegration by parsing the serialized response,
        // but the template's own prose ("RECOMMENDED:", "CHAIN OF EVENTS:")
        // is part of that text and routinely tripped the 20-char escape
        // hatch — letting empty submissions through with 100% scores. The
        // only honest signal is the live <input>s.
        //
        // Auto-submit (timer-driven) bypasses the gate so the timer can
        // still capture end-of-phase data even if the team never typed
        // anything — but the integration scorer still treats it as
        // unfilled (see validateInfoIntegration in cases-framework.js).
        const writingStats = this._getWritingResponseStats();
        if (!isAutoSubmit && writingStats.mode !== 'none') {
            const nothingFilled =
                writingStats.filledFields === 0 &&
                writingStats.checkedChecks === 0;
            if (nothingFilled) {
                const isStructured = writingStats.mode === 'structured';
                const fallbackEn = isStructured
                    ? 'Your team has not filled in any part of the template. Discuss the answer together and fill at least the key blanks before submitting.'
                    : 'Type your team’s answer before submitting.';
                const key = isStructured ? 'submit-gate.empty-template' : 'submit-gate.empty-textarea';
                const msg = (typeof window.i18nT === 'function')
                    ? window.i18nT(key, fallbackEn)
                    : fallbackEn;
                mvAlert(msg);
                if (window.LA && typeof window.LA.logEvent === 'function') {
                    window.LA.logEvent('empty_submission_blocked', {
                        scenarioId: this.currentScenario?.id,
                        locationIndex: this.currentLocationIndex,
                        mode: writingStats.mode,
                        totalFields: writingStats.totalFields,
                        timestamp: new Date().toISOString(),
                    });
                }
                return;
            }
        }

        // Show the checklist below Submit
        // before the response goes out. Skip on auto-submit (the lesson
        // clock's) because we can't pause a hard deadline waiting for a tap.
        // Skip if the helper module isn't loaded either.
        if (!isAutoSubmit && window.MarsStates) {
            // Stop the writing timer BEFORE awaiting the review, not
            // after: a deadline that elapsed while the student was reading
            // the review sheet would fire onExpire → submitWritingTask(true),
            // which would run all the way to proceedAfterWriting and advance
            // the location; the parked manual call would then resume and file
            // location N's DOM text under N+1.
            // Once the student has opened the review sheet the deadline has
            // effectively been met — they submitted; they are confirming.
            if (window.WritingTaskTimer) {
                window.WritingTaskTimer.stop();
            }
            // Count ONLY what the team actually typed. The serialized template
            // (collectWritingResponse) carries the template's own prose — its
            // labels contain the vocabulary terms and ~135 words of boilerplate,
            // which would inflate both checklist rows below.
            const userPreview = (typeof writingStats.userText === 'string')
                ? writingStats.userText
                : (this.collectWritingResponse() || '');
            const preview = (userPreview || '').trim();
            const previewWords = preview ? preview.split(/\s+/).filter(w => w).length : 0;
            // The vocabulary words the team used: the scenario's word lists
            // and the words the scene taught, in any form of the word. Display
            // only (_vocabularyUsed); the pending submission's vocabUsed below
            // is counted as before.
            let vocabMatches = [];
            try { vocabMatches = this._vocabularyUsed(preview); } catch (_) { /* noop */ }

            // Role contributions — how many role seats are actually held.
            // Primary source: the live role-claims map (role → S###) every
            // teammate mirrors from the roleRotationHistory doc; it is the
            // coordination truth. Cross-checked against members[].role (now
            // kept in step by _syncMemberRole) and we take the larger of the
            // two, so a lagging mirror can't under-report. The old
            // members-only count always read the join-time `role: null` and
            // reported "Only 1 of 4 role seats filled" for full teams.
            let rolesContributed = 1;
            let totalRoles = 4;
            try {
                const claimed = Object.keys(this._roleClaims || {}).length;
                let fromMembers = 0;
                if (window.TeamManager && this.studentId) {
                    const team = window.TeamManager.getStudentTeam(this.studentId);
                    if (team) {
                        fromMembers = (team.members || []).filter(m => m && m.role).length;
                        totalRoles = team.maxSize || (team.members?.length || 4);
                    }
                }
                rolesContributed = Math.max(claimed, fromMembers, 1);
                // The open demo's other seats are held by simulated teammates
                // (js/demo-mode.js), who shared their pieces but claim no
                // role: count them, or the review told a visitor whose team
                // did share "Only 1 of 4 role seats filled".
                if (window.MARSVET_DEMO_SIMULATED_TEAM === true) rolesContributed = Math.max(rolesContributed, totalRoles);
            } catch (_) { /* noop */ }

            const tt = (k, f, vals) => {
                const e = window.LoginI18n && window.LoginI18n.map && window.LoginI18n.map[k];
                const raw = (e && (e[this.currentLanguage] ?? e.en)) || f;
                if (!vals) return raw;
                return String(raw).replace(/\{(\w+)\}/g, (m, key) => (vals[key] != null ? vals[key] : m));
            };

            // The free-writing report's recommended length. A fill-in slip
            // has no word target (its blanks are short), so the slip's row
            // counts the blanks instead: "80 words" on a ten-blank slip read
            // as a fault.
            const targetWords = 80;
            const isSlip = writingStats.mode === 'structured' && writingStats.totalFields > 0;
            const emptyBlanks = isSlip ? Math.max(0, writingStats.totalFields - writingStats.filledFields) : 0;
            const lengthRow = isSlip
                ? {
                    ok: emptyBlanks === 0,
                    label: emptyBlanks === 0
                        ? tt('submit-review.blanks-all', 'All {total} blanks filled', { total: writingStats.totalFields })
                        : tt('submit-review.blanks-some', '{filled} of {total} blanks filled',
                            { filled: writingStats.filledFields, total: writingStats.totalFields }),
                    note: ''
                }
                : {
                    ok: previewWords >= targetWords,
                    label: previewWords >= targetWords
                        ? tt('submit-review.length-ok', 'Length: {count} words', { count: previewWords })
                        : tt('submit-review.length-short',
                            'Length below recommended ({count} / {target} words)',
                            { count: previewWords, target: targetWords }),
                    note: tt('submit-review.optional', 'optional')
                };
            // Blanks still empty: say how many and ask, instead of sending a
            // half-empty slip without a word (p3, p4). The student decides.
            const askEmpty = emptyBlanks > 0;
            const choice = await window.MarsStates.showSubmitReview({
                onOpen: cancel => { this._cancelSubmitReview = cancel; },
                title: askEmpty
                    ? (emptyBlanks === 1
                        ? tt('submit-review.empty-one', '1 blank is still empty. Send anyway?')
                        : tt('submit-review.empty-some', '{n} blanks are still empty. Send anyway?', { n: emptyBlanks }))
                    : null,
                submitLabel: askEmpty ? tt('submit-review.send-anyway', 'Send anyway') : null,
                checklist: [
                    {
                        ok: vocabMatches.length > 0,
                        label: vocabMatches.length === 1
                            ? tt('submit-review.vocab-used.one', 'Used 1 vocabulary word')
                            : vocabMatches.length === 0
                                ? tt('submit-review.vocab-used.none', 'Used 0 vocabulary words')
                                : tt('submit-review.vocab-used', 'Used {count} vocabulary words', { count: vocabMatches.length }),
                        note: vocabMatches.slice(0, 3).join(' · ')
                    },
                    {
                        ok: rolesContributed >= totalRoles,
                        label: rolesContributed >= totalRoles
                            ? tt('submit-review.roles-contrib', 'All {count} roles are taken in your team', { count: totalRoles })
                            : tt('submit-review.roles-partial',
                                'Only {contributed} of {total} roles are taken in your team',
                                { contributed: rolesContributed, total: totalRoles }),
                        note: ''
                    },
                    lengthRow
                ]
            });
            this._cancelSubmitReview = null;
            if (choice !== 'submit' || submitKey !== this._writingSubmitKey()) {
                // User chose Keep editing (or Esc'd) — abort silently
                return;
            }
        }

        // Persist silently — the submission flow already advances visually,
        // an extra "Draft saved!" alert here is noise.
        this.saveDraft(true);

        // Track writing submission. Use the shared collector so HIGH
        // scaffolding (structured template) and LOW scaffolding (textarea)
        // both report the actual answer rather than the empty textarea
        // the structured-template mode never touches.
        const response = this.collectWritingResponse();
        // Word count must reflect USER content only. For the structured
        // template, `response` is the serialized form INCLUDING its own
        // prose ("CHAIN OF EVENTS:", …) — counting that inflated the Words
        // Written KPI and let near-empty forms read as "150 words".
        const userTextForCount = (typeof writingStats.userText === 'string')
            ? writingStats.userText
            : response;
        const wordCount = userTextForCount.trim().split(/\s+/).filter(w => w).length;
        const timeSpent = this.writingStartTime
            ? Math.round((Date.now() - this.writingStartTime) / 1000)
            : 0;

        // MARS-VET: tie the written output to the observation set so
        // analyses can compute diagnosis-accuracy and AR-usage-vs-text
        // correlations per submission. The log fires AT SUBMIT-CLICK (not
        // deferred to finalize) because the hotspot snapshot is a
        // device-local state from before the submit; logging it later
        // would lose the freshness.
        if (window.LA && window.ARHotspots &&
            typeof window.LA.logHotspotsAtSubmission === 'function') {
            const snap = window.ARHotspots.getObservationState();
            // Only when the module actually holds a location. index.html
            // never calls loadLocation, so the visible set is empty, and an
            // empty set counts as "complete" — ungated, every writing
            // submission in the study wrote a row claiming the observations
            // were complete with zero taps, under a null locationKey that
            // joins to nothing. Writing no row is the honest outcome; writing
            // a fabricated one is not.
            if (snap && snap.loaded) {
                const tapLog = window.ARHotspots.getTapLog();
                window.LA.logHotspotsAtSubmission({
                    locationKey: snap.locationKey,
                    role: snap.role,
                    condition: snap.condition,
                    requiredTotal: snap.requiredTotal,
                    // Both, and named for what they count: requiredTotal's
                    // partner is markedRequired, and pairing it with
                    // markedTotal made "3 of 2 required" possible on a
                    // location with optional hotspots.
                    markedRequired: snap.markedRequired,
                    markedTotal: snap.markedTotal,
                    complete: snap.complete,
                    wordCount,
                    tapSequence: tapLog,
                    isAutoSubmit,
                });
            }
        }

        // Stop writing task timer
        if (window.WritingTaskTimer) {
            window.WritingTaskTimer.stop();
        }

        // TRANSACTIONAL PENDING SUBMIT
        // Instead of firing trackWritingSubmission + showing a local-only
        // undo strip, write a pending doc to Firestore. All four teammates'
        // devices (via the listener bound at team-join in
        // _initPendingSubmissionsListener) react:
        //   - on `pending`  → render the .ms-review-undo strip + lock textarea
        //   - on `final`    → unlock + the txn winner fires trackWritingSubmission
        //   - on `removed`  → unlock + everyone restores the draft
        //
        // The strip rendering, UI lock, and analytics commit ALL happen
        // from the listener callbacks (_onPendingSubmission*) — that way
        // the same code runs whether the LOCAL device wrote the doc or a
        // teammate did, and there's exactly one path that gets exercised.
        //
        // Auto-submit (timer-driven) skips the pending-window because a
        // hard deadline can't pause for a 30s undo. It commits the
        // analytics directly, the way the pre-v2 flow did.
        if (isAutoSubmit) {
            if (window.LA) {
                window.LA.trackWritingSubmission(
                    this.currentLocationIndex, response, wordCount, timeSpent,
                    { userText: userTextForCount, teamId: this.teamId || null }
                );
                window.LA.trackLocationConsensus(this.currentLocationIndex, true);
            }
            const submitBtn = document.getElementById('submit-btn');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.dataset.submitted = 'true';
                submitBtn.textContent = window.i18nT('writing.submittedBtn', '✓ Submitted');
                submitBtn.style.background = '#D0D7DE';
                submitBtn.style.color = '#475569';
                submitBtn.style.cursor = 'not-allowed';
            }
        } else if (window.SessionLock &&
                   typeof window.SessionLock.writePendingSubmission === 'function' &&
                   this.teamId && this.studentId && this.currentScenario) {
            // Compute target-vocab matches found in the response so the
            // pending doc carries them through to finalize-time analytics.
            // Match against the STUDENT-TYPED text only — the serialized
            // template's own labels contain the vocabulary terms, so testing
            // `response` credited vocab the team never wrote.
            let vocabUsed = [];
            try {
                const loc = this.currentScenario.locations?.[this.currentLocationIndex];
                const vocab = (loc?.content?.vocabulary || loc?.vocabulary || [])
                    .map(v => v && v.term).filter(Boolean);
                vocabUsed = vocab.filter((term) => {
                    const re = new RegExp('\\b' + String(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
                    return re.test(userTextForCount);
                });
            } catch (_) { /* noop */ }

            // Fire-and-forget: the listener will pick up the new doc on
            // *every* teammate's device (including the writer's) and render
            // the strip via _onPendingSubmissionAppeared. The UI lock
            // happens there too — keeps the per-device behaviour
            // identical whether the LOCAL device wrote the doc or a teammate
            // did.
            // Claim the button on the CURRENT tick, before the fire-and-forget
            // write below. _onPendingSubmissionAppeared does the full lock
            // (label, colours, the review strip) when the listener echoes the
            // doc back, but that is a network round trip away and the tap that
            // gets in first during it costs a duplicate submission.
            // dataset.pending is the same marker the listener and
            // _restoreSubmitButtonAffordance already agree on, so the two
            // cannot disagree about who owns the button.
            const pendingBtn = document.getElementById('submit-btn');
            if (pendingBtn) {
                pendingBtn.disabled = true;
                pendingBtn.dataset.pending = 'true';
            }

            const version = Date.now();
            const pendingWrite = window.SessionLock.writePendingSubmission({
                version,
                teamId: this.teamId,
                recorderStudentId: this.studentId,
                // The seat the device is actually in. Not assumed to be
                // the Recorder: the Recorder's seat passes to a teammate when
                // the Recorder is away, precisely so a teammate can submit,
                // and that is the case the undo strip was getting wrong on
                // every device in the team.
                submittedByRole: this.currentRole || '',
                scenarioId: this.currentScenario.id,
                locationIndex: this.currentLocationIndex,
                responseText: response,
                userText: userTextForCount,
                wordCount,
                timeSpentSec: timeSpent,
                vocabUsed
            });

            // The fallback below existed and was UNREACHABLE offline.
            // A Firestore write made with no connection never resolves NOR
            // rejects: it sits in the local queue until the network returns.
            // The onSnapshot listener still fires on the optimistic local
            // write, so _onPendingSubmissionAppeared rendered the strip and
            // set the button to "✓ Submitted" — while the real analytics
            // commit runs ONLY from _onPendingSubmissionFinalized, which needs
            // a db.runTransaction, which cannot run offline either.
            //
            // So during any network drop at submit time the Recorder was told
            // the report was submitted and NOTHING was recorded — not even to
            // localStorage. If the tab closed before reconnect, the team's
            // work for that location was simply gone: no grading row, and
            // teammates' completion summary reading "Not completed".
            //
            // Racing the write against a timeout is what makes the existing
            // fallback reachable. The online path is unchanged; a write that
            // has not settled by then is treated as offline, which is the only
            // thing it can be.
            const submitContext = {
                version, pendingWrite,
                scenarioId: this.currentScenario.id,
                key: submitKey, response, wordCount, timeSpent,
                userText: userTextForCount,
                locationIndex: this.currentLocationIndex,
            };
            let settled = false;
            const goLocal = (why) => {
                if (settled) return;
                settled = true;
                console.warn('[App] pending submission not confirmed (' + why +
                    ') — committing locally so the work is not lost');
                const here = this._pendingDocIsForCurrentLocation(submitContext);
                // The LOCAL flow owns the submission's UI from here.
                // Remember the deterministic doc id so the Firestore echo
                // (hard offline) or late ack (timeout) can't stack a second,
                // dead listener strip over the working local one — and if
                // the listener strip beat us up (timeout ordering), tear it
                // down and give the surfaces back to the local flow.
                try {
                    const sid = submitContext.scenarioId;
                    const localDocId = (this.teamId && sid)
                        ? `${this.teamId}__${sid}__loc${submitContext.locationIndex}` : null;
                    if (localDocId) {
                        this._localFallbackDocIds = this._localFallbackDocIds || new Set();
                        this._localFallbackDocIds.add(localDocId);
                        if (this._pendingSubmissions?.has(localDocId)) {
                            this._pendingSubmissions.get(localDocId).clear();
                            if (here) this._setWritingSurfacesReadOnly(!this._isDesignatedWriter());
                        }
                    }
                } catch (e) { /* the local strip still renders */ }
                // Give the button back before falling local.
                //
                // The tap-time lock above is owned by the pending flow, and on
                // the rejection branch that flow is not going to happen: a REJECTED
                // write never echoes through onSnapshot, so
                // _onPendingSubmissionAppeared never runs and nothing else
                // would ever clear the claim. Locking the control on the way
                // in without the restore would have swapped a double-submit for a
                // dead Submit button — the local fallback's own undo window is
                // the affordance from here on.
                //
                // (The offline case usually DOES echo, from Firestore's
                // optimistic local write — see the offline-fallback note. Restoring here is
                // harmless in that case: the listener re-locks immediately.)
                if (here) this._restoreSubmitButtonAffordance();
                this._localSubmitFallback(submitContext, here);
            };
            // A null RESOLUTION is a refusal, not a success.
            // writePendingSubmission resolves null (never rejects) when it
            // has no Firestore handle, consent is withdrawn, or the set()
            // itself fails. Marking that as settled left the button claimed
            // above with no echo to ever release it and no local commit:
            // a dead Submit and a report recorded nowhere. Same fallback as
            // a rejection; goLocal already fences the doc id against any
            // optimistic echo of a failed write.
            pendingWrite.then((docId) => {
                if (docId) { settled = true; } else { goLocal('refused'); }
            }, (err) => {
                console.error('[App] writePendingSubmission rejected:', err);
                goLocal('rejected');
            });
            // navigator.onLine is unreliable on its own (a captive portal
            // reports true), so it is used only to skip the wait when it is
            // definitely false — the timeout is what actually decides.
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                goLocal('offline');
            } else {
                setTimeout(() => goLocal('timeout'), MARSVETApp.OFFLINE_SUBMIT_TIMEOUT_MS);
            }
        } else {
            // No SessionLock or no team context — fall back to firing
            // analytics directly (same as auto-submit).
            if (window.LA) {
                window.LA.trackWritingSubmission(
                    this.currentLocationIndex, response, wordCount, timeSpent,
                    { userText: userTextForCount, teamId: this.teamId || null }
                );
                window.LA.trackLocationConsensus(this.currentLocationIndex, true);
            }
        }

        // Log Recorder role compliance
        if (window.RoleCompliance && this.currentRole === 'recorder') {
            window.RoleCompliance.logRecorderSubmission(this.currentLocationIndex, wordCount);
        }

        // CASES: Validate information integration. The stats blob is the
        // ground truth for "did the team actually write anything?" — see
        // _getWritingResponseStats above. Without it the scorer falls back
        // to a heuristic that mis-classified template prose as content.
        let integrationResult = null;
        if (window.CASES && this.casesEnabled) {
            integrationResult = window.CASES.validateInfoIntegration(
                this.currentLocationIndex,
                response,
                writingStats
            );
        }

        // TEAM TRUTH: overwrite the location's shared teamDrafts doc with the
        // finalized submission (submitted:true + final text + integration and
        // tile mirrors). Every teammate's completion summary reads the teamDrafts docs
        // back so the whole team sees the SAME submitted work and scores, not
        // whatever their own device happened to have locally. Fire-and-forget:
        // a sync failure must never block the submit flow.
        // Mark BEFORE the branches below, which return early on several
        // paths (the CollabUI feedback screen among them — the exact path that
        // strands the Recorder for the session clock to find).
        if (submitKey) {
            this._submittedLocations = this._submittedLocations || new Set();
            this._submittedLocations.add(submitKey);
            // A timing notice still up from the station goes with the
            // report, in every class (see _phaseNoticeText).
            if (typeof this._reportSentHere === 'function' && this._reportSentHere()) this._hidePhaseNotice();
            try { this._saveSubmissionReceipt(this._teamDraftId()); } catch (e) { /* quota */ }
        }

        this._finalizeTeamDraft(response, wordCount, writingStats, integrationResult);

        // Only the live input knows the mode for certain (a support change
        // can keep the textarea). Keep it in memory for the same submission.
        const location = this.currentScenario?.locations?.[this.currentLocationIndex];
        if (location) {
            if (!this._submittedSurfaces) this._submittedSurfaces = new WeakMap();
            this._submittedSurfaces.set(location, { text: response, mode: writingStats.mode });
        }

        if (integrationResult) {
            // Show integration feedback before proceeding
            if (window.CollabUI && this.collaborationEnabled) {
                const feedbackSection = document.getElementById('feedback-section');
                if (feedbackSection) {
                    // Which checked blanks matched, did not, or were left
                    // empty: the list under "Report check: 3 of 5 …".
                    const blanks = (typeof this._checkedBlanks === 'function')
                        ? this._checkedBlanks(writingStats, integrationResult) : [];
                    const integrationFeedback = window.CollabUI.createIntegrationFeedback(integrationResult, { blanks, mode: writingStats.mode, noAnswerKey: writingStats.noAnswerKey === true });

                    // Clear and show feedback
                    feedbackSection.innerHTML = '';
                    feedbackSection.appendChild(integrationFeedback);
                    feedbackSection.style.display = 'block';

                    // Add continue button
                    const continueBtn = document.createElement('button');
                    continueBtn.className = 'primary-btn';
                    continueBtn.style.marginTop = '15px';
                    continueBtn.textContent = window.i18nT('writing.continueBtn', 'Continue →');
                    continueBtn.onclick = () => this.proceedAfterWriting();
                    feedbackSection.appendChild(continueBtn);
                    // The feedback and its Continue appear below the Submit
                    // button, off-screen, and nothing brought them into view.
                    // The page shows what follows the bar from the bar
                    // down: its "Submitted", the "Response sent · undo"
                    // strip (in the page right after the bar, js/ms-states.js, so
                    // Continue has room to clear it), then the feedback, read from its top
                    // down to its Continue. The strip comes a moment after
                    // this (the team's pending report arrives through a
                    // listener), so the page waits for it, briefly, before it
                    // moves: a strip put in during the move would push Continue
                    // off the screen.
                    try {
                        feedbackSection.style.marginBottom = '';
                        continueBtn.style.scrollMarginBottom = '';
                        const bar = document.getElementById('writing-actions');
                        const top = (bar && bar.getClientRects().length) ? bar : feedbackSection;
                        const stripIn = () => {
                            const next = top === bar ? bar.nextElementSibling : null;
                            return !!(next && next.classList && next.classList.contains('ms-review-undo'));
                        };
                        const still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
                        let moved = false;
                        const move = () => {
                            if (moved) return;
                            moved = true;
                            try { top.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' }); } catch (e) { /* display only */ }
                        };
                        if (top !== bar || stripIn() || typeof MutationObserver !== 'function') move();
                        else {
                            const wait = new MutationObserver(() => { if (stripIn()) { wait.disconnect(); move(); } });
                            wait.observe(bar.parentNode, { childList: true });
                            setTimeout(() => { wait.disconnect(); move(); }, 400);
                        }
                    } catch (e) { /* display only */ }

                    return; // Wait for user to click continue
                }
            }
        }

        // If no feedback shown, proceed directly. Not at the lesson's end: a
        // later lesson goes on at this station.
        if (!isAutoSubmit) this.proceedAfterWriting();
    }

    /**
     * Continue to next location or completion after writing task
     */
    /**
     * Which writing location still has no submission?
     *
     * The AR "Next" button only bounds-checks, so a team could skip a
     * location's report entirely, submit the last one, and have the scenario
     * marked complete. After that both submitWritingTask and saveDraft refuse
     * re-entry: the skipped report is unwritable and unrecoverable.
     *
     * FAILS OPEN. Team truth is a network read, and the Recorder ROTATES —
     * location 0 may have been submitted from a teammate's device, so the current
     * device's local `responses` legitimately will not have it. If the read is
     * degraded or unavailable we must let the scenario complete: wrongly
     * trapping a team behind a location they already did is worse than a
     * skipped check, and it would strand them mid-lesson with no way out.
     *
     * @returns {Promise<number|null>} index of the first unfinished writing
     *   location, or null when everything is done (or cannot be determined)
     */
    async _firstUnfinishedWritingLocation() {
        const scenario = this.currentScenario;
        if (!scenario || !Array.isArray(scenario.locations)) return null;

        let teamTruth = null;
        try {
            teamTruth = await this._fetchTeamCompletionTruth();
        } catch (e) {
            return null; // fail open
        }
        // `degraded` means at least one team read failed or timed out, so a
        // "missing" location may simply be unread. Do not block on a guess.
        if (teamTruth && teamTruth.degraded) return null;

        const scenarioResponses = this.responses[scenario.id] || {};
        let first = null;
        let left = 0;
        for (let idx = 0; idx < scenario.locations.length; idx++) {
            const loc = scenario.locations[idx] || {};
            // A location with no writing task cannot be "unfinished".
            if (!loc.writingTask) continue;
            if (!this._resolveLocationResponse(scenarioResponses, idx, teamTruth, true)) {
                if (first === null) first = idx;
                left += 1;
            }
        }
        // How many reports are still to send, for the message that takes
        // the student back (proceedAfterWriting): "One report left" was said
        // when none had been sent.
        this._reportsLeft = left;
        return first;
    }

    /**
     * The camera demo's report (camera-demo.html). index.html's head guard
     * lets a camera-demo tab into the student app for a station's report
     * only, marked by the scene viewer ('camera-demo-report'). Once the
     * report is done the tab goes back to the demo page the station was
     * opened from (CameraARConfig.demoReturn), with the note 'camera-demo-said'
     * when the team's report was sent, by the visitor as the Recorder or by
     * the simulated Recorder they watched (_reportSentHere): the demo opens
     * each station from its own card, so it has no next station to move on
     * to, and its stations never complete a scenario. False in every other
     * tab, a student's included, which goes on as before.
     * @private
     */
    _leaveCameraDemoReport() {
        let back = null;
        try {
            const cfg = window.CameraARConfig;
            if (!cfg || typeof cfg.demoReturn !== 'function') return false;
            if (window.sessionStorage.getItem('camera-demo-report') !== '1') return false;
            back = cfg.demoReturn();
        } catch (e) { return false; }
        if (!back) return false;
        const sent = (typeof this._reportSentHere === 'function') && this._reportSentHere();
        try {
            if (sent) window.sessionStorage.setItem('camera-demo-said', 'report-sent');
        } catch (e) { /* the demo page shows no note */ }
        window.location.replace(back);
        return true;
    }

    async proceedAfterWriting() {
        if (this._autosaveTimer || this._structuredAutosaveTimer) this._flushDraftAutosave();
        // Send any queued live-draft broadcast while the station is still
        // this one; below it moves on, and the queued text would be refused
        // (or, worse, filed under the next station). After a submit there is
        // nothing queued: _finalizeTeamDraft cancelled it.
        try { this._flushDraftPublish(); } catch (e) { /* non-fatal */ }
        // Leaving the writing step — stop watching the Recorder's live draft.
        this._unsubscribeTeamDraft();
        // The "Response sent · undo" strip stays with this station's page.
        this._hideUndoStrips();
        // The writing timer was stopped only inside submitWritingTask, and
        // a NON-RECORDER never goes through it: they advance straight through
        // here, so their timer kept running into the next location and could
        // still fire an expiry against a report the team had already filed.
        //
        // proceedAfterWriting is the single funnel out of the writing step for
        // everyone — the Recorder after a submit, a watcher on Continue, and the
        // feedback panel's Continue — so one stop() here covers every exit. A full
        // stop rather than a suspend: the location's task is over, and the next
        // visit should start a fresh deadline.
        try {
            if (window.WritingTaskTimer) window.WritingTaskTimer.stop();
        } catch (e) { /* non-fatal */ }
        // The open demo only: a simulated Recorder that has not sent this
        // station's report yet writes the rest and sends it now, while the
        // station is still this one (js/demo-mode.js 7.,
        // MARSVET_DEMO_ON_DRAFT_LEAVE). This device knows at once that it
        // went, as the team's pending submission would tell it a moment later
        // (the camera demo's note below reads it). No other page defines it.
        if (typeof window.MARSVET_DEMO_ON_DRAFT_LEAVE === 'function') {
            try {
                if (window.MARSVET_DEMO_ON_DRAFT_LEAVE(this._teamDraftId()) && this.currentScenario) {
                    this._noteTeamReportSent({ scenarioId: this.currentScenario.id, locationIndex: this.currentLocationIndex }, true);
                }
            } catch (e) { /* the demo's simulation is best-effort */ }
        }
        // The camera demo's report ends on the demo page (_leaveCameraDemoReport).
        if (typeof this._leaveCameraDemoReport === 'function' && this._leaveCameraDemoReport()) return;
        // Check if the current location was the last one
        if (this.currentLocationIndex === this.currentScenario.locations.length - 1) {
            // Do not let the last station lock the scenario while an
            // outstanding report remains. showCompletion writes the scenario
            // into marsvet-completed-scenarios unconditionally, and every
            // write path refuses re-entry afterwards.
            const unfinished = await this._firstUnfinishedWritingLocation();
            if (unfinished !== null) {
                this.currentLocationIndex = unfinished;
                this._advanceNarrativeToStation();
                this.showScreen('ar-screen');
                this.renderCurrentLocation();
                // Moving on is open to everyone; completing needs the
                // reports, which only the Recorder (or the writer's seat)
                // writes. Say how many, and what this student can do.
                const left = Math.max(1, Number(this._reportsLeft) || 1);
                const writes = typeof this._isDesignatedWriter === 'function' && this._isDesignatedWriter();
                // Whoever holds the Recorder's seat at that station writes:
                // the Recorder, or the teammate it passed to
                // (js/recorder-seat.js). "The Recorder writes them" was wrong
                // for a team whose Recorder is away or not in the research.
                const seat = (typeof this._seatHolder === 'function') ? this._seatHolder() : null;
                const writer = this._roleLabel(seat && seat !== 'recorder' ? seat : 'recorder');
                const n = (text) => String(text).replace('{n}', String(left)).replace('{role}', writer);
                const body = writes
                    ? (left === 1
                        ? window.i18nT('app.reportStillMissing',
                            'One location still needs its report. You have been taken back to it — finish it and the scenario will complete.')
                        : n(window.i18nT('app.reportsStillMissing',
                            '{n} stations still need their reports. You are back at the first one: write and send it, then the next.')))
                    : (left === 1
                        ? n(window.i18nT('app.reportStillMissingTeam',
                            'Your team still has to send the station\'s report, so you are back at the station. The {role} writes it: tell them what your role found.'))
                        : n(window.i18nT('app.reportsStillMissingTeam',
                            'Your team still has {n} reports to send. You are back at the first station without one. The {role} writes them: tell them what your role found.')));
                mvAlert(body, {
                    title: left === 1
                        ? window.i18nT('app.reportStillMissingTitle', 'One report left')
                        : n(window.i18nT('app.reportsStillMissingTitle', '{n} reports left')),
                });
                return;
            }
            // (There is no post-session peer-evaluation modal here: its data
            // was never part of the analysis datasets, and it cost every student
            // ~25 ratings per week.)
            this.showCompletion();
        } else {
            // Move to next location
            this.currentLocationIndex++;
            this._advanceNarrativeToStation();
            this.showScreen('ar-screen');
            this.renderCurrentLocation();
        }
    }

    /**
     * The "Response sent · undo" strip belongs to its station's writing page
     * and goes when the student moves on: it
     * stayed its 30 seconds on the next station, over "Mark shared with my
     * team", and the tap meant for that button did nothing. Only the strip
     * goes. The team's commit still runs at the deadline (one timer per report;
     * the local fallback's countdown runs on unseen, MarsStates hide()), a
     * teammate's Undo still retracts, and the handles stay so the pending
     * listener does not draw the strip again for the same submission.
     * @private
     */
    _hideUndoStrips() {
        try {
            this._pendingSubmissions?.forEach(pending => pending.strip?.dismiss());
            this._localFallbackUndo?.forEach(lf => lf.strip?.hide?.());
        } catch (e) { /* display only */ }
    }

    /**
     * The next station starts with its own sharing state, in every class.
     *
     * navigateLocation (Next / Previous) moves RashomonNarrative to the new
     * station, which resets its per-station share tracking; proceedAfterWriting,
     * the way on after a report ("Continue →"), must do the same. Without it
     * the station would open with the previous one's state: the Story
     * Timeline full ("Full Story Assembled!"), "✓ Shared!", the role card's
     * Read tab on the previous perspective, and a share would be recorded
     * with the previous station's number (AR + Asymmetric arm). The engine
     * moves as Next moves it; advanceLocation records nothing itself.
     * @private
     */
    _advanceNarrativeToStation() {
        const rn = window.RashomonNarrative;
        if (rn && typeof rn.isActive === 'function' && rn.isActive() && typeof rn.advanceLocation === 'function') {
            rn.advanceLocation(this.currentLocationIndex);
            // The team block (js/briefing-v3.js) still shows the last
            // station's pieces. It goes; the render of the new station that
            // follows (showRoleActions → renderTimelineAssembly) draws the
            // station's own, putting its host back in place.
            const stale = document.getElementById('rashomon-timeline-panel');
            if (stale) stale.remove();
        }
    }

    async showCompletion() {
        // Flush the final location's duration. renderCurrentLocation only
        // logs durations when the student moves to the NEXT location, so
        // without the flush the last station of every scenario never emits a
        // location_duration event and the dashboard's Avg Time / Location
        // KPI undercounts (or stays at 0m for single-station scenarios).
        if (this.locationStartTime &&
            window.LA &&
            typeof this._timedLocationIndex === 'number' &&
            this._timedLocationIndex >= 0) {
            const duration = this._stationElapsedSec(this._timedLocationIndex);
            if (duration > 2) {
                window.LA.trackLocationDuration(this._timedLocationIndex, duration);
            }
            this.locationStartTime = null;
            this._timedLocationIndex = null;
            this._clearStationClock();
        }

        // And close the PHASE log for the same reason, one line later
        // than the duration flush that was already here. endLocation() is
        // called only from renderCurrentLocation, i.e. when the student moves
        // to the NEXT location — so on the last station of every scenario it
        // never ran, and the in-flight phase never emitted its phase_complete
        // or its location_phase_summary. Every scenario in the catalogue has
        // exactly two locations, so that is half the phase data in the study,
        // and always the same half: the final station, where the writing
        // happens.
        this._endPhaseLog('scenario complete');

        // Track scenario completion
        if (window.LA) {
            const totalTime = this.sessionStartTime
                ? Math.round((Date.now() - this.sessionStartTime) / 1000)
                : 0;
            window.LA.trackScenarioCompletion(
                this.currentScenario.id,
                totalTime,
                this.currentScenario.locations.length
            );
        }

        // Stop the Living Story clock. The student shell is a single page, so
        // without it the 30s health tick outlived the scenario: a team that had
        // just finished kept being nudged about their collaboration, and since
        // timeOnTask decays with idleness their health slid past the
        // intervention threshold and started force-showing concerned NPC
        // dialogue over their own completion summary.
        //
        // Placed after trackScenarioCompletion so the research event is emitted
        // from a live session, and it is idempotent, so the re-entry guard
        // above (returning to a finished scenario) costs nothing.
        try {
            if (window.LivingStory && typeof window.LivingStory.endSession === 'function') {
                window.LivingStory.endSession();
            }
        } catch (e) { /* never block the completion screen */ }

        // Persist a "scenario is done" flag so a later F5 with a
        // still-cached ?scenario=…&resume=ar in the URL drops the student
        // on the scenarios list instead of re-opening a finished task.
        // maybeResumeARScene() consults the same localStorage key.
        try {
            const done = JSON.parse(localStorage.getItem('marsvet-completed-scenarios') || '[]');
            if (!done.includes(this.currentScenario.id)) {
                done.push(this.currentScenario.id);
                localStorage.setItem('marsvet-completed-scenarios', JSON.stringify(done));
            }
        } catch (e) { /* ignore localStorage failures */ }

        // Finished the scenario — drop the resume pointer so a later reload
        // doesn't try to re-open a completed scene.
        this._clearActiveScenario();

        // The closing line matches the result, in every class: the plain
        // line now, and each station's report score once the team's reports
        // are read (_renderClosingLine, from _renderCompletionSummary).
        // "Great work, {team}!" stood under 21 % and 36 %.
        if (typeof this._renderClosingLine === 'function') this._renderClosingLine(null);

        // render the .ms-completion stamp above the legacy
        // completion summary. It pulls roles from TeamManager (per the
        // user's brief — "Pull team roles from team-manager.js"),
        // location route from currentScenario, and the totals from the
        // tracked session/word counts.
        try { this._renderCompletionStamp(); }
        catch (err) { console.warn('[completion-stamp] render failed:', err); }

        // Show responses summary
        const summary = document.getElementById('responses-summary');
        const scenarioResponses = this.responses[this.currentScenario.id] || {};

        // TEAM TRUTH: the summary is not built purely from the CURRENT device's
        // localStorage + in-memory CASES metrics: every non-recorder would see
        // blank templates / "Not completed" / 0-score tiles even though the
        // team (via the Recorder) submitted real work. Show the completion
        // screen immediately, then fetch the team's shared submitted docs
        // (one-shot, time-boxed) and prefer them over the local copies.
        // Solo/no-team sessions skip the fetch and keep the local behaviour.
        this.showScreen('completion-screen');
        let teamTruth = null;
        if (this._teamChannelKey() !== 'noteam') {
            if (summary) {
                summary.innerHTML = `<p style="color: #3E4A57; font-size: 0.9rem;">${window.i18nT('comp.syncingTeam', "Loading your team's submitted work…")}</p>`;
            }
            try {
                teamTruth = await this._fetchTeamCompletionTruth();
            } catch (err) {
                console.warn('[Completion] Team summary fetch failed — falling back to local data:', err);
            }
        }

        // Cache for the language toggle's re-render — retranslating the
        // summary must not re-fetch or re-emit anything.
        this._completionTeamTruth = teamTruth;
        // The stamp again, with the team's reports for its word total.
        if (teamTruth) {
            try { this._renderCompletionStamp(teamTruth); }
            catch (err) { console.warn('[completion-stamp] render failed:', err); }
        }
        this._renderCompletionSummary(teamTruth);
    }

    // Build and paint the completion screen's responses summary from current
    // state. Synchronous and analytics-free by design: showCompletion calls
    // it once after fetching the team truth, and setLanguage calls it again
    // on an EN/EL toggle taken on the completion screen — which used to
    // leave every i18nT-built piece (tiles, outcome, written work) in the
    // old language.
    _renderCompletionSummary(teamTruth) {
        const summary = document.getElementById('responses-summary');
        const scenarioResponses = this.responses[this.currentScenario.id] || {};
        let summaryHtml = '';
        const reportMode = this._renderClosingLine(teamTruth);
        const openWriting = reportMode === 'textarea';

        let showedOutcome = false;
        // CASES: Show collaboration and narrative summary
        if (window.CASES && this.casesEnabled) {
            const researchData = window.CASES.exportResearchData();
            const narrativeSummary = window.NarrativeBranch?.getNarrativeSummary();
            // Prefer the team's shared numbers over the device's local ones —
            // the mirroring devices legitimately tracked nothing themselves.
            const tiles = this._completionTileMetrics(researchData, teamTruth);

            summaryHtml += `
                <div style="background: #121A24; color: white; padding: 20px; border-radius: 6px; margin-bottom: 20px;">
                    <h4 style="margin: 0 0 15px 0; display: flex; align-items: center; gap: 10px;">
                        ${window.i18nT('comp.researchScore', 'How well your team worked together')}
                    </h4>
                    <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 15px;">
                        ${tiles.soloRun ? `
                        <div style="grid-column: 1 / -1; background: rgba(255,255,255,0.15); padding: 12px 14px; border-radius: 8px;">
                            <div style="font-size: 0.95em; line-height: 1.45;">${window.i18nT('comp.soloRun',
                                'You worked on the scenario on your own, so there is no teamwork score — those measures need at least two people.')}</div>
                        </div>` : `
                        <div style="background: rgba(255,255,255,0.15); padding: 12px; border-radius: 8px; text-align: center;">
                            <div style="font-size: 2em; font-weight: 700;">${tiles.interdependence}%</div>
                            <div style="font-size: 0.85em; opacity: 0.9;">${window.i18nT('comp.interdependence', 'Relying on each other')}</div>
                        </div>
                        <div style="background: rgba(255,255,255,0.15); padding: 12px; border-radius: 8px; text-align: center;">
                            <div style="font-size: 2em; font-weight: 700;">${tiles.integration}%</div>
                            <div style="font-size: 0.85em; opacity: 0.9;">${window.i18nT('comp.integration', 'Bringing information together')}</div>
                        </div>`}
                        <div style="background: rgba(255,255,255,0.15); padding: 12px; border-radius: 8px; text-align: center;">
                            <div style="font-size: 2em; font-weight: 700;">${tiles.sharingEvents}</div>
                            <div style="font-size: 0.85em; opacity: 0.9;">${window.i18nT('comp.sharingEvents', 'Times you shared something')}</div>
                        </div>
                        <div style="background: rgba(255,255,255,0.15); padding: 12px; border-radius: 8px; text-align: center;">
                            <div style="font-size: 2em; font-weight: 700;">${tiles.contributions}</div>
                            <div style="font-size: 0.85em; opacity: 0.9;">${window.i18nT('comp.contributions', 'Contributions')}</div>
                        </div>
                    </div>
                    ${tiles.soloRun ? '' : `<p class="comp-tiles-how" style="margin: 12px 0 0; font-size: 0.85em; line-height: 1.45; opacity: 0.9;">${window.i18nT('comp.tilesHow',
                        "Relying on each other mixes sharing, taking turns and using each other's information. Bringing information together is how much of your teammates' information your reports used.")}</p>`}
                </div>
            `;

            // Narrative outcome if available
            if (narrativeSummary) {
                showedOutcome = true;
                // HONEST outcome: derived from the team's ACTUAL info-integration
                // score (the real writing/collaboration measure shown above),
                // NOT the narrative reputation defaults — which started at 50/50
                // and told a team that wrote nothing "the customer is satisfied".
                // Also makes the text bilingual (the old narrative string was
                // hardcoded English).
                // On a solo run tiles.integration is null rather than 0, because
                // there was nobody to integrate with. Number(null) is 0, which
                // would have graded a student who worked alone as 'challenging'
                // — the same false verdict the tiles above stopped printing,
                // re-entering through the outcome line. A run with no teammates
                // gets the neutral closing summary instead of a tier.
                // The reports' own result comes first (_reportOutcomeTier): the
                // verdict must not read only this tile ("Solid work" over 15 empty
                // blanks).
                const intgScore = tiles.soloRun ? null : (Number(tiles.integration) || 0);
                const reportTier = tiles.soloRun ? null : this._reportOutcomeTier(teamTruth);
                const outcomeTier = reportTier || (intgScore === null ? null
                    : intgScore >= 70 ? 'exceptional'
                    : intgScore >= 50 ? 'satisfactory'
                    : intgScore >= 30 ? 'needs_improvement'
                    : 'challenging');
                // In a mixed run even the teamwork fallback includes the
                // open response. Give no automatic verdict on the reports.
                const outcomeKey = openWriting ? 'writing.open.scope' : {
                    exceptional: 'comp.outcome.exceptional',
                    satisfactory: 'comp.outcome.satisfactory',
                    needs_improvement: 'comp.outcome.needsImprovement',
                    challenging: 'comp.outcome.challenging'
                }[outcomeTier];
                // Fallback is a closing summary too — submission is final, so
                // it must not ask for a revision the UI cannot accept.
                // No score (nothing could be checked) has its own key: with
                // none the line fell back to English on a Greek screen.
                // With no readable report, neither a teamwork tile nor a
                // missing team read can tell us what the team submitted.
                const outcomeText = !reportMode ? '' : window.i18nT(outcomeKey || 'comp.outcome.teacherReview',
                    'Your teacher will review the report your team submitted.');
                const outcomeColors = {
                    exceptional: '#11657D',
                    satisfactory: '#11657D',
                    needs_improvement: '#0D5DC1',
                    challenging: '#B3261E'
                };
                const outcomeColor = reportMode === 'structured' ? outcomeColors[outcomeTier] || '#121A24' : '#121A24';

                // Decisions are made in the AR scene and mirrored between
                // devices via the shared teamDecisions docs — the local
                // narrative history on index.html is empty, so the team's
                // Firestore history (including remotely-applied answers) is
                // the only honest count. Fall back to the local summary for
                // solo/offline sessions.
                const teamDecisions = teamTruth && teamTruth.decisions;
                const decOptimal = teamDecisions ? teamDecisions.optimal : narrativeSummary.optimalDecisions;
                // The denominator is the SCORED decisions, not every answered
                // one — see _isScoredTeamDecision. When a scenario is all
                // open-ended prompts there is nothing to score, so the ratio is
                // replaced by a plain count rather than printed as 0/N.
                const decScored = teamDecisions
                    ? (teamDecisions.scored ?? teamDecisions.total)
                    : narrativeSummary.scoredDecisions;
                const decAnswered = teamDecisions ? teamDecisions.total : narrativeSummary.totalDecisions;
                const decisionsLine = decScored > 0
                    ? window.i18nT('comp.decisionsFmt', 'Decisions: {a}/{b} optimal')
                        .replace('{a}', decOptimal).replace('{b}', decScored)
                    // No decisions at all (a watcher's device, or a scenario
                    // without decision points) says nothing rather than "0".
                    : decAnswered > 0
                        ? window.i18nT('comp.decisionsMadeFmt', 'Decisions made: {a} (open-ended — not scored)')
                            .replace('{a}', decAnswered)
                        : '';

                if (outcomeText || decisionsLine) summaryHtml += `
                    <div style="background: ${outcomeColor}15; border-left: 4px solid ${outcomeColor}; padding: 15px; border-radius: 8px; margin-bottom: 20px;">
                        <h4 style="margin: 0 0 10px 0; color: ${outcomeColor};">${window.i18nT('comp.storyOutcome', 'Story Outcome')}</h4>
                        ${outcomeText ? `<p style="margin: 0; font-size: 0.95em; line-height: 1.5;">${outcomeText}</p>` : ''}
                        ${decisionsLine ? `<div style="margin-top: 10px; font-size: 0.85em; color: #3E4A57;">
                            ${decisionsLine}
                        </div>` : ''}
                    </div>
                `;
            }
        }

        // Location responses — for each location prefer the TEAM's submitted
        // text over the local copy; "Not completed" only when neither carries
        // real student content (a serialized template skeleton with zero
        // user-filled fields is NOT written work).
        summaryHtml += `<h4 style="margin-bottom: 15px;">${window.i18nT('comp.writtenWork', 'Your Written Work')}</h4>`;
        if (openWriting && !showedOutcome) {
            summaryHtml += `<p>${window.i18nT('writing.open.scope', 'Your teacher will assess how well your writing meets the task.')}</p>`;
        }
        // Say WHY a watcher's summary can be empty.
        //
        // "Not completed" is literally true (nothing was submitted for that
        // location) and reads as an accusation. The student who sees the worst
        // version of it is a non-Recorder who finished ahead of their team:
        // they never wrote anything locally — by design, the Recorder writes —
        // and the team docs they would otherwise inherit are not there yet
        // because the Recorder has not submitted. So the one teammate who did
        // exactly what their role asked gets a column of "Not completed".
        //
        // Shown only when it applies: a non-writer with at least one empty
        // location. The Recorder seeing "Not completed" is a different and
        // accurate message, and does not get the extra line.
        if (!this._isDesignatedWriter()
            && this.currentScenario.locations.some(
                (loc, idx) => loc.writingTask && !this._resolveLocationResponse(scenarioResponses, idx, teamTruth))) {
            summaryHtml += `<p style="font-size: 0.85rem; color: #3E4A57; background:#EDF1F5; border-left:4px solid #11657D; border-radius:8px; padding:10px 12px; margin-bottom: 14px;">${
                window.i18nT('comp.watcherEmptyNote',
                    "Your Recorder writes and submits your team's response. Any location they had not submitted yet shows as not completed here — it is not a mark against you.")}</p>`;
        }
        if (teamTruth && teamTruth.degraded) {
            summaryHtml += `<p style="font-size: 0.85rem; color: #B3261E; margin-bottom: 12px;">${window.i18nT('comp.teamSyncFailed', "Some of your team's submitted work couldn't be loaded — check your connection.")}</p>`;
        }
        this.currentScenario.locations.forEach((loc, idx) => {
            // A teacher's own story has its report at the last station: the
            // ones before it asked for none, so they are not "Not completed".
            if (!loc.writingTask) return;
            const resolved = this._resolveLocationResponse(scenarioResponses, idx, teamTruth);
            const body = resolved
                ? `${this._escapeHtml(resolved.text.substring(0, 200))}${resolved.text.length > 200 ? '...' : ''}`
                : window.i18nT('comp.notCompleted', 'Not completed');
            const teamNote = (resolved && resolved.fromTeam)
                ? `<div style="font-size: 0.78rem; color: #11657D; margin-top: 4px;">${window.i18nT('comp.teamSubmitted', 'Submitted by your team')}</div>`
                : '';
            summaryHtml += `
                <div style="margin-bottom: 15px; padding-bottom: 15px; border-bottom: 1px solid #D0D7DE;">
                    <strong>${window.i18nT('comp.locationFmt', 'Location {n}').replace('{n}', idx + 1)}: ${this.escapeHTML(this.getText(loc.name))}</strong>
                    <p style="margin-top: 8px; font-size: 0.9rem; color: #3E4A57; white-space: pre-line;">${body}</p>${teamNote}
                </div>
            `;
        });
        if (summary) summary.innerHTML = summaryHtml;
    }

    // ── Team-truth completion summary helpers ────────────────────────────────
    // The acting writer finalizes each location's shared teamDrafts doc at
    // submit time (_finalizeTeamDraft); at completion time EVERY device reads
    // those docs (plus the shared teamDecisions history) back so the summary
    // reflects the TEAM's work, not whatever the device tracked locally.

    // Finalize the shared team-draft doc for the current location with the
    // submitted text + scores. Writer-side only; fire-and-forget (a failure
    // is logged but never blocks the submit flow). Skipped when the form
    // carries zero student content (timer auto-submit of an untouched
    // template) so an all-blank skeleton can never become the team's
    // "submitted" work.
    _finalizeTeamDraft(finalText, wordCount, writingStats, integrationResult) {
        // The same consent gate as _publishDraft above. _finalizeTeamDraft is the
        // heavier of the two: it carries the final text (48 KB cap), the word
        // count, the integration score and a teamMetrics map.
        if (this._collectionWithdrawn()) return;
        // Belt and braces on the read-only revision refusal. Its only
        // caller is the submit path, which already returns, so the check is
        // unreachable today; it stays because a third caller appearing and
        // silently overwriting the team's real submitted work with a replay
        // is exactly the failure the whole gate exists to prevent.
        if (this._revisionReadOnly()) return;
        try {
            if (!this._isDesignatedWriter()) return;
            // Solo sessions ('noteam' channel) have no teammates to sync — the
            // completion summary reads local state directly for them.
            if (this._teamChannelKey() === 'noteam') return;
            const text = String(finalText == null ? '' : finalText);
            const nothingFilled = writingStats && writingStats.mode !== 'none' &&
                writingStats.filledFields === 0 && writingStats.checkedChecks === 0;
            if (!text.trim() || nothingFilled) return;
            const db = this._getDb();
            if (!db) return;

            // A queued (debounced) keystroke publish landing AFTER the final write
            // would strip the submitted flag again — cancel it. Cancel, not
            // flush: the write below carries the same final text.
            this._cancelDraftPublish();

            // Null too for a teacher's own story: it has no answer key, so
            // its report was not checked and no page shows a percentage for it.
            let integrationScore = null;
            if (integrationResult && typeof integrationResult.score === 'number' &&
                isFinite(integrationResult.score) && !(writingStats && writingStats.noAnswerKey)) {
                integrationScore = Math.max(0, Math.min(1, integrationResult.score));
            }

            // Mirror the writing device's collaboration tile numbers so
            // teammates' summaries can show the team's numbers instead of
            // their own device-local 0s — those metrics only accrue on the
            // device that did the tracked actions and can't be reconstructed
            // elsewhere.
            let teamMetrics = null;
            try {
                if (window.CASES && this.casesEnabled) {
                    const rd = window.CASES.exportResearchData();
                    const s = (rd && rd.summary) || {};
                    teamMetrics = {
                        interdependenceScore: Number(s.interdependenceScore) || 0,
                        integrationScore: Number(s.integrationScore) || 0,
                        totalSharingEvents: Number(s.totalSharingEvents) || 0,
                        totalContributions: Number(s.totalContributions) || 0
                    };
                }
            } catch (err) { teamMetrics = null; }
            // A reload wipes the in-memory CASES state, so a post-reload
            // submit would mirror all-zero tiles over the real numbers.
            // Fold in the persisted per-scenario snapshot (field-wise max)
            // so the shared mirror never under-reports what the device
            // actually tracked earlier in the session.
            try {
                const snap = this._readCasesTileSnapshot();
                if (snap) {
                    teamMetrics = teamMetrics || {
                        interdependenceScore: 0, integrationScore: 0,
                        totalSharingEvents: 0, totalContributions: 0
                    };
                    ['interdependenceScore', 'integrationScore',
                     'totalSharingEvents', 'totalContributions'].forEach((k) => {
                        teamMetrics[k] = Math.max(Number(teamMetrics[k]) || 0, Number(snap[k]) || 0);
                    });
                }
            } catch (err) { /* snapshot is best-effort */ }

            const payload = {
                teamId: String(this._teamChannelKey()),
                scenarioId: String((this.currentScenario && this.currentScenario.id) || ''),
                locationIndex: this.currentLocationIndex || 0,
                text: text.slice(0, 48000),
                role: 'recorder',
                updatedAt: Date.now(),
                submitted: true,
                wordCount: Number(wordCount) || 0,
                integrationScore: integrationScore,
                submittedByRole: String(this.currentRole || 'recorder').slice(0, 40),
                submittedAt: Date.now()
            };
            if (teamMetrics) payload.teamMetrics = teamMetrics;
            const writerUid = this._draftWriterUid();
            if (writerUid) payload.writerUid = writerUid;
            // The blanks stay with the sent report, for the teammates' forms
            // and for a later lesson on another device
            // (_recoverDraftFromTeam). Within the rules' cap: the report
            // itself must go through (isValidTeamDraft).
            const form = this._formState();
            if (form && form.fields.join('|').length <= 60000) Object.assign(payload, form);

            db.collection('teamDrafts').doc(this._teamDraftId()).set(payload)
                .catch((err) => {
                    // A silent failure would leave teammates' summaries on
                    // local blanks forever — always leave a trace.
                    console.warn('[Writing] Team submission sync failed:', err);
                    try {
                        if (window.LA && LA.logEvent) {
                            LA.logEvent('team_submission_sync_failed', {
                                draftId: this._teamDraftId(),
                                code: (err && err.code) || 'unknown'
                            });
                        }
                    } catch (e) { /* analytics must never break the submit */ }
                });
        } catch (err) {
            console.warn('[Writing] Team submission sync skipped:', err);
        }
    }

    // One-shot fetch of the team's shared completion truth: the finalized
    // teamDrafts doc per location + the shared teamDecisions history. Every
    // read is individually time-boxed and failure-tolerant; a missing doc is
    // null, a failed/timed-out read marks the result `degraded` so the
    // summary can say the team copy couldn't be loaded (instead of silently
    // claiming "Not completed"). Returns null for solo/no-team sessions.
    async _fetchTeamCompletionTruth() {
        const db = this._getDb();
        if (!db || !this.currentScenario) return null;
        const channel = this._teamChannelKey();
        if (channel === 'noteam') return null;
        const scen = String(this.currentScenario.id || '');
        const locCount = (this.currentScenario.locations || []).length;

        // undefined = read failed / timed out (degraded); null = doc missing.
        const timeBox = (p, ms) => Promise.race([
            p,
            new Promise((resolve) => setTimeout(() => resolve(undefined), ms))
        ]);
        const READ_TIMEOUT_MS = 6000;

        const draftReads = [];
        for (let i = 0; i < locCount; i++) {
            draftReads.push(timeBox(
                db.collection('teamDrafts').doc(`${channel}__${scen}__loc${i}`).get()
                    .then((snap) => ((snap && snap.exists) ? (snap.data() || null) : null))
                    .catch((err) => {
                        console.warn('[Completion] Team draft read failed:', err);
                        return undefined;
                    }),
                READ_TIMEOUT_MS
            ));
        }

        // The AR scene publishes official answers keyed by the raw team id
        // (decision-system.js _publishOfficialAnswer) — without one there is
        // nothing to query.
        let decisionsRead = Promise.resolve(undefined);
        if (this.teamId) {
            decisionsRead = timeBox(
                db.collection('teamDecisions')
                    .where('teamId', '==', String(this.teamId))
                    .where('scenarioId', '==', scen)
                    .get()
                    .then((snap) => ((snap && snap.docs) ? snap.docs.map((d) => d.data() || {}) : []))
                    .catch((err) => {
                        console.warn('[Completion] Team decisions read failed:', err);
                        return undefined;
                    }),
                READ_TIMEOUT_MS
            );
        }

        // The open demo only: the station share records of the visitor's
        // team, which tell what the visitor and the simulated teammates
        // shared (_demoRunCounts). Real classes read nothing more.
        let sharesRead = Promise.resolve(undefined);
        if (window.MARSVET_DEMO_SIMULATED_TEAM === true && this.teamId) {
            sharesRead = timeBox(
                db.collection('teamShares')
                    .where('teamId', '==', String(this.teamId))
                    .where('scenarioId', '==', scen)
                    .get()
                    .then((snap) => ((snap && snap.docs) ? snap.docs.map((d) => d.data() || {}) : []))
                    .catch(() => undefined),
                READ_TIMEOUT_MS
            );
        }

        const results = await Promise.all([decisionsRead, sharesRead, ...draftReads]);
        const decisionDocs = results[0];
        const shareDocs = results[1];
        let degraded = false;
        const drafts = results.slice(2).map((d) => {
            if (typeof d === 'undefined') { degraded = true; return null; }
            return d;
        });

        // Team decision tally — includes answers the device only mirrored
        // (or never even saw). One doc per decision id; newest wins.
        let decisions = null;
        // Roles that took part in the team's decisions, across devices: each
        // teammate's advisory vote lands in `suggestions[role]` and the
        // official answer carries `submittedByRole`. Evidence of company that
        // the per-device CASES counters cannot provide (_hadCompanyThisRun).
        const participantRoles = [];
        if (Array.isArray(decisionDocs)) {
            const latest = new Map();
            decisionDocs.forEach((d) => {
                if (!d) return;
                try {
                    if (d.suggestions && typeof d.suggestions === 'object') {
                        Object.keys(d.suggestions).forEach((r) => {
                            if (r && participantRoles.indexOf(r) === -1) participantRoles.push(r);
                        });
                    }
                    if (d.submittedByRole && participantRoles.indexOf(String(d.submittedByRole)) === -1) {
                        participantRoles.push(String(d.submittedByRole));
                    }
                } catch (e) { /* malformed doc — still counted below if it tallies */ }
                if (!d.decisionId || !d.optionId) return;
                const prev = latest.get(d.decisionId);
                if (!prev || (Number(d.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
                    latest.set(d.decisionId, d);
                }
            });
            if (latest.size) {
                let optimal = 0;
                // `scored` is the honest denominator. Open-ended deliberations
                // have no best answer, so every pick reads as non-optimal —
                // counting them made a reflection-only scenario report
                // "Decisions: 0/6 optimal", which is a failure the team did
                // not have.
                let scored = 0;
                latest.forEach((d) => {
                    if (!this._isScoredTeamDecision(d.decisionId)) return;
                    scored++;
                    if (this._isOptimalTeamDecision(d.decisionId, d.optionId)) optimal++;
                });
                decisions = { total: latest.size, scored, optimal };
            }
        } else if (this.teamId) {
            degraded = true;
        }

        const truth = { drafts, decisions, degraded, participantRoles };
        if (Array.isArray(shareDocs)) truth.demoRun = this._demoRunCounts(shareDocs, drafts, decisionDocs);
        return truth;
    }

    /**
     * The open demo's run, counted from what the team's records say happened
     * The card said
     * "1 time you shared something" after two shares, because the device's
     * counters start again at every page load (the AR view is another page)
     * and the saved copy keeps the larger of two numbers, never their sum;
     * and "Contributions 0" after two reports, because only typing in the
     * free-text box counts a contribution, and the training slip is a
     * fill-in form. The records survive both:
     *   youShared        stations where the visitor shared their own piece;
     *   teammateShares   pieces the simulated teammates shared;
     *   contributions    what the visitor added to the team's work: pieces
     *                    shared, reports sent, decisions answered or
     *                    suggested.
     * @private
     */
    _demoRunCounts(shareDocs, drafts, decisionDocs) {
        const mine = (typeof this._getEffectiveRoles === 'function' && this._getEffectiveRoles()) || [this.currentRole];
        const simulated = (s) => /^demo-student-/.test(String((s && s.by) || ''));
        let youShared = 0;
        let teammateShares = 0;
        (shareDocs || []).forEach((d) => {
            const sh = (d && d.shares) || {};
            if (mine.some((r) => sh[r] && !simulated(sh[r]))) youShared++;
            Object.keys(sh).forEach((r) => { if (simulated(sh[r])) teammateShares++; });
        });
        const reports = (drafts || []).filter((d) => d && d.submitted === true
            && mine.indexOf(String(d.submittedByRole || '')) !== -1).length;
        const decided = (Array.isArray(decisionDocs) ? decisionDocs : []).filter((d) => {
            if (!d) return false;
            const sug = (d.suggestions && typeof d.suggestions === 'object') ? d.suggestions : {};
            return mine.some((r) => sug[r]) || mine.indexOf(String(d.submittedByRole || '')) !== -1;
        }).length;
        return { youShared, teammateShares, contributions: youShared + reports + decided };
    }

    // A pasted form can match every template label, and adjacent blanks
    // cannot always be reconstructed. Use the same word split as submission:
    // a textarea counts the whole text, a form only what went in the fields.
    // Treat indistinguishable responses like free writing for display.
    _reportInputMode(loc, i, draft) {
        const id = this.currentScenario.id;
        const key = `${id}-loc${i}`;
        const local = this.responses?.[id];
        const text = draft?.submitted ? draft.text : local?.[key];
        if (typeof text !== 'string' || !text.trim()) return null;
        const live = this._submittedSurfaces?.get(loc);
        if (live?.text === text) return live.mode;

        const forms = loc.writingTask.scaffolding;
        const templates = [forms?.high?.template, forms?.low?.template]
            .filter(t => typeof t === 'string' && /___|\[[ X]\]/.test(t));
        if (!templates.length) return 'textarea';
        const count = draft?.submitted ? draft.wordCount : local[key + '__userWords'];
        if (Number.isSafeInteger(count) && count >= 0) {
            const whole = text.trim().split(/\s+/).filter(Boolean).length;
            return count < whole ? 'structured' : 'textarea';
        }

        // A writer's local copy has raw fields instead of a word count.
        // Fill forward as _serializeStructuredTemplate does: this checks for
        // stale fields without guessing where adjacent answers split.
        const saved = draft?.submitted ? draft : local[key + '__structured'];
        if (Array.isArray(saved?.fields) && templates.some(tpl => {
            let field = 0, check = 0;
            const filled = tpl.replace(/___+|\[[ X]\]|═+/g, token => {
                if (token[0] === '═') return '\n---\n';
                if (token[0] === '[') return saved.checks?.[check++] ? '[X]' : '[ ]';
                return saved.fields[field++] || '___';
            });
            return field === saved.fields.length && check === (saved.checks?.length || 0)
                && filled.replace(/\n{3,}/g, '\n\n').trim() === text;
        })) return 'structured';
        return 'textarea';
    }

    /**
     * The closing line on Scenario Complete, in every class: what was done
     * and each structured report's score, the numbers shown after each report
     * ("Station 1: 21% · Station 2: 36%"). "Great work, {team}!" stood there
     * whatever the scores; the praise now
     * comes only when every station's report scored 80 % or more, the
     * feedback panel's "most answers match" tier. A station whose report was
     * not sent shows "–"; with no score to read at all (a run alone, a team
     * read that failed) the line says what was completed and no more. The
     * scores are the team's own records (teamDrafts.integrationScore), read
     * for the summary anyway; nothing is written. Repainted with the summary,
     * so the EN/EL toggle rewords it.
     * @returns {'textarea'|'structured'|null} open or uncertain writing takes
     * precedence in a mixed run. No report means no verdict.
     * @private
     */
    _renderClosingLine(teamTruth) {
        const el = document.getElementById('completion-message');
        if (!this.currentScenario) return null;
        const tr = (k, f) => (window.i18nT ? window.i18nT(k, f) : f);
        const drafts = this._safeTeamDrafts(teamTruth) || [];
        const open = new Set();
        let hasStructured = false;
        const values = (this.currentScenario.locations || []).map((loc, i) => {
            const d = drafts[i];
            if (loc?.writingTask) {
                const mode = this._reportInputMode(loc, i, d);
                if (!mode) return null;
                if (mode === 'textarea') {
                    open.add(i);
                    return null;
                }
                hasStructured = true;
            }
            return (d && d.submitted === true && typeof d.integrationScore === 'number' && isFinite(d.integrationScore))
                ? Math.max(0, Math.min(1, d.integrationScore)) : null;
        });
        const reportMode = open.size ? 'textarea' : hasStructured ? 'structured' : null;
        if (!el) return reportMode;
        const name = this.getText(this.currentScenario.name) || '';
        if (!values.some((v) => v !== null)) {
            el.textContent = tr('comp.closing.plain', 'You completed "{scenario}".').replace('{scenario}', () => name);
            return reportMode;
        }
        // A teacher's own story has its report at the last station: the ones
        // before it asked for none, so the line leaves them out.
        const own = String(this.currentScenario.id || '').indexOf('custom-') === 0;
        const noReport = (i) => own && !this.currentScenario.locations[i].writingTask;
        const scores = values.map((v, i) => tr('comp.locationFmt', 'Station {n}').replace('{n}', String(i + 1)) + ': '
            + (v === null ? '–' : Math.round(v * 100) + '%')).filter((_, i) => !open.has(i) && !noReport(i)).join(' · ');
        const strong = values.every((v) => v !== null && v >= 0.8);
        el.textContent = (strong
            ? tr('comp.closing.strong', 'Great work! You completed "{scenario}". Report scores: {scores}.')
            : tr('comp.closing', 'You completed "{scenario}". Report scores: {scores}.'))
            .replace('{scenario}', () => name)
            .replace('{scores}', () => scores);
        return reportMode;
    }

    /**
     * The end page's verdict on the reports, from what the report check
     * found: "Solid work. Your report uses
     * the scene evidence well" stood over 15 empty blanks, because the
     * verdict read the teamwork tile, not the reports. Now it reads the
     * lowest station report score the closing line shows (80 % or more for
     * the top verdict, as the closing line's praise), and it is never above
     * "a start" when a sent report left half its blanks or more empty (the
     * "___" its sent text still holds, aligned with the station's form by
     * AnswerKey.reconstructBlanks). null when no report score can be read:
     * the caller keeps its own rule. Display only.
     * @returns {'exceptional'|'satisfactory'|'needs_improvement'|'challenging'|null}
     * @private
     */
    _reportOutcomeTier(teamTruth) {
        try {
            const drafts = this._safeTeamDrafts(teamTruth) || [];
            const locations = (this.currentScenario && this.currentScenario.locations) || [];
            const key = window.AnswerKey;
            let lowest = null;
            let halfEmpty = false;
            locations.forEach((loc, i) => {
                const d = drafts[i];
                if (!d || d.submitted !== true || typeof d.integrationScore !== 'number' || !isFinite(d.integrationScore)) return;
                const s = Math.max(0, Math.min(1, d.integrationScore));
                lowest = lowest === null ? s : Math.min(lowest, s);
                const forms = (loc && loc.writingTask && loc.writingTask.scaffolding) || {};
                if (!key || typeof key.reconstructBlanks !== 'function') return;
                for (const level of ['high', 'low']) {
                    const tpl = forms[level] && forms[level].template;
                    const values = tpl ? key.reconstructBlanks(tpl, String(d.text || '')) : null;
                    if (values && values.length) {
                        if (values.filter((v) => !String(v).trim()).length * 2 >= values.length) halfEmpty = true;
                        break;
                    }
                }
            });
            if (lowest === null) return null;
            const tier = lowest >= 0.8 ? 'exceptional'
                : lowest >= 0.5 ? 'satisfactory'
                : lowest >= 0.3 ? 'needs_improvement'
                : 'challenging';
            return (halfEmpty && (tier === 'exceptional' || tier === 'satisfactory')) ? 'needs_improvement' : tier;
        } catch (e) {
            return null;
        }
    }

    /**
     * How many of the scenario's word-list words the team's reports used,
     * for the stamp's total ("8 new words" must not stand after none). The words
     * the team typed: a structured report's blanks (AnswerKey
     * reconstructBlanks, so the form's own prose does not count), a freeform
     * report whole; matched as the review before sending matches them
     * (_vocabularyUsed). null when no report can be read. Display only.
     * @private
     */
    _completionVocabUsed(teamTruth) {
        try {
            const scenario = this.currentScenario;
            const locations = (scenario && scenario.locations) || [];
            const listed = new Set();
            locations.forEach((loc) => ((loc && ((loc.content && loc.content.vocabulary) || loc.vocabulary)) || [])
                .forEach((v) => { if (v && typeof v.term === 'string') listed.add(v.term.trim().toLowerCase()); }));
            if (!listed.size) return null;
            const key = window.AnswerKey;
            const responses = (this.responses && this.responses[scenario.id]) || {};
            const typed = [];
            locations.forEach((loc, idx) => {
                const r = this._resolveLocationResponse(responses, idx, teamTruth);
                if (!r || !r.text) return;
                const forms = (loc && loc.writingTask && loc.writingTask.scaffolding) || {};
                let words = null;
                for (const level of ['high', 'low']) {
                    const tpl = forms[level] && forms[level].template;
                    const values = (tpl && key && typeof key.reconstructBlanks === 'function') ? key.reconstructBlanks(tpl, r.text) : null;
                    if (values) { words = values.join('\n'); break; }
                }
                typed.push(words === null ? r.text : words);
            });
            if (!typed.length) return null;
            return this._vocabularyUsed(typed.join('\n'))
                .filter((term) => listed.has(String(term).trim().toLowerCase())).length;
        } catch (e) {
            return null;
        }
    }

    // Was `optionId` the optimal pick for `decisionId`? Resolved against the
    // scenario's authored decision points (correctAnswer / per-option
    // isOptimal), falling back to the built-in decision set on the global
    // decision system for legacy scenarios without authored points.
    _isOptimalTeamDecision(decisionId, optionId) {
        try {
            const authored = (this.currentScenario && Array.isArray(this.currentScenario.decisionPoints))
                ? this.currentScenario.decisionPoints.find((dp) => dp && dp.id === decisionId)
                : null;
            if (authored) {
                if (typeof authored.correctAnswer === 'string') {
                    return authored.correctAnswer === optionId;
                }
                const opt = (authored.options || []).find((o) => o && o.id === optionId);
                return !!(opt && opt.isOptimal === true);
            }
            const dp = (window.decisionSystem && window.decisionSystem.decisionPoints)
                ? window.decisionSystem.decisionPoints[decisionId]
                : null;
            if (dp) {
                const opt = (dp.options || []).find((o) => o && o.id === optionId);
                return !!(opt && opt.isOptimal === true);
            }
        } catch (err) { /* fall through — count as answered, not optimal */ }
        return false;
    }

    // Does `decisionId` have a best answer at all? A decision point with
    // neither a `correctAnswer` nor an `isOptimal` option is an open-ended
    // deliberation: decision-system normalises it to `reflection: true` and
    // scores nothing. Those must stay out of the optimal-decision denominator
    // on the completion card, exactly as they now stay out of the export's.
    _isScoredTeamDecision(decisionId) {
        try {
            const authored = (this.currentScenario && Array.isArray(this.currentScenario.decisionPoints))
                ? this.currentScenario.decisionPoints.find((dp) => dp && dp.id === decisionId)
                : null;
            if (authored) {
                return typeof authored.correctAnswer === 'string'
                    || (authored.options || []).some((o) => o && o.isOptimal === true);
            }
            const dp = (window.decisionSystem && window.decisionSystem.decisionPoints)
                ? window.decisionSystem.decisionPoints[decisionId]
                : null;
            // The built-in decision set predates the reflection flag and is
            // scored throughout, so an unflagged legacy point counts.
            if (dp) return dp.reflection !== true;
        } catch (err) { /* fall through — treat as scored, the historical shape */ }
        return true;
    }

    // ── Collaboration-tile reload safety (Minor 11) ─────────────────────────
    // The CASES counters (info-sharing events, contributions, interdependence)
    // live only in page memory, so any reload zeroed them — the completion
    // tiles then showed Sharing 0 / Contributions 0 beside non-zero
    // percentages, and a post-reload submit mirrored those zeros into the
    // shared teamDrafts doc. Persist a tiny per-scenario snapshot of the
    // summary numbers every time CASES tracks a sharing/contribution event;
    // the finalize mirror and the completion tiles fold it back in.

    // The snapshot carries a version stamp so it can say which code wrote it.
    //
    // _readCasesTileSnapshot has two callers, the completion tiles AND the
    // teamDrafts mirror, so an inflated snapshot (from the duplicate-event
    // "Mark shared" count, O-07) would be written into the team's shared doc,
    // where every teammate folds it in with Math.max of their own, and one
    // device carrying an old number would re-inflate the whole team.
    // _saveCasesTileSnapshot merges field-wise with Math.max, so a
    // persisted number can only ever grow.
    //
    // A snapshot with no stamp predates the fix and cannot be trusted, so it
    // is discarded rather than corrected: O-07 was a duplicate-event bug, not
    // a constant factor, and there is no arithmetic that turns a bad count
    // into a good one. Discarding under-reports for the rest of that scenario,
    // which is the safe direction to be wrong in for research data.
    //
    // Self-healing per device on next load: a device that has not yet updated
    // has not yet re-read its snapshot either.
    static get CASES_TILE_SNAPSHOT_VERSION() { return 2; }

    _casesTileKey() {
        const scen = (this.currentScenario && this.currentScenario.id) || 'noscen';
        return 'marsvet-cases-tiles::' + scen;
    }

    _saveCasesTileSnapshot() {
        try {
            if (!window.CASES || !this.casesEnabled) return;
            const rd = window.CASES.exportResearchData();
            const s = (rd && rd.summary) || {};
            const snap = {
                v: MARSVETApp.CASES_TILE_SNAPSHOT_VERSION,
                interdependenceScore: Number(s.interdependenceScore) || 0,
                integrationScore: Number(s.integrationScore) || 0,
                totalSharingEvents: Number(s.totalSharingEvents) || 0,
                totalContributions: Number(s.totalContributions) || 0,
                ts: Date.now()
            };
            // Never regress a previously-persisted (pre-reload) snapshot.
            // _readCasesTileSnapshot has already dropped anything written
            // before the current version, so a stale inflated number cannot
            // reach the merge and become the new floor.
            const prev = this._readCasesTileSnapshot();
            if (prev) {
                Object.keys(snap).forEach((k) => {
                    if (k !== 'ts' && k !== 'v') snap[k] = Math.max(snap[k], Number(prev[k]) || 0);
                });
            }
            localStorage.setItem(this._casesTileKey(), JSON.stringify(snap));
        } catch (e) { /* persistence is best-effort */ }
    }

    _readCasesTileSnapshot() {
        try {
            const key = this._casesTileKey();
            const v = JSON.parse(localStorage.getItem(key) || 'null');
            if (!v || typeof v !== 'object') return null;
            // The single gate for both consumers — the completion tiles and
            // the teamDrafts mirror. Removing the key as well as refusing it
            // matters: leaving it would let _saveCasesTileSnapshot's
            // never-regress merge read it back and re-adopt the old number as
            // the floor, which is the whole mechanism the version check closes.
            if (Number(v.v) !== MARSVETApp.CASES_TILE_SNAPSHOT_VERSION) {
                try { localStorage.removeItem(key); } catch (e) { /* best effort */ }
                return null;
            }
            return v;
        } catch (e) { return null; }
    }

    // Wrap the two CASES tracking entry points (called by collaboration-ui
    // and app.js) so every tracked event refreshes the persisted snapshot.
    // Wrapping here keeps cases-framework.js untouched; idempotent per page.
    _armCasesTilePersistence() {
        try {
            if (!window.CASES || window.CASES.__tileSnapshotArmed) return;
            window.CASES.__tileSnapshotArmed = true;
            const self = this;
            ['trackInfoSharing', 'trackCollaborativeContribution'].forEach((fn) => {
                const orig = window.CASES[fn];
                if (typeof orig !== 'function') return;
                window.CASES[fn] = function () {
                    const out = orig.apply(window.CASES, arguments);
                    try { self._saveCasesTileSnapshot(); } catch (e) { /* no-op */ }
                    return out;
                };
            });
        } catch (e) { /* tracking still works without persistence */ }
    }

    // Collaboration tile numbers for the completion summary. Baseline is the
    // device's local CASES summary (solo behaviour unchanged); the team's
    // shared submitted docs then override/raise them:
    //  - Info Integration % = the average of the per-location integration
    //    scores the writer finalized into the shared docs (team truth);
    //  - the other tiles accrue only on the device that did the tracked
    //    actions, so the writer's mirrored numbers are adopted when they are
    //    higher than the local ones (never showing less than the LOCAL device
    //    honestly tracked).
    _completionTileMetrics(researchData, teamTruth) {
        const local = (researchData && researchData.summary) || {};
        const tiles = {
            interdependence: Number(local.interdependenceScore) || 0,
            integration: Number(local.integrationScore) || 0,
            sharingEvents: Number(local.totalSharingEvents) || 0,
            contributions: Number(local.totalContributions) || 0
        };
        // Reload-safety: the in-memory CASES counters die with the page, so a
        // device that reloaded mid-scenario reported Sharing 0/Contributions 0
        // beside non-zero percentages. Fold in the persisted per-scenario
        // snapshot of the device's own tracked numbers (field-wise max).
        try {
            const snap = this._readCasesTileSnapshot();
            if (snap) {
                tiles.interdependence = Math.max(tiles.interdependence, Number(snap.interdependenceScore) || 0);
                tiles.integration = Math.max(tiles.integration, Number(snap.integrationScore) || 0);
                tiles.sharingEvents = Math.max(tiles.sharingEvents, Number(snap.totalSharingEvents) || 0);
                tiles.contributions = Math.max(tiles.contributions, Number(snap.totalContributions) || 0);
            }
        } catch (e) { /* snapshot is best-effort */ }
        // An unreadable team truth yields null here; the tiles have nothing to
        // fold in either way, and _hadCompanyThisRun makes the distinction that
        // actually matters.
        const drafts = this._safeTeamDrafts(teamTruth) || [];

        const scores = drafts
            .filter((d) => d && d.submitted && typeof d.integrationScore === 'number' && isFinite(d.integrationScore))
            .map((d) => Math.max(0, Math.min(1, d.integrationScore)));
        if (scores.length) {
            tiles.integration = Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100);
        }

        drafts.forEach((d) => {
            const m = d && d.teamMetrics;
            if (!m || typeof m !== 'object') return;
            tiles.interdependence = Math.max(tiles.interdependence, Number(m.interdependenceScore) || 0);
            tiles.sharingEvents = Math.max(tiles.sharingEvents, Number(m.totalSharingEvents) || 0);
            tiles.contributions = Math.max(tiles.contributions, Number(m.totalContributions) || 0);
            if (!scores.length) {
                tiles.integration = Math.max(tiles.integration, Number(m.integrationScore) || 0);
            }
        });
        // Was anyone else actually there?
        //
        // A student working alone was shown "Relying on each other: 8%". The
        // arithmetic is right and the number is meaningless: one role shared
        // something, the denominator is the team's CAPACITY (four slots, not
        // four people), integration and negotiation are structurally zero with
        // nobody to integrate or negotiate with, and turn-taking is skipped —
        // so 1/4 of 25 points over 75 applicable gives 8%. It reads as "your
        // teamwork was poor" when the truth is "there was no team".
        //
        // Interdependence and integration are relational: with one participant
        // there is nothing to measure, and any number is a wrong answer to a
        // question that was never asked. They become null, and the completion
        // screen says so in words instead of printing a score.
        //
        // The two COUNTS stay. "You shared something once" is true whether or
        // not anyone was listening, and the student did do it.
        tiles.soloRun = !this._hadCompanyThisRun(teamTruth);
        if (tiles.soloRun) {
            tiles.interdependence = null;
            tiles.integration = null;
        }
        // The open demo: the two counts say what the visitor did this run,
        // from the team's records (_demoRunCounts), not from counters a page
        // load resets.
        const run = (window.MARSVET_DEMO_SIMULATED_TEAM === true && teamTruth) ? teamTruth.demoRun : null;
        if (run) {
            tiles.sharingEvents = run.youShared;
            tiles.contributions = run.contributions;
        }
        return tiles;
    }

    /**
     * Did anyone other than the student take part in the run?
     *
     * Independent signals, because any one alone can be absent legitimately:
     * a submitted team draft the device did not write, more than one role in
     * the team's decision votes/answers (cross-device), and more than one role
     * having shared or typed something on the device. Roster size is
     * deliberately NOT used — a four-slot team with one student present is
     * exactly the case being detected.
     */
    /**
     * The team's submitted drafts. Returns the array, [] when there are none,
     * or NULL when the read itself failed — and never throws.
     *
     * _hadCompanyThisRun already wrapped its own read and documented why: an
     * unreadable team truth must "assume company, so nothing is hidden
     * wrongly". But _completionTileMetrics read teamTruth.drafts FIRST and
     * unguarded, so anything that threw on that access threw out of the metrics
     * before the fail-safe could apply — leaving the fail-safe dead for the one
     * case it was written for.
     *
     * That matters more than a stray exception usually would. showCompletion
     * switches to the completion screen BEFORE it computes the tiles, so a
     * throw here leaves the student on a completion screen whose content was
     * never filled in: the summary missing and, with it, both buttons —
     * "Start New Scenario" and the leaderboard link. A field report of
     * finishing a session and finding nothing to press is exactly that shape,
     * so the end of a scenario is the wrong place to let an exception decide
     * whether there is a way onward.
     *
     * WHY NULL RATHER THAN JUST []: collapsing both into an empty array looks
     * tidier and quietly inverts the fail-safe. "No drafts" is evidence of
     * working alone; "could not tell" is not, and must not be treated as it —
     * that would hide a real team's scores, the precise thing the comment on
     * _hadCompanyThisRun forbids. The two cases stay distinguishable so the
     * caller can keep making that distinction on purpose.
     * @private
     */
    _safeTeamDrafts(teamTruth) {
        try {
            return (teamTruth && Array.isArray(teamTruth.drafts)) ? teamTruth.drafts : [];
        } catch (e) {
            return null;
        }
    }

    _hadCompanyThisRun(teamTruth) {
        try {
            // The open demo: the simulated teammates are the visitor's team
            // The card said "You worked on the scenario on your
            // own" after "All 4 role seats filled" and "4/4 perspectives
            // shared". Their shares are on the team's records.
            if (window.MARSVET_DEMO_SIMULATED_TEAM === true && teamTruth && teamTruth.demoRun
                && teamTruth.demoRun.teammateShares > 0) return true;
            const drafts = this._safeTeamDrafts(teamTruth);
            // Unreadable, not empty — assume company, per the note above.
            if (drafts === null) return true;
            const owners = new Set();
            drafts.forEach((d) => {
                const who = d && (d.role || d.studentId || d.authorId);
                if (who) owners.add(String(who));
            });
            if (owners.size > 1) return true;
            // Every teamDrafts doc the client writes is stamped role:'recorder'
            // (_publishDraft, _finalizeTeamDraft), so the owner count above
            // never exceeds one on a real team. Two cross-device signals that
            // do distinguish a team from a lone student:
            //  - a submitted team draft on a device that is NOT the designated
            //    writer was written by someone else's device;
            //  - more than one role voted on / answered the team's decisions
            //    (teamDecisions.suggestions is written per teammate device).
            const isWriter = (typeof this._isDesignatedWriter === 'function')
                ? this._isDesignatedWriter() : true;
            if (!isWriter && drafts.some((d) => d && d.submitted === true)) return true;
            const participants = (teamTruth && Array.isArray(teamTruth.participantRoles))
                ? teamTruth.participantRoles : [];
            if (new Set(participants.map((r) => r && String(r)).filter(Boolean)).size > 1) return true;
            const cases = window.CASES;
            const shares = cases && cases.infoSharing && Array.isArray(cases.infoSharing.infoSharingEvents)
                ? cases.infoSharing.infoSharingEvents : [];
            if (new Set(shares.map((e) => e && e.role).filter(Boolean)).size > 1) return true;
            const turns = cases && cases.collaborationMetrics && Array.isArray(cases.collaborationMetrics.turnTaking)
                ? cases.collaborationMetrics.turnTaking : [];
            if (new Set(turns.map((t) => t && t.role).filter(Boolean)).size > 1) return true;
        } catch (e) { /* unreadable → assume company, so nothing is hidden wrongly */
            return true;
        }
        return false;
    }

    // Pick what to show as a location's written work: the team's submitted
    // text first, then the local copy, then (mixed-version safety net) a
    // live-but-unfinalized team draft. Anything shown must carry real student
    // content — a template skeleton is treated as not completed.
    _resolveLocationResponse(scenarioResponses, idx, teamTruth, submittedOnly = false) {
        const scenId = this.currentScenario.id;
        const teamDoc = (teamTruth && Array.isArray(teamTruth.drafts)) ? teamTruth.drafts[idx] : null;
        const teamText = teamDoc ? String(teamDoc.text || '') : '';
        const localText = String(scenarioResponses[`${scenId}-loc${idx}`] || '');
        const localBlob = scenarioResponses[`${scenId}-loc${idx}__structured`] || null;

        if (submittedOnly) {
            if (teamDoc && teamDoc.submitted) return { text: teamText, fromTeam: true };
            const docId = this._teamDraftIdFor(scenId, idx);
            let submitted = this._submissionReceipts?.get(docId);
            try { submitted = submitted || Number(localStorage.getItem('marsvet-submitted-' + docId)); } catch (e) {}
            // A receipt from before receipts carried a time ("1") cannot be compared, so it stands.
            if (submitted > 1 && teamDoc && !teamTruth.degraded && teamDoc.updatedAt > submitted) {
                this._submissionReceipts?.delete(docId);
                try { localStorage.removeItem('marsvet-submitted-' + docId); } catch (e) {}
                return null;
            }
            return submitted ? { text: localText, fromTeam: false } : null;
        }

        // A finalized doc was gated on real content at write time
        // (_finalizeTeamDraft skips all-blank forms), so submitted + non-empty
        // text is trusted as-is — the heuristic must not hide submitted work
        // whose fills happen to sit in mid-sentence blanks.
        if (teamDoc && teamDoc.submitted && teamText.trim()) {
            return { text: teamText, fromTeam: true };
        }
        if (localText && this._hasRealWrittenContent(localText, localBlob)) {
            return { text: localText, fromTeam: false };
        }
        if (teamText && this._hasRealWrittenContent(teamText, null)) {
            return { text: teamText, fromTeam: true };
        }
        return null;
    }

    // Does the saved/synced response carry any actual student content?
    // A serialized structured template renders unfilled inputs as "___" and
    // unticked checkboxes as "[ ]" (see _serializeStructuredTemplate) — a
    // text made only of those markers plus the template's own prose is a
    // skeleton, not written work. The stashed raw field values (saved next
    // to structured drafts) are the exact signal when available; otherwise a
    // conservative text heuristic looks for a filled "Label: value" slot.
    _hasRealWrittenContent(text, structuredBlob) {
        const t = String(text || '').trim();
        if (!t) return false;
        const looksTemplated = /___|\[\s*\]|\[X\]/i.test(t);
        if (!looksTemplated) return true; // freeform prose
        if (structuredBlob &&
            (Array.isArray(structuredBlob.fields) || Array.isArray(structuredBlob.checks))) {
            const anyField = (structuredBlob.fields || []).some((v) => String(v || '').trim().length > 0);
            const anyCheck = (structuredBlob.checks || []).some(Boolean);
            return anyField || anyCheck;
        }
        if (/\[X\]/i.test(t)) return true; // a ticked checkbox is content
        const BOX_CHARS = /[┌┐└┘─│┬┴├┤┼═║╔╗╚╝]/;
        return t.split('\n').some((line) => {
            if (BOX_CHARS.test(line)) return false;
            const ci = line.lastIndexOf(':');
            if (ci === -1) return false;
            const after = line.slice(ci + 1).replace(/___+/g, '').replace(/\[\s*\]/g, '').trim();
            return after.length > 0;
        });
    }

    /**
     * The scanner library did not load — say so, and offer the way round it.
     *
     * Kept separate from the camera-permission card because they are different
     * problems with different remedies, and telling a student to change a
     * browser setting that cannot help is worse than telling them nothing.
     * There IS a way on without the scanner (team codes are typed on Team
     * Setup), so the card points at it rather than leaving them on a dead screen.
     */
    loadScenarioById(scenarioId, locationIndex = 0) {
        // Paper-arm self-check BEFORE any work: showScreen('ar-screen') below
        // already bails for a paper student, but the lines after it
        // (renderCurrentLocation, session clock, LA session start) still ran —
        // painting AR into hidden DOM and logging an AR session for a
        // paper-arm student while the redirect was in flight.
        if (this._isPaperStudent()) {
            this._routeToPaperLanding();
            return;
        }
        // Role validation guard - redirect to landing if no role set
        if (!this.currentRole) {
            this.showRoleRequiredPrompt();
            return;
        }

        // Find scenario in data
        for (const specData of Object.values(SCENARIOS_DATA)) {
            const scenario = specData.scenarios.find(s => s.id === scenarioId);
            if (scenario) {
                this._cancelSubmitReview?.();
                this.currentScenario = this._normalizeScenarioShape(scenario);
                // Register CASES tracking + per-location role requirements.
                // The by-id path (QR scan / URL resume / live-session join) used
                // to skip registration entirely, so writing tasks reached
                // the scorer with zero requirements and fell into the
                // length-only 50%-cap fallback.
                this._initCasesForScenario(this.currentScenario);
                // Arm the LEARNING-ANALYTICS session too. The by-id path —
                // live-session drop-in, mid-scene reload resume, QR jump — is
                // how every live class actually enters a scenario, and it
                // never called trackSessionStart: LA.isActive stayed false,
                // so trackWritingSubmission at submission-finalize (and every
                // other event) silently no-op'd — events/writingSubmissions/
                // sessions stayed empty and the progress page showed Words 0
                // / Impact 0. Guarded so a same-scenario re-entry (location
                // QR jump, feedback→continue) never splits the session.
                if (window.LA && this.teamName && this.currentRole &&
                    (!window.LA.isActive ||
                     !window.LA.sessionData ||
                     window.LA.sessionData.scenarioId !== scenarioId)) {
                    const _cond = window.ConditionSystem ? window.ConditionSystem.getCondition() : null;
                    window.LA.trackSessionStart(
                        this.teamName, this.currentRole, scenarioId,
                        this.currentSpecialization, _cond
                    );
                    this._trackClassCefrLevel();
                }
                // Arm the LIVING-STORY session too (AR_ASYMMETRIC only). Same
                // gap as CASES/LA above: startSession() was only ever called
                // from startScenario(), so live drop-in / QR jump / reload
                // resume left the engine inert (_active=false) — no nudges or
                // interventions; noteActivity() and endSession() no-op'd, and
                // the treatment-arm mechanic silently disappeared on every
                // classroom path except the landing picker. Guarded on
                // isActive() so a same-scenario re-entry never resets an
                // in-flight session; init() is idempotent.
                if (window.LivingStory && window.ConditionSystem &&
                        typeof window.ConditionSystem.isAsymmetric === 'function' &&
                        window.ConditionSystem.isAsymmetric() &&
                        typeof window.LivingStory.isActive === 'function' &&
                        !window.LivingStory.isActive()) {
                    window.LivingStory.setLanguage(this.currentLanguage);
                    window.LivingStory.init();
                    window.LivingStory.startSession(scenarioId);
                }
                // Arm the NARRATIVE record too — same gap as CASES/LA/
                // LivingStory above: initialize() was only ever called from
                // startScenario(), so on every classroom entry path the
                // completion screen read a summary for a scenario that was
                // never initialized. Guarded on the scenario so a same-
                // scenario re-entry (location QR jump, feedback→continue)
                // keeps the in-flight record; initialize() itself rehydrates
                // the current lesson's persisted decisions.
                if (window.NarrativeBranch &&
                        window.NarrativeBranch.scenarioId !== scenarioId) {
                    window.NarrativeBranch.initialize(scenarioId);
                }
                // Completion stats (minutes, per-location durations) need a
                // session anchor; the resume path never stamped one.
                if (!this.sessionStartTime) this.sessionStartTime = Date.now();
                // Clamp the requested location into range. A resume pointer
                // (marsvet-active-scenario) can outlive an edit that removes
                // locations from the scenario; an out-of-range index would
                // make renderCurrentLocation read `location.name` of undefined
                // and throw, aborting the resume into a blank screen.
                const _locCount = (this.currentScenario.locations || []).length;
                const _wanted = Number.isInteger(locationIndex) ? locationIndex : 0;
                this.currentLocationIndex = _locCount > 0
                    ? Math.min(Math.max(_wanted, 0), _locCount - 1)
                    : 0;
                // Don't wipe existing drafts when resuming via URL params —
                // the constructor already hydrated this.responses from
                // localStorage, and blasting it here was the reason F5 on
                // the writing screen showed Report 2/2 as blank.
                if (!this.responses[scenario.id]) {
                    this.responses[scenario.id] = {};
                }
                this.showScreen('ar-screen');
                this.renderCurrentLocation();

                // Start the clock: the teacher-synchronised shared clock during
                // a live session, else the per-device fallback (resume / solo).
                this._startSessionClock();
                return;
            }
        }
        mvAlert(window.i18nT('app.scenarioNotFound', 'Scenario not found'));
        this.showScreen('landing-screen');
    }

    /**
     * Show role required prompt and redirect to landing screen
     */
    showRoleRequiredPrompt() {
        // Log attempted action without role for research
        if (window.LA && window.LA.isActive) {
            window.LA.logEvent('role_validation_failed', {
                attemptedAction: 'qr_scan_or_scenario_load',
                timestamp: new Date().toISOString()
            });
        }

        // Show informative message
        const message = document.createElement('div');
        message.className = 'role-required-card';
        message.setAttribute('role', 'dialog');
        message.setAttribute('aria-labelledby', 'role-required-title');
        message.innerHTML = `
            <div class="role-required-content">
                <div class="role-required-icon"><span class="micon micon-user-round" aria-hidden="true"></span></div>
                <h3 id="role-required-title">${window.i18nT('qr.roleRequired.title', 'Role Selection Required')}</h3>
                <p>${window.i18nT('qr.roleRequired.intro', 'Before scanning a QR code, you need to:')}</p>
                <ol>
                    <li>${window.i18nT('qr.roleRequired.step1', 'Select your <strong>subject area</strong>')}</li>
                    <li>${window.i18nT('qr.roleRequired.step2', 'Choose your <strong>team role</strong>')}</li>
                    <li>${window.i18nT('qr.roleRequired.step3', 'Enter your <strong>team name</strong>')}</li>
                </ol>
                <button class="primary-btn" type="button">
                    ${window.i18nT('qr.roleRequired.goToSetup', 'Go to Team Setup')}
                </button>
            </div>
        `;
        const button = message.querySelector('button');
        const close = window.mvPageCard(message, { initial: button });
        const goToSetup = () => {
            if (!message.isConnected) return;
            close();
            this.showScreen('landing-screen');
        };
        button.addEventListener('click', goToSetup);
        setTimeout(goToSetup, 10000);
    }
}

// Helper functions
function showScreen(screenId) {
    window.app.showScreen(screenId);
}

function togglePanel(panelId) {
    const panel = document.getElementById(panelId);
    const isCollapsing = !panel.classList.contains('collapsed');
    panel.classList.toggle('collapsed');

    // Track content panel interaction
    if (window.LA && window.LA.isActive) {
        window.LA.trackContentInteraction(
            panelId.replace('-panel', '').replace('-', '_'),
            isCollapsing ? 'collapse' : 'expand',
            { locationIndex: window.app?.currentLocationIndex }
        );
    }
}

function speakContent() {
    window.app.speakCurrentContent();
}

function startNewScenario() {
    // Same decision as every other way back to the picker: a finished scenario
    // does not entitle a student to the next one while the session is not
    // live. _exitToScenarios re-applies the gate and explains the wait.
    if (window.app && typeof window.app._exitToScenarios === 'function') {
        window.app._exitToScenarios();
        return;
    }
    window.app.showScreen('scenario-screen');
}

// End-of-session CTA — deep-link the student to the leaderboard widget on
// the progress page. The progress page reads focus=leaderboard to scroll
// to the right section and render in weekly-snapshot mode so the rankings
// don't shift while the class is still being graded.
function viewWeeklyLeaderboard() {
    try {
        window.location.href = 'student-progress.html?focus=leaderboard';
    } catch (_) { /* noop */ }
}

// Toggle between structured and freeform response modes.
// Legacy: never called — the surface is chosen by switchScaffoldLevel —
// and index.html has no #freeform-response / .mode-btn, so it null-guards.
function toggleResponseMode(mode) {
    const structured = document.getElementById('structured-response');
    const freeform = document.getElementById('freeform-response');
    const buttons = document.querySelectorAll('.mode-btn');
    if (!structured || !freeform) return;

    buttons.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    if (mode === 'structured') {
        structured.style.display = 'block';
        freeform.style.display = 'none';
    } else {
        structured.style.display = 'none';
        freeform.style.display = 'block';
    }
}

// Continue after viewing feedback — index.html's static #continue-btn.
// showWritingTask empties #feedback-section on entry and the submit path
// renders its own Continue, so the function only runs if that markup is ever shown
// again; it then takes the guarded exit (proceedAfterWriting: unfinished-
// report sweep, timer stop, draft unsubscribe) rather than a bare advance.
function continueAfterFeedback() {
    const feedbackSection = document.getElementById('feedback-section');
    if (feedbackSection) feedbackSection.style.display = 'none';
    if (window.app && typeof window.app.proceedAfterWriting === 'function') {
        window.app.proceedAfterWriting();
    }
}

// ==========================================
// AR CAMERA VIEW FUNCTIONS
// ==========================================

let arCameraStream = null;
let arInfoVisible = false; // Start with info hidden - students click Info button to see it

// Open AR View - go directly to scene-viewer.html (2D image-based scene viewer)
async function openARCameraView() {
    // Paper-arm self-check: openARCameraView navigates straight to scene-viewer.html,
    // outside the showScreen gate. Unreachable for paper students in normal
    // flow (its button lives on the gated ar-screen) — defense in depth.
    if (window.app && window.app._isPaperStudent && window.app._isPaperStudent()) {
        window.app._routeToPaperLanding();
        return;
    }
    // Build URL with current context
    const params = new URLSearchParams();
    if (window.app.currentScenario?.id) {
        params.append('scenario', window.app.currentScenario.id);
    }
    if (typeof window.app.currentLocationIndex === 'number') {
        params.append('location', window.app.currentLocationIndex);
    }
    params.append('lang', window.app.currentLanguage || 'en');
    params.append('role', window.app.currentRole || 'navigator');
    // Pass the real study condition so the viewer's telemetry isn't all tagged
    // AR_ASYM, and LivingStory starts only for the asymmetric arm.
    if (window.ConditionSystem && window.ConditionSystem.getCondition()) {
        params.append('condition', window.ConditionSystem.getCondition());
    }

    // Track AR view event
    // The call was `window.laModule.trackEvent(...)`: wrong object AND wrong
    // method. Nothing anywhere assigns window.laModule (the global is
    // window.LA), and the LA class has no trackEvent — the method is logEvent.
    // So the guard was always false and all three AR events were silently
    // dropped, with no error to notice.
    //
    // logEvent saves to localStorage synchronously, so firing it immediately
    // before the scene-viewer navigation below is safe: the event survives the
    // unload even though its Firestore write may not finish.
    if (window.LA) {
        window.LA.logEvent('ar_view_opened', {
            scenarioId: window.app.currentScenario?.id,
            locationIndex: window.app.currentLocationIndex
        });
    }

    // Navigate directly to the 2D scene viewer (replaced 3D AR viewer)
    const arViewerUrl = 'scene-viewer.html?' + params.toString();
    window.location.href = arViewerUrl;
}

// Close AR Camera View
function closeARCameraView() {
    // Stop camera stream
    if (arCameraStream) {
        arCameraStream.getTracks().forEach(track => track.stop());
        arCameraStream = null;
    }

    const video = document.getElementById('ar-camera-feed');
    video.srcObject = null;

    // Return to AR content screen
    window.app.showScreen('ar-screen');
}

// Launch AR scene viewer (scene-viewer.html)
function launchARMarkerScanner() {
    // Paper-arm self-check — same reasoning as openARCameraView above.
    if (window.app && window.app._isPaperStudent && window.app._isPaperStudent()) {
        window.app._routeToPaperLanding();
        return;
    }
    // Stop current camera stream first
    if (arCameraStream) {
        arCameraStream.getTracks().forEach(track => track.stop());
        arCameraStream = null;
    }

    // Build URL with current context
    const params = new URLSearchParams();
    if (window.app.currentScenario?.id) {
        params.append('scenario', window.app.currentScenario.id);
    }
    if (typeof window.app.currentLocationIndex === 'number') {
        params.append('location', window.app.currentLocationIndex);
    }
    params.append('lang', window.app.currentLanguage || 'en');
    params.append('role', window.app.currentRole || 'navigator');
    if (window.ConditionSystem && window.ConditionSystem.getCondition()) {
        params.append('condition', window.ConditionSystem.getCondition());
    }

    // Track event
    if (window.LA) {
        window.LA.logEvent('ar_markers_launched', {
            scenarioId: window.app.currentScenario?.id,
            locationIndex: window.app.currentLocationIndex
        });
    }

    // Navigate to 2D scene viewer (replaced 3D AR viewer)
    const arViewerUrl = 'scene-viewer.html?' + params.toString();
    window.location.href = arViewerUrl;
}

// Populate AR overlay content from current location (role-differentiated).
// Legacy: unreachable since the AR view moved to scene-viewer.html; nothing
// shows #ar-camera-screen. The screen's own markup reaches toggleARInfo,
// toggleARVocab, closeARImage and closeARCameraView; captureARMoment,
// speakGuideText and speakTerm have no caller anywhere. toggleLanguage and
// updateLanguageToggleUI below are LIVE app-wide, not part of the legacy block.
function populateARContent() {
    if (!window.app.currentScenario || !window.app.currentScenario.locations) return;

    const location = window.app.currentScenario.locations[window.app.currentLocationIndex];
    if (!location) return;

    // Update story guide text
    const guideText = document.getElementById('guide-text');
    const storyNarration = getStoryNarration(location);
    guideText.textContent = storyNarration;

    // Populate AR info cards
    const cardsContainer = document.getElementById('ar-info-cards');
    cardsContainer.innerHTML = '';

    // Add scenario info card
    if (location.content?.scenario) {
        const scenarioText = window.app.getText(location.content.scenario);
        const scenarioCard = createARInfoCard('Scenario', scenarioText);
        cardsContainer.appendChild(scenarioCard);
    }

    // Get AR content - use CASES role differentiation if available
    let arContent = location.content?.arContent || location.content?.arObjects || [];

    // CASES: Apply role differentiation to AR content
    if (window.CASES && window.app.casesEnabled && window.app.currentRole) {
        arContent = window.CASES.getRoleDifferentiatedARContent(
            arContent,
            window.app.currentRole,
            window.app.currentLocationIndex
        );
    }

    // Add AR object annotations as cards
    arContent.forEach(obj => {
        // Handle role-exclusive overlays (CASES feature)
        if (obj.type === 'role_overlay' && obj.isRoleExclusive) {
            const card = createRoleExclusiveARCard(obj);
            cardsContainer.appendChild(card);
            return;
        }

        if (obj.type === 'text_annotation' && obj.content) {
            const text = window.app.getText(obj.content);
            const card = createARInfoCard((obj.id || 'Info'), text);
            cardsContainer.appendChild(card);
        }
        // Support for images
        if (obj.type === 'image' && obj.url) {
            const card = createARImageCard(obj.url, obj.caption ? window.app.getText(obj.caption) : '');
            cardsContainer.appendChild(card);
        }
        // Support for info panels with role priority
        if (obj.type === 'info_panel') {
            const title = window.app.getText(obj.title);
            const content = window.app.getText(obj.content);
            const card = createARInfoCard(title, content);

            // Highlight role-priority content
            if (obj.rolePriority) {
                card.style.borderLeft = '4px solid #121A24';
                card.style.background = '#EEF1F8';
            }

            cardsContainer.appendChild(card);
        }
    });

    // Populate AR vocabulary
    populateARVocabulary(location.content?.vocabulary);

    // Create hotspots for AR objects with positions
    createARHotspots(arContent);
}

// Create role-exclusive AR card (CASES feature)
function createRoleExclusiveARCard(obj) {
    const card = document.createElement('div');
    card.className = 'ar-info-card role-exclusive-ar-card';

    const roleStyles = {
        navigator: { bg: '#E7F1E3', border: '#1F7A4D', icon: '<span class="micon micon-compass" aria-hidden="true"></span>' },
        narrator: { bg: '#F5EDDC', border: '#A05F12', icon: '<span class="micon micon-mic" aria-hidden="true"></span>' },
        recorder: { bg: '#E4EEF3', border: '#11657D', icon: '<span class="micon micon-square-pen" aria-hidden="true"></span>' },
        critic: { bg: '#EEF1F8', border: '#4E5F94', icon: '<span class="micon micon-search" aria-hidden="true"></span>' }
    };

    const style = roleStyles[obj.role] || roleStyles.navigator;

    card.style.cssText = `
        background: ${style.bg};
        border-left: 4px solid ${style.border};
        padding: 12px;
        border-radius: 8px;
        margin-bottom: 10px;
    `;

    // Role-exclusive info is typed by teachers in the hub's Collaboration
    // tab — escape at the sink.
    const title = window.app.escapeHTML(window.app.getText(obj.title));
    const content = window.app.escapeHTML(window.app.getText(obj.content));

    card.innerHTML = `
        <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px;">
            <span style="font-size: 1.2em;">${style.icon}</span>
            <h4 style="margin: 0; font-size: 0.95em; color: #121A24;">${title}</h4>
            <span style="margin-left: auto; font-size: 0.75em; background: ${style.border}; color: white; padding: 2px 8px; border-radius: 6px;">ONLY YOU</span>
        </div>
        <div style="font-size: 0.9em; line-height: 1.5; color: #3E4A57;">${content}</div>
    `;

    return card;
}

// Get story narration for guide based on location context
function getStoryNarration(location) {
    const locationNum = window.app.currentLocationIndex + 1;
    const totalLocations = window.app.currentScenario.locations.length;

    // Generate contextual narration based on location phase
    const introText = location.content?.introduction ? window.app.getText(location.content.introduction) : '';

    const locationName = window.app.getText(location.name) || 'the location';

    // Keep messages concise for mobile display
    if (locationNum === 1) {
        return `Welcome to ${locationName}. Look around and explore!`;
    } else if (locationNum === totalLocations) {
        return `Final stop: ${locationName}. Complete your report.`;
    } else {
        return `Location ${locationNum}: ${locationName}. What do you observe?`;
    }
}

// Create AR info card element
function createARInfoCard(title, content) {
    // Callers feed the function teacher-authored custom-scenario content (scenario
    // brief, text annotations, info panels) — escape at the sink.
    const card = document.createElement('div');
    card.className = 'ar-info-card';
    card.innerHTML = `
        <h4>${window.app.escapeHTML(title)}</h4>
        <div class="ar-info-content">${window.app.escapeHTML(content)}</div>
    `;
    return card;
}

// ==========================================
// LANGUAGE TOGGLE
// ==========================================

/**
 * Mark the language in use on the «ΕΛ | EN» switch (#language-toggle-btn).
 * Both options are always shown; js/lang-switch.js draws the switch and
 * sets aria-pressed on the option in use.
 */
function updateLanguageToggleUI(lang) {
    if (window.MarsvetLangSwitch && typeof window.MarsvetLangSwitch.paint === 'function') {
        window.MarsvetLangSwitch.paint(lang);
    }
}

/**
 * Switch the interface language: to `target` ('en' / 'el') when the «ΕΛ | EN»
 * switch names one, to the other language when called without. A tap on the
 * option already in use changes nothing (and records nothing).
 *
 * Guarded against rapid double-clicks. setLanguage() triggers a full
 * re-render of the current location (DOM rebuild + Firestore writes),
 * and a second click landing mid-render was leaving currentLanguage out
 * of step with the UI — past some click count the toggle visually
 * stopped responding. The in-flight lock plus reading state from
 * localStorage (which setLanguage writes synchronously) makes the
 * sequence robust to spam-clicks.
 */
let _langToggleInFlight = false;
function toggleLanguage(target) {
    if (!window.app || _langToggleInFlight) return;
    // Source of truth: localStorage (setLanguage writes it synchronously).
    // Falling back to in-memory state covers the very first toggle before
    // anything has been persisted.
    const current = (localStorage.getItem('marsvet_language')
                     || window.app.currentLanguage
                     || 'en');
    const named = (target === 'en' || target === 'el') ? target : null;
    if (named && named === current) return;
    _langToggleInFlight = true;
    try {
        const newLang = named || (current === 'en' ? 'el' : 'en');
        window.app.setLanguage(newLang);
    } finally {
        // Release on next frame — long enough that the re-render settles,
        // short enough that legitimate clicks aren't dropped.
        setTimeout(() => { _langToggleInFlight = false; }, 200);
    }
}

// Initialize language toggle UI on page load.
// readyState, for the same reason the app boot below uses it: a hung
// deferred script means DOMContentLoaded never fires, and the EN/EL toggle
// would then sit showing the wrong language for the whole session.
(function bootLangToggle() {
    var done = false;
    function start() {
        if (done) return;
        done = true;
        const savedLang = localStorage.getItem('marsvet_language') || 'en';
        updateLanguageToggleUI(savedLang);
    }
    function onReady() { if (document.readyState !== 'loading') start(); }
    document.addEventListener('readystatechange', onReady);
    document.addEventListener('DOMContentLoaded', start);
    onReady();
})();

// Create AR image card element
function createARImageCard(imageUrl, caption) {
    const card = document.createElement('div');
    card.className = 'ar-info-card';
    const img = document.createElement('img');
    img.src = imageUrl;
    img.alt = caption || window.i18nT?.('app.arImageAltFallback', 'Scenario image') || 'Scenario image';
    img.addEventListener('click', () => showARImage(imageUrl, caption || ''));
    card.appendChild(img);
    if (caption) {
        const p = document.createElement('p');
        p.style.cssText = 'font-size: 0.8rem; color: #3E4A57; margin-top: 5px;';
        p.textContent = caption;
        card.appendChild(p);
    }
    return card;
}

// Populate AR vocabulary overlay
function populateARVocabulary(vocabulary) {
    const vocabList = document.getElementById('ar-vocab-list');
    vocabList.innerHTML = '';

    if (!vocabulary || vocabulary.length === 0) {
        vocabList.innerHTML = `<p style="color: #3E4A57; padding: 10px;">${window.i18nT('app.noVocabForLocation', 'No vocabulary for the current location.')}</p>`;
        return;
    }

    vocabulary.forEach(item => {
        const term = window.app.getText(item.term);
        const definition = window.app.getText(item.definition);

        // Teacher-entered fields in custom scenarios — escape at the sink.
        const vocabItem = document.createElement('div');
        vocabItem.className = 'ar-vocab-item';
        vocabItem.innerHTML = `
            <div style="flex: 1;">
                <div class="term">${window.app.escapeHTML(term)}</div>
                <div class="definition">${window.app.escapeHTML(definition)}</div>
            </div>
        `;
        vocabList.appendChild(vocabItem);
    });
}

// Create AR hotspots from AR objects
function createARHotspots(arObjects) {
    const hotspotsContainer = document.getElementById('ar-hotspots');
    hotspotsContainer.innerHTML = '';

    if (!arObjects) return;

    // Only create hotspots for objects with position data
    arObjects.forEach((obj, index) => {
        if (obj.position) {
            const hotspot = document.createElement('div');
            hotspot.className = 'ar-hotspot';
            hotspot.style.left = `${20 + (obj.position.x * 30) + (index * 15)}%`;
            hotspot.style.top = `${30 + (obj.position.y * 20) + (index * 10)}%`;
            hotspot.innerHTML = obj.type === '3d_model' ? '<span class="micon micon-package" aria-hidden="true"></span>' : '<span class="micon micon-info" aria-hidden="true"></span>';
            hotspot.onclick = () => showHotspotInfo(obj);
            hotspotsContainer.appendChild(hotspot);
        }
    });
}

// Show hotspot info popup
function showHotspotInfo(obj) {
    if (obj.content) {
        const text = window.app.getText(obj.content);
        mvAlert(text);
    }
}

// Toggle AR info cards visibility
function toggleARInfo() {
    const cards = document.getElementById('ar-info-cards');
    arInfoVisible = !arInfoVisible;
    cards.style.display = arInfoVisible ? 'flex' : 'none';
}

// Toggle AR vocabulary overlay
function toggleARVocab() {
    const vocabOverlay = document.getElementById('ar-vocab-overlay');
    vocabOverlay.classList.toggle('hidden');
}

// Capture AR moment (screenshot functionality)
function captureARMoment() {
    // Track the capture event
    if (window.LA) {
        window.LA.logEvent('ar_capture', {
            scenarioId: window.app.currentScenario?.id,
            locationIndex: window.app.currentLocationIndex
        });
    }
    mvToast(window.i18nT('app.arMomentCaptured', 'AR moment captured! (Screenshot saved to your device)'));
    // Note: Actual screenshot implementation would require canvas rendering
}

// Show full AR image overlay
function showARImage(imageUrl, caption) {
    const overlay = document.getElementById('ar-image-overlay');
    const img = document.getElementById('ar-overlay-image');
    const captionEl = document.getElementById('ar-image-caption');

    img.src = imageUrl;
    captionEl.textContent = caption;
    overlay.classList.remove('hidden');
}

// Close AR image overlay
function closeARImage() {
    const overlay = document.getElementById('ar-image-overlay');
    overlay.classList.add('hidden');
}

// Digital voice DISABLED - Students must read aloud themselves
function speakGuideText() {
}

function speakTerm(term) {
}

// Initialize app.
//
// On readyState, not on DOMContentLoaded. index.html defers a
// third-party scanner from unpkg, and with that origin HUNG (a school filter
// dropping packets, not refusing them) the document reaches "interactive" but
// DOMContentLoaded never fires — so the student's phone sat on a page whose
// markup had rendered while `window.app` was never constructed, no service
// worker registered, and the boot watchdog stood down because readyState was
// past 'loading'. Fourteen seconds in, a dead page with no error.
//
// "interactive" guarantees the DOM the app constructor needs. It does NOT need
// the scanner: index.html states that is "only ever constructed later, from a
// tap", and a unit test pins that its absence degrades with a message.
function MARSVET_bootApp() {
    // Check consent status first
    checkConsentOnLoad();

    // Initialize the app
    window.app = new MARSVETApp();

    // Make ConsentManager globally available
    window.ConsentManager = ConsentManager;

    // Wire the browser / device Back button to the in-app screen flow. The app
    // is a single page (screens are swapped by showScreen), so without the wiring,
    // Back exited toward the login page instead of stepping back through
    // experience → scenarios → team setup. We "trap" Back: keep one sentinel
    // history entry; on Back, if the active screen has an in-app parent, re-arm
    // the sentinel and go to the parent; at a top-level screen we don't re-arm,
    // so a further Back leaves the app normally (never a trap).
    wireBackButtonNavigation();
}

(function bootWhenParsed() {
    var started = false;
    function start() {
        if (started) return;
        started = true;
        MARSVET_bootApp();
    }
    function onReady() { if (document.readyState !== 'loading') start(); }
    // The script tag executes mid-parse, so readyState is 'loading' right now and
    // the listener is what actually fires. The DOMContentLoaded registration
    // stays as a second path for anything that reaches 'complete' oddly.
    document.addEventListener('readystatechange', onReady);
    document.addEventListener('DOMContentLoaded', start);
    onReady();
})();

function wireBackButtonNavigation() {
    if (!('history' in window) || !window.history.pushState) return;
    if (window.__mvBackWired) return;
    window.__mvBackWired = true;

    // Each deep screen → the screen Back should return to.
    const PARENT = {
        'ar-screen': 'scenario-screen',
        'ar-camera-screen': 'ar-screen',
        'writing-screen': 'ar-screen',
        'completion-screen': 'scenario-screen',
        'scenario-screen': 'landing-screen'
    };
    const activeScreenId = () => {
        const el = document.querySelector('.screen.active');
        return el ? el.id : null;
    };
    // Seed a sentinel entry so the first Back has something to catch.
    try { history.pushState({ mvScreen: true }, ''); } catch (e) {}

    window.addEventListener('popstate', () => {
        const id = activeScreenId();
        const parent = id && PARENT[id];
        if (parent && window.app && typeof window.app.showScreen === 'function') {
            // Re-arm the sentinel and step back one screen in-app.
            try { history.pushState({ mvScreen: true }, ''); } catch (e) {}
            // The picker is gated (W): with no live session, a bare
            // showScreen('scenario-screen') opens graded content the teacher
            // never unlocked — the same bypass the exit button was fixed
            // for, reachable again through the device's Back button. Route
            // through the guard; every other parent screen is ungated.
            if (parent === 'scenario-screen' &&
                typeof window.app._exitToScenarios === 'function') {
                try { window.app._exitToScenarios(); } catch (e) {}
                return;
            }
            try { window.app.showScreen(parent); } catch (e) {}
        }
        // No in-app parent (landing / consent / welcome) → let Back proceed:
        // the sentinel is already gone, so a further Back leaves the page.
    });
}

// The handlers of the markup this file writes (js/event-actions.js): each
// key is the text of one of its data-on-<event> attributes, and the function
// under it runs that text, with `this` the element and `event` the event.
if (typeof window !== 'undefined' && window.MVActions) window.MVActions.define({
    "window.app && window.app._resumeSavedScenario()": function (event) {
        window.app && window.app._resumeSavedScenario()
    },
    "window.app && window.app.toggleWritingSupport(this.dataset.support)": function (event) {
        window.app && window.app.toggleWritingSupport(this.dataset.support)
    },
    "event.preventDefault()": function (event) {
        event.preventDefault()
    },
    "window.app && window.app.insertWordBankTerm(Number(this.dataset.index))": function (event) {
        window.app && window.app.insertWordBankTerm(Number(this.dataset.index))
    },
    "window.app && window.app.insertSentenceStarter(Number(this.dataset.index))": function (event) {
        window.app && window.app.insertSentenceStarter(Number(this.dataset.index))
    },
    "window.app.trackChecklistItem(Number(this.dataset.index), this.checked)": function (event) {
        window.app.trackChecklistItem(Number(this.dataset.index), this.checked)
    },
});
