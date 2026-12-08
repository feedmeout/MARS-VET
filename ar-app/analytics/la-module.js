/**
 * MARS-VET Learning Analytics Module
 *
 * Collects student interaction data for teacher monitoring and progress tracking.
 * Data collected follows xAPI-like structure for interoperability.
 *
 * Session Structure (Updated):
 * - 2 stations per session × 20 min each = 40 min total
 * - Per station phases:
 *   - Phase 1: Individual Discovery = 4 min
 *   - Phase 2: Collaborative Sharing = 11 min
 *   - Phase 3: Integrated Output = 5 min
 * - Progress: Station 1 complete = 50%, Station 2 complete = 100%
 * - Expected events per session: 2 location_visit, 2 location_duration
 */

// Where a tab remembers which analytics session it is already in, so
// the AR round trip continues one session instead of minting a third. See
// LearningAnalytics._resumableSession for the measurement that forced resuming.
const LA_SESSION_RESUME_KEY = 'marsvet-la-session';
// Longer than any lesson, shorter than the gap to the next one: a tab left
// open overnight must not resume yesterday's session.
//
// firebase-service.js reads this same constant (syncLocalStorageToFirebase):
// a local session quiet for this long can no longer be picked up again, so it
// is uploaded one last time and then never re-sent.
const LA_SESSION_RESUME_MAX_AGE_MS = 2 * 60 * 60 * 1000;

// The session-doc heartbeat (_sessionHeartbeatTick). It LOOKS once a minute,
// which costs nothing, and WRITES the doc only when the write would say
// something new (station, progress, collaboration score, arm, end), or as a
// keepalive once LA_SESSION_KEEPALIVE_MS have passed since the last write.
//
// It used to write every 60 s whatever happened: 60 writes an hour per
// student on a plan with 20,000 a day for the whole platform, each one
// re-firing every open dashboard's sessions listener (a read per dashboard,
// plus an events read). The keepalive is what still marks a quietly-reading
// student as live: both dashboards call a session active while it has a
// signal inside the last 10 minutes (teacher-dashboard.html and
// teacher-dashboard/dashboard.js ACTIVE_WINDOW_MS), and firebase-service.js
// files a session doc unwritten for 10 minutes as finished history
// (EVENT_QUIET_MS). One keepalive every 5 minutes, checked on the minute,
// lands at most ~6 minutes apart: inside all three.
const LA_SESSION_HEARTBEAT_MS = 60 * 1000;
const LA_SESSION_KEEPALIVE_MS = 5 * 60 * 1000;

// Read a JSON blob from localStorage without ever throwing.
//
// The plan's own anchors ('marsvet-team', 'marsvet-active-session') turned
// out to be guarded already; the other keys were not. An unguarded parse here
// is a white screen: the throw escapes into whatever was rendering.
//
// Two failure modes, and the second is the one a plain try/catch misses:
// invalid JSON throws, but VALID JSON OF THE WRONG SHAPE does not —
// JSON.parse('42') succeeds and the caller's .forEach/.includes throws one
// line later. So the parsed value is checked against the fallback's shape.
function safeParseStored(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        if (Array.isArray(fallback)) return Array.isArray(parsed) ? parsed : fallback;
        if (fallback && typeof fallback === 'object') {
            return (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
                ? parsed : fallback;
        }
        return parsed == null ? fallback : parsed;
    } catch (e) {
        return fallback;
    }
}

class LearningAnalytics {
    constructor() {
        this.sessionId = null;
        this.participantId = null;
        this.events = [];
        this.sessionData = null;
        this.isActive = false; // Only track when session is properly started

        // Real-time sync endpoint (can be changed to actual server)
        this.syncEndpoint = localStorage.getItem('la-endpoint') || null;
        this.syncInterval = null;

        // Firebase configuration (to be set by app)
        this.firebaseEnabled = false;
        this.firebaseDb = null;

        // Participant ID storage key
        this.PARTICIPANT_ID_KEY = 'marsvet-participant-id';

        // Professional-vocabulary scoring is sector-specific: the
        // professional_vocab_ratio outcome (MARS-VET Paper 2, §2.4) is the
        // proportion of tokens drawn from THAT sector's professional wordlist.
        // The authoritative per-sector wordlists live in js/vocab-spec.json
        // (exposed at runtime as window.__vocabSpec) and are resolved per
        // session by _getSectorVocabulary() keyed on sessionData.specialization
        // ('hvac-refrigeration' vs 'tourism'). Phrases are cached once derived.
        this._sectorVocabCache = {};

        // Fallback list used ONLY when the vocab spec is unavailable (e.g.
        // spec fetch failed, or analyzeVocabulary() is called outside a
        // session before the sector is known). It is the legacy generic
        // hospitality-register set; sector-aware scoring above supersedes it.
        this.fallbackProfessionalVocabulary = new Set([
            'apologize', 'apology', 'apologise', 'sorry',
            'inconvenience', 'inconvenient',
            'compensation', 'compensate', 'complimentary',
            'alternative', 'option', 'solution',
            'upgrade', 'upgraded',
            'resolution', 'resolve', 'resolved',
            'satisfaction', 'satisfied',
            'appreciate', 'appreciation',
            'understand', 'understanding',
            'immediately', 'promptly', 'urgent',
            'professional', 'service',
            'sincerely', 'regards', 'best wishes',
            'valued', 'guest', 'customer',
            'ensure', 'assure',
            'hesitate', 'contact',
            'comfort', 'comfortable',
            'priority', 'priorities'
        ]);

        this.init();
    }

    init() {
        // Initialize or retrieve participant ID
        this.participantId = this.getOrCreateParticipantId();

        // End the session when the page goes away — but only if it is active.
        //
        // beforeunload alone left most sessions open for ever: mobile Safari
        // (every classroom iPad) does not fire it reliably, on navigation, on
        // tab close or when the app is switched away. pagehide is the event
        // every browser fires there. Both are kept, and they cannot end a session
        // twice: endSession() clears isActive, so whichever comes second finds
        // nothing to end.
        //
        // pagehide also fires when the page goes into the back/forward cache,
        // from which it can come back (pageshow, persisted) without a reload.
        // The session it ended is then picked up again through startSession()
        // — the same resume a reload would do, so the events the next page
        // logged under the same session are read back first, not overwritten.
        const endForUnload = () => {
            if (!this.isActive || !this.sessionData) return;
            const s = this.sessionData;
            this._endedForUnload = {
                teamName: s.teamName, role: s.role,
                scenarioId: s.scenarioId, specialization: s.specialization
            };
            this.endSession();
        };
        window.addEventListener('beforeunload', endForUnload);
        window.addEventListener('pagehide', endForUnload);
        window.addEventListener('pageshow', (e) => {
            const p = this._endedForUnload;
            if (!e || !e.persisted || !p || this.isActive) return;
            this._endedForUnload = null;
            // The arm is re-read from ConditionSystem, as on every page load.
            this.startSession(p.teamName, p.role, p.scenarioId, p.specialization, null);
        });

        // A MID-SESSION CONDITION CORRECTION MUST REACH THE RECORD.
        //
        // trackConditionChange() below had ZERO callers. So when a teacher
        // fixed a team's arm during a lesson — the case app.js's
        // _initConditionWatch() exists for — the student's screen switched
        // arms while `sessionData.condition` kept the OLD value for the rest
        // of the session. Everything downstream inherits that: the session doc
        // pushed by the heartbeat, the `la_session_*` blob, and therefore every
        // row the exports build from it. The whole session ends up filed in
        // the wrong cell of the 2x2, and nothing in the data says so.
        //
        // ConditionSystem.setCondition() already announces every change on
        // the `condition-changed` event (it is what the paper-notice handler in
        // app.js listens to), so subscribing here wires the two together
        // without adding an analytics call site to the condition system.
        //
        // ⚠ DEDUPED AGAINST THE SESSION'S CURRENT VALUE, and that guard is
        // load-bearing: _resolveConditionAuthoritative() re-asserts the arm the
        // device already has on every boot, so without it every session would
        // carry a phantom condition_changed whose previous === new.
        window.addEventListener('condition-changed', (e) => {
            const next = e && e.detail && e.detail.condition;
            if (!next) return;
            // No session yet: startSession() reads ConditionSystem itself, so
            // there is nothing to correct and nothing to record.
            if (!this.isActive || !this.sessionData) return;
            if (this.sessionData.condition === next) return;
            const reason = (e.detail.metadata && e.detail.metadata.setBy) || null;
            this.trackConditionChange(next, reason);
        });
    }

    /**
     * Get existing participant ID or create a new one.
     *
     * Spec-format IDs: S001-S080. The LA module's participantId is ALWAYS a
     * spec-format ID (never the legacy `p_{timestamp}_{random}` format) once
     * consent has been granted. On first call, if no pseudonymised ID has
     * been minted yet, minting is deferred until either:
     *   - acceptConsent() in app.js explicitly calls ensurePseudonymisedId(), or
     *   - the first logEvent / startSession path calls ensurePseudonymisedId().
     *
     * Behaviour:
     *   - If a spec-format ID already exists in localStorage, return it.
     *   - Else if PseudonymisedIds is available AND consent has been given,
     *     mint a fresh S### immediately.
     *   - Else return null — the caller is responsible for minting later.
     *
     * @returns {string|null} Spec-format participant ID, or null if not yet minted
     */
    getOrCreateParticipantId() {
        // Check localStorage for an existing spec-format ID.
        const existingId = localStorage.getItem(this.PARTICIPANT_ID_KEY);
        if (existingId && window.PseudonymisedIds &&
            window.PseudonymisedIds.isSpecFormat(existingId)) {
            return existingId;
        }

        // If a legacy-format ID is sitting in localStorage, leave it in place
        // (the migration path in ensurePseudonymisedId will translate it),
        // but do not return it — we refuse to use legacy IDs at runtime.
        if (existingId && !window.PseudonymisedIds) {
            // PseudonymisedIds not yet loaded on the page (non-standard
            // script order). Fall back to the legacy ID for the current call — it
            // will be overwritten on the next consent transition.
            console.warn('[LA] PseudonymisedIds not loaded; using legacy ID temporarily');
            return existingId;
        }

        // Mint immediately ONLY when we can PROVE consent: ConsentManager must
        // be loaded AND report granted consent. LearningAnalytics is constructed at
        // boot BEFORE app.js defines window.ConsentManager, and the previous
        // check treated that gap ("ConsentManager not loaded yet") as consent
        // — so it minted at boot for everyone, including students who never
        // consented, and the mint's Firestore sync (mintStudentId →
        // _syncToFirebase → FirebaseService.ensureAuth) raced Firebase's auth
        // rehydration and replaced a logged-in student's email session with an
        // anonymous one. When consent state is unknown we
        // defer: ensurePseudonymisedId() runs later from acceptConsent(),
        // startSession() or logEvent(), by which time consent is knowable.
        if (window.PseudonymisedIds && window.ConsentManager &&
            typeof window.ConsentManager.hasConsent === 'function' &&
            window.ConsentManager.hasConsent()) {
            const minted = window.PseudonymisedIds.mintStudentId();
            if (minted) {
                localStorage.setItem(this.PARTICIPANT_ID_KEY, minted);
                console.log('Minted spec-format participant ID:', minted);
                return minted;
            }
        }

        // Defer minting until consent (or first event). Return null so that
        // logEvent() can trigger a late mint via ensurePseudonymisedId().
        return null;
    }

    /**
     * Ensure a spec-format participant ID exists for the current session.
     *
     * Called from:
     *   - app.js acceptConsent() — mints at the exact moment of first consent
     *   - startSession() — safety net in case consent flow skipped the hook
     *   - logEvent() — last-ditch safety net
     *
     * If a legacy ID is stored locally, it is migrated: a fresh S### is
     * minted and the legacy ID is mapped forward so historical lookups
     * via PseudonymisedIds.translate() still work.
     *
     * NOTE on cross-device safety: mintStudentId() is synchronous and can no
     * longer allocate a "final" S### from the device-local counter (every
     * fresh device used to mint S001, collapsing whole teams into one member
     * on a shared device). It now returns either the centrally RESERVED S###
     * for the device (if one landed already) or a device-suffixed
     * PROVISIONAL id that cannot collide, and schedules the central
     * reservation in the background. Await ensureReservedParticipantId()
     * on paths that publish the id into shared state (team joins).
     *
     * @returns {string|null} The participant ID (final S### or provisional),
     *   or null on failure
     */
    ensurePseudonymisedId() {
        // Already spec-format — nothing to do.
        if (this.participantId && window.PseudonymisedIds &&
            window.PseudonymisedIds.isSpecFormat(this.participantId)) {
            return this.participantId;
        }

        if (!window.PseudonymisedIds) {
            console.warn('[LA] Cannot ensure pseudonymised ID: module unavailable');
            return null;
        }

        // If a spec-format ID is already stored, adopt it.
        const stored = localStorage.getItem(this.PARTICIPANT_ID_KEY);
        if (stored && window.PseudonymisedIds.isSpecFormat(stored)) {
            this.participantId = stored;
            return stored;
        }

        // Mint a fresh one (reused device-provisional or reserved S###).
        const minted = window.PseudonymisedIds.mintStudentId();
        if (!minted) return null;

        // If there was a legacy ID, keep a forward mapping for backward lookup.
        if (stored && stored !== minted && window.PseudonymisedIds.isLegacyFormat(stored)) {
            const mappings = window.PseudonymisedIds._getStoredMappings();
            mappings.students[stored] = minted;
            window.PseudonymisedIds._saveMappings(mappings);
            console.log('Migrated legacy participant ID', stored, '→', minted);
        }

        localStorage.setItem(this.PARTICIPANT_ID_KEY, minted);
        this.participantId = minted;
        return minted;
    }

    /**
     * Async variant of ensurePseudonymisedId that guarantees a CENTRALLY
     * RESERVED, collision-free S### when the network allows it.
     *
     * The reservation runs as a Firestore transaction over a shared counter
     * doc, so four fresh devices get four DISTINCT ids (S001…S004) instead
     * of four colliding S001s. Offline / auth-unavailable falls back to the
     * device-suffixed provisional id from ensurePseudonymisedId(), which is
     * upgraded automatically on the first successful sync.
     *
     * Call the async variant (and await it) from any path that publishes the id into
     * SHARED state — team joins, role claims — before the publish happens.
     *
     * @returns {Promise<string|null>} Final S### when reserved, otherwise the
     *   provisional id (never a colliding local-counter S###)
     */
    async ensureReservedParticipantId() {
        // Fast path: a final spec-format id is already established.
        if (this.participantId && window.PseudonymisedIds &&
            window.PseudonymisedIds.isSpecFormat(this.participantId)) {
            return this.participantId;
        }
        if (!window.PseudonymisedIds ||
            typeof window.PseudonymisedIds.ensureReservedStudentId !== 'function') {
            return this.ensurePseudonymisedId();
        }
        try {
            const id = await window.PseudonymisedIds.ensureReservedStudentId();
            if (id) {
                localStorage.setItem(this.PARTICIPANT_ID_KEY, id);
                this.participantId = id;
                return id;
            }
        } catch (e) {
            console.warn('[LA] Central participant-ID reservation failed:', e);
        }
        return this.ensurePseudonymisedId();
    }

    /**
     * Get the current participant ID
     * @returns {string} The participant ID
     */
    getParticipantId() {
        return this.participantId;
    }

    /**
     * Get the pseudonymised student ID (S001–S080 format) for exports.
     * Falls back to internal participantId if PseudonymisedIds module is not available.
     * @returns {string} Pseudonymised ID or internal ID
     */
    getPseudonymisedId() {
        if (window.PseudonymisedIds) {
            return window.PseudonymisedIds.getStudentPseudoId(this.participantId);
        }
        return this.participantId;
    }

    /**
     * One LESSON is one session, not one page load.
     *
     * endSession()'s own note says it plainly: "every ar-screen →
     * scene-viewer → report navigation is its own session". That was treated
     * as a fact of life and patched around. It is not free.
     *
     * startSession() minted a fresh random id on every page load, and the AR
     * round trip is a full page NAVIGATION that students take several times
     * per station. Measured on one student walking ONE station of
     * hvac-refrigeration-01 exactly once: THREE session documents, 13 and 10
     * seconds apart, with the 50 events split 26 / 17 / 7 between them.
     *
     * exportStations() iterates sessions and slices the events by sessionId,
     * so that one station came out as TWO rows of stations_export — the table
     * carrying the study's six core LA metrics — each computed from part of
     * the evidence. station_duration_sec, word_count, turn_balance,
     * info_sharing_events, hints_used and professional_vocab_ratio were all
     * split down the middle, and a naive analysis would read two observations
     * where a student did one thing once.
     *
     * The id is therefore held in sessionStorage for the life of the TAB,
     * which is the closest thing the browser has to "the current lesson on the
     * current device": it survives navigation and reload, and dies when the tab does.
     * Resuming is refused unless the participant AND the scenario match, so a
     * shared classroom device never lets one student inherit another's
     * session and next week's scenario always starts a fresh one.
     */
    _resumableSession(scenarioId) {
        try {
            const raw = sessionStorage.getItem(LA_SESSION_RESUME_KEY);
            if (!raw) return null;
            const rec = JSON.parse(raw);
            if (!rec || !rec.sessionId || !rec.startTime) return null;
            // A different student on a shared device must never inherit a
            // session — that would file their work under someone else's id.
            if (rec.participantId !== this.participantId) return null;
            // A different scenario is a different lesson.
            if (String(rec.scenarioId || '') !== String(scenarioId || '')) return null;
            // And a tab left open overnight is not still in yesterday's lesson.
            const age = Date.now() - Number(rec.lastSeenAt || 0);
            if (!(age >= 0 && age < LA_SESSION_RESUME_MAX_AGE_MS)) return null;
            return rec;
        } catch (e) {
            return null;   // storage blocked — behave as if there were none
        }
    }

    /** Refresh the tab's resume record so a long lesson never ages out. */
    _touchResumableSession(scenarioId) {
        try {
            sessionStorage.setItem(LA_SESSION_RESUME_KEY, JSON.stringify({
                sessionId: this.sessionId,
                startTime: this.sessionData ? this.sessionData.startTime : null,
                participantId: this.participantId,
                scenarioId: scenarioId === undefined
                    ? (this.sessionData && this.sessionData.scenarioId) : scenarioId,
                lastSeenAt: Date.now()
            }));
        } catch (e) { /* storage blocked — the session just won't resume */ }
    }

    /**
     * Initialize a new tracking session - called when user starts a scenario.
     * GUEST MODE: If the user is in guest mode (declined consent), the session
     * will NOT be activated and no data will be collected.
     */
    startSession(teamName, role, scenarioId, specialization = null, condition = null) {
        // Guest mode check: do not activate analytics for guest users.
        //
        // Asked of guest-mode.js, not of ConsentManager: ConsentManager lives
        // in app.js, which scene-viewer.html does not load, so
        // `window.ConsentManager && …` was false for EVERY student on the AR
        // surface and the guest-mode branch was unreachable there. Measured before the
        // fix: a declined student reached scene-viewer with isActive true, a
        // session started and three events already recorded.
        //
        // ConsentManager still answers first where it exists; guest-mode.js
        // holds the same rule (ConsentManager delegates to it) with no
        // dependency on app.js, so the question is answerable on every page.
        if (window.ConsentManager
            ? window.ConsentManager.isGuestMode()
            : !!(window.MARSVET_isGuestMode && window.MARSVET_isGuestMode())) {
            console.log('LA: Guest mode — session NOT started (no data collection)');
            this.isActive = false;
            return null;
        }

        // Safety net: guarantee a spec-format participant ID exists before
        // any event can be logged. The net covers any code path that starts a
        // session before acceptConsent() has had a chance to mint.
        if (!this.participantId ||
            (window.PseudonymisedIds && !window.PseudonymisedIds.isSpecFormat(this.participantId))) {
            this.ensurePseudonymisedId();
        }

        // Same student, same scenario, same tab → the same session continuing
        // across a navigation. See _resumableSession above for the count the resume
        // fixes.
        const resumed = this._resumableSession(scenarioId);
        this.sessionId = (resumed && resumed.sessionId) || this.generateSessionId();
        // A resumed session continues from the events the previous page
        // stored under the same id. Starting empty here made the first
        // saveToLocalStorage below overwrite that blob, so every live
        // per-location metric and every local reader (leaderboard, dashboard,
        // exports, replay) saw only the last page's events, and the replay
        // high-water mark outran the shortened array and skipped new events.
        const storedEvents = resumed
            ? safeParseStored(`la_session_${this.sessionId}`, {}).events : null;
        this.events = Array.isArray(storedEvents) ? storedEvents : [];
        if (resumed) this._reopenRetiredSession(this.events.length);
        this._endedForUnload = null;

        // Get condition from ConditionSystem if available
        const resolvedCondition = condition ||
            (window.ConditionSystem ? window.ConditionSystem.getCondition() : null);

        this.sessionData = {
            sessionId: this.sessionId,
            participantId: this.participantId,
            // The ORIGINAL start, not the time of the current page load — otherwise
            // resuming would keep pushing the start forward and every
            // duration derived from it would shrink to the last navigation.
            startTime: (resumed && resumed.startTime) || new Date().toISOString(),
            // Re-opened: a previous page's unload may have stamped an end.
            endTime: null,
            teamName: teamName || 'Unknown Team',
            role: role || 'Unknown Role',
            scenarioId: scenarioId,
            specialization: specialization || 'Unknown',
            // Class linkage: the class-session join (session-join.js) stores
            // the student's class in localStorage. Stamping it here is what
            // lets the teacher dashboard scope sessions to a class — without
            // it every teacher sees one undifferentiated pool.
            classCode: (() => {
                try {
                    const j = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
                    return (j && j.classCode) || null;
                } catch (_) { return null; }
            })(),
            className: (() => {
                try {
                    const j = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
                    return (j && j.className) || null;
                } catch (_) { return null; }
            })(),
            // Roster linkage (app.js saveTeamData): unlike classCode/className
            // above — which exist only when the student joined a LIVE class
            // session — the team blob is written the moment the student is
            // placed in a team. Grading joins on classId so submissions made
            // outside a live session still reach the teacher.
            teamId: (() => {
                try {
                    const j = JSON.parse(localStorage.getItem('marsvet-team') || 'null');
                    return (j && j.teamId) || null;
                } catch (_) { return null; }
            })(),
            classId: (() => {
                try {
                    const j = JSON.parse(localStorage.getItem('marsvet-team') || 'null');
                    return (j && j.classId) || null;
                } catch (_) { return null; }
            })(),
            // Ownership stamp for server-side per-teacher isolation:
            // firestore.rules lets a teacher read only sessions/events
            // carrying their own uid. Without a class-session link the stamp is
            // null and the record is admin-only on the server.
            teacherUid: this.getOwningTeacherUid(),
            // RESEARCH CRITICAL: Condition field for AR_ASYMMETRIC vs AR_SYMMETRIC
            condition: resolvedCondition || 'not_assigned',
            device: this.getDeviceInfo(),
            // RESEARCH CRITICAL: the repeated-measures factor.
            //
            // Resolved here, not left for a tracker nobody calls.
            // trackWeekNumber and trackScaffoldingLevelForSession have ZERO
            // callers outside la-module.js (grep across ar-app), so the
            // weekNumber field was null on every session document ever
            // written and the two events they emit have never been logged.
            // (trackCEFRLevelForSession and trackScaffoldingIntensityDelivered
            // are called by app.js now: the session start and the writing
            // supports.)
            //
            // The export therefore always fell to
            // `session.weekNumber ?? this.extractWeekNumber(session.scenarioId)`,
            // which regex-matches /week[_-]?(\d+)/i or a trailing -0N on the
            // scenario ID. That works for the built-in ids and yields NULL for
            // a teacher-authored scenario from customScenarios — and a null
            // week takes scaffolding_level down with it, silently dropping
            // those rows from the longitudinal analysis. A 2x2 design measured
            // over six weeks should not infer its own time variable from a
            // string.
            //
            // Read from the same key app.getCurrentWeek() reads, so the
            // student app, the hub and the research record cannot disagree.
            // The trackers stay: an explicit call still overrides the value
            // read here, which is what they are for.
            weekNumber: this._currentWeekNumber(),
            scaffoldingLevelPerSession: null, // Set via trackScaffoldingLevelForSession()
            // The class's CEFR level, read here like the week so every page's
            // session carries it (the AR page re-saves the same doc with
            // merge:true, and a null there would erase the app's stamp).
            // trackCEFRLevelForSession() logs the event and may restate it.
            cefrLevelPerSession: this._currentCefrLevel(),
            scaffoldingIntensityDelivered: [] // Tracks actual scaffolding shown
        };
        this.isActive = true;
        this._touchResumableSession(scenarioId);

        // Persist the session doc to Firestore IMMEDIATELY — and keep
        // touching it while the session runs. Every teacher-dashboard read
        // is anchored on the `sessions` collection (events are fetched per
        // session doc), but the session doc used to be written only by endSession(),
        // which fires solely from the unreliable beforeunload handler. Live
        // students' events therefore sat orphaned in `events` and every
        // dashboard panel (active-now donut, team progress, collaboration,
        // vocabulary, grades) showed zero during class. Each heartbeat write
        // also fires the dashboard's sessions onSnapshot, which is what
        // triggers its per-session event refetch and live re-render — so the
        // heartbeat writes only when there is something to say, or to keep the
        // session live (see LA_SESSION_KEEPALIVE_MS at the top).
        this._sessionDocSaved = null;
        this._lastEventAt = Date.now();
        this._persistSessionDoc();
        if (this._sessionHeartbeat) clearInterval(this._sessionHeartbeat);
        this._sessionHeartbeat = setInterval(() => this._sessionHeartbeatTick(), LA_SESSION_HEARTBEAT_MS);

        // Start periodic sync if endpoint configured
        if (this.syncEndpoint) {
            this.syncInterval = setInterval(() => this.syncToServer(), 30000);
        }

        console.log('Learning Analytics session ' + (resumed ? 'resumed' : 'started') + ':',
            this.sessionId);

        // A resume is NOT a start. Logging session_start again would put three
        // starts on one session and make the page transitions look like three
        // lessons; session_resume keeps the navigation visible in the event
        // stream while saying what actually happened.
        this.logEvent(resumed ? 'session_resume' : 'session_start', {
            teamName: this.sessionData.teamName,
            role: this.sessionData.role,
            scenarioId,
            specialization: this.sessionData.specialization,
            // The interface language the student starts (or comes back) in.
            // language_changed records each switch, but a student who never
            // switches leaves no such record, and their language was nowhere
            // else in the event stream (device.language is the BROWSER's).
            language: this._uiLanguage()
        });

        return this.sessionId;
    }

    /**
     * The interface language in use, 'en' or 'el', resolved the way the
     * pages resolve it: the student shell's live state first, then the
     * scene viewer's ?lang= (scene-viewer.html reads the address before the
     * stored preference), then the shared marsvet_language preference.
     * English when nothing is set, the app-wide default.
     */
    _uiLanguage() {
        const ok = (v) => v === 'en' || v === 'el';
        try {
            const live = window.app && window.app.currentLanguage;
            if (ok(live)) return live;
        } catch (e) { /* fall through */ }
        try {
            const q = new URLSearchParams(window.location.search).get('lang');
            if (ok(q)) return q;
        } catch (e) { /* fall through */ }
        try {
            const stored = window.localStorage.getItem('marsvet_language');
            if (ok(stored)) return stored;
        } catch (e) { /* fall through */ }
        return 'en';
    }

    generateSessionId() {
        return 'sess_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }

    /**
     * Write/refresh the live session doc. Idempotent .set() on the
     * deterministic sessions/{sessionId} id; lastActivityAt lets dashboards
     * distinguish a live session from an abandoned one.
     */
    /**
     * The live progress the teacher dashboard reads.
     *
     * The dashboard's group cards and KPIs read `currentLocationIndex`,
     * `progressPercentage` and `collaborationMetrics.interdependenceScore`
     * off the session doc. NOTHING wrote them. So every card read
     * "Station 1/2", the progress bar sat at round((0+1)/2*100) = 50% and
     * Collab Score at 0, for the whole lesson, for every team — and the
     * KPI row averaged those constants. Demo mode hardcodes the same fields,
     * which is why it looked correct in every demo and was frozen in every
     * real class.
     *
     * Stamped here rather than derived on the dashboard because the dashboard
     * would have to ingest every team's full event stream to compute them,
     * and the read-storm fixes landed specifically to take read pressure OFF it.
     *
     * Every value is read defensively: la-module is loaded on surfaces where
     * `window.app` or `window.MARSVET` may not exist, and a heartbeat that
     * throws would stop the session doc updating at all. A field that cannot
     * be resolved is left ABSENT rather than written as 0 — absent is what the
     * dashboard now renders as "—", and a 0 would be the same fabricated
     * number in a new place.
     */
    _liveProgressFields() {
        const out = {};
        try {
            const app = window.app;
            const idx = app && app.currentLocationIndex;
            if (typeof idx === 'number' && isFinite(idx) && idx >= 0) {
                out.currentLocationIndex = idx;
                const locations = app.currentScenario?.locations?.length;
                // The scenario's OWN location count, not a constant. The old constant was a
                // hardcoded 3 when all 14 scenarios ship 2; taking the number
                // from the scenario cannot drift from it.
                const total = (typeof locations === 'number' && locations > 0)
                    ? locations
                    : (window.ResearchConfig?.STATIONS_PER_SESSION || 2);
                out.progressPercentage =
                    Math.min(100, Math.round(((idx + 1) / total) * 100));
            }
        } catch (e) { /* no app on the current surface */ }

        try {
            const f = window.MARSVET;
            if (f && typeof f.calculateInterdependenceScore === 'function') {
                // An idempotent recompute from the framework's own state —
                // the same call exportResearchData makes.
                const score = f.calculateInterdependenceScore();
                if (typeof score === 'number' && isFinite(score)) {
                    out.collaborationMetrics = {
                        interdependenceScore: score,
                        infoSharingEvents: (f.infoSharing?.infoSharingEvents || []).length,
                    };
                    // The score's own denominator. The scorer rescales
                    // it over the components that could be measured, so a
                    // three-component 80 and a four-component 80 are different
                    // measurements wearing the same number. Stamped here so
                    // the distinction survives into the export instead of
                    // living only in a comment.
                    //
                    // Same defensive rule as everything else in _liveProgressFields: a
                    // value that cannot be resolved is left ABSENT, never
                    // written as 0 — a 0 would claim the score came from no
                    // components at all.
                    const parts = f.collaborationMetrics?.interdependenceComponents;
                    if (typeof parts === 'number' && isFinite(parts) && parts > 0) {
                        out.collaborationMetrics.interdependenceComponents = parts;
                    }
                }
            }
        } catch (e) { /* framework not on the current surface */ }

        return out;
    }

    _persistSessionDoc() {
        if (!this.isActive || !this.sessionData) return;
        // Keep the tab's resume record warm on the same heartbeat writes,
        // so a lesson that runs longer than the resume window never ages out
        // mid-station and split itself in two after all.
        this._touchResumableSession();
        try {
            this.sessionData.lastActivityAt = new Date().toISOString();
            Object.assign(this.sessionData, this._liveProgressFields());
            this.saveToLocalStorage();
            if (window.FirebaseService && window.FirebaseService.isInitialized) {
                window.FirebaseService.saveSession(this.sessionData);
                this._sessionDocSaved = { at: Date.now(), print: this._sessionDocPrint() };
            }
        } catch (e) { /* offline — the next heartbeat retries */ }
        // The stamp and the live fields go into the local copy too (the
        // saveToLocalStorage above), which used to be rewritten only by
        // logEvent and so lagged the doc: the localStorage replay then sent
        // the doc an OLDER state, and judged a quietly-read session's age by
        // its last event although the resume record above had been kept warm.
        // With both written here, the copy's lastActivityAt and the resume
        // record's lastSeenAt move together, and syncLocalStorageToFirebase
        // settles a never-ended session exactly when no tab can pick it up
        // again.
    }

    /**
     * The heartbeat, once a minute (LA_SESSION_HEARTBEAT_MS). Writes the doc
     * when what it would write has changed since the last write, or when the
     * keepalive is due — and not at all once nothing has been logged for the
     * resume window: a tab left open on an empty classroom is not a live
     * session, and used to write once a minute all night.
     */
    _sessionHeartbeatTick() {
        if (!this.isActive || !this.sessionData) return;
        const now = Date.now();
        if (now - (this._lastEventAt || 0) >= LA_SESSION_RESUME_MAX_AGE_MS) return;
        const saved = this._sessionDocSaved;
        if (!saved || now - saved.at >= LA_SESSION_KEEPALIVE_MS ||
                saved.print !== this._sessionDocPrint()) {
            this._persistSessionDoc();
        }
    }

    /**
     * What a session-doc write would carry, minus the lastActivityAt stamp
     * (which differs on every write by definition), as one comparable
     * string: two equal prints mean the write would tell the dashboards
     * nothing new.
     */
    _sessionDocPrint() {
        try {
            const doc = Object.assign({}, this.sessionData, this._liveProgressFields());
            delete doc.lastActivityAt;
            return JSON.stringify(doc);
        } catch (e) {
            return null;
        }
    }

    /**
     * A retired session that is picked up again is no longer finished.
     *
     * syncLocalStorageToFirebase uploads a local session for the last time
     * and RETIRES it (la_synced_sessions) once it is finished — as soon as
     * it has an endTime — and never looks at it again. But the unload
     * handler stamps that endTime on every navigation, and the next page
     * resumes the same session, so a retired session kept growing where
     * nothing read it: the events this page logs before FirebaseService has
     * initialised (session_resume, the AR page's hotspot_location_start and
     * ar_overlay_activated) are never sent live and reach Firestore only
     * through that replay. They were lost on most AR round trips on any
     * browser that fired beforeunload — and with pagehide, that is every
     * browser.
     *
     * So it is un-retired, with its high-water mark set to what it holds now:
     * everything stored so far was sent before it was retired, and only what
     * this page adds is the replay's to send.
     */
    _reopenRetiredSession(storedCount) {
        try {
            const retired = safeParseStored('la_synced_sessions', []);
            const at = retired.indexOf(this.sessionId);
            if (at === -1) return;
            localStorage.setItem(`la_synced_count_${this.sessionId}`, String(storedCount));
            retired.splice(at, 1);
            localStorage.setItem('la_synced_sessions', JSON.stringify(retired));
        } catch (e) { /* storage blocked — nothing was retired here either */ }
    }

    /**
     * The uid of the teacher whose class session the student joined
     * (session-join.js writes it to localStorage), or null when the student
     * is working outside any class session. Stamped onto every session and
     * event so firestore.rules can scope teacher reads server-side.
     */
    getOwningTeacherUid() {
        try {
            const j = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
            return (j && j.teacherUid) || null;
        } catch (_) {
            return null;
        }
    }

    /**
     * The team doc id the device belongs to (app.js saveTeamData writes the
     * blob), or null when the student has not been placed in a team.
     *
     * Same source sessionData.teamId is built from, so an event and its
     * session agree — and the same id the teams collection uses, which is
     * what the attention queue matches on. Read fresh rather than only
     * frozen at session start so an event logged after the team-id heal
     * carries the canonical team rather than the one the device left.
     */
    getOwningTeamId() {
        try {
            const j = JSON.parse(localStorage.getItem('marsvet-team') || 'null');
            return (j && j.teamId) || null;
        } catch (_) {
            return null;
        }
    }

    /**
     * The classSessions doc id ('session_<ms>') the student joined, or null
     * outside a class session. Distinct from the LA module's own sessionId.
     */
    getActiveClassSessionId() {
        try {
            const j = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
            return (j && j.sessionId) || null;
        } catch (_) {
            return null;
        }
    }

    getDeviceInfo() {
        return {
            userAgent: navigator.userAgent,
            platform: navigator.platform,
            language: navigator.language,
            screenWidth: window.screen.width,
            screenHeight: window.screen.height,
            touchSupport: 'ontouchstart' in window
        };
    }

    // ==========================================
    // EVENT TRACKING METHODS
    // ==========================================

    /**
     * Track session start with team info
     * trackSessionStart now properly initializes the session
     */
    trackSessionStart(teamName, role, scenarioId, specialization = null, condition = null) {
        // Validate inputs
        if (!teamName || !role) {
            console.warn('LA: Cannot start session without team name and role');
            return;
        }

        // Get condition from ConditionSystem if not provided
        const resolvedCondition = condition ||
            (window.ConditionSystem ? window.ConditionSystem.getCondition() : null);

        // Start a new session (or restart if already active)
        this.startSession(teamName, role, scenarioId, specialization, resolvedCondition);

        // Log condition assignment for research tracking
        if (resolvedCondition) {
            this.logEvent('research_condition', {
                condition: resolvedCondition,
                teamName: teamName,
                role: role,
                scenarioId: scenarioId
            });
        } else {
            console.warn('LA: Session started WITHOUT condition assignment');
        }
    }

    /**
     * Track condition change (if condition is updated mid-session)
     */
    trackConditionChange(newCondition, reason = null) {
        if (!this.isActive) return;

        const previousCondition = this.sessionData?.condition;

        // Update session data
        if (this.sessionData) {
            this.sessionData.condition = newCondition;
        }

        this.logEvent('condition_changed', {
            previousCondition: previousCondition,
            newCondition: newCondition,
            reason: reason
        });
    }

    /**
     * Track station content delivery (RESEARCH CRITICAL)
     * Records what content was shown based on condition
     */
    trackStationContentDelivery(locationIndex, locationName, contentType, condition, role, page) {
        if (!this.isActive) return;

        this.logEvent('station_content_delivered', Object.assign({
            locationIndex,
            locationName,
            contentType, // 'role-specific' or 'shared'
            // The arm, or 'not_assigned'. With no arm, 'shared' content comes
            // from the class's Information setting (app.js
            // _sharedInformation), never from a condition.
            condition,
            // The same fact in the vocabulary the hotspot events use, so one
            // field answers "role-divided or shared" across both families.
            visibility: contentType === 'shared' ? 'shared' : 'role',
            role
        }, (page && typeof page === 'object') ? {
            // Which station page and texts were shown, when the caller says
            // (the seams BRIEF-V3, READING-LOAD and PRESCENE-TEXT-V2 in
            // analytics/export-seams.js): `brief`, `reading` and `text` only.
            ...(page.brief ? { brief: String(page.brief) } : {}),
            ...(page.reading ? { reading: String(page.reading) } : {}),
            ...(page.text != null ? { text: page.text } : {})
        } : {}, {
            timestamp: new Date().toISOString(),
            researchRelevant: true
        }));
    }

    /**
     * Track location navigation
     */
    trackLocationVisit(locationIndex, locationName, scenarioId) {
        if (!this.isActive) return;
        this.logEvent('location_visit', {
            locationIndex,
            locationName,
            scenarioId,
            timestamp: new Date().toISOString()
        });
    }

    /**
     * Track time spent at location
     */
    trackLocationDuration(locationIndex, durationSeconds) {
        if (!this.isActive) return;
        this.logEvent('location_duration', {
            locationIndex,
            durationSeconds
        });
    }

    /**
     * Track content interaction (expand/collapse panels, etc.)
     */
    trackContentInteraction(contentType, action, details = {}) {
        if (!this.isActive) return;
        this.logEvent('content_interaction', {
            contentType, // 'introduction', 'scenario', 'vocabulary', 'info_overlay'
            action, // 'view', 'expand', 'collapse', 'scroll'
            ...details
        });
    }

    // ========================================================================
    // MARS-VET: AR HOTSPOT ANALYTICS
    // ========================================================================
    // The hotspot events make AR load-bearing in the 2x2 design. AR arms produce
    // rich tap-coordinate / tap-order data that paper arms cannot produce.
    // For the paper arms, the same events fire with source='paper_form' so
    // the observation set is comparable but tap geometry is absent, which is
    // the quantitative operationalisation of the AR vs PAPER contrast.
    // ========================================================================

    /**
     * Fired once when a student enters a station and the hotspot set for
     * that location is loaded. Captures denominator for "observation
     * completion rate" in the results analysis.
     */
    logHotspotLocationStart(details = {}) {
        if (!this.isActive) return;
        this.logEvent('hotspot_location_start', {
            locationKey: details.locationKey,
            hotspotCount: details.hotspotCount,
            role: details.role,
            condition: details.condition,
            // 'role' | 'shared': what the student was shown, which for a
            // student with no arm can differ from the AR_ASYM default
            // `condition` carries (class Information setting). Null from a
            // caller that does not say.
            visibility: details.visibility || null,
        });
    }

    /**
     * Fired every time a student taps (or un-taps) a hotspot. The tap event is the
     * primary AR-specific research metric.
     */
    logHotspotTap(details = {}) {
        if (!this.isActive) return;
        this.logEvent('hotspot_tap', {
            locationKey: details.locationKey,
            hotspotId: details.hotspotId,
            marked: details.marked,         // true = now marked, false = unmarked
            order: details.order,            // monotonically increasing per location
            role: details.role,
            condition: details.condition,
            visibility: details.visibility || null,   // 'role' | 'shared'; see hotspot_location_start
            expectedDiagnosis: details.expectedDiagnosis || null,
            source: details.source || 'ar_tap',   // 'ar_tap' | 'paper_form'
        });
    }

    /**
     * Fired once per location when the required hotspot set is fully
     * marked. Used to compute "time-to-observation-complete" alongside
     * the existing time_to_first_input metric.
     */
    logHotspotObservationSet(details = {}) {
        if (!this.isActive) return;
        this.logEvent('hotspot_observation_set', {
            locationKey: details.locationKey,
            totalTapped: details.totalTapped,
            durationMs: details.durationMs,
            role: details.role,
            condition: details.condition,
            visibility: details.visibility || null,   // 'role' | 'shared'; see hotspot_location_start
        });
    }

    /**
     * Fired if a student attempts to submit the writing task with an
     * incomplete observation set. Signals either (a) disengagement, or
     * (b) UX confusion — both actionable for the study.
     */
    logHotspotSubmissionBlocked(details = {}) {
        if (!this.isActive) return;
        this.logEvent('hotspot_submission_blocked', {
            locationKey: details.locationKey,
            markedTotal: details.markedTotal,
            // See logHotspotsAtSubmission: requiredTotal's partner is
            // markedRequired, and the gate itself is judged on the required
            // subset, so the row has to carry it.
            markedRequired: details.markedRequired,
            requiredTotal: details.requiredTotal,
            role: details.role,
            condition: details.condition,
        });
    }

    /**
     * Ties the written output to the observation set at the exact moment
     * of submission. The snapshot is the join key analysts will use to compute
     * per-submission diagnosis accuracy and to correlate AR-usage with
     * written-text quality.
     */
    logHotspotsAtSubmission(details = {}) {
        if (!this.isActive) return;
        this.logEvent('hotspot_submission_snapshot', {
            locationKey: details.locationKey,
            role: details.role,
            condition: details.condition,
            requiredTotal: details.requiredTotal,
            // markedRequired is requiredTotal's partner. Reporting
            // markedTotal against it let a location with optional hotspots
            // read "3 of 2 required"; both ship now, each named for what it
            // counts.
            markedRequired: details.markedRequired,
            markedTotal: details.markedTotal,
            complete: details.complete,
            wordCount: details.wordCount,
            tapSequence: details.tapSequence,
            isAutoSubmit: details.isAutoSubmit,
        });
    }

    /**
     * Track vocabulary engagement
     */
    trackVocabularyInteraction(term, action) {
        if (!this.isActive) return;
        const data = {
            term,
            action // 'tap', 'view', 'audio_play', 'definition_expand'
        };
        // Stamp the station so per-location readers (hints_used in the
        // research exports) can count vocabulary engagement — without it
        // every vocab event failed the locationIndex scoping and the
        // documented "hints + vocabulary" column only ever counted hints.
        // Same defensive resolution _liveProgressFields uses: absent when
        // unresolvable, never a fabricated 0.
        try {
            const idx = window.app && window.app.currentLocationIndex;
            if (typeof idx === 'number' && isFinite(idx) && idx >= 0) {
                data.locationIndex = idx;
            }
        } catch (e) { /* field stays absent */ }
        this.logEvent('vocabulary_interaction', data);
    }

    /**
     * Track audio/TTS usage
     */
    trackAudioEvent(action, contentType, duration = null) {
        if (!this.isActive) return;
        this.logEvent('audio_event', {
            action, // 'play', 'pause', 'complete'
            contentType, // 'scenario', 'vocabulary', 'instruction'
            duration
        });
    }

    /**
     * Track scaffolding level selection
     */
    trackScaffoldingSelection(level, locationIndex) {
        if (!this.isActive) return;
        this.logEvent('scaffolding_selection', {
            level, // 'high', 'medium', 'low'
            locationIndex
        });
    }

    /**
     * RESEARCH ENHANCEMENT: Track scaffolding level for entire session
     * Called once at session start to record the assigned scaffolding level
     */
    trackScaffoldingLevelForSession(level, weekNumber = null) {
        if (!this.isActive) return;

        // Store in session data for easy access
        if (this.sessionData) {
            this.sessionData.scaffoldingLevelPerSession = level;
            // RESEARCH ENHANCEMENT: Store weekNumber as first-class field for repeated-measures
            if (weekNumber !== null) {
                this.sessionData.weekNumber = weekNumber;
            }
        }

        this.logEvent('scaffolding_level_per_session', {
            level, // 'high', 'medium', 'low'
            weekNumber, // 1-6 (for scaffolding progression analysis)
            assignedAt: new Date().toISOString(),
            researchRelevant: true
        });
    }

    /**
     * RESEARCH ENHANCEMENT: Track week number independently
     * Useful when week is known before scaffolding level is assigned
     */
    /**
     * Which intervention week the session belongs to.
     *
     * The same localStorage key app.getCurrentWeek() reads, deliberately: the
     * scenario list a student sees, the scaffolding tier they are given and
     * the research field must all name the same week, and reading a
     * different source would make the record disagree with the lesson.
     *
     * Not read through window.app — la-module also runs on surfaces that do
     * not load app.js, and a session started there needs a week too.
     *
     * Returns null rather than a guess when the key is absent or unusable: a
     * null week is visibly missing in the export, whereas a defaulted 1 is
     * indistinguishable from a real week-1 row.
     * @private
     */
    _currentWeekNumber() {
        try {
            // The app's own resolution first, whenever it is on the current surface.
            // getCurrentWeek() is what decides which scenarios unlock and
            // which scaffolding tier is served, and it carries rules the LA
            // module should not restate — notably that demo mode is week 6.
            if (window.app && typeof window.app.getCurrentWeek === 'function') {
                const w = window.app.getCurrentWeek();
                if (Number.isFinite(w) && w >= 0 && w <= 6) return w;
            }
            const raw = localStorage.getItem('marsvet-current-week');
            // ABSENT MEANS WEEK 1, because that is what getCurrentWeek()
            // means by it: the pointer is only written when the class week
            // CHANGES, so a class sitting on week 1 never writes it at all.
            // Returning null here would have filed every week-1 session as
            // "week unknown" — worse than the scenario-id parse it replaced,
            // and a disagreement between the research record and the lesson
            // the student was actually given.
            if (raw == null) return 1;
            const n = parseInt(raw, 10);
            // 0 is a real week — the training mission — so the bound is 0..6,
            // not a truthiness check. A value outside it is corruption rather
            // than a default, and stays visibly missing.
            return (Number.isFinite(n) && n >= 0 && n <= 6) ? n : null;
        } catch (e) {
            return null;
        }
    }

    /**
     * The class's CEFR level for the session record: the app's own answer
     * where app.js is on the page (getStudentCEFRLevel), else the key it
     * reads, marsvet-class-cefr-level, which app.js _applyClassSettings
     * writes from the hub's class setting. Absent is B1, the class default,
     * because that is the level the student is given; an unusable value is
     * null, visibly missing rather than defaulted.
     * @private
     */
    _currentCefrLevel() {
        const LEVELS = ['A1', 'A2', 'B1', 'B2'];
        try {
            if (window.app && typeof window.app.getStudentCEFRLevel === 'function') {
                const level = window.app.getStudentCEFRLevel();
                if (LEVELS.indexOf(level) !== -1) return level;
            }
            const raw = localStorage.getItem('marsvet-class-cefr-level');
            if (raw == null) return 'B1';
            return LEVELS.indexOf(raw) !== -1 ? raw : null;
        } catch (e) {
            return null;
        }
    }

    trackWeekNumber(weekNumber) {
        if (!this.isActive) return;

        // Store in session data
        if (this.sessionData) {
            this.sessionData.weekNumber = weekNumber;
        }

        this.logEvent('week_number_assigned', {
            weekNumber, // 1-6
            assignedAt: new Date().toISOString(),
            researchRelevant: true
        });
    }

    /**
     * RESEARCH ENHANCEMENT: Track CEFR level for entire session
     * Called once at session start to record the assigned CEFR level
     */
    trackCEFRLevelForSession(cefrLevel, source = 'teacher_assigned') {
        if (!this.isActive) return;

        // Store in session data for easy access
        if (this.sessionData) {
            this.sessionData.cefrLevelPerSession = cefrLevel;
        }

        this.logEvent('cefr_level_per_session', {
            cefrLevel, // 'A1', 'A2', 'B1', 'B2'
            source, // 'teacher_assigned', 'diagnostic', 'system_default'
            assignedAt: new Date().toISOString(),
            researchRelevant: true
        });
    }

    /**
     * RESEARCH ENHANCEMENT: Track actual scaffolding intensity delivered
     * Records what scaffolding was actually shown/used, not just assigned level
     */
    trackScaffoldingIntensityDelivered(locationIndex, intensityData) {
        if (!this.isActive) return;

        const intensity = {
            locationIndex,
            timestamp: new Date().toISOString(),
            // What was shown
            wordBankShown: intensityData.wordBankShown || false,
            sentenceStartersShown: intensityData.sentenceStartersShown || false,
            templateShown: intensityData.templateShown || false,
            checklistShown: intensityData.checklistShown || false,
            examplesShown: intensityData.examplesShown || false,
            hintsShown: intensityData.hintsShown || false,
            // How it was delivered
            scaffoldingMode: intensityData.scaffoldingMode || 'unknown', // 'full', 'collapsed', 'minimal'
            autoExpanded: intensityData.autoExpanded || false,
            userExpanded: intensityData.userExpanded || false,
            // Quantitative measures
            hintsCount: intensityData.hintsCount || 0,
            wordBankTermsCount: intensityData.wordBankTermsCount || 0,
            sentenceStartersCount: intensityData.sentenceStartersCount || 0,
            // The two coupled mechanisms behind it: the week's fade level
            // ('HIGH' | 'LOW') and the class's CEFR level.
            fadeLevel: intensityData.fadeLevel || null,
            cefrLevel: intensityData.cefrLevel || null,
            // Calculate intensity score (0-100)
            intensityScore: this.calculateScaffoldingIntensityScore(intensityData)
        };

        // Add to session data for aggregation
        if (this.sessionData && this.sessionData.scaffoldingIntensityDelivered) {
            const list = this.sessionData.scaffoldingIntensityDelivered;
            list.push(intensity);
            // The session doc keeps the latest 300 (firestore.rules allows
            // 400); every entry is also the event logged just below, so the
            // research record keeps all of them.
            if (list.length > 300) list.splice(0, list.length - 300);
        }

        this.logEvent('scaffolding_intensity_delivered', {
            ...intensity,
            researchRelevant: true
        });

        return intensity;
    }

    /**
     * A student turned one writing support on or off on the writing screen
     * (app.js toggleWritingSupport): 'wordBank', 'sentenceStarters',
     * 'examples' or 'hints'. Carries the week's fade level and the class's
     * CEFR level, the two mechanisms that decided what started shown.
     */
    trackWritingSupportToggled(locationIndex, support, shown, context = {}) {
        if (!this.isActive) return;
        this.logEvent('writing_support_toggled', {
            locationIndex,
            support,
            shown: !!shown,
            fadeLevel: context.fadeLevel || null,
            cefrLevel: context.cefrLevel || null,
            researchRelevant: true
        });
    }

    /**
     * Calculate scaffolding intensity score (0-100)
     * Higher score = more scaffolding delivered
     */
    calculateScaffoldingIntensityScore(data) {
        let score = 0;

        // Each scaffolding element contributes to the score
        if (data.wordBankShown) score += 15;
        if (data.sentenceStartersShown) score += 20;
        if (data.templateShown) score += 25;
        if (data.checklistShown) score += 10;
        if (data.examplesShown) score += 15;
        if (data.hintsShown) score += 15;

        // Mode modifiers
        if (data.scaffoldingMode === 'full') score *= 1.0;
        else if (data.scaffoldingMode === 'collapsed') score *= 0.7;
        else if (data.scaffoldingMode === 'minimal') score *= 0.4;

        // Auto-expanded gives full credit, user-expanded gives partial
        if (data.autoExpanded) score *= 1.0;
        else if (data.userExpanded) score *= 0.8;

        return Math.min(100, Math.round(score));
    }

    /**
     * Get session scaffolding intensity summary
     */
    getScaffoldingIntensitySummary() {
        if (!this.sessionData || !this.sessionData.scaffoldingIntensityDelivered) {
            return null;
        }

        const intensities = this.sessionData.scaffoldingIntensityDelivered;
        if (intensities.length === 0) return null;

        const avgIntensity = intensities.reduce((sum, i) => sum + i.intensityScore, 0) / intensities.length;

        return {
            assignedLevel: this.sessionData.scaffoldingLevelPerSession,
            locationCount: intensities.length,
            avgIntensityScore: Math.round(avgIntensity * 100) / 100,
            minIntensityScore: Math.min(...intensities.map(i => i.intensityScore)),
            maxIntensityScore: Math.max(...intensities.map(i => i.intensityScore)),
            wordBankUsageRate: intensities.filter(i => i.wordBankShown).length / intensities.length,
            templateUsageRate: intensities.filter(i => i.templateShown).length / intensities.length,
            hintsUsageRate: intensities.filter(i => i.hintsShown).length / intensities.length,
            userExpandedRate: intensities.filter(i => i.userExpanded).length / intensities.length
        };
    }

    /**
     * Track writing task engagement
     */
    trackWritingEvent(action, details = {}) {
        if (!this.isActive) return;
        this.logEvent('writing_event', {
            action, // 'start', 'typing', 'pause', 'save_draft', 'submit'
            ...details
        });
    }

    /**
     * Track writing progress (called periodically during writing)
     */
    trackWritingProgress(locationIndex, characterCount, wordCount) {
        if (!this.isActive) return;
        this.logEvent('writing_progress', {
            locationIndex,
            characterCount,
            wordCount,
            timestamp: new Date().toISOString()
        });
    }

    /**
     * Track writing submission - stores actual response text for qualitative analysis
     * Automatically includes professional vocabulary metrics for research
     */
    trackWritingSubmission(locationIndex, response, wordCount, timeSpentSeconds, additionalMetrics = {}) {
        if (!this.isActive) return;

        // Analyze professional vocabulary on the STUDENT-TYPED text when the
        // caller provides it (additionalMetrics.userText). The serialized
        // structured template carries the vocabulary terms in its own labels,
        // so analyzing the full `response` credited vocabulary and inflated
        // type-token/word metrics for text the team never wrote.
        const vocabSource = (typeof additionalMetrics.userText === 'string')
            ? additionalMetrics.userText
            : response;
        const vocabMetrics = this.analyzeVocabulary(vocabSource);

        this.logEvent('writing_submission', {
            locationIndex,
            responseText: response, // Store actual text for qualitative analysis
            responseLength: response.length,
            wordCount,
            timeSpentSeconds,
            // Professional vocabulary metrics (real-time analysis)
            professionalVocabCount: vocabMetrics.professionalVocabCount,
            professionalVocabRatio: vocabMetrics.professionalVocabRatio,
            professionalTermsUsed: vocabMetrics.professionalTermsUsed,
            typeTokenRatio: vocabMetrics.typeTokenRatio,
            avgWordLength: vocabMetrics.avgWordLength,
            uniqueWords: vocabMetrics.uniqueWords,
            // Additional metrics for research
            ...additionalMetrics
        });

        return vocabMetrics;
    }

    /**
     * Track time to first input (task comprehension/hesitation)
     */
    trackTimeToFirstInput(locationIndex, timeToFirstInputMs, taskType) {
        if (!this.isActive) return;
        this.logEvent('time_to_first_input', {
            locationIndex,
            timeToFirstInputMs,
            timeToFirstInputSec: Math.round(timeToFirstInputMs / 1000),
            taskType
        });
    }

    /**
     * Track text changes (mobile-friendly revision tracking)
     * Detects rapid text additions (possible paste) and deletions
     */
    trackTextChange(locationIndex, changeType, details = {}) {
        if (!this.isActive) return;
        this.logEvent('text_change', {
            locationIndex,
            changeType, // 'addition', 'deletion', 'rapid_addition' (possible paste)
            ...details
        });
    }

    /**
     * Track reading time vs writing time
     */
    trackTaskPhaseTime(locationIndex, phase, durationSeconds) {
        if (!this.isActive) return;
        this.logEvent('task_phase_time', {
            locationIndex,
            phase, // 'reading', 'writing', 'reviewing'
            durationSeconds
        });
    }

    /**
     * Track hint/help button usage
     */
    trackHintUsage(locationIndex, hintType, hintContent = null) {
        if (!this.isActive) return;
        this.logEvent('hint_usage', {
            locationIndex,
            hintType, // 'sentence_starter', 'word_bank', 'scaffold_hint'
            hintContent: hintContent ? hintContent.substring(0, 100) : null
        });
    }

    /**
     * Track a tick on the writing task's checklist. A tick is the student
     * checking their own text, not a request for help, so it has its own
     * event and never feeds hints_used.
     */
    trackChecklistTick(locationIndex, itemIndex, checked) {
        if (!this.isActive) return;
        this.logEvent('checklist_tick', {
            locationIndex,
            itemIndex,
            checked: !!checked
        });
    }

    /**
     * Track collaborative interactions (role-specific actions)
     */
    trackCollaborativeAction(role, action, details = {}) {
        if (!this.isActive) return;
        this.logEvent('collaborative_action', {
            role,
            action,
            ...details
        });
    }

    // ==========================================
    // PROFESSIONAL VOCABULARY ANALYSIS (Real-time)
    // ==========================================

    /**
     * Resolve the professional-vocabulary term list for a given sector.
     *
     * The authoritative per-sector wordlists are the target terms declared in
     * js/vocab-spec.json (exposed as window.__vocabSpec). Each entry in
     * `location-targets` is prefixed by sector ('hvac-…' for HVAC &
     * Refrigeration, 'tourism-…' for Tourism), and each slug resolves through
     * `dict` to its English surface form. The English forms are returned
     * lowercased so they can be matched against tokenised learner text;
     * multi-word terms (e.g. "service panel", "place setting") are preserved
     * as phrases and matched separately from single tokens.
     *
     * @param {string} specialization - 'hvac-refrigeration' or 'tourism'
     * @returns {{single: Set<string>, phrases: string[]}|null} term sets, or
     *          null if the spec is unavailable (caller falls back to legacy).
     */
    _getSectorVocabulary(specialization) {
        if (!specialization) return null;

        // Map the canonical specialization id to the location-targets prefix.
        const prefix = specialization === 'tourism' ? 'tourism-'
            : (specialization === 'hvac-refrigeration' ? 'hvac-' : null);
        if (!prefix) return null;

        if (this._sectorVocabCache[specialization]) {
            return this._sectorVocabCache[specialization];
        }

        const spec = (typeof window !== 'undefined') ? window.__vocabSpec : null;
        if (!spec || !spec.dict || !spec['location-targets']) return null;

        // Gather the unique slugs targeted by the sector's locations.
        const slugs = new Set();
        for (const key of Object.keys(spec['location-targets'])) {
            if (key.indexOf(prefix) === 0) {
                (spec['location-targets'][key] || []).forEach(s => slugs.add(s));
            }
        }
        if (slugs.size === 0) return null;

        // Resolve slugs to English surface forms; split single words from
        // multi-word phrases so each can be matched appropriately.
        const single = new Set();
        const phrases = [];
        slugs.forEach(slug => {
            const entry = spec.dict[slug];
            const surface = (entry && entry.en ? entry.en : slug).toLowerCase().trim();
            if (!surface) return;
            // Normalise as the learner text is: "check-in" → "check in", "(pms)" → "pms".
            const normalised = surface.replace(/-/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
            if (normalised.indexOf(' ') >= 0) {
                phrases.push(normalised);
            } else {
                single.add(normalised);
            }
        });

        const result = { single, phrases };
        this._sectorVocabCache[specialization] = result;
        return result;
    }

    /**
     * Analyze text for professional vocabulary usage.
     *
     * professionalVocabRatio is computed against the sector-specific
     * professional wordlist (MARS-VET Paper 2, §2.4): HVAC & Refrigeration
     * submissions are scored against the HVAC terms and Tourism submissions
     * against the Tourism terms. The sector is taken from the active session
     * (sessionData.specialization) or may be passed explicitly. When no sector
     * is resolvable and the spec is unavailable, the legacy generic list is
     * used as a fallback so the metric never crashes.
     *
     * @param {string} text - Text to analyze
     * @param {string} [specialization] - sector override; defaults to the
     *        active session's specialization
     * @returns {Object} Vocabulary metrics
     */
    analyzeVocabulary(text, specialization = null) {
        const empty = {
            wordCount: 0,
            uniqueWords: 0,
            typeTokenRatio: 0,
            avgWordLength: 0,
            professionalVocabCount: 0,
            professionalVocabRatio: 0,
            professionalTermsUsed: []
        };
        if (!text || typeof text !== 'string') return { ...empty };

        // Tokenize (simple word split matching Python's regex: \b[a-zA-Z]+\b)
        const words = text.toLowerCase().match(/\b[a-z]+\b/g) || [];
        if (words.length === 0) return { ...empty };

        // Count unique words
        const uniqueWords = new Set(words);
        const typeTokenRatio = uniqueWords.size / words.length;

        // Average word length
        const avgWordLength = words.reduce((sum, w) => sum + w.length, 0) / words.length;

        // Resolve the sector wordlist; fall back to the legacy generic set
        // only when no sector list is available.
        const sector = specialization ||
            (this.sessionData && this.sessionData.specialization) || null;
        const sectorVocab = this._getSectorVocabulary(sector);

        const professionalTermsUsed = [];
        let professionalVocabCount = 0;

        if (sectorVocab) {
            // Multi-word phrases first, longest first, on the normalised text
            // (hyphens → spaces, so "check-in"/"check in" both match). A match
            // uses up its words, so "refrigerant charge" is not counted again
            // as "refrigerant", nor "check-in time" as "check-in".
            const tokens = text.toLowerCase().replace(/-/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
            const taken = tokens.map(() => false);
            const phraseHits = {};
            sectorVocab.phrases.map(p => p.split(' ')).sort((x, y) => y.length - x.length).forEach(parts => {
                let hits = 0;
                for (let i = 0; i + parts.length <= tokens.length; i++) {
                    if (parts.every((part, k) => !taken[i + k] && tokens[i + k] === part)) {
                        hits++;
                        parts.forEach((_, k) => { taken[i + k] = true; });
                        i += parts.length - 1;
                    }
                }
                phraseHits[parts.join(' ')] = hits;
            });
            const takenCount = {};
            tokens.forEach((t, i) => { if (taken[i]) takenCount[t] = (takenCount[t] || 0) + 1; });
            // Single-token terms: count the occurrences no phrase used up.
            sectorVocab.single.forEach(term => {
                const hits = Math.max(0, words.filter(w => w === term).length - (takenCount[term] || 0));
                if (hits > 0) {
                    professionalVocabCount += hits;
                    professionalTermsUsed.push(term);
                }
            });
            sectorVocab.phrases.forEach(phrase => {
                const hits = phraseHits[phrase] || 0;
                if (hits > 0) {
                    professionalVocabCount += hits;
                    professionalTermsUsed.push(phrase);
                }
            });
        } else {
            // Legacy fallback: generic single-token hospitality-register set.
            const fb = this.fallbackProfessionalVocabulary;
            professionalVocabCount = words.filter(w => fb.has(w)).length;
            [...uniqueWords].forEach(w => { if (fb.has(w)) professionalTermsUsed.push(w); });
        }

        const professionalVocabRatio = professionalVocabCount / words.length;

        return {
            wordCount: words.length,
            uniqueWords: uniqueWords.size,
            typeTokenRatio: Math.round(typeTokenRatio * 10000) / 10000,
            avgWordLength: Math.round(avgWordLength * 100) / 100,
            professionalVocabCount,
            professionalVocabRatio: Math.round(professionalVocabRatio * 10000) / 10000,
            professionalTermsUsed
        };
    }

    /**
     * Track professional vocabulary usage in writing (called during writing progress)
     * Provides real-time vocabulary metrics for research
     */
    trackProfessionalVocabulary(locationIndex, text) {
        if (!this.isActive) return null;

        const metrics = this.analyzeVocabulary(text);

        this.logEvent('professional_vocabulary', {
            locationIndex,
            ...metrics,
            timestamp: new Date().toISOString()
        });

        return metrics;
    }

    // ==========================================
    // CASES FRAMEWORK RESEARCH EVENTS
    // ==========================================

    /**
     * Track CASES-specific research events
     * The CASES events are designed to answer specific research questions
     */
    trackCASESEvent(eventType, data) {
        if (!this.isActive) return;
        this.logEvent(`cases_${eventType}`, {
            ...data,
            casesVersion: '1.0.0'
        });
    }

    /**
     * Track information sharing event (RQ1: Information Asymmetry)
     */
    trackInfoSharing(role, method, infoId, locationIndex) {
        this.trackCASESEvent('info_sharing', {
            role,
            method, // 'described_it', 'showed_them', 'read_aloud'
            infoId,
            locationIndex,
            researchQuestion: 'RQ1'
        });
    }

    /**
     * Track turn-taking in collaborative writing (RQ2: Collaboration Patterns)
     */
    trackTurnTaking(role, action, details = {}) {
        this.trackCASESEvent('turn_taking', {
            role,
            action, // 'typing', 'suggesting', 'approving', 'correcting'
            ...details,
            researchQuestion: 'RQ2'
        });
    }

    /**
     * Track information integration validation (RQ2: Integration Quality)
     */
    trackIntegrationValidation(locationIndex, score, missingElements, feedback) {
        this.trackCASESEvent('integration_validation', {
            locationIndex,
            score,
            missingElements,
            feedbackCount: feedback.length,
            researchQuestion: 'RQ2'
        });
    }

    /**
     * Track spatial movement between AR locations (RQ3: Spatial Engagement)
     */
    trackSpatialMovement(fromIndex, toIndex, method, markerUsed = false) {
        this.trackCASESEvent('spatial_movement', {
            fromIndex,
            toIndex,
            method, // 'sequential', 'marker_scan', 'qr_code', 'jump'
            markerUsed,
            researchQuestion: 'RQ3'
        });
    }

    /**
     * Track narrative branching decisions
     */
    trackNarrativeBranch(decisionId, selectedOption, consequence, discussionTime) {
        this.trackCASESEvent('narrative_branch', {
            decisionId,
            selectedOption,
            consequence,
            discussionTimeSeconds: discussionTime
        });
    }

    /**
     * RESEARCH ENHANCEMENT: Track decision with full voting/consensus metadata
     * trackDecisionWithConsensus provides comprehensive decision point analytics for research
     */
    trackDecisionWithConsensus(decisionData) {
        if (!this.isActive) return;

        this.logEvent('decision_made', {
            decisionId: decisionData.decisionId,
            locationIndex: decisionData.locationIndex,
            selectedOption: decisionData.selectedOption,
            optionPoints: decisionData.points,
            isOptimal: decisionData.isOptimal,
            // Carried so the exports can drop unscored deliberations from the
            // optimal-rate denominator instead of counting them as misses.
            reflection: decisionData.reflection,
            // Timing metrics
            discussionDurationSeconds: decisionData.discussionDurationSeconds,
            timeToDecideSeconds: decisionData.timeToDecideSeconds,
            // The discuss window the decision ran under: 30 s by default, 10
            // to 60 s when the class sets its own. Absent on events logged
            // before the setting existed, which all ran under 30 s.
            discussionWindowSeconds: decisionData.discussionWindowSeconds,
            // Consensus metrics
            consensusReached: decisionData.consensusReached,
            isUnanimous: decisionData.isUnanimous,
            isMajority: decisionData.isMajority,
            timeToConsensusSeconds: decisionData.timeToConsensusSeconds,
            // Voting pattern
            votingPattern: decisionData.votingPattern, // {role: optionId, ...}
            voteCounts: decisionData.voteCounts, // {optionId: count, ...}
            // The denominator. logEvent's allowlist drops anything not
            // named here, so without expectedVotes the exported consensus columns carry
            // no way to reconstruct how many voters they were judged against.
            expectedVotes: decisionData.expectedVotes,
            totalVotes: decisionData.totalVotes,
            dissenterRoles: decisionData.dissenterRoles,
            // The tiebreak escape hatch. On a tie, checkConsensus picks
            // the "winner" by sorting the tied option ids, which is arbitrary
            // — so an analysis has to be able to exclude those rows.
            // decision-system already passes the tie flags; the
            // allowlist silently dropped them, leaving an arbitrary pick
            // indistinguishable from a real majority in the exported record.
            isTie: decisionData.isTie,
            tiedOptions: decisionData.tiedOptions,
            // Research flags
            researchRelevant: true,
            casesResearchQuestion: 'RQ2' // Collaboration patterns
        });
    }

    /**
     * RESEARCH ENHANCEMENT: Track individual vote during decision discussion
     */
    trackDecisionVote(decisionId, role, optionId, isVoteChange = false) {
        if (!this.isActive) return;

        this.logEvent('decision_vote', {
            decisionId,
            role,
            optionId,
            isVoteChange,
            timestamp: new Date().toISOString(),
            researchRelevant: true
        });
    }

    /**
     * RESEARCH ENHANCEMENT: Track consensus event (when consensus is reached)
     */
    trackConsensusReached(decisionId, consensusData) {
        if (!this.isActive) return;

        this.logEvent('consensus_reached', {
            decisionId,
            winningOption: consensusData.winningOption,
            isUnanimous: consensusData.isUnanimous,
            isMajority: consensusData.isMajority,
            timeToConsensusSeconds: consensusData.timeToConsensusSeconds,
            totalVotes: consensusData.totalVotes,
            voteCounts: consensusData.voteCounts,
            researchRelevant: true
        });
    }

    /**
     * Track role-differentiated AR content view
     */
    trackRoleDifferentiatedView(role, locationIndex, contentType, arLayerViewed) {
        this.trackCASESEvent('role_ar_view', {
            role,
            locationIndex,
            contentType,
            arLayerViewed,
            researchQuestion: 'RQ1'
        });
    }

    /**
     * Track navigation patterns
     */
    trackNavigation(from, to, action) {
        if (!this.isActive) return;
        this.logEvent('navigation', {
            from,
            to,
            action // 'next', 'previous', 'jump', 'qr_scan'
        });
    }

    // ==========================================
    // CEFR DRAMA MANAGER EVENTS
    // ==========================================

    /**
     * Pseudonymise a student email/ID for analytics events.
     *
     * Every caller below passes a teacher-typed EMAIL ADDRESS, and the method
     * used to `return translate(identifier)` (or, with no module, the
     * identifier itself). translate() handed back anything it could not map,
     * so an email address could be persisted to Firestore in a field named
     * `studentId`. That is worse than a CSV column: it is written server-side
     * under a name that reads as already-pseudonymised, and the erasure
     * cascade queries by S###, so it would never be found again.
     *
     * A value that cannot be resolved to a pseudonym is now folded to the same
     * opaque local key the kiosk pages use, which keeps rows for one student
     * joinable without carrying their address. If even that is unavailable the
     * event goes out with no student id rather than with an email.
     *
     * @param {string} identifier - Email or student ID
     * @returns {string|null} A pseudonym, an opaque key, or null
     */
    _pseudonymiseStudentId(identifier) {
        if (!identifier) return identifier;
        if (window.PseudonymisedIds) {
            const translated = window.PseudonymisedIds.translate(identifier);
            if (translated) return translated;
            if (typeof window.PseudonymisedIds.opaqueLocalKey === 'function') {
                return window.PseudonymisedIds.opaqueLocalKey(identifier) || null;
            }
        }
        return null;
    }

    /**
     * Track when a teacher sets a student's CEFR level
     */
    trackCEFRLevelSet(studentEmail, cefrLevel, setBy, teacherId = null) {
        if (!this.isActive) return;
        this.logEvent('cefr_level_set', {
            studentId: this._pseudonymiseStudentId(studentEmail),
            cefrLevel,
            setBy, // 'teacher' or 'diagnostic'
            teacherId
        });
    }

    /**
     * Track when a diagnostic quiz is completed
     */
    trackCEFRDiagnosticCompleted(studentEmail, quizId, score, suggestedLevel, totalQuestions, correctAnswers, timeSpent) {
        if (!this.isActive) return;
        this.logEvent('cefr_diagnostic_completed', {
            studentId: this._pseudonymiseStudentId(studentEmail),
            quizId,
            score,
            suggestedLevel,
            totalQuestions,
            correctAnswers,
            timeSpentSeconds: timeSpent
        });
    }

    /**
     * Track when the system generates a level adjustment suggestion
     */
    trackCEFRSuggestionGenerated(studentEmail, currentLevel, suggestedLevel, reason, evidence, confidence) {
        if (!this.isActive) return;
        this.logEvent('cefr_suggestion_generated', {
            studentId: this._pseudonymiseStudentId(studentEmail),
            currentLevel,
            suggestedLevel,
            reason, // 'scaffolding_usage', 'hint_frequency', 'time_on_task', 'task_completion', 'low_challenge'
            evidence,
            confidence
        });
    }

    /**
     * Track when a teacher accepts a level adjustment suggestion
     */
    trackCEFRSuggestionAccepted(studentEmail, suggestionId, newLevel, teacherId = null) {
        if (!this.isActive) return;
        this.logEvent('cefr_suggestion_accepted', {
            studentId: this._pseudonymiseStudentId(studentEmail),
            suggestionId,
            newLevel,
            teacherId
        });
    }

    /**
     * Track when a teacher dismisses a level adjustment suggestion
     */
    trackCEFRSuggestionDismissed(studentEmail, suggestionId, reason = null, teacherId = null) {
        if (!this.isActive) return;
        this.logEvent('cefr_suggestion_dismissed', {
            studentId: this._pseudonymiseStudentId(studentEmail),
            suggestionId,
            dismissReason: reason,
            teacherId
        });
    }

    /**
     * Track content adaptation applied to a task/location
     */
    trackCEFRContentAdapted(locationIndex, cefrLevel, adaptations = {}) {
        if (!this.isActive) return;
        this.logEvent('cefr_content_adapted', {
            locationIndex,
            cefrLevel,
            adaptations: {
                scaffoldingMode: adaptations.scaffoldingMode,
                vocabularyLevel: adaptations.vocabularyLevel,
                readingTimeMultiplier: adaptations.readingTimeMultiplier,
                decisionPointsReduction: adaptations.decisionPointsReduction,
                ...adaptations
            }
        });
    }

    /**
     * Track when adaptive CEFR mode is toggled on/off
     */
    trackCEFRModeToggled(enabled, teacherId = null) {
        if (!this.isActive) return;
        this.logEvent('cefr_mode_toggled', {
            enabled,
            teacherId
        });
    }

    /**
     * Track when autonomous CEFR adjustment mode is toggled
     * Autonomous mode auto-applies level changes without teacher approval
     */
    trackCEFRAutonomousModeToggled(enabled, confidenceThreshold = 0.6, teacherId = null) {
        if (!this.isActive) return;
        this.logEvent('cefr_autonomous_mode_toggled', {
            enabled,
            confidenceThreshold,
            teacherId
        });
    }

    /**
     * Track when autonomous mode automatically applies a level adjustment
     */
    trackCEFRAutoAdjustmentApplied(email, previousLevel, newLevel, confidence, reason, evidence) {
        if (!this.isActive) return;
        this.logEvent('cefr_auto_adjustment_applied', {
            studentId: this._pseudonymiseStudentId(email),
            previousLevel,
            newLevel,
            confidence,
            reason,
            evidence,
            appliedBy: 'autonomous_system'
        });
    }

    /**
     * Track session-wide CEFR override
     */
    trackCEFRSessionOverride(level, teacherId = null) {
        if (!this.isActive) return;
        this.logEvent('cefr_session_override', {
            level,
            teacherId
        });
    }

    /**
     * Track scaffolding interaction for CEFR engagement tracking
     */
    trackCEFRScaffoldingUsage(locationIndex, scaffoldingMode, expanded, interactionType) {
        if (!this.isActive) return;
        this.logEvent('cefr_scaffolding_usage', {
            locationIndex,
            scaffoldingMode, // 'full', 'collapsed', 'minimal'
            expanded, // boolean - did student expand collapsed scaffolding?
            interactionType // 'viewed', 'expanded', 'collapsed', 'hint_requested'
        });
    }

    /**
     * Track engagement metrics for CEFR adjustment analysis
     */
    trackCEFREngagementMetrics(sessionId, scenarioId, metrics = {}) {
        if (!this.isActive) return;
        this.logEvent('cefr_engagement_metrics', {
            sessionId,
            scenarioId,
            scaffoldingLevel: metrics.scaffoldingLevel,
            scaffoldingUsed: metrics.scaffoldingUsed,
            hintsRequested: metrics.hintsRequested,
            timeOnTask: metrics.timeOnTask,
            expectedTime: metrics.expectedTime,
            taskCompleted: metrics.taskCompleted,
            vocabularyLookups: metrics.vocabularyLookups,
            contentReReads: metrics.contentReReads
        });
    }

    /**
     * Track scenario completion
     */
    trackScenarioCompletion(scenarioId, totalTimeSeconds, locationsCompleted) {
        if (!this.isActive) return;
        this.logEvent('scenario_completion', {
            scenarioId,
            totalTimeSeconds,
            locationsCompleted
        });
    }

    // ==========================================
    // CORE LOGGING
    // ==========================================

    logEvent(eventType, data) {
        // Safety net: never log events when analytics is inactive (guest mode)
        if (!this.isActive) {
            return;
        }

        // Session over (ar-session-guard, AR surface): activity after the
        // window closed must not be recorded as in-session research data.
        if (window.MARSVET_SESSION_OVER === true) {
            return;
        }

        // Safety net: never log events with a legacy-format participant ID.
        // If somehow a legacy ID slipped through, mint a spec-format one first.
        if (window.PseudonymisedIds &&
            (!this.participantId || !window.PseudonymisedIds.isSpecFormat(this.participantId))) {
            const minted = this.ensurePseudonymisedId();
            if (!minted) {
                console.warn('LA: Refusing to log event — no spec-format participant ID available');
                return;
            }
        }

        const event = {
            eventId: this.generateEventId(),
            sessionId: this.sessionId,
            participantId: this.participantId,
            // Same ownership stamp as sessionData — prefer the value frozen
            // at session start so a mid-session class change can't split one
            // session's events across two teachers.
            teacherUid: (this.sessionData && this.sessionData.teacherUid) ||
                this.getOwningTeacherUid(),
            // The teacher-side class session ('session_<ms>' doc in
            // classSessions, stored by session-join.js) is a DIFFERENT
            // namespace from the LA module's own 'sess_*' sessionId. Stamping
            // it here lets class-scoped queries (e.g. hub grading) join
            // events without guessing across the two id spaces.
            classSessionId: this.getActiveClassSessionId(),
            // The team the event belongs to.
            //
            // Nothing carried a team id, at the top level or inside `data`.
            // The teacher hub's attention queue subscribes to `events` and
            // does `if (!teamId) return;` on every doc, so its recentEvents
            // cache was ALWAYS EMPTY. Every fully-joined team therefore fell
            // back to session.startTime and collected a false "stuck at the
            // same location" card ten minutes into a healthy lesson, while a
            // team with an empty slot was skipped by the no-events branch and
            // could never be flagged when it genuinely was stuck.
            //
            // Stamped here rather than joined downstream because it is the
            // same kind of ownership stamp as teacherUid and classSessionId
            // directly above, resolved from the same place, and the queue
            // only ever looks at the last HOUR — so a writer-side fix is
            // fully effective the moment it ships.
            teamId: (this.sessionData && this.sessionData.teamId) ||
                this.getOwningTeamId(),
            eventType,
            timestamp: this._nextEventTimestamp(),
            data
        };

        this.events.push(event);
        this._lastEventAt = Date.now();
        this.saveToLocalStorage();

        // Sync to Firebase if available.
        //
        // And REMEMBER that it landed. logEvent is one of two writers for
        // the same event: the append above puts it in the localStorage array
        // that syncLocalStorageToFirebase replays on the next page load, and
        // nothing told that replay the copy was already sent. Event docs get
        // random ids, so the replay minted a second document for every event
        // logged since the previous load — measured on the emulator as a
        // rashomon_sharing row appearing after an AR round trip in which the
        // student pressed nothing. Marking the object (not an index) keeps it
        // correct through the quota truncation in saveToLocalStorage, which
        // reslices the array.
        if (window.FirebaseService && window.FirebaseService.isInitialized) {
            Promise.resolve(window.FirebaseService.saveEvent(event))
                .then((ok) => {
                    if (ok !== true || event._synced) return;
                    event._synced = true;
                    // The array holds the same object, so one re-save
                    // persists the flag. A write that FAILED is deliberately
                    // left unflagged: it is already in the offline queue, and
                    // the replay is its second chance.
                    this.saveToLocalStorage();
                })
                .catch(() => { /* unflagged means it will be retried */ });
        }

        // A collaboration event means the live fields the orchestration
        // dashboard reads (collaborationMetrics.interdependenceScore /
        // infoSharingEvents via _liveProgressFields) may just have changed.
        // The only other writer is the heartbeat, and a page-session
        // routinely ends sooner — so the still-open session doc the
        // dashboard's endTime==null listener watches kept the score it was
        // born with: 0. Refresh the doc when the state moves, not just on the
        // clock — and only when it did move: a cases_* event that leaves the
        // doc as it was costs no write.
        if (typeof eventType === 'string' && eventType.indexOf('cases_') === 0) {
            try {
                const saved = this._sessionDocSaved;
                if (!saved || saved.print !== this._sessionDocPrint()) this._persistSessionDoc();
            } catch (e) { /* non-fatal */ }
        }

        // Emit custom event for real-time dashboard updates
        window.dispatchEvent(new CustomEvent('la-event', { detail: event }));

        // The TYPE, not the payload. `data` for a writing_submission is
        // the student's full responseText, stored verbatim "for qualitative
        // analysis", and the log line printed it to the browser console on a shared
        // classroom tablet on every submit — where the next team to pick up
        // the device can read it, and where any screen recording of a lesson
        // captures it. The consent students gave covers the research record,
        // not a console transcript. Everything a reader needs to follow the
        // stream is still here; the content of the record is in the record.
        console.log('LA Event:', eventType);
    }

    generateEventId() {
        return 'evt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
    }

    /**
     * The event's timestamp: now, or one millisecond past the session's
     * previous event when the two would otherwise share a millisecond.
     *
     * Events logged in one burst (session_start and research_condition, a
     * writing submission and its consensus) used to carry the SAME
     * timestamp. The dashboard reads a session's newer events from the
     * newest timestamp it holds, exclusively (firebase-service.js
     * _readSessionEvents), so a sibling sharing that millisecond that landed
     * a moment after the read would never be read on that page; and its own
     * merge keys events by timestamp + type, so two same-type events in one
     * millisecond collapsed into one. Strictly increasing timestamps within a
     * session make both exact, and keep the burst in the order it was logged.
     *
     * Bounded: only a clock that is at most a second behind the previous
     * event is nudged (a burst, or a small clock correction); a clock moved
     * back further keeps its own time rather than squeezing everything after
     * it into milliseconds.
     */
    _nextEventTimestamp() {
        let ms = Date.now();
        const prev = this.events.length
            ? Date.parse(this.events[this.events.length - 1] && this.events[this.events.length - 1].timestamp)
            : NaN;
        if (isFinite(prev) && ms <= prev && prev - ms < 1000) ms = prev + 1;
        return new Date(ms).toISOString();
    }

    hashString(str) {
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            const char = str.charCodeAt(i);
            hash = ((hash << 5) - hash) + char;
            hash = hash & hash;
        }
        return 'hash_' + Math.abs(hash).toString(16);
    }

    // ==========================================
    // DATA PERSISTENCE
    // ==========================================

    /**
     * saveToLocalStorage() used to call localStorage.setItem unguarded.
     *
     * logEvent() calls it on every event, and logEvent has 41 callers outside
     * la-module, many of them not wrapped in try/catch. So on a device with
     * a full localStorage the QuotaExceededError did not merely lose one
     * event: it propagated out of whatever was mid-render and took the screen
     * down with it. A student with a full phone lost the app, not just the
     * telemetry.
     *
     * Degrades in steps rather than giving up at the first throw, because
     * "all telemetry stops forever" is the other half of the problem:
     *
     *   1. write normally
     *   2. on quota failure, drop the OLDEST events from the CURRENT session and
     *      retry — recent events are the ones a teacher is watching
     *   3. still failing: write session metadata with no events at all, so
     *      the session is at least known to exist
     *   4. still failing: give up for the current call and try again on the next
     *      event — a later delete elsewhere may free room
     *
     * Deliberately never prunes OTHER sessions. They may hold events that
     * were never uploaded, and destroying someone else's un-flushed data to
     * make room for ours is the mistake the ordering exists to avoid.
     *
     * `_truncated` is stamped on the session whenever events were dropped, so
     * an analysis that reads the device does not mistake a trimmed session
     * for a short one.
     */
    saveToLocalStorage() {
        const key = `la_session_${this.sessionId}`;
        const write = (events, truncated) => {
            const session = truncated
                ? Object.assign({}, this.sessionData, { _truncated: true })
                : this.sessionData;
            localStorage.setItem(key, JSON.stringify({ session, events }));
        };

        try {
            write(this.events, false);
        } catch (e) {
            if (!this._isQuotaError(e)) { this._warnStorage(e); return; }
            // Step 2 — halve repeatedly and keep the newest that fit. A fixed
            // pair of attempts (a quarter, an eighth) saves NOTHING on a
            // device where only a handful of events fit; halving down to one
            // keeps whatever the device can still hold.
            let saved = false;
            for (let keep = Math.floor(this.events.length / 2); keep >= 1; keep = Math.floor(keep / 2)) {
                try { write(this.events.slice(-keep), true); saved = true; break; }
                catch (inner) { if (!this._isQuotaError(inner)) { this._warnStorage(inner); return; } }
            }
            if (!saved) {
                // Step 3 — metadata only.
                try { write([], true); saved = true; }
                catch (inner) { this._warnStorage(inner); return; }
            }
            if (saved && !this._quotaWarned) {
                this._quotaWarned = true;
                console.warn('[LA] Device storage is full — older events for this ' +
                             'session were dropped so the app can keep running.');
            }
        }

        // Also maintain index of all sessions. Guarded separately: losing the
        // index is survivable, and a corrupt value here must not throw either.
        try {
            let sessions = [];
            try {
                const raw = localStorage.getItem('la_sessions');
                const parsed = raw ? JSON.parse(raw) : [];
                if (Array.isArray(parsed)) sessions = parsed;
            } catch (parseErr) {
                // Corrupt index — rebuild from the current session rather than throw.
                sessions = [];
            }
            if (!sessions.includes(this.sessionId)) {
                sessions.push(this.sessionId);
                localStorage.setItem('la_sessions', JSON.stringify(sessions));
            }
        } catch (e) {
            this._warnStorage(e);
        }
    }

    /**
     * Quota errors differ by browser: Chrome/Firefox use the DOMException name,
     * Safari historically threw code 22, and private-mode Safari used 1014.
     * @private
     */
    _isQuotaError(e) {
        if (!e) return false;
        return e.name === 'QuotaExceededError'
            || e.name === 'NS_ERROR_DOM_QUOTA_REACHED'
            || e.code === 22 || e.code === 1014;
    }

    /** @private */
    _warnStorage(e) {
        if (this._storageWarned) return;
        this._storageWarned = true;
        console.warn('[LA] Could not persist analytics to local storage:', e && e.message);
    }

    endSession() {
        if (!this.isActive || !this.sessionData) {
            return; // No active session to end
        }

        this.sessionData.endTime = new Date().toISOString();
        // The FINAL write must carry the same live progress/collaboration
        // fields the heartbeat stamps (_liveProgressFields). It never
        // did — and the heartbeat writes minutes apart, while a page-session
        // routinely ends in seconds (every ar-screen → scene-viewer → report
        // navigation ends the page's session). So the interdependence score
        // a device built up mid-page (info shares, contributions) was
        // dropped on unload and the
        // orchestration dashboard's COLLAB SCORE read 0 for every real team.
        try { Object.assign(this.sessionData, this._liveProgressFields()); } catch (e) { /* non-fatal */ }
        this.logEvent('session_end', {
            totalEvents: this.events.length,
            duration: this.getSessionDuration()
        });
        this.saveToLocalStorage();

        // Save complete session to Firebase
        if (window.FirebaseService && window.FirebaseService.isInitialized) {
            window.FirebaseService.saveSession(this.sessionData);
        }

        if (this.syncInterval) {
            clearInterval(this.syncInterval);
            this.syncInterval = null;
        }
        if (this._sessionHeartbeat) {
            clearInterval(this._sessionHeartbeat);
            this._sessionHeartbeat = null;
        }

        this.isActive = false;
        console.log('Learning Analytics session ended:', this.sessionId);
    }

    getSessionDuration() {
        const start = new Date(this.sessionData.startTime);
        const end = new Date();
        return Math.round((end - start) / 1000);
    }

    // ==========================================
    // DATA EXPORT & SYNC
    // ==========================================

    exportSessionData() {
        return {
            session: this.sessionData,
            events: this.events,
            exportedAt: new Date().toISOString()
        };
    }

    exportAllSessions() {
        const sessions = safeParseStored('la_sessions', []);
        const allData = sessions.map(sessionId => {
            const data = localStorage.getItem(`la_session_${sessionId}`);
            return data ? JSON.parse(data) : null;
        }).filter(Boolean);

        return {
            sessions: allData,
            exportedAt: new Date().toISOString(),
            totalSessions: allData.length
        };
    }

    async syncToServer() {
        if (!this.syncEndpoint) return;

        try {
            const response = await fetch(this.syncEndpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(this.exportSessionData())
            });

            if (response.ok) {
                console.log('LA data synced to server');
            }
        } catch (error) {
            console.error('LA sync error:', error);
        }
    }

    // ==========================================
    // CORE LA METRICS — Per-Location Calculations
    // ==========================================

    /**
     * Calculate turn balance (equity of contributions) for a given location.
     * Uses 1 - Gini coefficient to produce a float 0.00–1.00.
     * 0 = one person dominates, 1 = perfectly equal contributions.
     *
     * @param {number} locationIndex - The location to calculate for
     * @returns {number} Turn balance float 0.00–1.00
     */
    calculateTurnBalance(locationIndex) {
        // Gather all contribution events for the location:
        // turn_taking, collaborative_action, info_sharing, writing events, voting
        // From the one canonical list (js/contribution-types.js). The
        // literal that used to be here named six types, none of which is the
        // stream a student's typing actually produces, so calculateTurnBalance returned a
        // flat 0 for a student who had just written the team's report — and
        // the export wrote that 0 as a measured value rather than a null.
        const CT = (typeof window !== 'undefined') && window.MARSVET_ContributionTypes;
        const TYPES = CT ? CT.list() : [
            'cases_collaborative_contribution', 'cases_info_sharing', 'decision_vote',
            'cases_turn_taking', 'collaborative_action', 'writing_submission', 'writing_event'
        ];
        const contributionEvents = this.events.filter(e => {
            const loc = e.data?.locationIndex;
            const matchesLocation = loc === locationIndex;
            return matchesLocation && TYPES.indexOf(e.eventType) !== -1;
        });

        if (contributionEvents.length === 0) return 0;

        // Count contributions per role
        const roleCounts = {};
        const allRoles = ['navigator', 'narrator', 'recorder', 'critic'];
        allRoles.forEach(r => { roleCounts[r] = 0; });

        contributionEvents.forEach(e => {
            const role = e.data?.role;
            if (role && allRoles.includes(role)) {
                roleCounts[role]++;
            }
        });

        const counts = Object.values(roleCounts);
        const n = counts.length;
        const total = counts.reduce((a, b) => a + b, 0);

        if (total === 0 || n === 0) return 0;

        // Gini coefficient calculation
        const sorted = [...counts].sort((a, b) => a - b);
        let giniNumerator = 0;
        for (let i = 0; i < n; i++) {
            giniNumerator += (2 * (i + 1) - n - 1) * sorted[i];
        }
        const gini = giniNumerator / (n * total);

        // Return 1 - Gini so that 1 = perfect equity
        return Math.round(Math.max(0, Math.min(1, 1 - gini)) * 100) / 100;
    }

    /**
     * Track that a team submitted (or did not submit) their collaborative
     * writing output at a given location. consensus_reached = true if a
     * writing submission was made, false if the location ended without one.
     *
     * @param {number} locationIndex - The location index
     * @param {boolean} submitted - Whether a writing submission was made
     */
    trackLocationConsensus(locationIndex, submitted) {
        if (!this.isActive) return;
        this.logEvent('location_consensus', {
            locationIndex,
            consensus_reached: !!submitted,
            timestamp: new Date().toISOString()
        });
    }

    /**
     * Determine whether consensus was reached at a given location.
     * Returns true if a writing submission exists for the location,
     * or if an explicit location_consensus event recorded true.
     *
     * @param {number} locationIndex - The location index
     * @returns {boolean}
     */
    getConsensusReached(locationIndex) {
        // Read the DECISION stream, not `location_consensus`. That
        // event's producer (trackLocationConsensus below) writes
        // `!!submitted` and every caller passes true, so keying off it made
        // getConsensusReached a restatement of "a submission exists": a 2-2 split vote the
        // app itself scored as consensusReached:false still reported true.
        const locEvents = this.events.filter(e => e.data?.locationIndex === locationIndex);
        const decisionEvents = locEvents.filter(e =>
            e.eventType === 'cases_negotiation' ||
            e.eventType === 'decision_made' ||
            e.eventType === 'consensus_reached'
        );
        if (decisionEvents.length > 0) {
            // `consensus_reached` carries no `consensusReached` field:
            // the event type IS the claim (trackConsensusReached above fires
            // only when consensus was reached). Requiring the field inverted
            // the one event whose whole meaning is "they agreed". Kept in step
            // with the identical predicate in leaderboard-system.js, which
            // mirrors getConsensusReached by design.
            return decisionEvents.every((e) => e && (
                e.eventType === 'consensus_reached' ||
                !!(e.data && e.data.consensusReached === true)
            ));
        }
        // Fallback: a joint written output is treated as TACIT consensus.
        // The exported table carries a consensus_source column so an analyst
        // can tell the imputed value from a measured one.
        return this.events.some(e =>
            e.eventType === 'writing_submission' &&
            e.data?.locationIndex === locationIndex
        );
    }

    /**
     * Get the word count for a given location from writing submissions.
     *
     * @param {number} locationIndex - The location index
     * @returns {number} Total words written at the location
     */
    getWordCountForLocation(locationIndex) {
        const submissions = this.events.filter(e =>
            e.eventType === 'writing_submission' &&
            e.data?.locationIndex === locationIndex
        );
        if (submissions.length === 0) return 0;
        // Use the last submission's word count (final version)
        return submissions[submissions.length - 1].data.wordCount || 0;
    }

    /**
     * Get time to first input (in seconds) for a given location.
     *
     * @param {number} locationIndex - The location index
     * @returns {number|null} Seconds to first input, or null if not tracked
     */
    getTimeToFirstInputForLocation(locationIndex) {
        const event = this.events.find(e =>
            e.eventType === 'time_to_first_input' &&
            e.data?.locationIndex === locationIndex
        );
        if (!event) return null;
        // Return seconds (timeToFirstInputSec is already stored as seconds)
        return event.data.timeToFirstInputSec ?? (
            event.data.timeToFirstInputMs != null
                ? Math.round(event.data.timeToFirstInputMs / 1000 * 10) / 10
                : null
        );
    }

    /**
     * Get info sharing event count for a given location.
     * Asymmetric should be 0–4, Symmetric always 0.
     *
     * @param {number} locationIndex - The location index
     * @returns {number} Count of info sharing events
     */
    getInfoSharingEventsForLocation(locationIndex) {
        return this.events.filter(e =>
            e.eventType === 'cases_info_sharing' &&
            e.data?.locationIndex === locationIndex
        ).length;
    }

    /**
     * Get combined hint usage count for a given location.
     * Combines NPC hint requests AND vocabulary panel taps.
     *
     * @param {number} locationIndex - The location index
     * @returns {number} Combined hint count
     */
    getHintsUsedForLocation(locationIndex) {
        // vocabulary_interaction events carry data.action (the only field the
        // producer above writes) — the old data.interactionType match was a
        // field no producer ever wrote, so vocab taps never counted.
        return this.events.filter(e =>
            e.data?.locationIndex === locationIndex && (
                e.eventType === 'hint_usage' ||
                (e.eventType === 'vocabulary_interaction' &&
                    ['tap', 'view', 'audio_play', 'definition_expand'].includes(e.data?.action))
            )
        ).length;
    }

    /**
     * Assemble all 6 core LA metrics into a single flat record
     * for a given student × session × location.
     *
     * The record is the primary research data structure: one row per student per location.
     *
     * @param {string} studentId - The student identifier
     * @param {number} sessionNumber - The session number (1-N)
     * @param {number} locationIndex - The location index within the session
     * @returns {Object} Flat record with all 6 metrics
     */
    assembleLocationMetrics(studentId, sessionNumber, locationIndex) {
        // Use pseudonymised ID for research exports
        const resolvedId = studentId || this.participantId;
        const pseudoId = window.PseudonymisedIds
            ? window.PseudonymisedIds.getStudentPseudoId(resolvedId)
            : resolvedId;
        return {
            student_id: pseudoId,
            session_number: sessionNumber || this.sessionData?.sessionNumber || null,
            location_index: locationIndex,
            word_count: this.getWordCountForLocation(locationIndex),
            time_to_first_input: this.getTimeToFirstInputForLocation(locationIndex),
            turn_balance: this.calculateTurnBalance(locationIndex),
            info_sharing_events: this.getInfoSharingEventsForLocation(locationIndex),
            consensus_reached: this.getConsensusReached(locationIndex),
            hints_used: this.getHintsUsedForLocation(locationIndex)
        };
    }

    /**
     * Assemble metrics for ALL locations visited in the current session.
     *
     * @param {string} studentId - The student identifier
     * @param {number} sessionNumber - The session number
     * @returns {Array<Object>} Array of flat metric records, one per location
     */
    assembleAllLocationMetrics(studentId, sessionNumber) {
        // Determine which locations were visited
        const locationIndices = new Set();
        this.events.forEach(e => {
            if (e.data?.locationIndex != null) {
                locationIndices.add(e.data.locationIndex);
            }
        });

        return [...locationIndices].sort((a, b) => a - b).map(locIdx =>
            this.assembleLocationMetrics(studentId, sessionNumber, locIdx)
        );
    }

    // ==========================================
    // AGGREGATION METHODS (for dashboard)
    // ==========================================

    getSessionSummary() {
        const eventCounts = {};
        this.events.forEach(e => {
            eventCounts[e.eventType] = (eventCounts[e.eventType] || 0) + 1;
        });

        const writingEvents = this.events.filter(e => e.eventType === 'writing_submission');
        const totalWords = writingEvents.reduce((sum, e) => sum + (e.data.wordCount || 0), 0);

        // Professional vocabulary metrics from writing submissions
        const professionalVocabEvents = this.events.filter(e => e.eventType === 'professional_vocabulary');
        const totalProfessionalVocabCount = writingEvents.reduce((sum, e) => sum + (e.data.professionalVocabCount || 0), 0);
        const avgProfessionalVocabRatio = writingEvents.length > 0
            ? writingEvents.reduce((sum, e) => sum + (e.data.professionalVocabRatio || 0), 0) / writingEvents.length
            : 0;
        const avgTypeTokenRatio = writingEvents.length > 0
            ? writingEvents.reduce((sum, e) => sum + (e.data.typeTokenRatio || 0), 0) / writingEvents.length
            : 0;
        // Collect all unique professional terms used across all submissions
        const allProfessionalTerms = new Set();
        writingEvents.forEach(e => {
            (e.data.professionalTermsUsed || []).forEach(term => allProfessionalTerms.add(term));
        });

        const locationVisits = this.events.filter(e => e.eventType === 'location_visit');
        const scaffoldingSelections = this.events.filter(e => e.eventType === 'scaffolding_selection');

        // CASES Framework metrics
        const casesEvents = this.events.filter(e => e.eventType.startsWith('cases_'));
        const infoSharingEvents = casesEvents.filter(e => e.eventType === 'cases_info_sharing');
        const turnTakingEvents = casesEvents.filter(e => e.eventType === 'cases_turn_taking');
        const integrationEvents = casesEvents.filter(e => e.eventType === 'cases_integration_validation');
        const spatialEvents = casesEvents.filter(e => e.eventType === 'cases_spatial_movement');

        // New analytics metrics
        const hintUsageEvents = this.events.filter(e => e.eventType === 'hint_usage');
        const vocabInteractions = this.events.filter(e => e.eventType === 'vocabulary_interaction');
        const contentInteractions = this.events.filter(e => e.eventType === 'content_interaction');
        const textChangeEvents = this.events.filter(e => e.eventType === 'text_change');
        const timeToFirstInputEvents = this.events.filter(e => e.eventType === 'time_to_first_input');
        const taskPhaseEvents = this.events.filter(e => e.eventType === 'task_phase_time');
        const writingProgressEvents = this.events.filter(e => e.eventType === 'writing_progress');

        // Calculate CASES-specific metrics
        const avgIntegrationScore = integrationEvents.length > 0
            ? integrationEvents.reduce((sum, e) => sum + (e.data.score || 0), 0) / integrationEvents.length
            : null;

        const rolesWhoShared = new Set(infoSharingEvents.map(e => e.data.role)).size;

        // Calculate reading vs writing time
        const readingTime = taskPhaseEvents
            .filter(e => e.data.phase === 'reading')
            .reduce((sum, e) => sum + (e.data.durationSeconds || 0), 0);
        const writingTime = taskPhaseEvents
            .filter(e => e.data.phase === 'writing')
            .reduce((sum, e) => sum + (e.data.durationSeconds || 0), 0);

        // Calculate average time to first input
        const avgTimeToFirstInput = timeToFirstInputEvents.length > 0
            ? Math.round(timeToFirstInputEvents.reduce((sum, e) => sum + (e.data.timeToFirstInputMs || 0), 0) / timeToFirstInputEvents.length)
            : null;

        // Count rapid additions (possible pastes)
        const possiblePastes = textChangeEvents.filter(e => e.data.possiblePaste).length;

        // Scaffolding usage breakdown
        const scaffoldingBreakdown = {
            high: scaffoldingSelections.filter(e => e.data.level === 'high').length,
            medium: scaffoldingSelections.filter(e => e.data.level === 'medium').length,
            low: scaffoldingSelections.filter(e => e.data.level === 'low').length
        };

        return {
            sessionId: this.sessionId,
            participantId: this.participantId,
            teamName: this.sessionData.teamName,
            role: this.sessionData.role,
            scenario: this.sessionData.scenarioId,
            specialization: this.sessionData.specialization,
            // RESEARCH CRITICAL: Include condition in summary
            condition: this.sessionData.condition || 'not_assigned',
            duration: this.getSessionDuration(),
            totalEvents: this.events.length,
            eventCounts,
            locationsVisited: locationVisits.length,
            writingSubmissions: writingEvents.length,
            totalWordsWritten: totalWords,

            // Professional vocabulary metrics (real-time NLP analysis)
            professionalVocabularyMetrics: {
                totalProfessionalVocabCount,
                avgProfessionalVocabRatio: Math.round(avgProfessionalVocabRatio * 10000) / 10000,
                avgTypeTokenRatio: Math.round(avgTypeTokenRatio * 10000) / 10000,
                uniqueProfessionalTermsUsed: [...allProfessionalTerms],
                professionalVocabTrackingEvents: professionalVocabEvents.length
            },

            scaffoldingLevels: scaffoldingSelections.map(e => e.data.level),
            scaffoldingBreakdown,
            audioUsage: this.events.filter(e => e.eventType === 'audio_event').length,

            // CASES Research Metrics
            casesMetrics: {
                infoSharingCount: infoSharingEvents.length,
                rolesWhoShared,
                turnTakingCount: turnTakingEvents.length,
                avgIntegrationScore,
                spatialMovements: spatialEvents.length,
                totalCASESEvents: casesEvents.length
            },

            // New Learning Analytics Metrics
            engagementMetrics: {
                hintUsageCount: hintUsageEvents.length,
                hintTypes: [...new Set(hintUsageEvents.map(e => e.data.hintType))],
                vocabInteractions: vocabInteractions.length,
                vocabTermsViewed: [...new Set(vocabInteractions.map(e => e.data.term))],
                contentPanelInteractions: contentInteractions.length,
                readingTimeSeconds: readingTime,
                writingTimeSeconds: writingTime,
                readingWritingRatio: writingTime > 0 ? Math.round((readingTime / writingTime) * 100) / 100 : null,
                avgTimeToFirstInputMs: avgTimeToFirstInput,
                textRevisions: textChangeEvents.length,
                possiblePasteEvents: possiblePastes,
                writingProgressSnapshots: writingProgressEvents.length
            },

            // CEFR Drama Manager Metrics
            cefrMetrics: this.getCEFRMetrics(),

            // RESEARCH ENHANCEMENT: Decision and Consensus Metrics
            decisionMetrics: this.getDecisionMetrics(),

            // RESEARCH ENHANCEMENT: Scaffolding Intensity Summary
            scaffoldingIntensity: this.getScaffoldingIntensitySummary(),

            // CORE LA METRICS: Per-location structured records (6 metrics each)
            coreLocationMetrics: this.assembleAllLocationMetrics(
                this.participantId,
                this.sessionData?.sessionNumber
            )
        };
    }

    /**
     * RESEARCH ENHANCEMENT: Get decision and consensus metrics from session events
     */
    getDecisionMetrics() {
        const decisionEvents = this.events.filter(e => e.eventType === 'decision_made');
        const voteEvents = this.events.filter(e => e.eventType === 'decision_vote');
        const consensusEvents = this.events.filter(e => e.eventType === 'consensus_reached');

        if (decisionEvents.length === 0) {
            return {
                totalDecisions: 0,
                consensusRate: null,
                unanimousRate: null,
                avgTimeToConsensus: null,
                avgDiscussionDuration: null,
                optimalDecisionRate: null
            };
        }

        // Calculate consensus metrics
        const decisionsWithConsensus = decisionEvents.filter(e => e.data.consensusReached);
        const unanimousDecisions = decisionEvents.filter(e => e.data.isUnanimous);
        // Unscored deliberations carry isOptimal:false on every option because
        // there is no best answer. They belong in neither the numerator nor the
        // denominator — counting them as misses reported 0% optimal for a
        // scenario made entirely of reflection prompts.
        const scoredDecisions = decisionEvents.filter(e =>
            e.data.reflection !== true && e.data.optionPoints !== null);
        const optimalDecisions = scoredDecisions.filter(e => e.data.isOptimal);

        // Calculate average time to consensus
        const timesToConsensus = decisionEvents
            .filter(e => e.data.timeToConsensusSeconds)
            .map(e => e.data.timeToConsensusSeconds);
        const avgTimeToConsensus = timesToConsensus.length > 0
            ? Math.round(timesToConsensus.reduce((a, b) => a + b, 0) / timesToConsensus.length)
            : null;

        // Calculate average discussion duration
        const discussionDurations = decisionEvents
            .filter(e => e.data.discussionDurationSeconds)
            .map(e => e.data.discussionDurationSeconds);
        const avgDiscussionDuration = discussionDurations.length > 0
            ? Math.round(discussionDurations.reduce((a, b) => a + b, 0) / discussionDurations.length)
            : null;

        // Aggregate voting patterns across all decisions
        const allDissenterRoles = {};
        decisionEvents.forEach(e => {
            (e.data.dissenterRoles || []).forEach(role => {
                allDissenterRoles[role] = (allDissenterRoles[role] || 0) + 1;
            });
        });

        return {
            totalDecisions: decisionEvents.length,
            consensusRate: Math.round((decisionsWithConsensus.length / decisionEvents.length) * 100),
            unanimousRate: Math.round((unanimousDecisions.length / decisionEvents.length) * 100),
            avgTimeToConsensus,
            avgDiscussionDuration,
            optimalDecisionRate: scoredDecisions.length > 0
                ? Math.round((optimalDecisions.length / scoredDecisions.length) * 100)
                : null,
            scoredDecisions: scoredDecisions.length,
            totalVoteEvents: voteEvents.length,
            frequentDissenters: allDissenterRoles,
            decisionsWithFullParticipation: decisionEvents.filter(e =>
                (e.data.totalVotes || 0) >= 3
            ).length
        };
    }

    /**
     * Get CEFR-specific metrics from session events
     */
    getCEFRMetrics() {
        const cefrEvents = this.events.filter(e => e.eventType.startsWith('cefr_'));

        const levelSetEvents = cefrEvents.filter(e => e.eventType === 'cefr_level_set');
        const contentAdaptedEvents = cefrEvents.filter(e => e.eventType === 'cefr_content_adapted');
        const scaffoldingUsageEvents = cefrEvents.filter(e => e.eventType === 'cefr_scaffolding_usage');
        const engagementEvents = cefrEvents.filter(e => e.eventType === 'cefr_engagement_metrics');
        const diagnosticEvents = cefrEvents.filter(e => e.eventType === 'cefr_diagnostic_completed');
        const suggestionEvents = cefrEvents.filter(e =>
            e.eventType === 'cefr_suggestion_generated' ||
            e.eventType === 'cefr_suggestion_accepted' ||
            e.eventType === 'cefr_suggestion_dismissed'
        );

        // Autonomous mode events
        const autonomousModeEvents = cefrEvents.filter(e => e.eventType === 'cefr_autonomous_mode_toggled');
        const autoAdjustmentEvents = cefrEvents.filter(e => e.eventType === 'cefr_auto_adjustment_applied');

        // Calculate scaffolding expansion rate
        const expandedCount = scaffoldingUsageEvents.filter(e => e.data.expanded).length;
        const scaffoldingExpansionRate = scaffoldingUsageEvents.length > 0
            ? Math.round((expandedCount / scaffoldingUsageEvents.length) * 100)
            : null;

        // Get unique CEFR levels used in content adaptation
        const levelsUsed = [...new Set(contentAdaptedEvents.map(e => e.data.cefrLevel))];

        // Calculate average engagement metrics if available
        let avgEngagement = null;
        if (engagementEvents.length > 0) {
            const totalHints = engagementEvents.reduce((sum, e) => sum + (e.data.hintsRequested || 0), 0);
            const totalVocabLookups = engagementEvents.reduce((sum, e) => sum + (e.data.vocabularyLookups || 0), 0);
            const completedTasks = engagementEvents.filter(e => e.data.taskCompleted).length;

            avgEngagement = {
                avgHintsPerTask: Math.round((totalHints / engagementEvents.length) * 10) / 10,
                avgVocabLookupsPerTask: Math.round((totalVocabLookups / engagementEvents.length) * 10) / 10,
                taskCompletionRate: Math.round((completedTasks / engagementEvents.length) * 100)
            };
        }

        // Determine if autonomous mode was ever enabled during session
        const autonomousModeUsed = autonomousModeEvents.some(e => e.data.enabled);
        const lastAutonomousState = autonomousModeEvents.length > 0
            ? autonomousModeEvents[autonomousModeEvents.length - 1].data
            : null;

        return {
            totalCEFREvents: cefrEvents.length,
            levelSetCount: levelSetEvents.length,
            currentLevel: levelSetEvents.length > 0
                ? levelSetEvents[levelSetEvents.length - 1].data.cefrLevel
                : null,
            contentAdaptationsApplied: contentAdaptedEvents.length,
            levelsUsedInSession: levelsUsed,
            scaffoldingInteractions: scaffoldingUsageEvents.length,
            scaffoldingExpansionRate,
            diagnosticsTaken: diagnosticEvents.length,
            latestDiagnosticScore: diagnosticEvents.length > 0
                ? diagnosticEvents[diagnosticEvents.length - 1].data.score
                : null,
            suggestionsGenerated: suggestionEvents.filter(e => e.eventType === 'cefr_suggestion_generated').length,
            suggestionsAccepted: suggestionEvents.filter(e => e.eventType === 'cefr_suggestion_accepted').length,
            suggestionsDismissed: suggestionEvents.filter(e => e.eventType === 'cefr_suggestion_dismissed').length,
            engagementSummary: avgEngagement,
            // Autonomous mode metrics
            autonomousModeUsed,
            autonomousModeCurrentlyEnabled: lastAutonomousState?.enabled || false,
            autonomousModeConfidenceThreshold: lastAutonomousState?.confidenceThreshold || null,
            autoAdjustmentsApplied: autoAdjustmentEvents.length,
            autoAdjustmentDetails: autoAdjustmentEvents.map(e => ({
                studentId: e.data.studentId || e.data.studentEmail,
                previousLevel: e.data.previousLevel,
                newLevel: e.data.newLevel,
                confidence: e.data.confidence,
                reason: e.data.reason,
                timestamp: e.timestamp
            }))
        };
    }

    static getClassSummary() {
        const sessions = safeParseStored('la_sessions', []);
        const summaries = [];

        sessions.forEach(sessionId => {
            const data = localStorage.getItem(`la_session_${sessionId}`);
            if (data) {
                const parsed = JSON.parse(data);
                summaries.push({
                    sessionId,
                    teamName: parsed.session.teamName,
                    role: parsed.session.role,
                    scenario: parsed.session.scenarioId,
                    eventCount: parsed.events.length,
                    startTime: parsed.session.startTime,
                    endTime: parsed.session.endTime
                });
            }
        });

        return summaries;
    }
}

// Create global instance
window.LA = new LearningAnalytics();

// `window.LearningAnalytics` was never assigned. `LearningAnalytics` is
// the CLASS; the instance has only ever been `window.LA`.
//
// 46 call sites across 7 files reference the missing global, and four of them
// are the consent kill switches:
//
//     if (window.LearningAnalytics) {
//         window.LearningAnalytics.isActive = false;   // never ran
//     }
//
// in revokeConsent(), on declining consent, on a page load that finds stored
// guest/revoked state, and in the consent-management UI's revoke. The guard was
// always false, so a student who WITHDREW consent mid-session kept being
// tracked by the live instance until the session ended. startSession() does
// check guest mode, so declining before starting was already safe — the gap was
// specifically withdrawal against a running session, which is what the finding
// names.
//
// The other 42 sites are logEvent calls and isActive reads that silently did
// nothing, so the fix also restores telemetry across session-timer,
// writing-task-timer, team-composition, role-compliance, session-lock and
// offline-manager. That is safe to switch on: logEvent gates on isActive
// itself, its localStorage write is quota-guarded and its Firestore
// write re-queues on failure.
//
// An ALIAS rather than 46 edits, deliberately — at the time. It is provably
// equivalent, and a mechanical find/replace across seven files carries far more
// risk than one assignment for no behavioural gain, so it did not belong in a
// consent fix. Two names for one object is a wart worth cleaning up on its own
// terms, and that clean-up has since happened.
//
// ─────────────────────────────────────────────────────────────────────────────
// DEPRECATED SHIM, kept on purpose.
//
// Every call site now says `window.LA`. There were **62** of them, not the 46
// the old comment and the row both claimed — counted mechanically rather than by
// hand, which is the only reason the discrepancy showed up at all.
//
// The alias assignment stays for one release because it is what makes the rename
// SAFE rather than brave: an unconverted call site — in a file nobody thought
// to grep, in a bookmarklet, in a page served from a stale service-worker cache
// — keeps working instead of silently doing nothing. Silently doing nothing is
// precisely the failure the unassigned global caused: four consent kill switches that never ran,
// so a student who withdrew consent kept being tracked.
//
// A test asserts BOTH that no call site uses the old name any more AND that the
// alias still exists, so removing it is a deliberate act rather than a tidy-up.
window.LearningAnalytics = window.LA;

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = LearningAnalytics;
}
