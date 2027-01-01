/**
 * MARS-VET Teacher Orchestration Dashboard
 *
 * Real-time monitoring and intervention controls for teachers
 * to orchestrate collaborative AR learning sessions.
 *
 * Features:
 * - Real-time group monitoring
 * - Session overview with KPIs
 * - Linguistic analytics display
 * - Collaboration quality indicators
 * - Spatial visualization of learner positions
 * - Alert system for struggling groups
 * - Intervention controls (scaffolding, messages, hints)
 */

/**
 * The page's words in the teacher's language: the teacher language layer
 * (js/i18n-core.js, window.MarsI18n) with this page's table
 * (dashboard-i18n.js), where `key`'s text takes its {name} values from
 * `params`. `fallback` is the English the page has always built, already
 * filled in; it is what the page shows when the layer is missing.
 *
 * The methods below call it through a local alias,
 *     const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
 * because the unit tests run single methods on their own, where this
 * function does not exist: there they get the English, as before.
 *
 * Every resolved text is remembered with its key, so a line already on the
 * page (the activity feed, an alert) is worded again in the other language
 * when the teacher switches (dashReword).
 */
function dashT(key, fallback, params) {
    const core = (typeof window !== 'undefined' && window && window.MarsI18n) || null;
    // A value given as { en, el } is read in the page's language.
    let vals = params;
    if (params && typeof params === 'object') {
        vals = {};
        Object.keys(params).forEach((k) => {
            const v = params[k];
            vals[k] = (v && typeof v === 'object' && ('en' in v || 'el' in v))
                ? ((dashLang() === 'el' && v.el) ? v.el : v.en) : v;
        });
    }
    const text = (core && typeof core.has === 'function' && core.has(key))
        ? String(core.t(key, fallback, vals))
        : ((fallback != null) ? String(fallback) : String(key));
    try {
        const said = dashT._said || (dashT._said = new Map());
        if (said.size > 1000) said.clear();
        said.set(text, { key, fallback, params });
    } catch (_) { /* remembering is best-effort */ }
    return text;
}

/** A text dashT produced, in the page's current language; any other text as it is. */
function dashReword(text) {
    const said = dashT._said && dashT._said.get(text);
    return said ? dashT(said.key, said.fallback, said.params) : text;
}

/** The page's language: 'el' or 'en'. */
function dashLang() {
    const core = (typeof window !== 'undefined' && window && window.MarsI18n) || null;
    return (core && typeof core.lang === 'function' && core.lang() === 'el') ? 'el' : 'en';
}

const Dashboard = {
    // State
    db: null,
    auth: null,
    isInitialized: false,
    selectedGroupId: null,
    pageOpenedAt: null,

    // The teacher's live CLASS session — the same `classSessions/{id}`
    // document (MARS-XXXX code) that hub.html creates and that students
    // actually join via js/session-join.js. The class session is the ONLY session model
    // the dashboard manages; the legacy `sessionControl` 6-char-code flow
    // (js/session-lock.js startSession/joinSession — never called by any
    // student page) was removed because it created phantom session state
    // that competed with the real one.
    classSession: null,
    _classSessionUnsub: null,
    _classSessionCutoffMs: null,
    // How far a student device's clock may lag the teacher's before a
    // genuinely-present student is treated as belonging to an earlier run.
    // Only consulted when neither side carries a class identity; ten minutes
    // is generous for un-synced school tablets and still far short of the gap
    // between two class periods.
    CLASS_MEMBERSHIP_SKEW_MS: 10 * 60 * 1000,
    // How long a dismissed alert stays dismissed. Longer than the 30s
    // check loop by two orders of magnitude, so a dismissal sticks; short
    // enough that a team stuck again later still reaches the teacher.
    ALERT_RESOLVED_COOLDOWN_MS: 15 * 60 * 1000,

    // How long a team stays on the page after its last session closed: a page
    // change on a slow phone and line takes less (_sessionClosed).
    PAGE_CHANGE_MS: 60 * 1000,

    // Data stores
    groups: {},
    alerts: [],
    activityLog: [],
    unsubscribers: [],
    // sessionId (sessions/{id} doc id) → group id, so events (which carry
    // only sessionId) can be attributed to a team.
    _sessionTeam: {},
    // group id → the team it stands for { name, teamId, classId, className,
    // teacherUid } (_teamOf), kept while the page shows one lesson.
    _teamWho: {},
    // Compact per-team event records (word counts, hint usage, timestamps)
    // aggregated for the Collaboration Analytics tiles and the shared
    // "active" definition below.
    _teamEvents: [],
    // Hints the teacher sent in the lesson, per team: Send hint, and the
    // Needs attention list's Send hint (the 'mv:teacher-hint-sent' event
    // attention-queue.js fires). The "sent by you" half of Hints Used.
    _hintsSent: {},
    // The teams whose earlier hints of the lesson were read (_readHintsSent).
    _hintsRead: {},
    // Which encouragement each team gets next, so the button can show the
    // words before they are sent (they are not picked at random on send).
    _encourageNext: {},
    // The scaffolding level the teacher set for each team on the page, so
    // the HIGH/LOW buttons light for the chosen team only.
    _scaffoldSet: {},
    // What the end-of-session summary says, once a session ends while the
    // page is open (_showEndSummary). Null otherwise.
    _endSummary: null,
    // How long a send button rests after a send that landed, so one tap
    // cannot send twice.
    SEND_HOLD_MS: 2000,
    SHEET_QUERY: '(max-width: 1200px)',

    // Charts
    speakingChart: null,

    // A teacher's own story may have just one station.
    get STATIONS_PER_SESSION() {
        const id = this.classSession?.scenarioId;
        const story = id && this._findScenario(id);
        return story?.locations?.length || window.ResearchConfig?.STATIONS_PER_SESSION || 2;
    },

    // The reports the lesson's story asks for: one, at the last station, in a
    // story from the hub's wizard. 0 for a story the page does not hold.
    get REPORTS_PER_SESSION() {
        const id = this.classSession?.scenarioId;
        const story = id && this._findScenario(id);
        return (story?.locations || []).filter((l) => l?.writingTask).length;
    },

    // Deadline for every Firestore write that gates a control. An offline
    // write never settles, so an un-raced await leaves the control dead.
    // Same budget as hub.html's HUB_SAVE_TIMEOUT_MS.
    WRITE_TIMEOUT_MS: 10000,

    // ONE definition of "active", shared with the analytics dashboard
    // (analytics/teacher-dashboard.html, isSessionLive / ACTIVE_WINDOW_MS):
    // a group is ACTIVE if any of its member sessions produced a signal —
    // a session start stamp, a live session-doc update seen by the dashboard,
    // or a logged student event — within the last ACTIVE_WINDOW_MS.
    // A genuinely-live team logs continuously so it stays counted; a team
    // that left stops logging and ages out instead of counting forever.
    ACTIVE_WINDOW_MS: 10 * 60 * 1000,

    // Marker slots for the Spatial Overview map. Location index i renders
    // at SPATIAL_POSITIONS[i]; group dots use the same slots so markers
    // and dots always line up.
    SPATIAL_POSITIONS: [
        { x: 25, y: 35 },
        { x: 70, y: 40 },
        { x: 45, y: 70 },
        { x: 15, y: 70 },
        { x: 85, y: 75 }
    ],

    // Alert rules. No threshold lives here: both alerts read a rule the
    // attention rail reads too, so the dashboard and the rail cannot disagree
    // about a team. (An inactivity and a turn-balance threshold were once
    // configured here but never wired into checkGroupAlerts; with groups keyed
    // per role-session they would have mis-fired, so they were removed rather
    // than left as dead config implying features that do not run.)
    //
    // `lowCollaboration: 30` went the same way. It compared the collaboration
    // score with a threshold, and the score is a running MAXIMUM (updateGroup),
    // so a team whose collaboration fell never crossed the line again. The
    // collaboration alert reads recent activity instead, through the rule in
    // js/collab-trend.js, whose window and floor live there — the attention
    // rail's collab-dropping card reads the same rule.
    //
    // The stuck alert follows the attention rail's own rule (no new
    // location for 10 minutes and no hotspot activity in the last 5,
    // attention-queue.js evalTeamStuck), read through AttentionQueue.stuckTeams
    // (checkGroupAlerts). A fixed "5 minutes at the same location" would flag
    // every team in the class, since teams spend far longer than that at a
    // station by design.

    /**
     * Initialize the dashboard
     */
    async init() {
        // A fixed two-line header can cover the first teams at large text sizes.
        if (typeof ResizeObserver === 'function') {
            const header = document.querySelector('.dashboard-header');
            const bar = document.getElementById('alert-bar');
            if (header && bar) {
                const observer = new ResizeObserver(() => {
                    const tall = header.offsetHeight > parseFloat(getComputedStyle(header).minHeight);
                    const notices = bar.offsetHeight > parseFloat(getComputedStyle(bar).getPropertyValue('--alert-bar-height'));
                    header.classList.toggle('wrapped', tall || notices);
                });
                observer.observe(header);
                observer.observe(bar);
            }
        }

        // Initialize Firebase
        if (window.IS_FIREBASE_CONFIGURED) {
            try {
                // Start Firebase and enable offline persistence
                // (js/fb/fb-init.js): ensure asks for the cache at once,
                // before anything reads, and its outcome is not reported here.
                const fb = MV.fb.ensure({ appCheck: true, persistence: 'multiTab', onMissingConfig: 'throw' });
                this.db = fb.db;
                this.auth = fb.auth;
                await fb.persistence.catch(() => {});

                // Use the teacher's REAL session. The orchestration dashboard is opened from
                // hub.html (signed in with email/password) in the same origin,
                // so Firebase rehydrates that session here. The orchestration
                // writes the dashboard makes (hints / nudges / messages /
                // interventions) are gated to real teachers in firestore.rules,
                // so forcing an anonymous sign-in here would both
                // downgrade the shared session AND fail every write.
                // If there is genuinely no teacher session, send them to log in
                // rather than leaving a dashboard whose actions silently fail.
                const user = await new Promise((resolve) => {
                    const unsub = this.auth.onAuthStateChanged((u) => { unsub(); resolve(u); });
                });
                if (!user || user.isAnonymous) {
                    console.warn('[Dashboard] No teacher session — redirecting to login.');
                    // The rule: a GATE replaces. The redirect fires on load, so a
                    // push would leave the dashboard behind the login page
                    // and Back would bounce straight off it again.
                    window.location.replace('../teacher-login.html');
                    return;
                }

                // Resolve the teacher's read scope BEFORE any listener
                // attaches. firestore.rules scopes sessions/events reads to
                // docs stamped with the teacher's uid (admins read all), and
                // rules are not filters — an unscoped query by a non-admin is
                // denied outright. Published on window for attention-queue.js,
                // which runs in the dashboard and in hub.html.
                try {
                    const tDoc = await this.db.collection('teachers').doc(user.uid).get();
                    const tData = (tDoc.exists && tDoc.data()) || {};
                    // The gate rejected only `!user || user.isAnonymous`.
                    // The teachers doc was read solely to resolve isAdmin and
                    // never to require activation, so a teacher who registered
                    // and was never approved — or any signed-in STUDENT account
                    // — could open the dashboard URL directly and get the full live
                    // orchestration UI: Start/Lock session, Send Hint,
                    // interventions.
                    //
                    // Every one of those writes is gated to activated teachers
                    // by firestore.rules, so they all failed silently. The
                    // result was a stranded dashboard that looked functional
                    // and did nothing, with no gate to explain why.
                    //
                    // Both sibling surfaces already required activation: hub.html
                    // redirects unless activated === true, and
                    // analytics/teacher-dashboard.html reveals only on
                    // activated || isAdmin. Same condition here.
                    // NOT gated on tDoc.exists: a successful read that finds no
                    // teachers doc is a definitive "not a teacher" — which is
                    // exactly the signed-in STUDENT case the finding names, and
                    // what hub.html's `!doc.exists ||` already says. Only a
                    // FAILED read is ambiguous, and that is the catch below.
                    if (tData.activated !== true && tData.isAdmin !== true) {
                        console.warn('[Dashboard] Account is not an activated teacher — redirecting to login.');
                        window.location.replace('../teacher-login.html');
                        return;
                    }
                    this.teacherScope = {
                        uid: user.uid,
                        isAdmin: tData.isAdmin === true,
                    };
                } catch (e) {
                    // Fail OPEN on a read failure, matching the hub and
                    // analytics/teacher-dashboard.html: a network blip must not
                    // eject a real teacher mid-lesson, and firestore.rules is
                    // the boundary that actually holds.
                    console.warn('[Dashboard] Could not resolve teacher status, assuming non-admin:', e);
                    this.teacherScope = { uid: user.uid, isAdmin: false };
                }
                window.MARSVET_TEACHER_SCOPE = this.teacherScope;
                // The teacher signed out, or someone else signed in, in another
                // tab: every listener is refused from then on, and the page
                // stayed "Connected" over a lesson that no longer moved.
                this.auth.onAuthStateChanged((now) => {
                    if (!now || now.uid !== user.uid) window.location.replace('../teacher-login.html');
                });

                this.updateConnectionStatus('online');
            } catch (error) {
                console.error('Firebase initialization error:', error);
                this.updateConnectionStatus('offline');
            }
        } else {
            console.warn('Firebase not configured - using demo mode');
            this.updateConnectionStatus('offline');
            this.loadDemoData();
        }

        this.pageOpenedAt = Date.now();

        // Load the teacher's live CLASS session (hub-started or from a
        // previous dashboard start) BEFORE the listeners attach, so the
        // groups listener is scoped to it from the first snapshot.
        await this._initClassSession();

        // Header timer shows elapsed time of the LIVE class session
        // (em-dash when none) — not time since the page was opened.
        this.startSessionTimer();

        // Set up real-time listeners
        this.setupRealtimeListeners();

        // Initialize charts
        this.initializeCharts();

        // Spatial Overview markers for the active scenario
        this.renderSpatialMarkers();
        this.renderSpatialLegend();

        this._wireTeamPanel();
        this._renderTeamActions();

        // Periodic re-evaluation: alerts, plus KPIs/card statuses so groups
        // age out of "active" (see ACTIVE_WINDOW_MS) without a data change.
        setInterval(() => {
            this.checkAlerts();
            this.updateKPIs();
            this.renderGroups();
            // The time can run out during a pause, and Unlock goes with it.
            this.updateSessionLockUI();
            this._takeNextLesson();
        }, 30000);

        // mount the teacher attention queue into the
        // right-rail #attn-panel. The controller (attention-queue.js)
        // is loaded with `defer` so it's guaranteed to be parsed by
        // the time init() finishes, but we still gate on the global
        // in case the script failed to load. Counterpart unmount
        // fires on pagehide below to free Firestore listeners.
        const attnPanel = document.getElementById('attn-panel');
        if (attnPanel && window.AttentionQueue && typeof window.AttentionQueue.mount === 'function') {
            window.AttentionQueue.mount(attnPanel);
            window.addEventListener('pagehide', () => {
                try { window.AttentionQueue.unmount(); } catch (_) {}
            });
            // A back/forward-cache restore fires pageshow with persisted set
            // and no init(): put the rail (poll + listeners) back, or it stays
            // blank for the rest of the lesson.
            window.addEventListener('pageshow', (ev) => {
                if (!ev || !ev.persisted) return;
                try { window.AttentionQueue.mount(attnPanel); } catch (_) {}
            });
            // The "Needs Attention" KPI mirrors the queue's live cards
            // (the two must agree on one screen). The queue
            // observer is a cheap "queue changed" signal. The stuck alert
            // reads the queue's rule (checkGroupAlerts), so it is checked
            // there too: a team's banner and "!" come and go with its card
            // rather than up to the 30 s loop later.
            try {
                const attnObserver = new MutationObserver(() => {
                    this.checkAlerts().forEach((id) => this.renderGroupCard(id));
                    this.updateKPIs();
                });
                attnObserver.observe(attnPanel, { childList: true });
            } catch (_) { /* KPI falls back to the 30 s interval */ }
        }

        // A switch of the teacher's language («ΕΛ | EN» here, or in the hub
        // in another tab): the layer has swapped the marked-up text; the
        // parts this file builds are drawn again in the new language.
        if (!this._langWired && typeof document.addEventListener === 'function') {
            this._langWired = true;
            document.addEventListener('marsvet-language-changed', () => this.relabel());
            document.addEventListener('marsvet-connection', () => {
                if (this._connStatus) this.updateConnectionStatus(this._connStatus);
                this.updateAlertBar();
            });
        }
        // The rail's drafts listener has delivered: the cards' writing line
        // and "Last active" read it. They waited for the team's next
        // heartbeat, so a page opened on a class read "Writing: —" for up
        // to a minute.
        if (!this._draftsWired && typeof window.addEventListener === 'function') {
            this._draftsWired = true;
            window.addEventListener('mv:team-drafts', () => {
                Object.keys(this.groups || {}).forEach((id) => {
                    try { this.renderGroupCard(id); } catch (_) { /* drawn at the next heartbeat */ }
                });
                // The KPI row's Avg Progress reads the same drafts as the
                // cards (_displayProgress): without it, the average kept the
                // station figure it was first drawn with (50%) beside cards
                // that read 0% (Codex QA, 18 Dec 2026).
                try { this.updateKPIs(); } catch (_) { /* drawn at the next heartbeat */ }
            });
        }

        this.isInitialized = true;
    },

    /**
     * Draw again, in the page's language, everything this file wrote: the
     * header, the team cards, the chosen team, the map, the feed, the alert
     * bar, the end summary and the chart's role names. Nothing is fetched
     * and no state changes; a language switch is a translation pass.
     */
    relabel() {
        try { if (this._connStatus) this.updateConnectionStatus(this._connStatus); } catch (_) { /* header not drawn */ }
        try { this.updateSessionLockUI(); } catch (_) { /* header not drawn */ }
        try { if (this._endSummary) this._paintEndSummary(this._endSummary); } catch (_) { /* no summary */ }
        try { this.renderGroups(); } catch (_) { /* no list yet */ }
        try {
            const id = this.selectedGroupId;
            if (id && this.groups && this.groups[id]) {
                // The page marks the badge "None chosen", and the switch has
                // just written that over the chosen team's name.
                const badge = document.getElementById('selected-group-name');
                if (badge) badge.textContent = id;
                this.updateGroupDetails(id);
            } else {
                this._paintNoneChosen();
            }
            this._renderTeamPanelHead();
            this._renderTeamActions();
        } catch (_) { /* no panel yet */ }
        try {
            this.renderSpatialMarkers();
            this.updateSpatialVisualization();
        } catch (_) { /* no map yet */ }
        try { this.renderActivityFeed(); } catch (_) { /* no feed yet */ }
        try { this.updateAlertBar(); } catch (_) { /* no alert bar */ }
        try {
            if (this.speakingChart && this.speakingChart.data) {
                this.speakingChart.data.labels = this._roleLabels();
                this.speakingChart.update();
            }
        } catch (_) { /* no chart */ }
        try {
            const modal = document.getElementById('broadcast-modal');
            if (modal && modal.classList && modal.classList.contains('active')) this._paintBroadcastButton();
        } catch (_) { /* no dialog */ }
    },

    /** The four role names, in the page's language, in the chart's order. */
    _roleLabels() {
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        return ['navigator', 'narrator', 'recorder', 'critic']
            .map((r) => T('dash.role.' + r, r.charAt(0).toUpperCase() + r.slice(1)));
    },

    /**
     * Update connection status indicator
     */
    updateConnectionStatus(status) {
        const statusEl = document.getElementById('connection-status');
        const dot = statusEl.querySelector('.status-dot');
        const text = statusEl.querySelector('.status-text');

        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        this._connStatus = status;
        const lost = !!this._connectionLostSince();
        const refused = !!this._newsRefusedSince();
        dot.className = 'status-dot ' + (lost || refused ? 'offline' : status);
        statusEl.classList.toggle('connection-lost', lost || refused);
        text.textContent = lost ? T('dash.conn.lost', 'No connection') :
                          refused ? T('dash.conn.refused', 'No news') :
                          status === 'online' ? T('dash.conn.online', 'Connected') :
                          status === 'connecting' ? T('dash.conn.connecting', 'Connecting...') : T('dash.conn.offline', 'Offline');
    },

    /**
     * Connected once, and no answer from the platform since then
     * (js/connection-watch.js): the time of the last answer, or null.
     */
    _connectionLostSince() {
        const c = window.MARSVET_Connection;
        return (this._connStatus === 'online' && c && c.offlineSince) || null;
    },

    /** Since when the database refuses the page its news, with a connection; or null. */
    _newsRefusedSince() {
        return (!this._connectionLostSince() && window.MARSVET_Connection?.refusedSince) || null;
    },

    /**
     * query.onSnapshot(next), asked again by itself after a refusal
     * (js/connection-watch.js listen). `told` false: the page does without it.
     */
    _listen(news, query, next, { told = true, options } = {}) {
        const refused = error => console.warn(`[Dashboard] ${news} listener error:`, error);
        const listen = window.MARSVET_Connection?.listen;
        if (listen) return listen(query, next, { news: told ? news : null, options, refused });
        return options ? query.onSnapshot(options, next, refused) : query.onSnapshot(next, refused);
    },

    /**
     * Header "Session Time": elapsed time of the live class session
     * (classSessions startTime), NOT time since the page was opened.
     * Shows an em-dash while no session is running.
     */
    startSessionTimer() {
        const updateTimer = () => {
            const el = document.getElementById('session-time');
            if (!el) return;
            const s = this.classSession;
            const startMs = (s && s.state !== 'ended' && s.startTime)
                ? new Date(s.startTime).getTime()
                : NaN;
            if (!Number.isFinite(startMs)) {
                el.textContent = '—';
                return;
            }
            const elapsed = Math.max(0, Date.now() - startMs);
            const hours = Math.floor(elapsed / 3600000);
            const minutes = Math.floor((elapsed % 3600000) / 60000);
            const seconds = Math.floor((elapsed % 60000) / 1000);

            el.textContent = [
                hours.toString().padStart(2, '0'),
                minutes.toString().padStart(2, '0'),
                seconds.toString().padStart(2, '0')
            ].join(':');
        };

        updateTimer();
        setInterval(updateTimer, 1000);
    },

    /**
     * Set up Firebase real-time listeners
     */
    setupRealtimeListeners() {
        if (!this.db) return;

        // A new lesson needs the first snapshot too, including teams already here.
        if (this._lessonFeeds) {
            this._lessonFeeds.stop();
            this.groups = {};
            this.alerts = [];
            this.activityLog = [];
            this._sessionTeam = {};
            this._teamIdName = {};
            this._teamWho = {};
            this._teamColors = {};
            this._teamEvents = [];
            this._teamTotals = {};
            this._countedEventIds = new Set();
            this._hintsSent = {};
            this._hintsRead = {};
            this._encourageNext = {};
            this._scaffoldSet = {};
            this._clearSelection();
            this._teamDrafts = {};
            for (const id of ['report-dialog', 'group-message-modal', 'alert-modal', 'broadcast-modal', 'session-code-modal']) {
                this.closeModal(id);
            }
            window.AttentionQueue?.refresh?.();
            this.renderGroups();
            this.renderActivityFeed();
            this.updateAlertBar();
            this.updateKPIs();
            this.updateSpatialVisualization();
        }
        const feeds = this._lessonFeeds = {};

        // Scope the groups listener to the teacher's CURRENT class session.
        // Without the scope the dashboard counts every active student session in
        // Firestore (including stale ones from previous tests/classes), so
        // a brand-new class shows "12 Active Groups" right after creation.
        // The class session is the one the teacher started from the hub or
        // the dashboard (same classSessions doc either way) — its startTime
        // upper-bounds any legitimate student session for it.
        this._refreshClassSessionCutoff();

        // Scope both research-data listeners to the teacher's own stamp —
        // firestore.rules denies broader queries to non-admins. Admins keep
        // the unscoped view.
        const scope = this.teacherScope || window.MARSVET_TEACHER_SCOPE || null;
        let sessionsQuery = this.db.collection('sessions');
        let eventsQuery = this.db.collection('events');
        if (scope && !scope.isAdmin) {
            sessionsQuery = sessionsQuery.where('teacherUid', '==', scope.uid);
            eventsQuery = eventsQuery.where('teacherUid', '==', scope.uid);
        }

        // Listen to active sessions (groups)
        const sessionsUnsubscribe = this._listen('sessions',
            sessionsQuery.where('endTime', '==', null), (snapshot, again) => {
                if (this._lessonFeeds !== feeds) return;
                // Heard again after a refusal: the sessions that closed
                // meanwhile are only missing from the answer.
                if (again) {
                    const open = new Set(snapshot.docs.map(doc => doc.id));
                    Object.keys(this._sessionTeam).filter(id => !open.has(id)).forEach(id => this._sessionClosed({ id }));
                }
                snapshot.docChanges().forEach(change => {
                    const data = { id: change.doc.id, ...change.doc.data() };

                    // A learner mid-erasure must vanish from the live
                    // dashboard too, not just from exports: also when the
                    // request comes while the page counts the session.
                    if (window.MarsErasure.isErasing(change.doc) || !this._sessionBelongsToCurrentClass(data)) {
                        // Only the member previously seen here can have left.
                        if (this._sessionTeam[data.id]) this.removeSession(data);
                        return;
                    }

                    if (change.type === 'added' || change.type === 'modified') {
                        // 'modified' means the doc changed while the page is
                        // watching — a live signal for the ACTIVE_WINDOW_MS
                        // definition. Initial 'added' docs only count via
                        // their own timestamps (they may be old).
                        this.updateGroup(data, change.type === 'modified');
                    } else if (change.type === 'removed') {
                        // The wrong key, and the wrong unit.
                        //
                        // Groups are keyed by the team (_teamOf), not by the
                        // session.
                        // The 'removed' branch passed the raw doc id, so removeGroup
                        // deleted this.groups[<docId>], which never exists:
                        // a session leaving the endTime==null query left its
                        // card on screen and its progress and collaboration
                        // score in the "Avg Progress" and "Avg Collab" KPIs
                        // for the rest of the lesson.
                        //
                        // And a group is not a session. Four students share
                        // one card; the first to finish must not take the
                        // other three off the dashboard with them.
                        this._sessionClosed(data);
                    }
                });

                this.updateKPIs();
                this.updateSpatialVisualization();
            });

        this.unsubscribers.push(sessionsUnsubscribe);

        // Listen to events (activity feed + per-team stats + "active" signal):
        // the query of the "Needs attention" panel, so that the page reads
        // each event once (attention-queue.js eventsSince).
        const since = window.AttentionQueue?.eventsSince?.();
        eventsQuery = since ? eventsQuery.where('timestamp', '>=', since)
            : eventsQuery.orderBy('timestamp', 'desc').limit(100);
        const eventsUnsubscribe = this._listen('events', eventsQuery, snapshot => {
                if (this._lessonFeeds !== feeds) return;
                const bumpedGroups = new Set();
                snapshot.docChanges().forEach(change => {
                    if (window.MarsErasure.isErasing(change.doc)) return;
                    if (change.type === 'added') {
                        const event = { id: change.doc.id, ...change.doc.data() };
                        // The lesson on screen only (#1068): the query
                        // reads the teacher's events from any lesson.
                        if (!this._eventInLesson(event)) return;
                        // Sent twice by a phone that was unsure of the first:
                        // one report, one row in the feed.
                        if (event.eventId && this._countedEventIds?.has(event.eventId)) return;
                        const bumped = this._recordTeamEvent(event);
                        if (bumped) bumpedGroups.add(bumped);
                        this.addActivityItem(event);
                    }
                });
                // Re-render cards whose "active" signal just moved so the
                // badge and the KPI flip together, not a tick apart.
                bumpedGroups.forEach(groupId => {
                    if (this.groups[groupId]) this.renderGroupCard(groupId);
                });
                this.updateKPIs();
                // Word-count / hints tiles follow the selected group's events.
                const sel = this.selectedGroupId && this.groups[this.selectedGroupId];
                if (sel) this.updateCollaborationChart(sel);
            });

        this.unsubscribers.push(eventsUnsubscribe);
        feeds.stop = () => { sessionsUnsubscribe(); eventsUnsubscribe(); };

        // Listen to teams collection for group data
        this._armTeamsListener();
    },

    /**
     * The teams listener was the only one of the three that was
     * completely unscoped.
     *
     *     this.db.collection('teams').onSnapshot(...)
     *
     * Its two siblings above are both narrowed to the teacher's own stamp
     * (`where('teacherUid', '==', scope.uid)`), and events additionally
     * goes back an hour. The teams listener subscribed to EVERY team document in the
     * database — every class, every teacher, every past cohort — and then
     * threw almost all of it away, since the handler only acts on teams
     * whose name matches a group already on screen.
     *
     * firestore.rules permits it ("A teacher reads any team"), so it was
     * never failing, just expensive: a live subscription whose read volume
     * grows with the whole deployment rather than with the class in front of
     * the teacher.
     *
     * Team docs carry `classId` (team-manager.js stamps it), and the
     * dashboard already knows which class it is showing, so that is the
     * natural scope. When no class session is resolved yet the listener stays
     * unscoped — a teacher who opens the dashboard before starting a session
     * must still see their teams.
     *
     * Split into its own method because the class can change while the page
     * is open (a hub tab starting a new session, `_adoptLocalSessionRecord`).
     * A listener scoped once at startup would keep watching the previous
     * class — the same shape as the draft channel's stale key.
     * @private
     */
    _armTeamsListener() {
        if (!this.db) return;
        // Idempotent: drop any previous subscription before opening another.
        if (this._teamsUnsub) {
            try { this._teamsUnsub(); } catch (_) { /* already gone */ }
            this._teamsUnsub = null;
        }

        const classId = this.classSession && this.classSession.classId;
        this._teamsListenerClassId = classId || null;
        let teamsQuery = this.db.collection('teams');
        if (classId) teamsQuery = teamsQuery.where('classId', '==', classId);

        // Class ids are device-local (every teacher's first class is C01), so
        // the classId query also returns colleagues' teams. Docs owned by
        // another teacher are dropped in the handler — the predicate
        // team-manager.js refreshClassTeamsFromCloud and leaderboard-system.js
        // apply to the same query; legacy/unowned docs still attach.
        const scope = this.teacherScope || window.MARSVET_TEACHER_SCOPE || null;
        let ownerUid = (scope && scope.uid) || null;
        if (!ownerUid) {
            try { ownerUid = (firebase.auth().currentUser || {}).uid || null; } catch (_) { ownerUid = null; }
        }

        // Owner-scoped in the QUERY now as well: firestore.rules let a
        // teacher list only their own teams and legacy unowned ones
        // (createdBy 'teacher'), since a team holds its students' names and
        // e-mails. One listener per owner value, sharing the handler.
        const feeds = this._lessonFeeds;
        this._teamDocs = {};
        const onTeams = snapshot => {
                if (this._lessonFeeds !== feeds) return;
                snapshot.docChanges().forEach(change => {
                    if (window.MarsErasure.isErasing(change.doc)) return;
                    const data = { id: change.doc.id, ...change.doc.data() };
                    const owner = data.createdBy;
                    if (ownerUid && owner && owner !== 'teacher' && owner !== ownerUid) return;
                    // Team docs carry `name`, not `teamName`
                    // (team-manager.js builds `name:`), so the guard never
                    // passed and teamData never attached. The listener does
                    // not re-fire for unchanged docs, so when the teams
                    // snapshot lands before the sessions snapshot creates the
                    // group there is nothing to attach to yet: updateGroup
                    // takes the doc kept here.
                    if (change.type === 'removed') delete this._teamDocs[data.id];
                    else this._teamDocs[data.id] = data;
                    const groupId = this._teamOf({ teamId: data.id, teamName: data.name, classId: data.classId,
                        teacherUid: owner === 'teacher' ? null : owner });
                    if (this.groups[groupId]) {
                        this.groups[groupId].teamData = data;
                        // Was renderGroupCard(data.teamName) — undefined, so
                        // even a group that DID match never re-rendered.
                        this.renderGroupCard(groupId);
                        if (this.selectedGroupId === groupId) this._renderTeamActions?.();
                    }
                });
            };
        const unsubs = ownerUid
            ? [ownerUid, 'teacher'].map((owner) =>
                this._listen('teams', teamsQuery.where('createdBy', '==', owner), onTeams))
            : [];
        this._teamsUnsub = () => unsubs.forEach((u) => { try { u(); } catch (_) { /* gone */ } });

        this.unsubscribers.push(this._teamsUnsub);
    },

    /**
     * Re-point the teams listener when the class changes underneath it.
     * No-op when the class id is unchanged, so the common path (a lock/unlock
     * or any other field moving on the same classSessions doc) costs nothing.
     * @private
     */
    _refreshTeamsListenerScope() {
        const next = (this.classSession && this.classSession.classId) || null;
        if (next === this._teamsListenerClassId) return;
        this._armTeamsListener();
    },

    // ==================== CLASS SESSION (hub classSessions model) ====================
    //
    // The dashboard and the hub manage ONE session model: the
    // `classSessions/{sessionId}` document with the MARS-XXXX classCode
    // that students join (js/session-join.js) and that gates the student
    // app. The record is mirrored to localStorage 'marsvet-active-session'
    // — the contract the attention queue (attention-queue.js) reads —
    // exactly as hub.html does.

    /**
     * Race a Firestore write against a deadline (mirrors hub.html
     * hubWithTimeout). Rejects with Error('timeout') when the deadline
     * passes first; the timer is cleared as soon as the write settles.
     * @private
     */
    _withTimeout(promise, ms) {
        let timer;
        return Promise.race([
            Promise.resolve(promise).finally(() => clearTimeout(timer)),
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('timeout')), ms);
            })
        ]);
    },

    /**
     * One classSessions control write, bounded and reported (mirrors
     * hub.html _sessionWrite). Resolves true only when the server
     * acknowledged it; a rejection or a timeout resolves false, and the
     * caller must then leave its local state as it was.
     * @private
     */
    async _sessionWrite(run) {
        if (!this.db) return false;
        try {
            await this._withTimeout(run(), this.WRITE_TIMEOUT_MS);
            return true;
        } catch (error) {
            if (error && error.message === 'lesson-changed') {
                this.addActivityItem({
                    type: 'alert',
                    message: dashT('dash.do.changed', 'The lesson has changed. Check its status before trying again.'),
                    timestamp: Date.now()
                });
                return null;
            }
            if (error && error.message === 'timeout') {
                console.error('[Dashboard] session control write timed out — the session state ' +
                    'on the server is UNCONFIRMED:', error);
            } else {
                console.error('[Dashboard] session control write rejected:', error);
            }
            return false;
        }
    },

    /**
     * Read the local mirror of the active class session. Returns null when
     * absent, unparsable, already ended, or stamped for a different teacher
     * (that record is also removed, so every reader on the page agrees).
     */
    _loadLocalSessionRecord() {
        try {
            const raw = localStorage.getItem('marsvet-active-session');
            if (!raw) return null;
            const session = JSON.parse(raw);
            if (!session || session.state === 'ended') return null;
            // Shared staff-room machine: a record another teacher's hub or
            // dashboard stamped is not ours to show or control (its writes
            // are owner-scoped by rules). Same predicate as hub.html
            // loadActiveSession, and dropped as the hub drops it: the
            // previous teacher signed out without clearing the key (hub
            // handleLogout leaves it), and attention-queue.js on the same
            // page reads the raw key with no owner check — left in place it
            // kept the rail on the other teacher's class while the header
            // showed Start.
            const uid = this.teacherScope && this.teacherScope.uid;
            if (uid && session.teacherId && session.teacherId !== 'unknown' &&
                session.teacherId !== uid) {
                console.warn('[Dashboard] stored session belongs to a different teacher — dropping it');
                try { localStorage.removeItem('marsvet-active-session'); } catch (_) {}
                return null;
            }
            return session;
        } catch (_) {
            return null;
        }
    },

    /**
     * Mirror the in-memory class session to localStorage (full doc shape,
     * same as hub.html — attention-queue.js depends on the fields).
     */
    _persistLocalSessionRecord() {
        try {
            if (this.classSession) {
                localStorage.setItem('marsvet-active-session', JSON.stringify(this.classSession));
            }
        } catch (_) { /* storage unavailable — in-memory state still rules */ }
    },

    /**
     * Forget the class session (ended): clear memory, the localStorage
     * mirror, and the doc listener.
     */
    _clearClassSession() {
        this.classSession = null;
        if (this._storyRead) {
            this._forgetOwnStory();
            this._renderLessonAnswers(null);
        }
        // _clearClassSession cleared the session and the cutoff but never this.groups,
        // so a dashboard tab reused across class periods kept the previous
        // period's group cards on screen and in every KPI average. Ghost teams
        // that had gone home diluted Avg Progress and Avg Collaboration, and
        // the teacher had no way to tell them from the class in front of them.
        //
        // The alerts go too: they are keyed by groupId, so leaving them would
        // strand "Team Alpha is stuck" for a team that no longer exists.
        this.groups = {};
        this.alerts = [];
        this._sessionTeam = {};
        try {
            this.renderGroups();
            this.updateKPIs();
            this.updateSpatialVisualization();
            // The chosen team went with the session: a Send hint pressed
            // after End threw on the missing group and showed nothing at
            // all, and the details kept the old team.
            this._clearSelection();
        } catch (_) { /* pre-render teardown — nothing on screen yet */ }
        try { localStorage.removeItem('marsvet-active-session'); } catch (_) {}
        this._clearSessionAutoLock();
        if (this._classSessionUnsub) {
            try { this._classSessionUnsub(); window.MARSVET_Connection?.feed?.(true); } catch (_) {}
            this._classSessionUnsub = null;
        }
    },

    /**
     * Resolve the teacher's live class session at startup:
     *   1. localStorage 'marsvet-active-session' (stamped by hub.html or a
     *      previous dashboard run in the same browser);
     *   2. Firestore classSessions (newest active/locked doc for the
     *      teacher) — covers a fresh device where the hub never ran;
     * then keep it live via a doc snapshot listener plus cross-tab
     * localStorage 'storage' events (hub tab lock/unlock/end).
     */
    async _initClassSession() {
        this.classSession = this._loadLocalSessionRecord();

        const uid = this.teacherScope && this.teacherScope.uid;
        if (this.db && uid) {
            // The lesson this browser knows shows while the server is asked:
            // on a slow line the header offered Start in the middle of it.
            if (this.classSession) this.updateSessionLockUI();
            // Cleared per attempt: a retry that succeeds must not leave the
            // "unknown" badge standing.
            this._classSessionRecoveryFailed = false;
            try {
                // Bounded: the answer may never come. With the hub in another
                // tab, and a tab of the same browser that was killed rather
                // than closed, the SDK leaves the query open until something
                // else changes, and the page stood without its lesson.
                const snapshot = await this._withTimeout(this.db.collection('classSessions')
                    .where('teacherId', '==', uid)
                    .where('state', 'in', ['active', 'locked'])
                    .orderBy('startTime', 'desc')
                    .limit(1)
                    .get(), this.WRITE_TIMEOUT_MS);
                if (!snapshot.empty) {
                    const fbSession = { ...snapshot.docs[0].data(), sessionId: snapshot.docs[0].id };
                    if (!this.classSession ||
                        new Date(fbSession.startTime) > new Date(this.classSession.startTime)) {
                        this.classSession = fbSession;
                        this._persistLocalSessionRecord();
                    }
                }
                // Without a connection the answer is this browser's own copy.
                if (snapshot.metadata?.fromCache) this._classSessionRecoveryFailed = true;
            } catch (error) {
                // The classSessions query needs a composite index
                // (classSessions: teacherId ASC, state ASC, startTime DESC)
                // and firestore.indexes.json carried NO classSessions entry at
                // all, so it failed FAILED_PRECONDITION in production while a
                // console.warn swallowed it.
                //
                // The consequence is the exact case the code above says it
                // covers: "a fresh device where the hub never ran". With no
                // localStorage mirror to fall back to, the teacher's live
                // session simply never appeared — and the UI then showed
                // "no session", which is a different claim from "we could not
                // check". Recording the failure so updateSessionLockUI can say
                // which one it is.
                this._classSessionRecoveryFailed = true;
                if (error && error.code === 'failed-precondition') {
                    console.error('[Dashboard] Class-session recovery needs a Firestore composite ' +
                        'index (classSessions: teacherId, state, startTime desc). Deploy ' +
                        'firestore.indexes.json.', error);
                } else {
                    console.error('[Dashboard] Could not load class session from server:', error);
                }
            }
        }

        // No live session: if this page's class has a lesson that ended, the
        // page opens on it ended.
        if (!this.classSession) await this._restoreEndedView();

        this._refreshClassSessionCutoff();
        this._refreshTeamsListenerScope();
        this._watchClassSessionDoc();
        // A reload must not drop the only auto-lock the session has.
        this._armSessionAutoLock();
        this.updateSessionLockUI();

        // Same-browser hub tab started/locked/ended a session → adopt it.
        window.addEventListener('storage', (e) => {
            if (e.key === 'marsvet-active-session') this._adoptLocalSessionRecord();
        });
        this._watchForNextLesson();
    },

    /**
     * With no lesson on the page, follow the teacher's newest open lesson, so
     * one started on another device appears by itself. The storage event above
     * covers only a hub tab in the same browser: a live page left open on a
     * tablet said "Teams appear here when the next session starts" and stayed
     * empty until it was reloaded.
     *
     * Only a lesson that starts while the page waits is taken: one already
     * open at the first answer was the startup query's to judge, and may be
     * a past week's that was never ended. Unless that query had no answer:
     * then the first one here stands for it, and a page opened before the
     * connection was up no longer says "Session unknown" over a lesson.
     */
    _watchForNextLesson() {
        const uid = this.teacherScope && this.teacherScope.uid;
        if (!this.db || !uid || this._nextLessonUnsub) return;
        let newest = null;
        this._nextLessonUnsub = this._listen('next lesson', this.db.collection('classSessions')
            .where('teacherId', '==', uid)
            .where('state', 'in', ['active', 'locked'])
            .orderBy('startTime', 'desc')
            .limit(1), snapshot => {
                // A Start of this browser counts once the server has it.
                if (snapshot.metadata?.fromCache || snapshot.metadata?.hasPendingWrites) return;
                const doc = snapshot.docs[0];
                const lesson = doc ? { ...doc.data(), sessionId: doc.id } : null;
                const startMs = (lesson && this._activityMs(lesson.startTime)) || 0;
                const late = newest === null && this._classSessionRecoveryFailed;
                if (late || (newest !== null && startMs > newest)) this._nextLesson = lesson;
                else if (startMs !== newest) this._nextLesson = null;
                newest = Math.max(newest || 0, startMs);
                // Not the page's own, or it would come back as it ends.
                if (this._nextLesson?.sessionId === this.classSession?.sessionId) this._nextLesson = null;
                if (late) this._classSessionRecoveryFailed = false;
                this._takeNextLesson();
                if (late) this.updateSessionLockUI();
            }, { told: false, options: { includeMetadataChanges: true } });
        this.unsubscribers.push(this._nextLessonUnsub);
    },

    /** Show the lesson _watchForNextLesson found, once none runs on the page. */
    _takeNextLesson() {
        const lesson = this._nextLesson;
        if (!lesson || (this.classSession && !this._lessonTimeIsUp(this.classSession))) return;
        this._nextLesson = null;
        try { localStorage.setItem('marsvet-active-session', JSON.stringify(lesson)); } catch (_) { return; }
        this._adoptLocalSessionRecord();
    },

    /**
     * Arm the auto-lock that ends a session when its shared clock runs out.
     *
     * startNewSession wrote `durationMs: 45*60*1000` and
     * `autoLockAfterMinutes: 45` and then armed NOTHING. A session started
     * from the dashboard rather than the hub stayed `state: 'active'` with
     * `endTime: null` forever: the header's "Session Time" climbed
     * indefinitely, the doc was never cleaned up, and SessionJoin kept
     * admitting its MARS-XXXX code long after the class had gone home. The
     * hub has armed the same timer all along (hub.html, loadActiveSession) — the
     * dashboard is the surface that did not.
     *
     * Re-armed on adoption as well as on start, because a dashboard reload
     * would otherwise drop the only timer the session had. Fires immediately
     * when the window has already elapsed, which is what a reload after the
     * end of a session looks like.
     * @private
     */
    _armSessionAutoLock() {
        this._clearSessionAutoLock();
        const s = this.classSession;
        if (!s || s.state !== 'active') return;

        const startedAt = Number(s.liveStartTimeMs) ||
            (s.startTime ? new Date(s.startTime).getTime() : NaN);
        const duration = Number(s.durationMs) ||
            (Number(s.autoLockAfterMinutes) ? Number(s.autoLockAfterMinutes) * 60 * 1000 : NaN);
        if (!isFinite(startedAt) || !isFinite(duration) || duration <= 0) return;

        const remaining = (startedAt + duration) - Date.now();
        // A negative remaining means the session is already over — lock now
        // rather than scheduling into the past (setTimeout would fire
        // immediately anyway, but saying so is clearer than relying on it).
        this._sessionAutoLockTimer = setTimeout(
            () => this._autoLockExpiredSession(),
            Math.max(0, remaining));
    },

    /** js/app-state.js: over for every student, whatever the state says. */
    _lessonTimeIsUp(session) {
        const app = window.AppState;
        return !!(app && typeof app.lessonTimeIsUp === 'function' && app.lessonTimeIsUp(session));
    },

    /** @private */
    _clearSessionAutoLock() {
        if (this._sessionAutoLockTimer) {
            clearTimeout(this._sessionAutoLockTimer);
            this._sessionAutoLockTimer = null;
        }
    },

    /**
     * Flip the session to `locked` when its clock runs out. Silent — no
     * mvConfirm, unlike the teacher's manual lock: nobody is being asked
     * anything, the session simply ended.
     * @private
     */
    async _autoLockExpiredSession() {
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        this._sessionAutoLockTimer = null;
        let session = this.classSession;
        if (!session || !session.sessionId || session.state !== 'active') return;

        // The end by this computer's clock may not be the lesson's
        // (js/app-state.js). The computer that started it keeps its own.
        if (this._startedHere !== session.sessionId) {
            const left = await window.AppState?.timeLeftByTheSite?.(session);
            const id = session.sessionId;
            session = this.classSession;
            if (!session || session.sessionId !== id || session.state !== 'active') return;
            if (left > 0) {
                this._clearSessionAutoLock();
                this._sessionAutoLockTimer = setTimeout(() => this._autoLockExpiredSession(), left);
                this.updateSessionLockUI();
                return;
            }
        }

        // The clock stops submissions even if the record still says active.
        const lockedAt = new Date().toISOString();
        if (this.db) {
            const ok = await this._sessionWrite(() => window.AppState.changeLesson(this.db, session, {
                state: 'locked',
                lockedAt: lockedAt,
                lockedReason: 'time-expired',
            }));
            if (this.classSession?.sessionId !== session.sessionId || ok === null) return;
            if (!ok) {
                this.updateSessionLockUI();
                this.addActivityItem({
                    type: 'alert',
                    message: T('dash.do.autoLockFailed', 'Session time is up. Students’ phones stop accepting reports at the deadline. The lock was not confirmed. Check your connection and press End.'),
                    timestamp: Date.now(),
                    severity: 'warning',
                });
                this._toastLastFailure();
                return;
            }
        }

        session.state = 'locked';
        session.lockedAt = lockedAt;
        session.lockedReason = 'time-expired';

        this._persistLocalSessionRecord();
        this.updateSessionLockUI();
        this.addActivityItem({
            type: 'session_control',
            message: T('dash.do.autoLocked', 'Session time is up — students are locked out.'),
            timestamp: Date.now(),
            severity: 'warning',
        });
    },

    /**
     * Live-follow the classSessions doc so hub-driven lock/unlock/end (or
     * another device) reflects here without a reload.
     */
    _watchClassSessionDoc() {
        if (this._classSessionUnsub) {
            try { this._classSessionUnsub(); window.MARSVET_Connection?.feed?.(true); } catch (_) {}
            this._classSessionUnsub = null;
        }
        if (!this.db || !this.classSession || !this.classSession.sessionId) return;

        const watchedId = this.classSession.sessionId;
        this._classSessionUnsub = this._listen('lesson', this.db.collection('classSessions').doc(watchedId), doc => {
                if (this.classSession?.sessionId !== watchedId) return;
                window.MARSVET_Connection?.feed?.(!doc.metadata?.fromCache);
                if (doc.metadata?.hasPendingWrites || doc.metadata?.fromCache) return;
                const data = doc.exists ? { ...doc.data(), sessionId: doc.id } : null;
                if (!data || data.state === 'ended') {
                    // Ended elsewhere (the hub, another device): the same
                    // summary as an End pressed here, counted before the
                    // teams go.
                    const summary = this._endSummaryFor(this.classSession, data?.endTime);
                    this._clearClassSession();
                    this._showEndSummary(summary);
                    // The start of the next lesson ends the one before it.
                    if (this._nextLesson && this._nextLesson.sessionId !== watchedId) {
                        this._takeNextLesson();
                        return;
                    }
                } else {
                    this.classSession = data;
                    this._persistLocalSessionRecord();
                }
                // The doc may have been unlocked, or its clock replaced
                // by a hub tab. Re-derive the timer from what it now says;
                // _armSessionAutoLock is a no-op for anything not 'active'.
                this._armSessionAutoLock();
                this._refreshClassSessionCutoff();
                this._refreshTeamsListenerScope();
                this.updateSessionLockUI();
                if (this.classSession) this.renderSpatialMarkers();
            }, { options: { includeMetadataChanges: true } });
        this.unsubscribers.push(this._classSessionUnsub);
    },

    /**
     * Re-read the localStorage mirror after a cross-tab change and rebind
     * the doc listener if the session identity changed.
     */
    _adoptLocalSessionRecord() {
        const next = this._loadLocalSessionRecord();
        const prev = this.classSession;
        const prevId = prev && prev.sessionId;
        const nextId = next && next.sessionId;
        this.classSession = next;
        // The record went away under the page (a hub tab ended the session,
        // and its doc listener goes below): ask the doc whether it ended.
        if (!next && prevId) this._checkEndedElsewhere(prev);
        if (!next) {
            if (this._classSessionUnsub) {
                try { this._classSessionUnsub(); window.MARSVET_Connection?.feed?.(true); } catch (_) {}
                this._classSessionUnsub = null;
            }
        } else if (nextId !== prevId) {
            this._watchClassSessionDoc();
            if (this._lessonFeeds) this.setupRealtimeListeners();
        }
        // A hub tab just told us about a session, so "unknown" no
        // longer applies however the earlier Firestore read went.
        if (next) this._classSessionRecoveryFailed = false;
        this._armSessionAutoLock();
        this._refreshClassSessionCutoff();
        // A hub tab in the same browser can switch classes under us.
        this._refreshTeamsListenerScope();
        this.updateSessionLockUI();
        this.renderSpatialMarkers();
    },

    /**
     * A session whose local record vanished: once its doc says it ended, the
     * page shows the end summary and lets the teams go, as when End is
     * pressed here. Anything else leaves the page as it was.
     *
     * Followed, not read once: the hub drops the record on the local echo of
     * its End, before the server has it, so a single read here still said
     * "active" and the page kept its teams "active" after the lesson.
     * @private
     */
    _checkEndedElsewhere(prev) {
        if (!this.db || !prev || !prev.sessionId) return;
        let unsub = null, done = false;
        const stop = () => { done = true; if (unsub) unsub(); };
        unsub = this.db.collection('classSessions').doc(prev.sessionId)
            .onSnapshot({ includeMetadataChanges: true }, doc => {
                if (done) return;
                if (this.classSession) return stop();   // a new session was adopted meanwhile
                if (doc.metadata?.hasPendingWrites || doc.metadata?.fromCache) return;
                const data = doc.exists ? (doc.data() || {}) : null;
                if (data && data.state !== 'ended') return;
                stop();
                if (!data) return;
                const summary = this._endSummaryFor(prev, data.endTime);
                this._clearClassSession();
                this._showEndSummary(summary);
            }, stop);
        if (done) unsub();
        this.unsubscribers.push(stop);
    },

    /**
     * Derive the student-session cutoff from the active class session:
     * its startTime upper-bounds any legitimate student session for it.
     * Used by the groups listener so the dashboard doesn't lump in stale
     * sessions from other classes / earlier test runs.
     */
    _refreshClassSessionCutoff() {
        this._classSessionCutoffMs = null;
        const session = this.classSession;
        if (session && session.startTime) {
            const ts = new Date(session.startTime).getTime();
            if (Number.isFinite(ts)) this._classSessionCutoffMs = ts;
        }
    },

    /**
     * Decide whether a student-session document belongs to the teacher's
     * currently-active class session. If we have no cutoff (teacher hasn't
     * started a class session yet), keep the previous "show everything"
     * behaviour so nothing breaks for users who relied on it.
     */
    _sessionBelongsToCurrentClass(sessionData) {
        // No class session — show everything, unless the page shows a lesson
        // that ended: then no team is live (after End, a reload or Back must not
        // show the class's teams "active" again, since their devices' session
        // docs stay open).
        if (!this.classSession) return !this._endSummary;
        if (!sessionData) return false;

        // Membership was decided PURELY on time:
        //
        //     return started >= this._classSessionCutoffMs;
        //
        // The cutoff is the class session's startTime on the TEACHER's clock;
        // each student session's startTime comes from the STUDENT's device
        // clock. A tablet running a few minutes behind — routine on school
        // hardware that is not NTP-synced — put a genuinely-present student
        // before the cutoff, so their group card never appeared and their
        // events, attributed via the session→team map built from sessions
        // that pass the filter, became unattributable. The teacher saw them
        // as absent.
        //
        // And it cut the other way too: a purely temporal test happily
        // INCLUDES a second class the same teacher runs concurrently, because
        // those sessions also started after the cutoff.
        //
        // A class keeps its id across lessons. The join code identifies the lesson.
        const claimed = this.classSession;
        if (sessionData.teacherUid && claimed.teacherId && claimed.teacherId !== 'unknown' &&
            sessionData.teacherUid !== claimed.teacherId) return false;
        if (sessionData.classCode && claimed.classCode) {
            return String(sessionData.classCode) === String(claimed.classCode);
        }
        if (sessionData.classId && claimed.classId) {
            return String(sessionData.classId) === String(claimed.classId);
        }

        // Neither side carries an identity (a student who started outside any
        // live class session, or a legacy doc). Fall back to time — but with a
        // tolerance window, so ordinary device clock skew no longer erases a
        // student who is sitting in the room.
        if (!this._classSessionCutoffMs) return true;
        if (!sessionData.startTime) return false;
        const started = new Date(sessionData.startTime).getTime();
        if (!Number.isFinite(started)) return false;
        return started >= (this._classSessionCutoffMs - this.CLASS_MEMBERSHIP_SKEW_MS);
    },

    /**
     * The group of the team that `who` names (a session, an event, a team
     * document), or null when the page has none. A team is known by its id.
     * A phone that could not read its roster sends no id: then the name
     * decides, unless the class or the teacher is another one.
     */
    _teamOf(who) {
        const all = Object.keys({ ...this._teamWho, ...this.groups });
        const known = (id) => this._teamWho[id] || { name: id };
        const differ = (a, b) => !!a && !!b && String(a) !== String(b);
        if (who.teamId) {
            const same = all.find((id) => known(id).teamId === who.teamId);
            if (same) return same;
        }
        return (who.teamName && all.find((id) => {
            const team = known(id);
            return team.name === who.teamName &&
                ['teamId', 'classId', 'teacherUid'].every((key) => !differ(team[key], who[key]));
        })) || null;
    },

    /**
     * The id of a new group: the team's name, which the cards show and the
     * messages quote. Two teams can have one name (two teachers' on an
     * administrator's page, two classes' with no lesson on screen), and shared
     * one card, with the words, the alerts and the hints of both. The second
     * one's name says its class, or its code in the same class.
     */
    _newGroupId(session) {
        const name = session.teamName || session.id;
        const className = session.className || session.classId;
        const namesakes = Object.values(this._teamWho).filter((team) => team.name === name);
        const parts = [namesakes.some((team) => team.className === className) ? null : className, session.teamId, session.id];
        let id = name;
        for (const part of parts) {
            if (!this._teamWho[id]) break;
            if (part) id = `${name} · ${part}`;
        }
        return id;
    },

    /**
     * Update or add a group.
     *
     * `isLiveChange` marks a session-doc change observed while the page
     * was already listening (Firestore change.type 'modified') — a live
     * signal for the shared ACTIVE_WINDOW_MS "active" definition. Initial
     * 'added' docs only count via their own timestamps, since the first
     * snapshot replays docs that may be arbitrarily old.
     */
    updateGroup(sessionData, isLiveChange = false) {
        const groupId = this._teamOf(sessionData) || this._newGroupId(sessionData);
        const who = this._teamWho[groupId] || (this._teamWho[groupId] = { name: sessionData.teamName || sessionData.id });
        for (const key of ['teamId', 'classId', 'className', 'teacherUid']) who[key] = who[key] || sessionData[key] || null;
        const isNewSession = !this.groups[groupId]
            || (!!sessionData.id && this._sessionTeam[sessionData.id] !== groupId);

        if (!this.groups[groupId]) {
            // A team that was away for longer than a page change
            // (_sessionClosed) comes back as the team it was: the same
            // colour, no second "joined" row.
            if (!this._teamColors) this._teamColors = {};
            const teamKey = sessionData.teamId || groupId;
            const back = this._teamColors[teamKey];
            if (!back) this._teamColors[teamKey] = this.getGroupColor(Object.keys(this._teamColors).length);
            this.groups[groupId] = {
                id: groupId,
                sessions: [],
                currentLocation: 0,
                // Null, not 0. A group that has just appeared has
                // reported no position and no collaboration yet; a 0 here
                // would enter the KPI averages as a real reading.
                hasProgress: false,
                progress: null,
                collaborationScore: null,
                lastActivity: Date.now(),
                lastSignalMs: 0,
                status: 'active',
                // Stations the group has REPORTED being at, in visit order —
                // the data behind the Spatial Overview's movement trails.
                locationHistory: [],
                color: this._teamColors[teamKey]
            };
            // At the time the team's session started, not when this page first saw
            // it: on load
            const startedMs = this._activityMs(sessionData.startTime)
                || this._activityMs(this.classSession && this.classSession.startTime);
            const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
            if (!back) this.addActivityItem({
                type: 'group_joined',
                groupId,
                message: T('dash.feed.joined', `${groupId} joined the session`, { team: groupId }),
                timestamp: startedMs || Date.now()
            });
        }

        // Let events (which carry only sessionId) resolve to the group.
        if (sessionData.id) this._sessionTeam[sessionData.id] = groupId;
        // …and the feed's rows, which carry the team's id.
        if (sessionData.teamId) {
            if (!this._teamIdName) this._teamIdName = {};
            this._teamIdName[sessionData.teamId] = groupId;
        }

        // Update group data
        const group = this.groups[groupId];
        // The team as the teacher formed it, when it was read first: the
        // roles the card lights follow its size (_seatSizeForGroup). By
        // the id, as another class may have a team of the same name.
        if (who.teamId && group.teamData?.id !== who.teamId) group.teamData = this._teamDocs?.[who.teamId];
        // The group.sessions push is conditional, because updateGroup runs on
        // 'added' AND 'modified' and la-module re-saves each session doc every
        // 60s: an unconditional push would accumulate ONE COPY PER HEARTBEAT
        // instead of one per member, and the Speaking Distribution doughnut
        // and Turn Balance stat would count those copies (a chart of who has been
        // connected longest, labelled as who is speaking). Session docs carry no
        // collaborationMetrics.turnTaking.
        //
        // Replace-by-id, so a heartbeat refreshes the member's entry instead
        // of adding another.
        const _sessionKey = sessionData.id || sessionData.sessionId || null;
        const _existingAt = _sessionKey
            ? group.sessions.findIndex(s => (s.id || s.sessionId) === _sessionKey)
            : -1;
        if (_existingAt >= 0) {
            group.sessions[_existingAt] = sessionData;
        } else {
            group.sessions.push(sessionData);
        }

        // "Active" signal (see ACTIVE_WINDOW_MS): the doc's own start/end
        // stamps, plus "now" when the doc changed under a live listener.
        const startMs = sessionData.startTime ? new Date(sessionData.startTime).getTime() : NaN;
        if (Number.isFinite(startMs)) group.lastSignalMs = Math.max(group.lastSignalMs || 0, startMs);
        const endMs = sessionData.endTime ? new Date(sessionData.endTime).getTime() : NaN;
        if (Number.isFinite(endMs)) group.lastSignalMs = Math.max(group.lastSignalMs || 0, endMs);
        // Events read before their session belong to this team as well.
        if (isNewSession) this._claimTeamEvents(groupId);
        this._sessionOpened(sessionData);
        if (isLiveChange) group.lastSignalMs = Date.now();
        // `|| 0` and `|| Math.round(...)` turned "the client never
        // reported its position" into "the team is at station 1, 50% done".
        // No writer produced currentLocationIndex or progressPercentage, so
        // that was every team, all lesson, in every real class — while demo
        // mode hardcodes the fields and showed correct cards in testing.
        //
        // la-module now stamps them on each heartbeat. A client that has not
        // reported yet (still starting up, or an older build) leaves them
        // ABSENT, and absent must render as unknown rather than as a number
        // the teacher will act on. `hasProgress` is what the card and the KPIs
        // key off.
        //
        // The position is PER-DEVICE as well (see the score below): the team
        // stands where most of its phones do.
        const place = this._teamPlace(group.sessions) || sessionData;
        const reportedLocation = place.currentLocationIndex;
        group.hasProgress = typeof reportedLocation === 'number' &&
            isFinite(reportedLocation) && reportedLocation >= 0;
        group.currentLocation = group.hasProgress ? reportedLocation : 0;
        // (When the group last moved station is no longer kept: it timed the
        // old "at the same station for 5 minutes" alert, which the rail's rule
        // replaced; see "Alert rules" above.)
        // Movement trail: record each REPORTED station in visit order (never
        // the location-0 fallback of an unreported position). Capped — a
        // lesson visits a handful of stations, not hundreds.
        if (group.hasProgress) {
            if (!Array.isArray(group.locationHistory)) group.locationHistory = [];
            const last = group.locationHistory[group.locationHistory.length - 1];
            if (last !== group.currentLocation) {
                group.locationHistory.push(group.currentLocation);
                if (group.locationHistory.length > 12) group.locationHistory.shift();
            }
        }
        // Progress: the stamped percentage, else derived from the reported
        // station. `??` not `||` — a genuine 0% (nothing finished yet) is a
        // real reading and must not fall through to the derived value.
        // A finite number only, clamped to 0-100: the card writes it into
        // innerHTML and a style attribute, and any signed-in session, an
        // anonymous one included, may create a sessions doc with markup there.
        const reportedProgress = place.progressPercentage;
        group.progress = group.hasProgress
            ? ((typeof reportedProgress === 'number' && isFinite(reportedProgress))
                ? Math.min(100, Math.max(0, Math.round(reportedProgress)))
                : Math.round(((group.currentLocation + 1) / this.STATIONS_PER_SESSION) * 100))
            : null;
        group.lastActivity = Date.now();

        // Extract collaboration metrics if available. Null, not 0, when the
        // client reported none: 0 is the score of a team that collaborated on
        // nothing, which is a claim about them rather than about the data.
        //
        // The score is PER-DEVICE (each member's CASES state), and the docs
        // stream in per member — last-writer-wins let a freshly opened page
        // (score 0) overwrite the recorder's real score for the whole card.
        // Keep the strongest report seen during the session: a team's collaboration
        // is at least what its best-informed device measured.
        const collab = sessionData.collaborationMetrics?.interdependenceScore;
        if (typeof collab === 'number' && isFinite(collab)) {
            group.collaborationScore = Math.max(
                (typeof group.collaborationScore === 'number' ? group.collaborationScore : 0),
                collab);
        }

        // Check for alerts
        this.checkGroupAlerts(group);

        // Re-render group card
        this.renderGroupCard(groupId);
    },

    /**
     * The report that stands for the team's position: each member's latest one,
     * at the station that most of them are at (the further of two with as many).
     * The card took whichever phone reported last, so while a team moved on it
     * went back and forth between two stations with every heartbeat, and the
     * trail listed moves that nobody made. Null when no phone has said where it is.
     */
    _teamPlace(sessions) {
        const latest = new Map();
        const at = (s) => String(s.lastActivityAt || s.startTime || '');
        (sessions || []).forEach((s) => {
            const n = s.currentLocationIndex;
            if (typeof n !== 'number' || !isFinite(n) || n < 0) return;
            const who = s.userId || s.id;
            if (!latest.has(who) || at(s) >= at(latest.get(who))) latest.set(who, s);
        });
        const phones = {};
        latest.forEach((s) => { phones[s.currentLocationIndex] = (phones[s.currentLocationIndex] || 0) + 1; });
        return [...latest.values()].sort((a, b) =>
            phones[b.currentLocationIndex] - phones[a.currentLocationIndex]
            || b.currentLocationIndex - a.currentLocationIndex
            || (at(b) > at(a) ? 1 : -1))[0] || null;
    },

    /**
     * How many students the card counts. By student and not by session, the
     * way _teamPlace counts them: a phone that died leaves its session open,
     * and the student's next phone brings another one.
     */
    _memberCount(group) {
        const sessions = (group && group.sessions) || [];
        return new Set(sessions.map((s) => s.userId || s.id).filter(Boolean)).size || sessions.length;
    },

    /**
     * A session closed. Every page change closes it, and the next page opens
     * it again a few seconds later, so when all the phones of a team go to
     * the AR view its last session closes. That one is kept for a minute:
     * the team stays on the page as it is, with its alert, and stays the
     * chosen one with what the teacher is writing to it.
     */
    _sessionClosed(data) {
        const groupId = this._sessionTeam[data.id] || data.teamName || data.id;
        const group = this.groups[groupId];
        const isLast = !!group && !!(group.sessions || []).length
            && group.sessions.every((s) => (s.id || s.sessionId) === data.id);
        if (!isLast) { this.removeSession(data); return; }
        const away = this._awaySessions || (this._awaySessions = {});
        const leave = () => {
            if (away[data.id] !== entry) return;
            delete away[data.id];
            clearTimeout(entry.timer);
            if (this.groups[groupId] !== group) return;
            this.removeSession(data);
            this.updateSpatialVisualization();   // no snapshot follows to draw the map again
        };
        const entry = away[data.id] = { who: data.userId || null, leave };
        entry.timer = setTimeout(leave, this.PAGE_CHANGE_MS);
    },

    /** The page that follows has opened its session: see _sessionClosed. */
    _sessionOpened(sessionData) {
        const away = this._awaySessions || {};
        const back = away[sessionData.id];
        if (back) { clearTimeout(back.timer); delete away[sessionData.id]; }
        // The student goes on in another session, perhaps in another team.
        Object.values(away).forEach((entry) => {
            if (entry.who && entry.who === sessionData.userId) entry.leave();
        });
    },

    /**
     * One member's session ended. Drop that session, keep the group
     * until its last one goes.
     *
     * The group is the one updateGroup gave the session, and the session is
     * matched by the same session key updateGroup dedupes on, so a doc that
     * arrived as `added` and leaves as `removed` is the same row both times.
     */
    removeSession(sessionData) {
        const groupId = this._sessionTeam[sessionData.id] || sessionData.teamName || sessionData.id;
        const group = this.groups[groupId];
        if (!group) return;
        const key = sessionData.id || sessionData.sessionId || null;
        if (key) {
            group.sessions = (group.sessions || [])
                .filter((s) => (s.id || s.sessionId) !== key);
        }
        if (!group.sessions || group.sessions.length === 0) {
            this.removeGroup(groupId);
            return;
        }
        // Still a live team, one member fewer. The card's figures are derived
        // from group.sessions at render time, so a repaint is the whole
        // update; the KPIs read the same groups map.
        this.renderGroups();
        this.updateKPIs();
    },

    /**
     * Remove a group. Also resolves any open alerts pinned to that
     * groupId so the top alert bar doesn't pile up "X has been at the
     * same location for N mins" banners for groups that no longer
     * belong to the active class (the pile-up is what filled the top of the
     * screen when a tab was left open across class sessions).
     */
    removeGroup(groupId) {
        if (this.groups[groupId]) {
            delete this.groups[groupId];
            this.renderGroups();
        }
        // A team that left cannot stay the chosen one: its details and its
        // Send hint would point at nothing.
        if (this.selectedGroupId === groupId && typeof this._clearSelection === 'function') {
            this._clearSelection();
        }
        let alertsChanged = false;
        for (const alert of this.alerts) {
            if (alert.groupId === groupId && !alert.resolved) {
                alert.resolved = true;
                alert.resolvedAt = Date.now();   // See dismissAlert
                alertsChanged = true;
            }
        }
        if (alertsChanged) {
            this.updateAlertBar();
        }
        this.updateKPIs();
    },

    /**
     * Get color for group visualization
     */
    getGroupColor(index) {
        // The fourth is not the danger red (#B3261E): a team
        // colour must not look like an alert.
        const colors = ['#121A24', '#11657D', '#0D5DC1', '#6B4FA0', '#4E5F94', '#247D75', '#8A650A', '#A8612C'];
        return colors[index % colors.length];
    },

    // A snapshot can replace the control under the teacher's finger.
    _keepLiveFocus(container, fallbackId) {
        const current = document.activeElement;
        if (!current || !container.contains(current)) return () => {};
        const key = ['data-group-id', 'data-draft', 'data-alert-id'].find(k => current.hasAttribute(k));
        const selector = key ? `[${key}="${this._cssEscape(current.getAttribute(key))}"]` : '.team-grade-link';
        return () => {
            if (current.isConnected || document.activeElement !== document.body) return;
            const next = container.querySelector(selector);
            if (next) next.focus({ preventScroll: true });
            else document.getElementById(fallbackId)?.focus();
        };
    },

    /**
     * Render all groups
     */
    renderGroups() {
        const container = document.getElementById('groups-grid');
        const restore = this._keepLiveFocus(container, 'group-filter');
        const groupIds = Object.keys(this.groups);
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;

        if (groupIds.length === 0) {
            // After End the list says so, rather than "waiting" for a class
            // that has gone (the summary above it says what happened).
            const ended = !!this._endSummary;
            container.innerHTML = `
                <div class="empty-state">
                    <div class="empty-icon"><span class="micon micon-radio" aria-hidden="true"></span></div>
                    <div class="empty-title">${ended ? T('dash.teams.endedTitle', 'The session has ended') : T('dash.teams.waitingTitle', 'Waiting for teams')}</div>
                    <div class="empty-text">${ended
                        ? T('dash.teams.endedText', 'Teams appear here when the next session starts.')
                        : T('dash.teams.waitingText', 'Teams appear here when students join the session. Students who take no part in the research are not shown here, because the app saves nothing from them.')}</div>
                </div>
            `;
            restore();
            return;
        }

        const visible = groupIds.filter(id => this._groupMatchesFilter(id));
        if (visible.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <div class="empty-icon"><span class="micon micon-radio" aria-hidden="true"></span></div>
                    <div class="empty-title">${T('dash.teams.noMatchTitle', 'No teams match the current filter')}</div>
                    <div class="empty-text">${T('dash.teams.noMatchText', 'Switch the filter back to "All Teams" to see everyone')}</div>
                </div>
            `;
            restore();
            return;
        }

        container.innerHTML = visible.map(groupId => this.createGroupCardHTML(groupId)).join('');
        restore();
    },

    /**
     * Does a group pass the Teams Overview dropdown filter?
     * Categories mirror the card badge: "active" is the shared
     * ACTIVE_WINDOW_MS definition, "struggling" is an unresolved alert,
     * "completed" is a team that has finished the story (_hasFinished).
     */
    _groupMatchesFilter(groupId) {
        const group = this.groups[groupId];
        if (!group) return false;
        switch (this.groupFilter || 'all') {
            case 'active':
                return this._isGroupActive(group);
            case 'struggling':
                return this.alerts.some(a => a.groupId === groupId && !a.resolved);
            case 'completed':
                return this._hasFinished(group);
            default:
                return true;
        }
    },

    /**
     * Render a single group card
     */
    renderGroupCard(groupId) {
        const container = document.getElementById('groups-grid');
        const restore = this._keepLiveFocus(container, 'group-filter');
        const existingCard = container.querySelector(`[data-group-id="${this._cssEscape(groupId)}"]`);

        // Respect the Teams Overview filter on incremental updates too — a
        // card that no longer matches leaves, one that starts matching joins.
        if (!this._groupMatchesFilter(groupId)) {
            if (existingCard) existingCard.remove();
            restore();
            return;
        }

        if (existingCard) {
            existingCard.outerHTML = this.createGroupCardHTML(groupId);
        } else {
            // Remove empty state if present
            const emptyState = container.querySelector('.empty-state');
            if (emptyState) {
                emptyState.remove();
            }
            container.insertAdjacentHTML('beforeend', this.createGroupCardHTML(groupId));
        }
        restore();
        // The card's inline onclick (createGroupCardHTML) is its one click
        // handler; a second listener here ran selectGroup twice per click.

        // The chosen team's details follow its card: they were drawn once,
        // when the team was chosen, and then stood still.
        if (groupId === this.selectedGroupId) this.updateGroupDetails(groupId);
    },

    /**
     * Create HTML for a group card
     */
    createGroupCardHTML(groupId) {
        const group = this.groups[groupId];
        const isSelected = this.selectedGroupId === groupId;
        const isStruggling = this.alerts.some(a => a.groupId === groupId && !a.resolved);

        // Card status shares the KPI's definition of "active" (ACTIVE_WINDOW_MS)
        // so the badge and the "Active Groups" count can never disagree. A
        // team the stuck rule names reads "needs help": its card stayed a
        // green "active" beside the rail's card.
        const statusClass = this._shownStatusClass(groupId);

        const roleIcons = {
            navigator: '<span class="micon micon-compass" aria-hidden="true"></span>',
            narrator: '<span class="micon micon-mic" aria-hidden="true"></span>',
            recorder: '<span class="micon micon-square-pen" aria-hidden="true"></span>',
            critic: '<span class="micon micon-search" aria-hidden="true"></span>'
        };

        // Get active roles from sessions. A paired seat holds both of its
        // roles: four roles operate in every team, so in a team of three the
        // Navigator+Narrator student lights both, and in a team of two each
        // student lights a pair (_seatRoles mirrors TeamComposition.seatsFor).
        const seatSize = this._seatSizeForGroup(group);
        const activeRoles = new Set();
        group.sessions.map(s => s.role).filter(Boolean)
            .forEach(r => this._seatRoles(r, seatSize).forEach(x => activeRoles.add(x)));

        const memberCount = this._memberCount(group);

        // groupId is sessionData.teamName — student-controlled and
        // anonymous-writable, so escape it everywhere it enters markup and
        // pass it to the click handler via data-* rather than an inline JS
        // string (same pattern as the student email at setStudentLevel).
        const groupIdEsc = this._escapeHtml(groupId);

        // The Collab Score tile appears once the team has a reading. A dash
        // on every card ("COLLAB SCORE —", four times) told the user-test
        // teachers nothing; the dash is still the rule wherever a figure is
        // shown and not yet measured (Station —, the details' progress).
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const stationLine = group.hasProgress
            ? T('dash.card.station', `Station ${group.currentLocation + 1}/${this.STATIONS_PER_SESSION}`,
                { n: group.currentLocation + 1, total: this.STATIONS_PER_SESSION })
            : T('dash.card.stationUnknown', 'Station —');
        const shownProgress = this._displayProgress(group);
        // The team's name is the class's own data: the page's language does
        // not apply to it (translate="no").
        return `
            <div class="group-card ${isSelected ? 'selected' : ''} ${isStruggling ? 'struggling' : ''}"
                 data-group-id="${groupIdEsc}"
                 role="button" tabindex="0" aria-pressed="${isSelected ? 'true' : 'false'}"
                 data-on-keydown="Dashboard._activateOnKey(event, this)"
                 data-on-click="Dashboard.selectGroup(this.dataset.groupId)">
                <div class="group-card-header">
                    <div class="group-name" translate="no">
                        <span class="group-dot" style="background: ${group.color}"></span>
                        ${groupIdEsc}
                    </div>
                    <span class="group-status ${statusClass}">${T('dash.state.' + statusClass, statusClass)}</span>
                </div>

                <div class="group-progress">
                    <div class="progress-header">
                        <span>${stationLine}</span>
                        <span>${shownProgress !== null ? `${shownProgress}%` : '—'}</span>
                    </div>
                    <div class="progress-bar">
                        <div class="progress-fill" style="width: ${shownProgress !== null ? shownProgress : 0}%"></div>
                    </div>
                </div>

                <div class="group-metrics">
                    ${(typeof group.collaborationScore === 'number' && isFinite(group.collaborationScore)) ? `
                    <div class="metric-item">
                        <div class="metric-value">${group.collaborationScore}</div>
                        <div class="metric-label">${T('dash.card.collab', 'Collab Score')}</div>
                    </div>` : ''}
                    <div class="metric-item">
                        <div class="metric-value">${this.getSessionDuration(group)}</div>
                        <div class="metric-label">${T('dash.card.elapsed', 'Elapsed')}</div>
                    </div>
                    <div class="metric-item">
                        <div class="metric-value">${memberCount}</div>
                        <div class="metric-label">${memberCount === 1 ? T('dash.card.member', 'Member') : T('dash.card.members', 'Members')}</div>
                    </div>
                    <div class="metric-item">
                        <div class="metric-value">${this.getTimeSinceActivity(this._teamLastActivityMs(group))}</div>
                        <div class="metric-label">${T('dash.card.lastActive', 'Last Active')}</div>
                    </div>
                </div>

                ${this._roleShareHTML(groupId, activeRoles, roleIcons)}

                ${this._writingStatusHTML(this._teamWritingStatus(group))}
            </div>
        `;
    },

    /**
     * The roles a student's seat holds, for a team of the given size: the
     * dashboard does not load js/team-composition.js, so the seat table is
     * restated here (a unit test pins it to TeamComposition.seatsFor).
     *   3 → [navigator, narrator], [recorder], [critic]
     *   2 → [navigator, narrator], [recorder, critic]
     *   4 → one role per seat
     */
    _seatRoles(role, teamSize) {
        const size = Number(teamSize);
        const pairs = size === 3 ? [['navigator', 'narrator']]
            : (size === 2 ? [['navigator', 'narrator'], ['recorder', 'critic']] : []);
        const seat = pairs.find(p => p.indexOf(role) !== -1);
        return seat ? seat.slice() : [role];
    },

    /**
     * Over how many places the team's roles are shared, as the students' role
     * cards count them (js/team-size.js seats(), which the dashboard does not
     * load; a unit test pins the two together): the declared size, or the
     * teacher's list where a student has left the team for good, unless the
     * roles were given out in the bigger team.
     */
    _seatSizeForGroup(group) {
        const declared = this._teamSizeForGroup(group);
        const team = (group && group.teamData) || {};
        const listed = Array.isArray(team.roster) ? team.roster.length : 0;
        const members = Array.isArray(team.members) ? team.members.filter(Boolean) : [];
        const size = Math.max(listed, members.length);
        if (!listed || size < 2 || size >= declared) return declared;
        const held = new Set(members.map((m) => m.role));
        const fromBiggerTeam = (held.has('navigator') && held.has('narrator')) || (size === 2 && held.has('critic'));
        return fromBiggerTeam ? declared : size;
    },

    // Role colours, shared with the Collaboration Analytics doughnut.
    ROLE_COLORS: { navigator: '#121A24', narrator: '#4E5F94', recorder: '#11657D', critic: '#0D5DC1' },

    /**
     * The per-role share of the team's logged contributions: a stacked bar
     * over the four roles and each role's percentage under its icon. The
     * counts are _teamTurnCounts — the canonical turn set the doughnut, the
     * leaderboard and the research export read — so the card and the
     * exported turn balance describe the same events. No contributions yet is
     * an empty bar and dashes, not an even split.
     */
    _roleShareHTML(groupId, activeRoles, roleIcons) {
        const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
        const counts = this._teamTurnCounts(groupId);
        const total = ROLES.reduce((a, r) => a + (counts[r] || 0), 0);
        const pct = (r) => (total ? Math.round(((counts[r] || 0) / total) * 100) : null);
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const name = (r) => T('dash.role.' + r, r.charAt(0).toUpperCase() + r.slice(1));
        const list = ROLES.map((r) => `${name(r)} ${pct(r)}%`).join(', ');
        const label = total
            ? T('dash.share.label', 'Share of logged contributions: ' + list, { list })
            : T('dash.share.none', 'No contributions logged yet');
        const segs = total
            ? ROLES.filter((r) => counts[r] > 0).map((r) =>
                `<span class="share-seg" style="width: ${(counts[r] / total) * 100}%; background: ${this.ROLE_COLORS[r]};"></span>`).join('')
            : '';
        // Each icon carries its role's name: four bare icons over percentages
        // meant nothing to the user-test teachers. A role nobody holds is
        // muted by colour, not by opacity, which took the text below the
        // contrast minimum.
        return `
                <div class="group-share">
                    <div class="share-caption">${T('dash.share.caption', 'Contributions by role')}</div>
                    <div class="share-bar" role="img" aria-label="${label}" title="${label}">${segs}</div>
                    <div class="group-roles">
                        ${ROLES.map((role) => `
                            <span class="role-share${activeRoles.has(role) ? '' : ' role-share--absent'}"
                                  title="${name(role)}${activeRoles.has(role) ? T('dash.share.roleActive', ' (active)') : T('dash.share.roleAbsent', ' (not joined)')} · ${total ? T('dash.share.rolePct', pct(role) + '% of logged contributions', { pct: pct(role) }) : T('dash.share.roleNone', 'no contributions yet')}">
                                <span class="role-share-icon" style="color: ${this.ROLE_COLORS[role]};">${roleIcons[role]}</span>
                                <span class="role-share-name">${name(role)}</span>
                                <span class="role-share-pct">${total ? pct(role) + '%' : '—'}</span>
                            </span>
                        `).join('')}
                    </div>
                </div>`;
    },

    /**
     * The team's writing status for the station it is at, from the
     * Recorder's live draft channel (teamDrafts). The attention queue on the
     * page already listens to it, scoped to the class's teams, so the card
     * reads that cache (AttentionQueue.getTeamDrafts) instead of opening a
     * second listener on a collection rewritten on every keystroke.
     *
     * @returns {{state: 'not-started'|'drafting'|'submitted', words: number}|null}
     *   null when the draft feed is not live for the team: unknown, never
     *   "Not started".
     */
    _teamWritingStatus(group) {
        const all = this._teamLessonDrafts(group);
        if (!all) return null;
        // One draft per station: describe the station the team is at, not
        // the one it finished.
        const drafts = group.hasProgress
            ? all.filter((d) => Number(d.locationIndex) === group.currentLocation)
            : all;
        // Reports the team has sent this lesson at its other stations: Team
        // A's card read "Drafting · 7 words" beside its 126-word report in
        // the feed.
        const sent = all.filter((d) => d.submitted && drafts.indexOf(d) === -1).length;
        const latest = drafts.reduce((a, d) =>
            (!a || (d.updatedAtMs || 0) > (a.updatedAtMs || 0)) ? d : a, null);
        if (!latest) return { state: 'not-started', words: 0, sent };
        // The words the team typed (attention-queue.js typedWords): an empty
        // template is not 140 words of drafting.
        const counted = Number.isFinite(latest.typedWords) ? latest.typedWords
            : String(latest.text || '').trim().split(/\s+/).filter(Boolean).length;
        const words = (latest.submitted && Number.isFinite(latest.wordCount) && latest.wordCount > 0)
            ? latest.wordCount : counted;
        if (latest.submitted) return { state: 'submitted', words, sent };
        return words > 0 ? { state: 'drafting', words, sent } : { state: 'not-started', words: 0, sent };
    },

    /**
     * The progress a team's card, its details and the class average show:
     * the share of the lesson's reports that the team has sent,
     * from the drafts feed the card's "Writing" line reads. The station
     * figure (group.progress, from sessions.progressPercentage, which the
     * research export keeps) reached 100% on arriving at the last station,
     * so a team still drafting its second report read 100% (Codex QA,
     * 18 Dec 2026). Without the feed for the team, that figure, as before;
     * null (shown as "—") before the team reports a station.
     */
    _displayProgress(group) {
        if (!group || !group.hasProgress) return null;
        const all = this._teamLessonDrafts(group);
        if (!all) return group.progress;
        const total = this.REPORTS_PER_SESSION || this.STATIONS_PER_SESSION;
        const sent = new Set(all.filter((d) => d && d.submitted).map((d) => Number(d.locationIndex)));
        return Math.min(100, Math.round((sent.size / total) * 100));
    },

    /**
     * The team's drafts from this lesson (teamDrafts, through the rail's
     * listener), or null when the feed is not live for the team.
     */
    _teamLessonDrafts(group) {
        const aq = window.AttentionQueue;
        const feed = (aq && typeof aq.getTeamDrafts === 'function') ? aq.getTeamDrafts() : null;
        if (!feed || !group) return null;
        // teamDrafts.teamId is app.js's channel key: the team doc id, or
        // 'code_<CODE>' from a device that never resolved the team doc.
        const keys = [];
        const teamId = this._realTeamId(group.id);
        if (teamId) keys.push(String(teamId));
        const code = group.teamData && group.teamData.code;
        if (code) keys.push('code_' + String(code).trim().toUpperCase());
        if (!keys.some((k) => feed.teamKeys.indexOf(k) !== -1)) return null;
        const s = this.classSession;
        const sinceMs = (s && s.startTime) ? new Date(s.startTime).getTime() : NaN;
        return feed.drafts.filter((d) => keys.indexOf(d.teamKey) !== -1 &&
            (!Number.isFinite(sinceMs) || (d.updatedAtMs || 0) >= sinceMs));
    },

    /**
     * When the team last did something: its newest event the page has seen
     * or its newest draft. A team the rail called stuck read "Last active:
     * now", from its devices' heartbeats. The heartbeat
     * time stands in only while neither feed has anything from the team.
     * The lesson's events, not this page's last 500: those are seven minutes
     * of a full class, and a team silent for longer read "now" again.
     */
    _teamLastActivityMs(group) {
        let last = 0;
        for (const ev of this._lessonEvents(group.id)) {
            if (ev.tsMs > last) last = ev.tsMs;
        }
        (this._teamLessonDrafts(group) || []).forEach((d) => {
            if ((d.updatedAtMs || 0) > last) last = d.updatedAtMs;
        });
        return last || group.lastActivity;
    },

    _writingStatusHTML(status) {
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const one = !!status && status.words === 1;
        const text = !status ? T('dash.writing.unknown', 'Writing: —')
            : status.state === 'submitted' ? T(one ? 'dash.writing.submittedOne' : 'dash.writing.submitted',
                `Writing: Submitted · ${status.words} ${status.words === 1 ? 'word' : 'words'}`, { n: status.words })
            : status.state === 'drafting' ? T(one ? 'dash.writing.draftingOne' : 'dash.writing.drafting',
                `Writing: Drafting · ${status.words} ${status.words === 1 ? 'word' : 'words'}`, { n: status.words })
            : T('dash.writing.notStarted', 'Writing: Not started');
        const sent = (status && status.sent) || 0;
        const sentText = !sent ? ''
            // The team's reports at its OTHER stations (_teamWritingStatus
            // leaves the current one out): "other", so it does not read as a
            // count that includes the report beside it.
            : sent === 1 ? T('dash.writing.sentOne', ' · 1 other report sent')
                : T('dash.writing.sent', ` · ${sent} other reports sent`, { n: sent });
        const cls = status ? status.state : 'unknown';
        return `
                <div class="group-writing ${cls}">
                    <span class="micon micon-square-pen" aria-hidden="true"></span> ${text}${sentText}
                </div>`;
    },

    /**
     * Get human-readable time since last activity
     */
    getTimeSinceActivity(timestamp) {
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const seconds = Math.floor((Date.now() - timestamp) / 1000);
        if (seconds < 60) return T('dash.ago.now', 'now');
        if (seconds < 3600) return T('dash.ago.min', `${Math.floor(seconds / 60)}m`, { n: Math.floor(seconds / 60) });
        return T('dash.ago.hour', `${Math.floor(seconds / 3600)}h`, { n: Math.floor(seconds / 3600) });
    },

    /**
     * Choose a team: its card is marked, its details and the words each
     * quick action would send it are drawn, and the team panel shows it.
     */
    selectGroup(groupId) {
        if (!groupId || !this.groups[groupId]) return;
        // The HIGH/LOW buttons belong to the team they were set for.
        const previous = this.selectedGroupId;
        if (previous && previous !== groupId) this._scaffoldSet[previous] = this._activeScaffoldLevel();
        if (previous !== groupId) this._swapDrafts(previous, groupId);
        this.selectedGroupId = groupId;

        // Update UI
        document.querySelectorAll('.group-card').forEach(card => {
            const on = card.dataset.groupId === groupId;
            card.classList.toggle('selected', on);
            card.setAttribute('aria-pressed', on ? 'true' : 'false');
        });

        // Update details panel
        this.updateGroupDetails(groupId);

        // Update badge
        document.getElementById('selected-group-name').textContent = groupId;

        // Update modal group name
        document.getElementById('modal-group-name').textContent = groupId;

        if (previous !== groupId) this._paintScaffold(this._scaffoldSet[groupId] || null);
        this._renderTeamActions();
        this._showTeamPanel();
        this._readHintsSent(groupId);
    },

    /**
     * The hints that went to the team in this lesson, from the messages
     * themselves: the page's own count starts at 0 after a reload, and misses
     * what the hub sent. Asked once a lesson, for a team the teacher chooses:
     * a read for each message of the lesson to that team, and two or three for
     * the rules.
     */
    async _readHintsSent(groupId) {
        const teamId = this._realTeamId(groupId);
        const start = this.classSession?.startTime;
        const read = this._hintsRead;
        if (!this.db || !teamId || !start || read[teamId]) return;
        read[teamId] = true;
        try {
            const snap = await this.db.collection('hints')
                .where('teamId', '==', teamId).where('createdAt', '>=', start).get();
            if (this._hintsRead !== read) return;   // another lesson now
            // The browser's own copy may lack some: ask again next time.
            if (snap.metadata?.fromCache) read[teamId] = false;
            // The kinds the page counts as it sends them (sendHint, the rail's Send hint).
            const sent = snap.docs.filter((doc) => ['hint', 'location'].includes(doc.data().kind)).length;
            this._hintsSent[groupId] = Math.max(this._hintsSent[groupId] || 0, sent);
            if (this.selectedGroupId === groupId) this.updateCollaborationChart(this.groups[groupId]);
        } catch (error) {
            read[teamId] = false;
            console.warn('[Dashboard] The hints of the lesson could not be read:', error);
        }
    },

    /**
     * What was typed for a team and has not gone waits for that team: with
     * another team chosen, the boxes hold the other team's own words. Text
     * typed before any team was chosen stays, for the team chosen next. A
     * team that left the page and came back finds its words again.
     * @private
     */
    _swapDrafts(from, to) {
        const drafts = this._teamDrafts || (this._teamDrafts = {});
        for (const id of ['group-message', 'modal-group-message']) {
            const box = document.getElementById(id);
            if (!box) continue;
            if (from) drafts[`${from}\n${id}`] = box.value;
            if (from || !box.value.trim()) box.value = (to && drafts[`${to}\n${id}`]) || '';
        }
    },

    /** @private A message that went while another team was chosen does not wait in the box any more. */
    _draftSent(groupId, id, message) {
        const key = `${groupId}\n${id}`;
        if (this._teamDrafts?.[key]?.trim() === message) delete this._teamDrafts[key];
    },

    /**
     * No team chosen: the selection is dropped everywhere it shows (the
     * card, the details, the actions, the panel). Runs when the chosen team
     * leaves and when the session ends.
     */
    _clearSelection() {
        if (this.selectedGroupId) this._swapDrafts(this.selectedGroupId, null);
        this.selectedGroupId = null;
        document.querySelectorAll('.group-card').forEach((card) => {
            card.classList.remove('selected');
            card.setAttribute('aria-pressed', 'false');
        });
        this._paintNoneChosen();
        this._paintScaffold(null);
        this._renderTeamActions();
        this._showTeamPanel();
    },

    /** The team details with no team chosen: its badge and its line. */
    _paintNoneChosen() {
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const badge = document.getElementById('selected-group-name');
        if (badge) badge.textContent = T('dash.details.none', 'None chosen');
        const body = document.getElementById('group-details-body');
        if (body) {
            body.innerHTML = `
                <div class="empty-state small">
                    <div class="empty-text">${T('dash.details.choose', 'Choose a team to see how it is doing and to send it a hint or a message.')}</div>
                </div>`;
        }
    },

    /**
     * The chosen team, or null after telling the teacher to choose one.
     * A selection whose team has gone (it left, or the session ended) is
     * dropped, not used: Send hint after End must not throw on the missing
     * group.
     */
    _requireTeam() {
        const id = this.selectedGroupId;
        const group = (id && this.groups) ? this.groups[id] : null;
        if (group) return group;
        if (id) this._clearSelection();
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        this._toast(T('dash.actions.chooseFirst', 'Choose a team first: select one in the Teams list.'));
        return null;
    },

    /** A team's own status, before the stuck rule has its say. */
    _groupStatusClass(group) {
        return this._hasFinished(group) ? 'completed' :
            group.status === 'paused' ? 'paused' :
            this._isGroupActive(group) ? 'active' : 'idle';
    },

    /**
     * The status word a team's card and panel show. One place for both: the
     * panel read "active" beside a card that read "needs help".
     */
    _shownStatusClass(groupId) {
        const stuckNow = (this.alerts || []).some(a => a.groupId === groupId && a.type === 'stuck_group' && !a.resolved);
        return stuckNow ? 'stuck' : this._groupStatusClass(this.groups[groupId]);
    },

    /**
     * Has the team finished the lesson's story? The attention rail's reading
     * (attention-queue.js hasFinished), so the card and the rail agree.
     * group.status alone never said so: nothing sets it on this page, so a
     * team that had sent every report stayed "active" and then "needs help",
     * and the Completed filter was empty.
     */
    _hasFinished(group) {
        if (group.status === 'completed') return true;
        const aq = window.AttentionQueue;
        const done = (aq && typeof aq.finishedTeams === 'function') ? aq.finishedTeams() : [];
        return done.some((teamId) => this._groupIdForTeamId(teamId) === group.id);
    },

    /** Light the scaffolding button for `level` (null: none). */
    _paintScaffold(level) {
        document.querySelectorAll('.scaffold-btn').forEach((btn) => {
            const on = !!level && btn.dataset.level === level;
            btn.classList.toggle('active', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    },

    /**
     * The words each quick action would send the chosen team, shown on the
     * buttons before they are pressed, and the team's name on the card and
     * the message box. The user-test teachers pressed Send Hint without
     * knowing what it said or to whom it went.
     */
    _renderTeamActions() {
        const id = this.selectedGroupId;
        const group = (id && this.groups) ? this.groups[id] : null;
        const set = (elId, text) => {
            const el = document.getElementById(elId);
            if (el) el.textContent = text;
        };
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        // The words in the page's language: a Greek page shows the Greek a
        // student with the app in Greek gets (the note under the buttons
        // says the other side goes to the others).
        const greek = (typeof dashLang === 'function') && dashLang() === 'el';
        const quote = (pair) => (greek && pair.el) ? '«' + pair.el + '»' : '“' + pair.en + '”';
        set('actions-title', group ? T('dash.actions.titleTeam', `Send to ${id}`, { team: id }) : T('dash.actions.title', 'Send to a team'));
        set('group-message-label', group ? T('dash.message.labelTeam', `Message to ${id}`, { team: id }) : T('dash.message.label', 'Message to the team'));
        set('hint-preview', group ? quote(this._quickWords('hint', group)) : '');
        set('encourage-preview', group ? quote(this._quickWords('encourage', group)) : '');
        set('attention-preview', group ? quote(this._quickWords('attention', group)) : '');
        const hint = document.getElementById('actions-hint');
        if (hint) hint.hidden = !!group;
        this._lockScaffold?.(!!group && this._scaffoldFixedByStudy(id));
    },

    /**
     * Is the chosen team in the "Same tool" study? Its condition decides the
     * writing help in every week, and its students' app takes no change from
     * here (app.js _applyScaffoldingBump), so the page offers none.
     */
    _scaffoldFixedByStudy(groupId) {
        const group = this.groups && this.groups[groupId];
        const team = (group && group.teamData) || (this._teamDocs || {})[this._realTeamId(groupId)];
        return /_(UN)?SCAFFOLDED$/.test(String((team && team.condition) || ''));
    },

    /** The two scaffolding buttons, pressable or locked with the reason under them. */
    _lockScaffold(fixed) {
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        document.querySelectorAll('.scaffold-btn').forEach((btn) => { btn.disabled = fixed; });
        const say = (elId, key, text) => {
            const el = document.getElementById(elId);
            if (!el) return;
            el.setAttribute('data-i18n', key);   // a language switch redraws the same line
            el.textContent = T(key, text);
        };
        if (fixed) {
            say('scaffold-caption', 'dash.scaffold.captionFixed', 'Scaffolding Level');
            say('scaffold-note', 'dash.scaffold.noteFixed', 'Fixed because the class is part of a research study.');
        } else {
            say('scaffold-caption', 'dash.scaffold.caption', 'Scaffolding Level (Weeks 1–3: HIGH, Weeks 4–6: LOW)');
            say('scaffold-note', 'dash.scaffold.note', 'Note: Scaffolding is automatically set based on week number');
        }
    },

    _showTeamPanel() {
        const panel = document.getElementById('team-panel');
        if (!panel) return;
        const id = this.selectedGroupId;
        const group = (id && this.groups) ? this.groups[id] : null;
        if (panel.dataset) panel.dataset.chosen = group ? 'team' : 'none';
        this._renderTeamPanelHead();
        if (!group) {
            this.closeTeamSheet();
            return;
        }
        if (this._isSheetLayout()) this._openTeamSheet();
        else this._bringPanelIntoView();
        const title = document.getElementById('team-panel-title');
        if (title && typeof title.focus === 'function') {
            try { title.focus({ preventScroll: true }); } catch (_) { /* focus is best-effort */ }
        }
    },

    _renderTeamPanelHead() {
        const id = this.selectedGroupId;
        const group = (id && this.groups) ? this.groups[id] : null;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const title = document.getElementById('team-panel-title');
        if (title) title.textContent = group ? id : T('dash.panel.team', 'Team');
        const dot = document.getElementById('team-panel-dot');
        if (dot && dot.style) dot.style.background = group ? (group.color || '') : '';
        const status = document.getElementById('team-panel-status');
        if (status) {
            const word = group ? this._shownStatusClass(id) : '';
            status.textContent = word ? T('dash.state.' + word, word) : word;
            status.className = 'group-status ' + word;
        }
    },

    _isSheetLayout() {
        try {
            return !!(window.matchMedia && window.matchMedia(this.SHEET_QUERY).matches);
        } catch (_) { return false; }
    },

    /**
     * Wide screens: bring the team panel's title bar (the team's name, then
     * what can be sent to it) into view when it is below the fold or above
     * the top; when it is already in view the page stays where it is.
     */
    _bringPanelIntoView() {
        const head = document.querySelector('#team-panel .team-panel-head');
        if (!head || typeof head.getBoundingClientRect !== 'function') return;
        const r = head.getBoundingClientRect();
        const vh = window.innerHeight || 0;
        const offset = parseFloat(getComputedStyle(head).scrollMarginTop) || 64;
        if (r.top >= offset && r.top < vh * 0.5) return;
        try { head.scrollIntoView({ behavior: this._scrollBehavior(), block: 'start' }); } catch (_) { /* old browser */ }
    },

    _scrollBehavior() {
        return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    },

    _openTeamSheet() {
        const panel = document.getElementById('team-panel');
        if (!panel) return;
        this._sheetOpener = MV.html.opener() || null;
        panel.classList.add('open');
        if (!this._sheetKeyHandler) this._sheetKeyHandler = (ev) => this._onSheetKey(ev);
        if (typeof document.addEventListener === 'function') document.addEventListener('keydown', this._sheetKeyHandler);
        panel.scrollIntoView({ block: 'start' });
    },

    closeTeamSheet() {
        const panel = document.getElementById('team-panel');
        if (!panel) return;
        const wasOpen = panel.classList.contains('open');
        panel.classList.remove('open');
        if (this._sheetKeyHandler && typeof document.removeEventListener === 'function') {
            document.removeEventListener('keydown', this._sheetKeyHandler);
        }
        if (!wasOpen) return;
        // The team list can redraw while the panel is open.
        const id = this.selectedGroupId;
        const marker = this._sheetOpener && this._sheetOpener.classList && this._sheetOpener.classList.contains('group-position');
        const source = marker ? '.group-position' : '.group-card';
        let back = id ? document.querySelector(`${source}[data-group-id="${this._cssEscape(id)}"]`) : null;
        if (!back) back = this._sheetOpener;
        this._sheetOpener = null;
        if (back && typeof back.focus === 'function' && back.isConnected !== false) {
            try { back.focus(); } catch (_) { /* the opener may be gone */ }
        }
    },

    _onSheetKey(ev) {
        const panel = document.getElementById('team-panel');
        if (!panel || !panel.classList.contains('open')) return;
        if (ev.key !== 'Escape' || ev.defaultPrevented || panel.closest('[inert]')) return;
        if (document.querySelector('.mv-dialog')) return;
        ev.preventDefault();
        this.closeTeamSheet();
    },

    _wireTeamPanel() {
        if (this._teamPanelWired) return;
        this._teamPanelWired = true;
        try {
            const mq = window.matchMedia ? window.matchMedia(this.SHEET_QUERY) : null;
            const onChange = () => { if (mq && !mq.matches) this.closeTeamSheet(); };
            if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
            else if (mq && typeof mq.addListener === 'function') mq.addListener(onChange);
        } catch (_) { /* no matchMedia: the wide layout */ }
        if (typeof window.addEventListener === 'function') {
            window.addEventListener('mv:teacher-hint-sent', (ev) => {
                const groupId = this._groupIdForTeamId(ev && ev.detail && ev.detail.teamId);
                if (!groupId) return;
                this._hintsSent[groupId] = (this._hintsSent[groupId] || 0) + 1;
                if (this.selectedGroupId === groupId) this.updateCollaborationChart(this.groups[groupId]);
            });
        }
    },

    /** The team on screen that a team doc id belongs to, or null. */
    _groupIdForTeamId(teamId) {
        if (!teamId) return null;
        const named = this._teamIdName && this._teamIdName[teamId];
        if (named && this.groups[named]) return named;
        for (const id of Object.keys(this.groups)) {
            if (this._realTeamId(id) === teamId) return id;
        }
        return null;
    },

    /**
     * Update group details panel
     */
    updateGroupDetails(groupId) {
        const group = this.groups[groupId];
        if (!group) return;

        const container = document.getElementById('group-details-body');
        if (!container) return;

        const roleIcons = {
            navigator: '<span class="micon micon-compass" aria-hidden="true"></span>',
            narrator: '<span class="micon micon-mic" aria-hidden="true"></span>',
            recorder: '<span class="micon micon-square-pen" aria-hidden="true"></span>',
            critic: '<span class="micon micon-search" aria-hidden="true"></span>'
        };

        // Who holds each role. A paired seat holds both of its roles (the
        // card's rule, _seatRoles), so a team of three shows no empty seat.
        const seatSize = this._seatSizeForGroup(group);
        const sessionsByRole = {};
        group.sessions.forEach(session => {
            if (session && session.role) {
                this._seatRoles(session.role, seatSize).forEach((r) => { sessionsByRole[r] = session; });
            }
        });

        // One status per member. A member read "Not joined" and "Active" at
        // once: the session docs carry no student name, so the name line fell
        // back to "Not joined" beside the Active marker.
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const STATUS = {
            active: T('dash.member.active', 'Active'),
            idle: T('dash.member.idle', 'Idle'),
            absent: T('dash.member.absent', 'Not joined'),
        };
        const stationText = group.hasProgress
            ? T('dash.card.station', `Station ${group.currentLocation + 1}/${this.STATIONS_PER_SESSION}`,
                { n: group.currentLocation + 1, total: this.STATIONS_PER_SESSION })
            : T('dash.details.notReported', 'Not reported yet');
        const shownProgress = this._displayProgress(group);
        const progressText = shownProgress !== null ? `${shownProgress}%` : '—';
        const elapsedText = this.getSessionDuration(group);
        // Collaboration once the team has a reading, as on its card.
        const hasCollab = typeof group.collaborationScore === 'number' && isFinite(group.collaborationScore);
        const collabItem = hasCollab
            ? '<div class="detail-item"><div class="detail-item-label">' + T('dash.details.collab', 'Collaboration') + '</div>' +
              '<div class="detail-item-value">' + group.collaborationScore + '%</div></div>'
            : '';
        // The member rows are built before the panel's markup, not inside it:
        // a template nested in another one hides its code from the copy
        // audit's reading of the markup (tests/audit-copy.mjs).
        const memberRows = ['navigator', 'narrator', 'recorder', 'critic'].map((role) => {
            const session = sessionsByRole[role];
            const state = !session ? 'absent' : (this._memberActive(session, group) ? 'active' : 'idle');
            const who = (session && session.studentName)
                ? '<div class="role-student" translate="no">' + Dashboard._escapeHtml(session.studentName) + '</div>' : '';
            const roleName = T('dash.role.' + role, role.charAt(0).toUpperCase() + role.slice(1));
            return `
                        <div class="role-item ${state}">
                            <span class="role-icon" style="color: ${this.ROLE_COLORS[role]};">${roleIcons[role]}</span>
                            <div class="role-info">
                                <div class="role-name">${roleName}</div>
                                ${who}
                            </div>
                            <span class="role-status ${state}">${STATUS[state]}</span>
                        </div>`;
        }).join('');
        const reportsBlock = this._teamReportsHTML(group);
        const restore = this._keepLiveFocus(container, 'team-panel-title');
        container.innerHTML = `
            <div class="group-details-grid">
                <div class="detail-item">
                    <div class="detail-item-label" id="team-station-name">${T('dash.details.station', 'Station')}</div>
                    <div class="detail-item-value">${stationText}</div>
                </div>
                <div class="detail-item">
                    <div class="detail-item-label">${T('dash.details.progress', 'Progress')}</div>
                    <div class="detail-item-value">${progressText}</div>
                </div>
                ${collabItem}
                <div class="detail-item">
                    <div class="detail-item-label">${T('dash.details.time', 'Time')}</div>
                    <div class="detail-item-value">${elapsedText}</div>
                </div>
            </div>

            <div class="role-list-title">${T('dash.details.members', 'Team members')}</div>
            <div class="role-list">${memberRows}
            </div>
            ${reportsBlock}
        `;
        this._showStationName(group);
        restore();

        if (groupId === this.selectedGroupId) {
            this._renderTeamPanelHead();
            this._renderTeamActions();
        }

        // Update collaboration chart
        this.updateCollaborationChart(group);
    },

    /**
     * The reports the team has sent this lesson, each with Read report, and
     * Open grading (the class's Grading tab in the hub). The page had no way
     * from a team to its report. Empty until a report
     * is in.
     */
    _teamReportsHTML(group) {
        const sent = (this._teamLessonDrafts(group) || []).filter((d) => d.submitted)
            .sort((a, b) => (Number(a.locationIndex) || 0) - (Number(b.locationIndex) || 0));
        if (!sent.length) return '';
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const rows = sent.map((d) => {
            const n = (Number(d.locationIndex) || 0) + 1;
            const words = (Number.isFinite(d.wordCount) && d.wordCount > 0) ? d.wordCount
                : String(d.text || '').trim().split(/\s+/).filter(Boolean).length;
            const line = Number(words) === 1
                ? T('dash.details.reportLineOne', `Station ${n} · ${words} word`, { n, words })
                : T('dash.details.reportLine', `Station ${n} · ${words} words`, { n, words });
            return '<li class="team-report"><span>' + Dashboard._escapeHtml(line) + '</span>' +
                '<button type="button" class="btn btn-secondary btn-sm" data-draft="' + Dashboard._escapeHtml(String(d.id || '')) + '"' +
                ' data-on-click="Dashboard.openTeamReport(this.dataset.draft)">' + T('dash.details.readReport', 'Read report') + '</button></li>';
        }).join('');
        return '<div class="role-list-title">' + T('dash.details.reports', 'Reports sent') + '</div>' +
            '<ul class="team-reports">' + rows + '</ul>' +
            '<a class="btn btn-primary btn-sm team-grade-link" href="../hub.html#class-grading" data-on-click="Dashboard.rememberClassForHub()">' +
            T('dash.end.openGrading', 'Open grading') + '</a>';
    },

    openTeamReport(draftId) {
        const group = this.groups[this.selectedGroupId];
        const d = group && (this._teamLessonDrafts(group) || []).find((x) => x.submitted && String(x.id) === String(draftId));
        if (!d || typeof document.createElement !== 'function') return;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        let dlg = document.getElementById('report-dialog');
        if (!dlg) {
            dlg = document.createElement('section');
            dlg.id = 'report-dialog';
            dlg.className = 'modal report-dialog';
            dlg.setAttribute('aria-labelledby', 'report-dialog-title');
        }
        const n = (Number(d.locationIndex) || 0) + 1;
        const title = T('dash.report.title', `${group.id} · station ${n} report`, { team: group.id, n });
        dlg.innerHTML = '<h2 id="report-dialog-title">' + Dashboard._escapeHtml(title) + '</h2>' +
            '<div class="report-text" lang="en" translate="no">' + Dashboard._escapeHtml(String(d.text || '')) + '</div>' +
            '<div class="report-actions">' +
            '<a class="btn btn-primary" href="../hub.html#class-grading" data-on-click="Dashboard.rememberClassForHub()">' + T('dash.end.openGrading', 'Open grading') + '</a>' +
            '<button type="button" class="btn btn-secondary" data-on-click="Dashboard.closeModal(\'report-dialog\')">' + T('dash.panel.close', 'Close') + '</button>' +
            '</div>';
        this.openModal(dlg.id, dlg);
    },

    /**
     * Is a member's device still at work? Its own last heartbeat when the
     * session doc carries one, else the team's shared "active" reading.
     */
    _memberActive(session, group) {
        const t = this._activityMs(session && (session.lastActivityAt || session.savedAt));
        if (t !== null) return (Date.now() - t) < this.ACTIVE_WINDOW_MS;
        return this._isGroupActive(group);
    },

    /**
     * Get session duration string
     */
    getSessionDuration(group) {
        // Elapsed since the team started: its earliest member session, else
        // its first logged event. A dash when neither is known — a session
        // doc without a readable startTime made the old Math.min read NaN.
        const start = this._teamStartMs(group);
        if (start == null) return '—';
        const minutes = Math.max(0, Math.floor((Date.now() - start) / 60000));
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;

        if (minutes < 60) return T('dash.dur.min', `${minutes}m`, { n: minutes });
        return T('dash.dur.hourMin', `${Math.floor(minutes / 60)}h ${minutes % 60}m`,
            { h: Math.floor(minutes / 60), m: minutes % 60 });
    },

    /**
     * When the team's work began: the earliest member session start, else
     * the first buffered event attributed to it. Null when neither is known.
     */
    _teamStartMs(group) {
        if (!group) return null;
        let start = Infinity;
        (group.sessions || []).forEach((s) => {
            const t = (s && s.startTime) ? new Date(s.startTime).getTime() : NaN;
            if (Number.isFinite(t) && t < start) start = t;
        });
        if (!Number.isFinite(start)) {
            for (const ev of this._teamEvents) {
                if (ev.tsMs && ev.tsMs < start && this._eventGroupId(ev) === group.id) start = ev.tsMs;
            }
        }
        return Number.isFinite(start) ? start : null;
    },

    /**
     * The shared "active" test (see ACTIVE_WINDOW_MS above): a recent
     * signal from any member session, and the story not finished.
     */
    _isGroupActive(group) {
        if (!group || group.status === 'paused' || this._hasFinished(group)) return false;
        const last = group.lastSignalMs || 0;
        return last > 0 && (Date.now() - last) < this.ACTIVE_WINDOW_MS;
    },

    /**
     * Count of live cards in the teacher attention queue (the "Needs
     * attention" panel the dashboard mounts). Null when the queue isn't
     * mounted, so the caller can fall back to the internal alert list.
     */
    _attentionCount() {
        try {
            const aq = window.AttentionQueue;
            if (aq && aq._state && aq._state.mountEl && Array.isArray(aq._state.signals)) {
                return aq._state.signals.length;
            }
        } catch (_) { /* fall through */ }
        return null;
    },

    /**
     * Update KPI cards
     */
    updateKPIs() {
        const groupIds = Object.keys(this.groups);
        // "Active Groups" uses the shared ACTIVE_WINDOW_MS definition —
        // same rule as analytics/teacher-dashboard.html "Active Teams".
        const activeGroups = groupIds.filter(id => this._isGroupActive(this.groups[id]));

        // Active groups
        document.getElementById('kpi-active-groups').textContent = activeGroups.length;

        // Average only the groups that actually reported. Summing a
        // null-as-0 for every group that has not reported would drag the class
        // KPI toward zero and read as "the class is behind"; averaging the
        // old hardcoded fallbacks pinned it at exactly 50% and 0 all lesson.
        // "—" when nobody has reported yet is the honest reading.
        const mean = (vals) => Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);

        const progresses = groupIds
            .map(id => this._displayProgress(this.groups[id]))
            .filter(v => typeof v === 'number' && isFinite(v));
        document.getElementById('kpi-avg-progress').textContent =
            progresses.length > 0 ? `${mean(progresses)}%` : '—';

        const collabs = groupIds
            .map(id => this.groups[id].collaborationScore)
            .filter(v => typeof v === 'number' && isFinite(v));
        document.getElementById('kpi-collab-score').textContent =
            collabs.length > 0 ? String(mean(collabs)) : '—';

        // "Needs Attention" mirrors the attention queue's live cards so the
        // KPI and the right-rail panel can never disagree on one screen.
        // Falls back to the internal alert list only when the queue isn't
        // mounted (e.g. its script failed to load).
        const attnCount = this._attentionCount();
        const activeAlerts = attnCount != null
            ? attnCount
            : this.alerts.filter(a => !a.resolved).length;
        document.getElementById('kpi-alerts').textContent = activeAlerts;

        // Highlight alerts card if there are active alerts
        const alertsCard = document.getElementById('kpi-alerts-card');
        alertsCard.classList.toggle('active', activeAlerts > 0);
    },

    // ==================== ALERT SYSTEM ====================

    /**
     * Check alerts for a specific group
     */
    checkGroupAlerts(group) {
        // Without a connection nothing comes from any team, so there is
        // nothing to judge; what was raised before it stays.
        if (window.MARSVET_Connection && window.MARSVET_Connection.offlineSince) return;

        // Stuck: the attention rail's rule, read from the rail
        // (AttentionQueue.stuckTeams): nothing from the team for 5 minutes.
        // Timing the group at its station from when the page first saw it would
        // flag every team after five minutes, since teams spend far longer than
        // that at a station by design. The
        // alert is raised for the teams the rule names and cleared when it
        // stops naming them, as the rail's card is. No reading, no change.
        const stuck = this._stuckByRule(group);
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        if (stuck) {
            this.createAlert({
                type: 'stuck_group',
                groupId: group.id,
                severity: 'warning',
                message: T('dash.alert.stuck', `${group.id} may be stuck: nothing from the team for ${stuck.minutes} minutes`,
                    { team: group.id, minutes: stuck.minutes }),
                suggestions: [T('dash.alert.s.sendHint', 'Send a hint'), T('dash.alert.s.checkHelp', 'Check if they need help')]
                    .concat(this._scaffoldFixedByStudy?.(group.id) ? [] : T('dash.alert.s.adjustScaffold', 'Adjust scaffolding level'))
            });
        } else if (stuck === false) {
            this._clearRuleAlerts(group.id, 'stuck_group');
        }

        // Collaboration dropping: a role that took part has gone quiet while
        // its teammates carry on (js/collab-trend.js). Replaces the
        // score-below-30% alert, which could not fire once the running
        // maximum had passed 30.
        const finished = this._hasFinished(group);
        const trend = finished ? null : this._collabTrend(group);
        if (trend && trend.dropping) {
            const who = trend.quietRoles.map((r) => r.charAt(0).toUpperCase() + r.slice(1)).join(', ');
            const whoHere = trend.quietRoles.map((r) => T('dash.role.' + r, r.charAt(0).toUpperCase() + r.slice(1))).join(', ');
            this.createAlert({
                type: 'collaboration_dropping',
                groupId: group.id,
                severity: 'warning',
                message: T('dash.alert.collab', `${group.id}: collaboration dropping — ${who} logged nothing in the last ` +
                    `${trend.quietMin} minutes while teammates kept contributing`,
                    { team: group.id, roles: whoHere, minutes: trend.quietMin }),
                suggestions: [T('dash.alert.s.askQuiet', 'Ask the quiet role what they found'),
                    T('dash.alert.s.checkTurns', 'Check the team is taking turns'), T('dash.alert.s.encourage', 'Send encouragement')]
            });
        } else if (trend || finished) {
            this._clearRuleAlerts(group.id, 'collaboration_dropping');
        }
    },

    /**
     * The "collaboration dropping" reading for one group, from the team's
     * events and the class session's start (js/collab-trend.js).
     * Null when the rule is not loaded or no class session is running.
     */
    _collabTrend(group) {
        const CTr = window.MARSVET_CollabTrend;
        if (!CTr || !group) return null;
        const s = this.classSession;
        const sinceMs = (s && s.state !== 'ended' && s.startTime) ? new Date(s.startTime).getTime() : NaN;
        if (!Number.isFinite(sinceMs)) return null;
        return CTr.assess(this._lessonEvents(group.id), { sinceMs, now: Date.now() });
    },

    /**
     * The team-stuck rule's reading for one group, from the attention rail
     * on the page (attention-queue.js stuckTeams), which reads the class's
     * events of the lesson. The rule's teams are team docs; a group is a
     * team on screen, matched by team id (_groupIdForTeamId), never by name.
     *
     * @returns {{teamId: string, minutes: number}|false|null} the rule's entry
     *   when it names the group, false when it does not, null when it has no
     *   reading (the rail is not running, or its events have not arrived).
     */
    _stuckByRule(group) {
        const aq = window.AttentionQueue;
        const named = (aq && typeof aq.stuckTeams === 'function') ? aq.stuckTeams() : null;
        if (!Array.isArray(named) || !group) return null;
        return named.find((t) => t && this._groupIdForTeamId(t.teamId) === group.id) || false;
    },

    /**
     * The rule behind an alert no longer names the group: its open alert
     * clears, as the rail's card does, and a dismissal made during the
     * episode ends with it, so the next episode is raised at once rather than
     * after the dismissal cooldown. Returns whether anything changed.
     */
    _clearRuleAlerts(groupId, type) {
        let changed = false;
        const now = Date.now();
        for (const alert of this.alerts) {
            if (alert.groupId !== groupId || alert.type !== type || alert.cleared) continue;
            if (!alert.resolved) {
                alert.resolved = true;
                alert.resolvedAt = now;
                changed = true;
            }
            alert.cleared = true;
        }
        if (changed) {
            this.updateAlertBar();
            this.updateKPIs();
        }
        return changed;
    },

    /**
     * Check all alerts periodically. Returns the ids of the groups whose open
     * alerts changed, so a caller outside the 30 s loop can redraw their cards.
     */
    checkAlerts() {
        const open = (id) => this.alerts.filter((a) => a.groupId === id && !a.resolved).length;
        const changed = [];
        Object.values(this.groups).forEach(group => {
            const before = open(group.id);
            this.checkGroupAlerts(group);
            if (open(group.id) !== before) changed.push(group.id);
        });
        return changed;
    },

    /**
     * Create an alert
     */
    createAlert(alertData) {
        // The dedup only blocked UNRESOLVED alerts:
        //
        //     const exists = this.alerts.some(a =>
        //         a.type === alertData.type && a.groupId === alertData.groupId &&
        //         !a.resolved);
        //
        // dismissAlert and resolveAlert set `alert.resolved = true`, and the
        // 30s checkAlerts loop then re-ran checkGroupAlerts against a group
        // whose lastLocationChangeAt and collaborationScore had not changed —
        // so the identical alert was created again within half a minute.
        // Dismiss did not dismiss; it postponed for one tick, and a teacher
        // clearing the panel watched it refill.
        //
        // A resolved alert now suppresses its own re-creation for a cooldown.
        // Not forever: a team that gets stuck AGAIN twenty minutes later is a
        // new fact the teacher needs, and permanently silencing the signal
        // would be the opposite failure. An alert its rule has cleared
        // (_clearRuleAlerts) suppresses nothing: the condition ended, and the
        // rail raises the next one at once, so the dashboard does too.
        const now = Date.now();
        const exists = this.alerts.some(a =>
            a.type === alertData.type &&
            a.groupId === alertData.groupId &&
            (!a.resolved ||
             (!a.cleared &&
              (now - (a.resolvedAt || a.timestamp || 0)) < this.ALERT_RESOLVED_COOLDOWN_MS))
        );

        if (exists) return;

        // The id was `alert_<ms>` alone, and one checkAlerts pass raises the
        // alerts of several teams in the same millisecond: their banners
        // shared an id, and Dismiss on one team's banner dismissed another's.
        this._alertSeq = (this._alertSeq || 0) + 1;
        const alert = {
            id: `alert_${Date.now()}_${this._alertSeq}`,
            ...alertData,
            timestamp: Date.now(),
            resolved: false
        };

        this.alerts.push(alert);
        this.updateAlertBar();
        this.updateKPIs();

        // Add to activity feed
        this.addActivityItem({
            type: 'alert',
            groupId: alertData.groupId,
            message: alertData.message,
            timestamp: Date.now()
        });
    },

    /**
     * Update alert bar.
     *
     * Filters out alerts whose group is no longer tracked (e.g. it
     * fell off the listener after we scoped to the current class
     * session). Caps the rendered list to keep the bar
     * scannable when many groups all hit the same alert at once; the
     * remainder collapses into a "+N more" chip and the full list
     * still lives in this.alerts for the alerts panel.
     */
    updateAlertBar() {
        // On a phone the "Needs attention" panel comes right under the bar
        // and carries the same stuck team, with its "Send hint": the bar
        // leaves that alert to the panel (the one message must not appear
        // twice, one above the other). Other alerts stay.
        let phone = false;
        try { phone = !!(window.matchMedia && window.matchMedia('(max-width: 600px)').matches); } catch (e) { phone = false; }
        const leaveToPanel = phone && !!document.getElementById('attn-panel');
        const activeAlerts = this.alerts.filter(
            a => !a.resolved && (!a.groupId || this.groups[a.groupId])
                && !(leaveToPanel && a.type === 'stuck_group')
        );
        const alertBar = document.getElementById('alert-bar');
        const alertBarInner = document.getElementById('alert-bar-inner');
        const lostSince = this._connectionLostSince();
        const refusedSince = this._newsRefusedSince();
        const silentSince = lostSince || refusedSince;
        const restore = this._keepLiveFocus(alertBarInner, 'kpi-alerts-card');

        if (activeAlerts.length === 0 && !silentSince) {
            alertBar.classList.remove('active');
            alertBarInner.textContent = '';
            restore();
            return;
        }

        const MAX_VISIBLE = 5;
        const visible = activeAlerts.slice(0, MAX_VISIBLE);
        const overflow = activeAlerts.length - visible.length;

        alertBar.classList.add('active');
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const RW = (typeof dashReword === 'function') ? dashReword : (s) => s;
        const items = visible.map(alert => `
            <div class="alert-item" role="button" tabindex="0"
                 data-on-keydown="Dashboard._activateOnKey(event, this)"
                 data-alert-id="${Dashboard._escapeHtml(alert.id)}" data-on-click="Dashboard.showAlertDetails(this.dataset.alertId)">
                <span><span class="micon micon-triangle-alert" aria-hidden="true"></span></span>
                <span>${Dashboard._escapeHtml(RW(alert.message))}</span>
            </div>
        `).join('');
        const overflowChip = overflow > 0
            ? `<div class="alert-item alert-overflow" style="opacity: 0.85; font-style: italic;">${T('dash.alert.more', `+${overflow} more`, { n: overflow })}</div>`
            : '';
        // First of all, that nothing on the page is live any more.
        const core = window.MarsI18n || null;
        const clock = !silentSince ? '' : core && typeof core.formatTime === 'function' ? core.formatTime(silentSince)
            : new Date(silentSince).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const words = lostSince
            ? T('dash.conn.lostSince', 'No connection since {time}. The teams are shown as they were then.', { time: clock })
            : window.MARSVET_Connection?.limitReached
                ? T('dash.conn.limitSince', 'No news from the teams since {time}: the app has reached its limit for today. It works again at 10:00 in the morning, Greek time, and the page keeps trying by itself.', { time: clock })
                : T('dash.conn.refusedSince', 'No news from the teams since {time}. The page keeps trying by itself; until then, the teams are shown as they were.', { time: clock });
        const lost = silentSince
            ? `<div class="alert-item alert-note">
                <span><span class="micon micon-wifi-off" aria-hidden="true"></span></span>
                <span>${words}</span>
            </div>`
            : '';
        alertBarInner.innerHTML = lost + items + overflowChip;
        restore();
    },

    /**
     * Show alert details modal
     */
    showAlertDetails(alertId) {
        const alert = this.alerts.find(a => a.id === alertId);
        if (!alert) return;

        this.currentAlertId = alertId;

        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const RW = (typeof dashReword === 'function') ? dashReword : (s) => s;
        // A Greek page writes the time on a 24-hour clock (MarsI18n); the
        // English is the browser's own, as before.
        const core = (typeof window !== 'undefined' && window.MarsI18n) || null;
        const at = (core && typeof core.formatTime === 'function')
            ? core.formatTime(alert.timestamp, { hour: 'numeric', minute: '2-digit', second: '2-digit' })
            : new Date(alert.timestamp).toLocaleTimeString();
        const modalBody = document.getElementById('alert-modal-body');
        modalBody.innerHTML = `
            <div style="margin-bottom: 16px;">
                <div style="font-size: 1.2rem; margin-bottom: 8px;">
                    ${T('dash.alert.type.' + alert.type, alert.type.replace(/_/g, ' ').toUpperCase())}
                </div>
                <div style="color: var(--text-light); font-size: 0.9rem;">
                    ${at}
                </div>
            </div>

            <div style="padding: 16px; background: var(--bg); border-radius: var(--radius); margin-bottom: 16px;">
                ${Dashboard._escapeHtml(RW(alert.message))}
            </div>

            <div style="font-weight: 600; margin-bottom: 8px;">${T('dash.alert.suggested', 'Suggested Actions:')}</div>
            <ul style="margin: 0; padding-left: 20px;">
                ${alert.suggestions.map(s => `<li style="margin-bottom: 4px;">${RW(s)}</li>`).join('')}
            </ul>
        `;

        this.openModal('alert-modal');
    },

    /**
     * Dismiss current alert
     */
    dismissAlert() {
        if (this.currentAlertId) {
            const alert = this.alerts.find(a => a.id === this.currentAlertId);
            if (alert) {
                alert.resolved = true;
                // Stamped so the cooldown measures from the DISMISSAL,
                // not from when the alert was first raised. Without it a
                // 20-minute-old alert would be past its cooldown the instant
                // the teacher dismissed it, and re-fire on the next tick.
                alert.resolvedAt = Date.now();
            }
            this.updateAlertBar();
            this.updateKPIs();
            this.closeModal('alert-modal');
        }
    },

    /**
     * Resolve current alert
     */
    resolveAlert() {
        this.dismissAlert();
    },

    // ==================== INTERVENTION CONTROLS ====================

    /**
     * Set scaffolding level for selected group
     */
    async setScaffolding(level) {
        // The same gate as the other per-team actions, read in place: a
        // chosen team that has since left counts as none.
        if (!this.selectedGroupId || (this.groups && !this.groups[this.selectedGroupId])) {
            this._requireTeam();
            return;
        }
        if (this._scaffoldFixedByStudy?.(this.selectedGroupId)) return false;

        // A second tap within the hold is the first one again, not a second
        // change: like the other per-team buttons, it writes nothing.
        const last = this._scaffoldTap;
        if (last && last.group === this.selectedGroupId && last.level === level
            && Math.abs(Date.now() - last.at) < this.SEND_HOLD_MS) return true;
        const tap = this._scaffoldTap = { group: this.selectedGroupId, level, at: Date.now() };

        // The optimistic toggle had no way back.
        //
        // The `.active` class flipped BEFORE the write and never reverted, so
        // a rejected write left the dashboard showing HIGH while the team was
        // still on LOW. That is worse than a missed message: the teacher
        // believes extra support is in place and stops watching the team that
        // still needs it.
        //
        // The flip STAYS optimistic — instant feedback is right, and a control
        // that waits for a round-trip before moving feels broken. What was
        // missing is the other half of the contract: put it back if the write
        // does not land.
        const groupId = this.selectedGroupId;
        const previous = this._activeScaffoldLevel();
        const paint = (lvl) => document.querySelectorAll('.scaffold-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.level === lvl);
        });
        paint(level);

        const applied = await this._writeScaffolding(level);
        if (!applied) {
            if (this._scaffoldTap === tap) this._scaffoldTap = null;   // it may be tried again at once
            this._scaffoldSet[groupId] = previous;
            if (this.selectedGroupId === groupId) paint(previous);
        }
        return applied;
    },

    /** Which scaffolding button is lit right now, so a failure can restore it. */
    _activeScaffoldLevel() {
        const btns = document.querySelectorAll('.scaffold-btn');
        for (const btn of btns) {
            if (btn.classList.contains('active')) return btn.dataset.level;
        }
        return null;
    },

    /** @private — the write half of setScaffolding; resolves true when applied. */
    async _writeScaffolding(level) {
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        // Send to Firebase
        if (this.db) {
            // The doc matches the contract the student listener consumes (the
            // same shape attention-queue.js writes and the rules tests encode):
            //   1. the query is .where('teamId','==',this.teamId), so the doc
            //      carries a teamId field;
            //   2. the team doc id, not the display name;
            //   3. the handler tests data.kind === 'scaffolding-bump'.
            //
            // ⚠ createdAt must stay an ISO STRING. app.js does
            //   const isLive = isNew || !data.createdAt || data.createdAt >= sinceIso;
            // a string comparison against new Date().toISOString(). A Firestore
            // Timestamp compares false there, so the bump would apply with no
            // notification to the student — the serverTimestamp is REPLACED,
            // not supplemented.
            const teamId = this._realTeamId(this.selectedGroupId);
            if (!teamId) {
                console.warn('[Dashboard] Cannot resolve a team id for scaffolding:', this.selectedGroupId);
                this.addActivityItem({
                    type: 'alert',
                    groupId: this.selectedGroupId,
                    message: T('dash.do.scaffoldNoTeamId', `Could not change scaffolding for ${this.selectedGroupId} — no team id yet. It appears once the team's device has started a session.`,
                        { team: this.selectedGroupId }),
                    timestamp: Date.now()
                });
                // Resolved FALSE, not a bare return: the caller awaits
                // the result to decide what to tell the teacher.
                return Promise.resolve(false);
            }
            // High ADDS support beyond the team's assigned level; Low takes
            // that addition back off. _applyScaffoldingBump ignores `delta`
            // and hard-sets 'high' ("a bump always means HIGH"), so Low needed
            // its own kind — routing it through the bump contract RAISED
            // support, which is what the attention queue was doing.
            //
            // Low is `scaffolding-reset`, not "force LOW". In a study
            // whose scaffolding level IS the manipulation, a teacher may add
            // support and take it away again, but pushing a team BELOW their
            // assigned level would change their condition mid-experiment.
            const kind = (level === 'high') ? 'scaffolding-bump' : 'scaffolding-reset';
            // The same shape as the other quick action: the
            // rejection went to console.warn and the feed logged "Scaffolding
            // set to …" UNCONDITIONALLY, before the write had resolved. A
            // scaffolding change that never reached the team read exactly like
            // one that did — and unlike a missed message, the teacher then
            // believes support is in place and stops watching.
            const groupId = this.selectedGroupId;
            const scenario = this._findScenario(this._activeScenarioId());
            const week = scenario?.week ?? this._resolveTeacherClass()?.week;
            const task = scenario?.locations?.[this.groups[groupId]?.currentLocation ?? 0]?.writingTask;
            const high = task?.scaffolding?.high || task?.highScaffolding;
            const low = task?.scaffolding?.low || task?.lowScaffolding;
            const applied = high && (level === 'high' || week <= 3 || !low) ? 'high' : low ? 'low' : null;
            // Deadlined: an offline write never settles, and the caller's
            // button and optimistic paint wait on the returned promise.
            const write = this.db.collection('interventions').add({
                teamId,
                kind,
                delta: (level === 'high') ? 1 : 0,
                createdAt: new Date().toISOString()
            });
            const landed = () => this.addActivityItem({
                type: 'intervention',
                groupId,
                message: applied ? T('dash.do.scaffoldSet', `Scaffolding set to ${applied} for ${groupId}`,
                    { team: groupId, level: T('dash.scaffold.level.' + applied, applied) })
                    : T('dash.do.scaffoldSent', `Writing support request sent to ${groupId}`, { team: groupId }),
                timestamp: Date.now()
            });
            return this._withTimeout(write, this.WRITE_TIMEOUT_MS).then(() => {
                landed();
                return true;
            }).catch((err) => {
                console.warn('[Dashboard] Scaffolding change delivery failed:', err);
                const failed = () => this.addActivityItem({
                    type: 'alert',
                    groupId,
                    message: T('dash.do.scaffoldFailed', `Could not change scaffolding for ${groupId} — the change was not applied. Check your connection and try again.`,
                        { team: groupId }),
                    timestamp: Date.now()
                });
                if (err && err.message === 'timeout') {
                    // Not lost: Firestore keeps the write and sends it when
                    // the line is back. The button goes back until then.
                    this.addActivityItem({
                        type: 'alert',
                        groupId,
                        message: T('dash.do.scaffoldWaits', `Scaffolding for ${groupId} has not changed yet: the connection is slow or lost. The change is made by itself when you are back online. Keep the tab open.`,
                            { team: groupId }),
                        timestamp: Date.now()
                    });
                    write.then(() => {
                        landed();
                        this._scaffoldSet[groupId] = level;
                        if (this.selectedGroupId === groupId) this._paintScaffold(level);
                    }, failed);
                } else failed();
                return false;
            });
        }

        // No database — nothing was applied, so nothing may claim it was.
        this.addActivityItem({
            type: 'alert',
            groupId: this.selectedGroupId,
            message: T('dash.do.scaffoldOffline', `Could not change scaffolding for ${this.selectedGroupId} — not connected.`,
                { team: this.selectedGroupId }),
            timestamp: Date.now()
        });
        return Promise.resolve(false);
    },

    /**
     * The words a quick action sends ({en, el}), in one place, so the button
     * can show them before it is pressed and the send uses the same ones.
     *
     *   hint       — one per station, by the team's station
     *   encourage  — the next of four, in turn per team (it was a random
     *                pick on send, which no preview could show)
     *   attention  — always the same
     *
     * Bilingual + condition-neutral: the hints land on GREEK-first student
     * devices verbatim, and "unique information" only exists in the
     * asymmetric arm — so no hint may presume it. Nor may one presume a
     * marker or a camera: the AR view is a 2D scene.
     */
    _quickWords(kind, group) {
        if (kind === 'hint') {
            const hints = [
                { en: 'Talk through what each of you found before deciding.',
                  el: 'Συζητήστε τι βρήκε ο καθένας σας πριν αποφασίσετε.' },
                { en: 'Look at the scene again - there might be clues you missed.',
                  el: 'Κοιτάξτε ξανά τη σκηνή - ίσως υπάρχουν στοιχεία που σας ξέφυγαν.' },
                { en: 'Discuss with your team before making a decision.',
                  el: 'Συζητήστε με την ομάδα σας πριν πάρετε απόφαση.' },
                { en: 'Remember to document your findings in the report.',
                  el: 'Θυμηθείτε να καταγράψετε τα ευρήματά σας στην αναφορά.' }
            ];
            const at = (group && Number.isFinite(group.currentLocation)) ? Math.abs(group.currentLocation) : 0;
            return hints[at % hints.length];
        }
        if (kind === 'encourage') {
            const messages = [
                { en: 'Great teamwork! Keep it up!',            el: 'Εξαιρετική ομαδική δουλειά! Συνεχίστε έτσι!' },
                { en: "You're making excellent progress!",      el: 'Κάνετε εξαιρετική πρόοδο!' },
                { en: 'Your collaboration is impressive!',      el: 'Η συνεργασία σας είναι εντυπωσιακή!' },
                { en: 'Well done on working together!',         el: 'Μπράβο για τη συνεργασία σας!' }
            ];
            const next = (group && this._encourageNext && this._encourageNext[group.id]) || 0;
            return messages[next % messages.length];
        }
        return {
            en: 'Your teacher would like your attention. Please pause and look up.',
            el: 'Ο/Η εκπαιδευτικός ζητά την προσοχή σας. Σταματήστε για λίγο και κοιτάξτε πάνω.'
        };
    },

    /**
     * Send a hint to the chosen team.
     *
     * Every quick action answers the teacher: the button says "Sending…",
     * then "Sent ✓" and rests for SEND_HOLD_MS, a toast names the team, and
     * the hint counts in Hints Used. A send that did not land says why.
     */
    async sendHint() {
        if (this._held('hint-btn')) return false;   // resting after a send
        const group = this._requireTeam();
        if (!group) return false;
        const teamName = this.selectedGroupId;
        const hint = this._quickWords('hint', group);

        const done = this._beginBusy('hint-btn');
        let sent = false;
        try {
            sent = await this.sendMessageToGroup(teamName, hint, 'hint');
        } finally {
            done();
        }
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        if (sent) {
            this._hintsSent[teamName] = (this._hintsSent[teamName] || 0) + 1;
            if (this.selectedGroupId === teamName && this.groups[teamName]) {
                this.updateCollaborationChart(this.groups[teamName]);
            }
        }
        if (sent === true) {
            this._afterSend('hint-btn', T('dash.do.hintSent', `Hint sent to ${teamName}`, { team: teamName }));
        } else {
            this._toastLastFailure(T('dash.do.hintFailed', `The hint did not reach ${teamName}. Check your connection and try again.`, { team: teamName }));
        }
        return sent;
    },

    // (Removed) extendTime — see the note at its button in index.html. It sent
    // a message asserting a state change the system never made. The remaining
    // quick actions (Send Hint, Encourage, Get Attention, free text) all say
    // something without claiming to have done something.

    /**
     * Send encouragement to the chosen team (the words its button shows).
     */
    async sendEncouragement() {
        if (this._held('encourage-btn')) return false;
        const group = this._requireTeam();
        if (!group) return false;
        const teamName = this.selectedGroupId;
        const msg = this._quickWords('encourage', group);

        const done = this._beginBusy('encourage-btn');
        let sent = false;
        try {
            sent = await this.sendMessageToGroup(teamName, msg, 'encouragement');
        } finally {
            done();
        }
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        if (sent) this._encourageNext[teamName] = (this._encourageNext[teamName] || 0) + 1;
        if (sent === true) {
            this._afterSend('encourage-btn', T('dash.do.encourageSent', `Encouragement sent to ${teamName}`, { team: teamName }));
            this._renderTeamActions();
        } else {
            this._toastLastFailure(T('dash.do.encourageFailed', `The encouragement did not reach ${teamName}. Check your connection and try again.`, { team: teamName }));
        }
        return sent;
    },

    /**
     * Ask the chosen team to stop and look up (with a sound on their device).
     */
    async requestAttention() {
        if (this._held('attention-btn')) return false;
        const group = this._requireTeam();
        if (!group) return false;
        const teamName = this.selectedGroupId;

        const done = this._beginBusy('attention-btn');
        let sent = false;
        try {
            sent = await this.sendMessageToGroup(teamName, this._quickWords('attention', group), 'attention', true);
        } finally {
            done();
        }
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        if (sent === true) {
            this._afterSend('attention-btn', T('dash.do.attentionSent', `Attention request sent to ${teamName}`, { team: teamName }));
        } else {
            this._toastLastFailure(T('dash.do.attentionFailed', `The request did not reach ${teamName}. Check your connection and try again.`, { team: teamName }));
        }
        return sent;
    },

    /**
     * Send message to a group.
     *
     * Delivered through the `hints` channel — the one the student app
     * actually listens to (app.js subscribes `hints` by teamId and renders
     * `text`/`kind`). The old `messages` collection had no student-side
     * reader, so everything sent through it silently went nowhere.
     */
    /**
     * Resolve a group key to the REAL team doc id.
     *
     * Groups are keyed by the name on their card. Students listen on
     * `where('teamId', '==', this.teamId)` where this.teamId is the team DOC
     * ID, so a display name never matches and every teacher message — hints,
     * Encourage, Attention, group message, Broadcast — silently went nowhere.
     * (Extend Time was in that list until it was removed: it asserted a state
     * change nothing performed.)
     *
     * `teamData` was supposed to supply the id but never attaches: the teams
     * listener guards on `data.teamName` and team docs carry `name`
     * (team-manager.js builds `name:`). Correcting that field alone was NOT
     * enough — the listener attached only when the group already existed, and
     * does not re-fire for unchanged docs (updateGroup now takes the doc the
     * listener kept).
     *
     * The robust source is the session docs the dashboard already ingests:
     * la-module stamps the real teamId on every session. Newest first, since a
     * team's later sessions carry the current id.
     *
     * Deliberately NOT falling back to matching on display name: names are
     * anonymous-writable (`sessions` create is open), so a student could write
     * a session doc carrying another team's name and capture their teacher
     * messages.
     *
     * @returns {string|null} the team doc id, or null when it cannot be resolved
     */
    _realTeamId(groupId) {
        const g = this.groups[groupId];
        if (!g) return null;
        if (g.teamData && g.teamData.id) return g.teamData.id;
        const sessions = Array.isArray(g.sessions) ? g.sessions : [];
        for (let i = sessions.length - 1; i >= 0; i--) {
            if (sessions[i] && sessions[i].teamId) return sessions[i].teamId;
        }
        return null;
    },

    /** The words for a message that the server has not answered (`to`: a team, or how many). */
    _waitsText(to) {
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        return T('dash.do.waits', `Not sent yet to ${to}: the connection is slow or lost. The message goes out by itself when you are back online. Do not send it again, and keep the tab open.`, { to });
    },

    /**
     * Resolves true once the server has the message, false when it was
     * refused, and 'waiting' when the server has not answered by the deadline.
     */
    sendMessageToGroup(groupId, message, type = 'info', playSound = false) {
        // Canned messages arrive as {en, el}; the student app shows textEl
        // when its UI language is Greek. Teacher-typed free text stays a
        // plain string and is delivered as-is.
        const isPair = message && typeof message === 'object';
        const textEn = isPair ? message.en : message;
        const textEl = isPair ? (message.el || null) : null;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        // What the feed quotes: the side of a pair in the page's language.
        // Its first 50 characters, with dots only where the rest is left out.
        const start = (text) => { const s = String(text); return s.length > 50 ? s.slice(0, 50).trimEnd() + '…' : s; };
        const quoted = { en: start(textEn), el: start((isPair && textEl) ? textEl : textEn) };
        if (this.db) {
            const teamId = this._realTeamId(groupId);
            if (!teamId) {
                // The old code fell back to the group key (a display
                // name), which no student query can ever match, so the message
                // was written and silently discarded. Tell the teacher instead
                // of pretending it was delivered.
                console.warn('[Dashboard] Cannot resolve a team id for group:', groupId);
                this.addActivityItem({
                    type: 'alert',
                    groupId,
                    message: T('dash.do.noTeamId', `Could not deliver to ${groupId} — no team id yet. It appears once the team's device has started a session.`, { team: groupId }),
                    timestamp: Date.now()
                });
                // A resolved FALSE, not a bare return: every caller now
                // awaits the result to decide what to tell the teacher, and an
                // undefined would read as "not a failure".
                return Promise.resolve(false);
            }
            // Random suffix. sendBroadcast loops every group
            // synchronously within one millisecond, so once two groups resolve
            // to the SAME real team id, `teamId + '__' + Date.now()` would collide
            // and one .set() would silently overwrite the other.
            const docId = `${teamId}__${Date.now()}__${Math.random().toString(36).slice(2, 8)}`;
            // The feed must not say "sent" whether or not the write landed: the
            // activity item below waits for the write, so a teacher watching the
            // feed is never shown confirmation of a delivery that never happened.
            // A control that appears to work must not report success it does not
            // have.
            //
            // Deadlined: an offline write never settles, and every caller's
            // busy marker and modal wait on the returned promise.
            const write = this.db.collection('hints').doc(docId).set({
                teamId,
                text: textEn,
                textEl,
                url: null,
                kind: type || 'hint',
                // The broadcast modal's "Play alert sound on devices"
                // checkbox — the student app plays a short chime when set.
                sound: !!playSound,
                createdAt: new Date().toISOString()
            });
            const landed = () => this.addActivityItem({
                type: 'message',
                groupId,
                message: T('dash.do.messageSentLog', `Message sent to ${groupId}: "${quoted.en}"`,
                    { team: groupId, text: quoted }),
                timestamp: Date.now()
            });
            return this._withTimeout(write, this.WRITE_TIMEOUT_MS).then(() => {
                landed();
                return true;
            }).catch((err) => {
                console.warn('[Dashboard] Group message delivery failed:', err);
                const failed = () => this.addActivityItem({
                    type: 'alert',
                    groupId,
                    message: T('dash.do.notDelivered', `Could not deliver to ${groupId} — the message was not sent. Check your connection and try again.`, { team: groupId }),
                    timestamp: Date.now()
                });
                if (err && err.message === 'timeout') {
                    // Not lost: Firestore keeps the write and sends it when
                    // the line is back. Told "not sent", the teacher sent it
                    // again and the team read it twice.
                    this.addActivityItem({ type: 'alert', groupId, message: this._waitsText(groupId), timestamp: Date.now() });
                    write.then(landed, failed);
                    return 'waiting';
                }
                failed();
                return false;
            });
        }

        // No database at all (offline dev / unconfigured). Nothing was sent, so
        // nothing may claim it was.
        this.addActivityItem({
            type: 'alert',
            groupId,
            message: T('dash.do.offline', `Could not deliver to ${groupId} — not connected.`, { team: groupId }),
            timestamp: Date.now()
        });
        return Promise.resolve(false);
    },

    /**
     * Send custom group message from textarea
     */
    async sendGroupMessage() {
        if (this._held('group-send-btn')) return;   // resting after a send
        const textarea = document.getElementById('group-message');
        const message = textarea.value.trim();
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;

        if (!message) {
            this._toast(T('dash.do.typeFirst', 'Type a message first.'));
            return;
        }
        if (!this._requireTeam()) return;
        const groupId = this.selectedGroupId;

        // The textarea is cleared only once the send has RESOLVED.
        // Clearing it first threw away the teacher's words on a failed write,
        // leaving them nothing to retry with.
        const done = this._beginBusy('group-send-btn');
        let sent = false;
        try {
            sent = await this.sendMessageToGroup(groupId, message);
        } finally {
            done();
        }
        if (sent && this.selectedGroupId !== groupId) this._draftSent(groupId, 'group-message', message);
        else if (sent && textarea.value.trim() === message) textarea.value = '';
        if (sent === true) this._afterSend('group-send-btn', T('dash.do.messageSent', `Message sent to ${groupId}`, { team: groupId }));
        else this._toastLastFailure(T('dash.do.messageFailed', `The message did not reach ${groupId}. Check your connection and try again.`, { team: groupId }));
    },

    // ==================== BROADCAST ====================

    /**
     * Open the "Message all teams" dialog. Its Send button says how many
     * teams the message goes to.
     */
    broadcastMessage() {
        this._paintBroadcastButton();
        this.openModal('broadcast-modal');
    },

    /**
     * The teams "Message all" goes to. A teacher's page holds only their own,
     * and all of them get it. An admin's page holds every teacher's teams, so
     * there it is the ones the Teams list shows after its filter.
     */
    _broadcastTeams() {
        const ids = Object.keys(this.groups || {});
        return this.teacherScope?.isAdmin ? ids.filter((id) => this._groupMatchesFilter(id)) : ids;
    },

    /**
     * Would a message to this team reach the signed-in teacher's own students?
     * Judged by the team the message is written to (_realTeamId), as an
     * admin's page has other teachers' teams too.
     */
    _isOwnTeam(groupId) {
        const uid = this.teacherScope?.uid;
        const group = this.groups[groupId];
        if (!uid || !group) return false;
        const teamId = this._realTeamId(groupId);
        const formed = !!group.teamData && group.teamData.createdBy === uid && group.teamData.id === teamId;
        const code = this.classSession?.classCode;
        return (group.sessions || []).some((s) => {
            const there = (s.teamId || null) === teamId;
            if (s.teacherUid) return s.teacherUid === uid && (there || formed);
            // A phone that did not know the teacher yet: by the team, or by the lesson's join code.
            return there && (formed || (!!code && String(s.classCode) === String(code)));
        });
    },

    /** The broadcast's Send button names how many teams it goes to. */
    _paintBroadcastButton() {
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const n = this._broadcastTeams().length;
        const btn = document.getElementById('broadcast-send-btn');
        if (btn && !btn.disabled) {
            btn.textContent = n
                ? T(n === 1 ? 'dash.broadcast.sendAllOne' : 'dash.broadcast.sendAllN', n === 1 ? 'Send to 1 team' : `Send to all ${n} teams`, { n })
                : T('dash.broadcast.sendAll', 'Send to all teams');
        }
    },

    /**
     * Send broadcast to all groups
     */
    async sendBroadcast() {
        const type = document.getElementById('broadcast-type').value;
        const box = document.getElementById('broadcast-message');
        const message = box.value.trim();
        const playSound = document.getElementById('broadcast-sound').checked;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;

        if (!message) {
            this._toast(T('dash.do.typeFirst', 'Type a message first.'));
            return;
        }

        let groupIds = this._broadcastTeams();
        if (!groupIds.length && Object.keys(this.groups).length) {
            this._toast(T('dash.teams.noMatchTitle', 'No teams match the current filter'), 'error');
            return;
        }
        // An admin who also teaches would write to a colleague's students
        // without knowing it. The page asks first, and the own teams alone
        // are the first choice.
        const own = this.teacherScope?.isAdmin ? groupIds.filter((id) => this._isOwnTeam(id)) : groupIds;
        if (own.length < groupIds.length) {
            const n = groupIds.length;
            const others = n - own.length;
            const all = n === 1 ? T('dash.broadcast.sendAllOne', 'Send to 1 team')
                : T('dash.broadcast.sendAllN', `Send to all ${n} teams`, { n });
            const shown = n === 1 ? T('dash.n.teamsOne', '1 team') : T('dash.n.teams', `${n} teams`, { n });
            const choice = await mvConfirm(
                own.length
                    ? T('dash.broadcast.othersSome', `${shown} on this page, ${others} of them of other teachers or without a class.`, { teams: shown, others })
                    : T('dash.broadcast.othersOnly', `${shown} on this page, none yours: of other teachers or without a class.`, { teams: shown }),
                {
                    title: T('dash.broadcast.othersTitle', 'Send to teams of other teachers?'),
                    okText: own.length ? T('dash.broadcast.ownOnly', `Only my teams (${own.length})`, { n: own.length }) : all,
                    otherText: own.length ? all : undefined,
                    cancelText: T('dash.dialog.cancel', 'Cancel'),
                    // With no team of one's own, Cancel is the first choice.
                    danger: !own.length
                });
            if (choice === false) return;
            // Without a team that left while the question was open.
            groupIds = (choice && own.length ? own : groupIds).filter((id) => this.groups[id]);
        }

        // The button did not disable, so a teacher who tapped twice on a
        // slow connection broadcast twice. `_busy` is released in the finally
        // below, so a throw cannot strand the control disabled.
        const done = this._beginBusy('broadcast-send-btn');
        let results = [];
        try {
            results = await Promise.all(groupIds.map(groupId =>
                this.sendMessageToGroup(groupId, message, type, playSound)));
        } finally {
            done();
        }

        // The broadcast logs what happened, after the writes have resolved:
        // one that reached nobody must not read like one that reached everyone.
        // The toast says the same as the feed, where
        // the teacher is looking.
        const ok = results.filter((r) => r === true).length;
        const waiting = results.filter((r) => r === 'waiting').length;
        const total = groupIds.length;
        const teams = (n) => `${n} ${n === 1 ? 'team' : 'teams'}`;
        // The count in the page's language, for the words below.
        const teamsHere = (n) => T(n === 1 ? 'dash.n.teamsOne' : 'dash.n.teams', teams(n), { n });
        // The feed quotes the start of the message, with dots only where the rest is left out.
        const start = message.length > 50 ? message.slice(0, 50).trimEnd() + '…' : message;
        if (total === 0) {
            this.addActivityItem({
                type: 'alert',
                message: T('dash.do.broadcastNone', 'Nothing was broadcast — there are no teams in the session yet.'),
                timestamp: Date.now()
            });
            this._toast(T('dash.do.broadcastNoneToast', 'No team has joined yet, so nothing was sent.'), 'error');
        } else if (ok === total) {
            this.addActivityItem({
                type: 'broadcast',
                message: T('dash.do.broadcastLog', `Broadcast sent to ${teams(total)}: "${start}"`,
                    { teams: teamsHere(total), text: start }),
                timestamp: Date.now()
            });
            this._toast(T('dash.do.broadcastToast', `Message sent to ${teams(total)}`, { teams: teamsHere(total) }));
        } else if (waiting) {
            this.addActivityItem({ type: 'alert', message: this._waitsText(teamsHere(waiting)), timestamp: Date.now() });
            this._toast(this._waitsText(teamsHere(waiting)), 'error');
        } else {
            this.addActivityItem({
                type: 'alert',
                message: T('dash.do.broadcastPartLog', `Broadcast reached ${ok} of ${teams(total)} — the rest were not delivered. Check your connection and try again.`,
                    { ok, teams: teamsHere(total) }),
                timestamp: Date.now()
            });
            this._toast(T('dash.do.broadcastPartToast', `Sent to ${ok} of ${teams(total)}. The rest did not get it: check your connection and try again.`,
                { ok, teams: teamsHere(total) }), 'error');
        }

        // The modal closes either way: leaving it open on a partial failure
        // invites a second full broadcast to the groups that already got it.
        if (box.value.trim() !== message) return;
        this.closeModal('broadcast-modal');
        if (ok || waiting) box.value = '';
    },

    /**
     * Mark a teacher action in flight: disable its button and show that
     * something is happening. Returns the release function.
     *
     * Quick Action buttons had no toast, no disable and no spinner, so a slow
     * write looked like a dead control — and the natural response to a dead
     * control is to press it again. Every send path now goes through _beginBusy.
     *
     * A button with an icon and a preview (the quick actions) changes only
     * its words, in its .btn-text span; a plain button changes its text.
     *
     * Tolerates a missing button (called from a code path with no control of
     * its own) so the caller never has to guard.
     * @private
     */
    _beginBusy(buttonId) {
        const btn = buttonId ? document.getElementById(buttonId) : null;
        if (!btn) return () => {};
        const slot = (typeof btn.querySelector === 'function' && btn.querySelector('.btn-text')) || null;
        const target = slot || btn;
        const label = target.textContent;
        // A disabled button drops keyboard focus; it is handed back on release.
        const hadFocus = !!btn && document.activeElement === btn;
        btn.disabled = true;
        btn.dataset.busyLabel = label;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        target.textContent = T('dash.busy.sending', 'Sending…');
        let released = false;
        return () => {
            if (released) return;      // idempotent: a double release must not
            released = true;           // restore a label a later press changed
            btn.disabled = false;
            target.textContent = btn.dataset.busyLabel || label;
            delete btn.dataset.busyLabel;
            if (hadFocus && typeof btn.focus === 'function' &&
                (!document.activeElement || document.activeElement === document.body)) {
                try { btn.focus(); } catch (_) { /* focus is best-effort */ }
            }
        };
    },

    /**
     * A send that landed: the button reads "Sent ✓" and rests for
     * SEND_HOLD_MS, so a second tap cannot send it again, and a toast names
     * the team.
     * @private
     */
    _afterSend(buttonId, message) {
        this._holdSent(buttonId);
        this._toast(message);
    },

    /**
     * @private — the rest after a send (see _afterSend). aria-disabled, not
     * disabled: the button keeps keyboard focus, and the send functions turn
     * a press away while it rests (_held).
     */
    _holdSent(buttonId) {
        const btn = buttonId ? document.getElementById(buttonId) : null;
        if (!btn) return;
        const slot = (typeof btn.querySelector === 'function' && btn.querySelector('.btn-text')) || null;
        const target = slot || btn;
        if (!this._holds) this._holds = {};
        const held = this._holds[buttonId];
        if (held) clearTimeout(held.timer);
        const label = held ? held.label : target.textContent;
        btn.setAttribute('aria-disabled', 'true');
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        target.textContent = T('dash.busy.sent', 'Sent ✓');
        const timer = setTimeout(() => {
            if (this._holds) delete this._holds[buttonId];
            btn.removeAttribute('aria-disabled');
            target.textContent = label;
        }, this.SEND_HOLD_MS);
        this._holds[buttonId] = { timer, label };
    },

    /** Is a send button resting after a send (see _holdSent)? */
    _held(buttonId) {
        return !!(this._holds && this._holds[buttonId]);
    },

    /**
     * Say what a teacher action did, where the teacher is looking: a toast
     * at the foot of the screen. `tone` 'error' uses the assertive region and
     * stays up longer. The two regions are in the page from the start
     * (index.html #dash-toast, #dash-toast-alert), and the words are written
     * a moment after the region is cleared, so a screen reader announces a
     * message even when it repeats the last one.
     * @private
     */
    _toast(message, tone) {
        const isError = tone === 'error';
        const el = document.getElementById(isError ? 'dash-toast-alert' : 'dash-toast');
        if (!el) return;
        // One toast at a time.
        const other = document.getElementById(isError ? 'dash-toast' : 'dash-toast-alert');
        if (other && other.classList) {
            other.classList.remove('show');
            other.textContent = '';
        }
        if (!this._toastTimers) this._toastTimers = {};
        clearTimeout(this._toastTimers.show);
        clearTimeout(this._toastTimers.hide);
        clearTimeout(this._toastTimers.empty);
        el.textContent = '';
        this._toastTimers.show = setTimeout(() => {
            el.textContent = String(message);
            if (el.classList) el.classList.add('show');
        }, 30);
        this._toastTimers.hide = setTimeout(() => {
            if (el.classList) el.classList.remove('show');
            // Emptied once it has faded, so no old words stay in the page.
            this._toastTimers.empty = setTimeout(() => { el.textContent = ''; }, 300);
        }, isError ? 7000 : 3200);
    },

    /**
     * A send that did not land: the reason sendMessageToGroup just wrote to
     * the feed ("no team id yet", "Check your connection", "not
     * connected"), as an alert toast; the fallback when there is none.
     * @private
     */
    _toastLastFailure(fallback) {
        const log = this.activityLog || [];
        const last = log[log.length - 1];
        const msg = (last && last.type === 'alert' && last.message) ? last.message : fallback;
        this._toast(msg, 'error');
    },

    // ==================== MODAL GROUP MESSAGE ====================

    /**
     * Open the quick-message dialog for the selected team (the "Quick
     * Message" action in Intervention Controls). Same selection gate as the
     * other per-team actions.
     */
    openGroupMessageModal() {
        if (!this._requireTeam()) return;
        this.openModal('group-message-modal');
    },

    /**
     * Select quick message
     */
    selectQuickMessage(message) {
        document.getElementById('modal-group-message').value = message;
    },

    /**
     * Send modal group message
     */
    async sendModalGroupMessage() {
        const box = document.getElementById('modal-group-message');
        const message = box.value.trim();
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        if (!message) {
            this._toast(T('dash.do.chooseOrType', 'Choose a message above or type one first.'));
            return;
        }
        if (!this._requireTeam()) return;
        const groupId = this.selectedGroupId;

        // Awaited so the button cannot be pressed twice mid-flight,
        // and so the activity feed reports what actually happened.
        const done = this._beginBusy('modal-group-send-btn');
        let sent = false;
        try {
            sent = await this.sendMessageToGroup(groupId, message);
        } finally {
            done();
        }
        if (this.selectedGroupId !== groupId) {
            if (sent) this._draftSent(groupId, 'modal-group-message', message);
        } else if (box.value.trim() === message) {
            this.closeModal('group-message-modal');
            if (sent) box.value = '';
        }
        if (sent === true) {
            this._toast(T('dash.do.messageSent', `Message sent to ${groupId}`, { team: groupId }));
        } else {
            this._toastLastFailure(T('dash.do.messageFailed', `The message did not reach ${groupId}. Check your connection and try again.`, { team: groupId }));
        }
    },

    // ==================== SESSION CONTROLS ====================

    // "Pause All" was REMOVED, control and handler both.
    //
    // It wrote `paused` / `pausedAt` onto the classSessions doc, flipped its
    // own label to "Resume All", and logged "Session paused for all groups".
    // Nothing on the student side ever read either field: a repo-wide search
    // across app.js, every js/ module, index.html and scene-viewer.html finds
    // no reader. Every student device kept running the AR task and the timer
    // uninterrupted while the teacher believed the class was frozen — and a
    // teacher pauses to give instructions, so they act on that belief
    // immediately.
    //
    // A control that lies about a class-wide freeze is worse than no control.
    // Restoring it means building the receiving half — the student app has to
    // suspend SessionTimer and the writing-task timer, block input, show why,
    // and put all of it back on resume, without the resume being lost by a
    // device that reloads while paused. That is a feature with its own
    // design, not a wiring fix, so the button goes until it exists.
    //
    // Broadcast (which students DO receive, through hints) covers the
    // "tell everyone something" case in the meantime.

    /**
     * Generate a class session code — SAME format as hub.html
     * generateSessionCode (MARS-XXXX), because it is the same session.
     */
    _generateClassCode() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let code = 'MARS-';
        for (let i = 0; i < 4; i++) {
            code += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return code;
    },

    /**
     * The teacher's current class, from the state the hub stamps:
     * localStorage 'marsvet-selected-class' (AppState) resolved against
     * 'marsvet-classes'. Falls back to the Default Class sandbox exactly
     * like hub.html getClasses().
     */
    _resolveTeacherClass() {
        let classes = null;
        try { classes = JSON.parse(localStorage.getItem('marsvet-classes') || 'null'); } catch (_) {}
        if (!Array.isArray(classes) || classes.length === 0) {
            classes = [{ name: 'Default Class', week: 1, isDefault: true }];
        }
        let selected = null;
        try { selected = localStorage.getItem('marsvet-selected-class'); } catch (_) {}
        let cls = selected ? classes.find(c => c && c.name === selected) : null;
        if (!cls) cls = classes.find(c => c && c.isDefault === true) || classes[0];
        return cls;
    },

    /**
     * Pseudonymised class id (C##) for the classSessions doc — students
     * find the live session by the C## id. Delegates to the canonical
     * resolver, AppState.getClassSpecId (synced cls.specId; Default Class
     * pinned to C00); the inline fallback mirrors it for resilience when
     * app-state.js failed to load.
     */
    _resolveClassId(cls) {
        if (!cls) return null;
        if (window.AppState && typeof window.AppState.getClassSpecId === 'function') {
            try { return window.AppState.getClassSpecId(cls); } catch (_) { /* fall through */ }
        }
        const P = window.PseudonymisedIds;
        const isDefault = (cls.isDefault === true && cls.name === 'Default Class') ||
            (P && cls.name === P.DEFAULT_CLASSROOM_NAME);
        if (isDefault && P && P.DEFAULT_CLASSROOM_ID) return P.DEFAULT_CLASSROOM_ID;
        if (cls.specId) return cls.specId;
        if (P && typeof P.lookupClassroomPseudoId === 'function') {
            try { return P.lookupClassroomPseudoId(cls.name) || null; } catch (_) {}
        }
        return null;
    },

    // Track/specialization resolution — trimmed-down copies of hub.html
    // mcV2InferTrack / mcV2TrackToSpecialization (the dashboard doesn't load
    // SubjectsRegistry, so a class of a teacher-created subject has no story
    // here, see _resolveScenarioForClass).
    _inferTrack(className) {
        if (!className) return null;
        const lower = String(className).toLowerCase();
        if (lower.includes('hvac')) return 'hvac';
        if (lower.includes('tourism') || lower.includes('tour')) return 'tourism';
        return null;
    },

    _trackToSpecialization(track) {
        if (!track) return null;
        const lower = String(track).toLowerCase();
        if (lower === 'hvac' || lower === 'hvac-refrigeration') return 'hvac-refrigeration';
        if (lower === 'tourism') return 'tourism';
        const data = window.SCENARIOS_DATA;
        if (data && data[track]) return track;
        return null;
    },

    /**
     * Scenario for the class's current curriculum week (same resolution
     * order as hub.html: track bucket first, then any bucket whose
     * scenario declares that week). Null for a class of a subject the
     * teacher made.
     */
    _resolveScenarioForClass(cls) {
        const data = window.SCENARIOS_DATA;
        if (!data || !cls) return null;
        const week = Number.isInteger(cls.week) ? cls.week : 1;
        // A library extension scenario is never the scenario of a week.
        const ofWeek = (s) => s && s.extension !== true && Number(s.week) === week;
        const specKey = this._trackToSpecialization(cls.track || this._inferTrack(cls.name));
        if (specKey && data[specKey] && Array.isArray(data[specKey].scenarios)) {
            const hit = data[specKey].scenarios.find(ofWeek);
            if (hit) return hit.id;
        }
        // A subject the teacher made: only the hub has its stories, and the
        // week's story of another subject is not the class's. Start says where
        // to pick one. The training belongs to every class.
        if (cls.track && !specKey && week !== 0) return null;
        for (const bucket of Object.values(data)) {
            if (!bucket || !Array.isArray(bucket.scenarios)) continue;
            const hit = bucket.scenarios.find(ofWeek);
            if (hit) return hit.id;
        }
        return null;
    },

    /**
     * Start a live class session — the SAME classSessions document (and
     * MARS-XXXX code) hub.html creates, so students join it through the
     * normal js/session-join.js flow and the hub sees it too. Class and
     * scenario come from the hub-stamped state (selected class + its
     * curriculum week), keeping the dashboard functional standalone.
     */
    async startNewSession() {
        if (this.classSession && this.classSession.state !== 'ended') {
            this.updateSessionLockUI();
            return;
        }

        const cls = this._resolveTeacherClass();
        const scenarioId = this._resolveScenarioForClass(cls);
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        if (!scenarioId) {
            mvAlert(T('dash.do.noScenario', 'Could not determine a scenario for ' + (cls ? cls.name : 'your class') +
                '. Start the session from the Teacher Hub (My Classes → Session), where you can pick one.',
                { class: cls ? cls.name : T('dash.do.yourClass', 'your class') }));
            return;
        }

        const startMs = Date.now();
        const session = {
            sessionId: 'session_' + startMs,
            classCode: this._generateClassCode(),
            className: cls.name,
            classId: this._resolveClassId(cls),
            scenarioId: scenarioId,
            teacherId: (this.teacherScope && this.teacherScope.uid) ||
                (this.auth && this.auth.currentUser && this.auth.currentUser.uid) || 'unknown',
            // teacherEmail dropped here for the same reason as in
            // hub.html: classSessions is listable by any signed-in client and
            // nothing ever read the field. teacherId carries the attribution.
            startTime: new Date(startMs).toISOString(),
            liveStartTimeMs: startMs,
            durationMs: 45 * 60 * 1000,
            endTime: null,
            autoLockAfterMinutes: 45,
            state: 'active',
            submissions: []
        };

        if (window.AppState?.usesReadyStories?.(cls.name, session.classId, session.teacherId)) session.readyOnly = true;

        if (this.db) {
            const batch = this.db.batch();
            // One active session per class (mirrors hub.html): end any prior
            // ACTIVE session so an orphaned doc can't keep admitting students.
            //
            // Scoped by teacherId, as the hub's sweep is: class ids
            // are device-local (every teacher's first class is C01) and can
            // be null, so a classId query returned colleagues' live sessions
            // and issued (rules-denied) updates against them. Queried by
            // teacherId alone — no composite index — with classId or
            // className matched in code so a null id never matches and the
            // same class started from another browser (a different C##) is
            // still swept. Without a uid nothing can be attributed, so
            // nothing is swept.
            const _ownerUid = session.teacherId !== 'unknown' ? session.teacherId : null;
            if (!_ownerUid) {
                console.warn('[Dashboard] no teacher uid — skipping the prior-session sweep rather than ending sessions we cannot attribute');
            } else {
                try {   // the class's week on the server, as the hub's Start sends it
                    const own = await this._withTimeout(this.db.collection('teacherClasses').doc(_ownerUid).get(), this.WRITE_TIMEOUT_MS);
                    const week = own.metadata?.fromCache ? null : (own.data()?.classes || []).find(c => c?.specId === session.classId)?.week;
                    if (Number.isInteger(week)) session.week = week;
                } catch (e) { /* no answer: each phone goes by the class record it has */ }
                try {
                    const priorSnap = await this.db.collection('classSessions')
                        .where('teacherId', '==', _ownerUid).get();
                    priorSnap.docs
                        .filter(d => (d.data() || {}).state === 'active')
                        .filter(d => d.id !== session.sessionId)
                        .filter(d => {
                            const prior = (d.data() || {}).classId;
                            const priorName = (d.data() || {}).className;
                            return (prior != null && session.classId != null && prior === session.classId)
                                || (!!priorName && priorName === session.className);
                        })
                        .forEach(d => batch.update(d.ref, { state: 'ended', endedReason: 'superseded' }));
                } catch (e) {
                    console.warn('Could not end prior active sessions:', e);
                }
            }

            // The publish that decides whether ANY student can join. Bounded
            // and confirmed before the dashboard adopts the session: an offline
            // write would park here forever (dead Start button), and a
            // rejected one would be announced as started. Nothing is adopted on
            // failure — Start early-returns while a local record exists, so
            // a phantom record would leave the teacher no way to retry; a
            // write that lands late is recovered by _initClassSession on
            // reload and superseded by the sweep on the next Start.
            const published = await this._sessionWrite(() => {
                batch.set(this.db.collection('classSessions').doc(session.sessionId), session);
                return batch.commit();
            });
            if (!published) {
                this.updateSessionLockUI();
                this.addActivityItem({
                    type: 'alert',
                    message: T('dash.do.notStarted', 'The session was NOT started, so students cannot join. Check your connection and press Start session again.'),
                    timestamp: Date.now()
                });
                this._toastLastFailure();
                return;
            }
        }

        this.classSession = session;
        this._startedHere = session.sessionId;
        this._persistLocalSessionRecord();
        if (this._lessonFeeds) this.setupRealtimeListeners();
        this._refreshClassSessionCutoff();
        this._watchClassSessionDoc();
        this._armSessionAutoLock();
        this.updateSessionLockUI();
        this.renderSpatialMarkers();

        this.addActivityItem({
            type: 'session_control',
            message: T('dash.do.started', `Session started for ${session.className}. Code: ${session.classCode}`,
                { class: this._shownClassName(session.className), code: session.classCode }),
            timestamp: Date.now()
        });

        // Show popup with session code for students
        this.showSessionCodePopup(session.classCode);

    },

    /**
     * Show popup with session code
     */
    showSessionCodePopup(code) {
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const modal = document.createElement('div');
        modal.className = 'modal';
        modal.id = 'session-code-modal';
        modal.innerHTML = `
            <div class="modal-content" style="max-width: 400px; text-align: center;">
                <h2 style="margin-bottom: 20px;">${T('dash.code.started', 'Session Started')}</h2>
                <p style="color: #5B6573; margin-bottom: 20px;">${T('dash.code.share', 'Share the code below with your students:')}</p>
                <div style="background: #121A24; color: white; padding: 30px; border-radius: 6px; margin-bottom: 20px;">
                    <div style="font-size: 3em; font-weight: 700; letter-spacing: 8px; font-family: monospace;">${code}</div>
                </div>
                <p style="font-size: 0.9em; color: #5B6573;">${T('dash.code.enter', 'Students enter the code when joining the session.')}</p>
                <div style="margin-top: 25px;">
                    <button class="btn btn-primary" data-on-click="Dashboard.closeModal('session-code-modal')">
                        ${T('dash.code.gotIt', 'Got it')}
                    </button>
                </div>
            </div>
        `;
        this.openModal(modal.id, modal);
    },

    /**
     * Lock the current class session — updates the SAME classSessions doc
     * (state 'locked' + lockedAt) the hub writes, so the student app's
     * gate and the hub UI both see it.
     */
    async lockCurrentSession() {
        const session = this.classSession;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        if (!session || !session.sessionId || session.state === 'ended') {
            mvAlert(T('dash.do.noLock', 'No active class session to lock. Start a session first.'));
            return;
        }

        // Lock and End ask different things, so a teacher can tell the pause
        // from the finish. Lock pauses and can be
        // undone, so it is not dressed as a danger; End is (below).
        if (await mvConfirm(T('dash.lock.message', 'Pause submissions: students cannot send their reports while the session is locked. You can unlock it until the session time is up.'),
            { title: T('dash.lock.title', 'Lock the session?'), okText: T('dash.lock.ok', 'Lock'), cancelText: T('dash.dialog.cancel', 'Cancel') })) {
            // The server decides whether students are locked out, so it is
            // asked BEFORE local state changes (hub.html lockClassSession,
            // same order). A failed write leaves the session active here too, and
            // the auto-lock timer armed, and says so.
            if (this.classSession?.sessionId !== session.sessionId) return;
            const lockedAt = new Date().toISOString();
            if (this.db) {
                const ok = await this._sessionWrite(() => window.AppState.changeLesson(this.db, session, {
                    state: 'locked',
                    // Each pause counted (see the hub's lockClassSession).
                    pausedCount: firebase.firestore.FieldValue.increment(1),
                    lockedAt: lockedAt
                }));
                if (this.classSession?.sessionId !== session.sessionId || ok === null) return;
                if (!ok) {
                    this.addActivityItem({
                        type: 'alert',
                        message: this._lessonTimeIsUp(session)
                            ? T('dash.do.autoLockFailed', 'Session time is up. Students’ phones stop accepting reports at the deadline. The lock was not confirmed. Check your connection and press End.')
                            : T('dash.do.lockFailed', 'The session was NOT locked — students can still submit. Check your connection and try again.'),
                        timestamp: Date.now()
                    });
                    this._toastLastFailure();
                    return;
                }
            }

            session.pausedCount = (Number(session.pausedCount) || 0) + 1;
            session.state = 'locked';
            session.lockedAt = lockedAt;

            this._persistLocalSessionRecord();
            this.updateSessionLockUI();

            this.addActivityItem({
                type: 'session_control',
                message: T('dash.do.locked', 'Session LOCKED - submissions disabled'),
                timestamp: Date.now(),
                severity: 'warning'
            });

        }
    },

    /**
     * Unlock the current class session (same classSessions doc).
     */
    async unlockCurrentSession() {
        const session = this.classSession;
        if (!session || !session.sessionId || session.state !== 'locked') return false;
        // The time ran out while the button was on screen.
        if (this._lessonTimeIsUp(session)) { this.updateSessionLockUI(); return false; }
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;

        // Same order as lock: confirm on the server, then adopt. Showing
        // "Active" over a doc still LOCKED left the class frozen while the
        // teacher had been told they could submit again.
        if (this.db) {
            const ok = await this._sessionWrite(() => window.AppState.changeLesson(this.db, session, {
                state: 'active',
                lockedAt: firebase.firestore.FieldValue.delete()
            }));
            if (this.classSession?.sessionId !== session.sessionId || ok === null) return false;
            if (!ok) {
                this.addActivityItem({
                    type: 'alert',
                    message: T('dash.do.unlockFailed', 'The session was NOT unlocked — students still cannot submit. Check your connection and try again.'),
                    timestamp: Date.now()
                });
                this._toastLastFailure();
                return false;
            }
        }

        session.state = 'active';
        delete session.lockedAt;
        this._armSessionAutoLock();

        this._persistLocalSessionRecord();
        this.updateSessionLockUI();

        this.addActivityItem({
            type: 'session_control',
            message: T('dash.do.unlocked', 'Session UNLOCKED - submissions enabled'),
            timestamp: Date.now()
        });
        return true;
    },

    /**
     * End the current class session for good (same semantics as the hub's
     * End Session: state 'ended' + endTime, local record removed).
     */
    async endCurrentSession() {
        const session = this.classSession;
        if (!session || !session.sessionId || session.state === 'ended') return;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;

        if (!await mvConfirm(T('dash.endq.message', 'Finish the session for everyone. Reports still open are handed in as they stand. After that the students can send nothing more. It cannot be undone.'),
            { title: T('dash.endq.title', 'End the session?'), okText: T('dash.endq.ok', 'End session'), cancelText: T('dash.dialog.cancel', 'Cancel'), danger: true })) return;

        // The write is confirmed BEFORE the dashboard lets go of its handle
        // (hub.html endClassSession): _clearClassSession removes the
        // local record and the doc listener, so an End that failed used to
        // leave a doc still ACTIVE — still admitting students — with no way
        // to reach it from here.
        if (this.classSession?.sessionId !== session.sessionId) return;
        const endTime = new Date().toISOString();
        // Counted before the write. While it is on its way the session
        // listener sees the session end, shows the summary and lets the teams
        // go; counted after, the page then said "no team joined" (Codex QA on
        // 9a5aa64).
        const summary = this._endSummaryFor(session, endTime);
        if (this.db) {
            const ok = await this._sessionWrite(() => window.AppState.changeLesson(this.db, session, {
                state: 'ended',
                endTime: endTime
            }));
            if (this.classSession?.sessionId !== session.sessionId || ok === null) return;
            if (!ok) {
                this.addActivityItem({
                    type: 'alert',
                    message: this._lessonTimeIsUp(session)
                        ? T('dash.do.endLate', 'Time is up. We could not confirm that the session closed. Check your connection and press End again.')
                        : T('dash.do.endFailed', 'The session was NOT ended — students can still join and submit. Check your connection and press End again.'),
                    timestamp: Date.now()
                });
                this._toastLastFailure();
                return;
            }
        }

        this._clearClassSession();
        this._refreshClassSessionCutoff();
        this.updateSessionLockUI();

        this.addActivityItem({
            type: 'session_control',
            message: T('dash.do.ended', 'Session ended. Sent reports are saved, and unsent ones are handed in as they stand.'),
            timestamp: Date.now()
        });
        this._showEndSummary(summary);

    },

    /**
     * What the end-of-session summary says: when it ended, the class, and
     * how many teams took part (the teams on the page when it ended).
     *
     * No count of reports. The page has no count that agrees with Grading in
     * every class: Grading reads the report submissions of every session in
     * the class, the page sees only the events that reached it since it was
     * opened, paper-arm teams hand their reports in on paper, and the demo's
     * simulated teams close drafts without sending a report. The summary
     * says where the reports are instead, and Open grading goes there.
     */
    _endSummaryFor(session, endTime) {
        return {
            sessionId: (session && session.sessionId) || null,
            className: (session && session.className) || this._dashboardClassName() || null,
            endedMs: this._activityMs(endTime) || Date.now(),
            teams: Object.keys(this.groups || {}).length,
            // The page lets the teams go with the session, and Export stays
            // on it: the file still holds the lesson that has just ended.
            lesson: { classSession: session || null, groups: this.groups, alerts: this.alerts },
        };
    },

    // The last lesson that ended on this page, kept in this browser so a
    // reload or Back can say how many teams took part (the classSessions doc
    // does not record it). It is the lesson of the teacher who was signed in:
    // on a shared computer another teacher's class can have the same name.
    ENDED_RECORD_KEY: 'marsvet-ended-session',

    _loadEndedRecord() {
        try {
            const rec = JSON.parse(localStorage.getItem(this.ENDED_RECORD_KEY) || 'null');
            const uid = (this.teacherScope && this.teacherScope.uid) || null;
            return (rec && typeof rec === 'object' && rec.className && (rec.teacherId || null) === uid) ? rec : null;
        } catch (_) { return null; }
    },

    /**
     * No live session, and the page's class (the hub's chosen class) has a
     * lesson that ended: the page opens ended, with the summary, no teams, no
     * alerts and no Start (after End, Back or a reload must not
     * show the lesson live again, "Connected" with its teams "active").
     * The teacher's newest ended session of the class is read from
     * classSessions, so a lesson ended in the hub counts too; without a
     * reading (offline, rules) the record this page kept at End is used.
     * @private
     */
    async _restoreEndedView() {
        const name = this._dashboardClassName();
        const rec = this._loadEndedRecord();
        let ended = null;
        const uid = this.teacherScope && this.teacherScope.uid;
        if (this.db && uid) {
            try {
                const snap = await this._withTimeout(this.db.collection('classSessions')
                    .where('teacherId', '==', uid)
                    .where('state', '==', 'ended')
                    .orderBy('startTime', 'desc')
                    .limit(20)
                    .get(), this.WRITE_TIMEOUT_MS);
                (snap.docs || []).some((doc) => {
                    const d = doc.data() || {};
                    if (name && d.className !== name) return false;
                    ended = { ...d, sessionId: doc.id };
                    return true;
                });
            } catch (_) { ended = null; /* the record below */ }
        }
        if (!ended && rec && (!name || rec.className === name)) {
            ended = { sessionId: rec.sessionId || null, className: rec.className, endTime: rec.endedMs };
        }
        if (!ended || this.classSession) return;
        const same = rec && rec.sessionId && rec.sessionId === ended.sessionId;
        this._showEndSummary({
            sessionId: ended.sessionId || null,
            className: ended.className || name || null,
            endedMs: this._activityMs(ended.endTime) || (same ? rec.endedMs : null) || Date.now(),
            // How many teams took part, when this browser saw the lesson end.
            teams: same && Number.isFinite(rec.teams) ? rec.teams : null,
        }, { quiet: true });
    },

    /**
     * After End: a summary at the top of the page, "Session ended at 17:33",
     * the class and the teams, with Open grading and Start a new session
     * (both to the class in the hub), instead of a page of zeros and
     * "Waiting for Groups". Null hides it.
     */
    _showEndSummary(summary, opts) {
        // The same lesson's summary again (the End pressed here and the
        // session listener both show it): the teams are counted before they
        // go, so a count taken after they went never replaces it.
        const prior = this._endSummary;
        if (summary && prior && prior.sessionId && prior.sessionId === summary.sessionId
            && Number.isFinite(prior.teams) && !(summary.teams >= prior.teams)) {
            summary = Object.assign({}, summary, { teams: prior.teams, lesson: prior.lesson });
        }
        this._endSummary = summary || null;
        // Kept for a reload or Back (_restoreEndedView), and the rail is
        // asked again at once: it said "All teams making progress… continue
        // monitoring" until its next 20 s check.
        if (summary && !(opts && opts.quiet)) {
            try {
                localStorage.setItem(this.ENDED_RECORD_KEY, JSON.stringify({
                    sessionId: summary.sessionId || null, className: summary.className,
                    endedMs: summary.endedMs, teams: summary.teams,
                    teacherId: (this.teacherScope && this.teacherScope.uid) || null,
                }));
            } catch (_) { /* the doc is read on reload */ }
        }
        try {
            if (summary && window.AttentionQueue && typeof window.AttentionQueue.refresh === 'function') window.AttentionQueue.refresh();
        } catch (_) { /* the rail checks again on its own */ }
        const box = document.getElementById('end-summary');
        if (!box) return;
        if (!summary) {
            box.hidden = true;
            // The next lesson runs: its list waits for teams, where it said
            // until the first of them came that the lesson had ended.
            try { this.renderGroups(); } catch (_) { /* nothing on screen yet */ }
            return;
        }
        this._paintEndSummary(summary);
        const title = document.getElementById('end-summary-title');
        box.hidden = false;
        // The teams list says the session ended instead of "waiting", and
        // the header's instant Start gives way to the summary's own.
        try { this.renderGroups(); } catch (_) { /* nothing on screen yet */ }
        this.updateSessionLockUI();
        // On a reload the page opens on the summary: nothing to scroll to.
        if (opts && opts.quiet) return;
        if (typeof box.scrollIntoView === 'function') {
            try { box.scrollIntoView({ behavior: this._scrollBehavior(), block: 'start' }); } catch (_) { /* old browser */ }
        }
        if (title && typeof title.focus === 'function') {
            try { title.focus({ preventScroll: true }); } catch (_) { /* focus is best-effort */ }
        }
    },

    /**
     * The end summary's words, in the page's language: "Session ended at
     * 17:33", the class, how many teams took part, where the reports are.
     */
    _paintEndSummary(summary) {
        if (!summary) return;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        let at = '';
        try {
            const core = (typeof window !== 'undefined' && window.MarsI18n) || null;
            at = (core && typeof core.formatTime === 'function')
                ? core.formatTime(summary.endedMs)
                : new Date(summary.endedMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        } catch (_) { at = ''; }
        const title = document.getElementById('end-summary-title');
        if (title) title.textContent = at ? T('dash.end.titleAt', `Session ended at ${at}`, { time: at }) : T('dash.end.title', 'Session ended');
        const facts = [];
        if (summary.className) facts.push(String(this._shownClassName(summary.className)));
        // An unknown count (a lesson that ended out of this browser's sight,
        // read back on a reload) is left out rather than guessed.
        const known = Number.isFinite(summary.teams);
        if (known) {
            facts.push(summary.teams === 0 ? T('dash.end.noTeam', 'no team joined')
                : T(summary.teams === 1 ? 'dash.end.teamsOne' : 'dash.end.teams',
                    `${summary.teams} ${summary.teams === 1 ? 'team' : 'teams'} took part`, { n: summary.teams }));
        }
        const line = document.getElementById('end-summary-facts');
        if (line) {
            line.textContent = (facts.length ? facts.join(' · ') + '.' : '') +
                ((!known || summary.teams > 0) ? T('dash.end.reportsInGrading', ' The teams’ reports are in Grading.') : '');
            line.textContent = line.textContent.trim();
        }
    },

    /**
     * Sync the header session controls to the live class session.
     */
    updateSessionLockUI() {
        const codeDisplay = document.getElementById('session-code-display');
        const codeValue = document.getElementById('session-code-value');
        const statusBadge = document.getElementById('session-status-badge');
        const startBtn = document.getElementById('start-session-btn');
        const lockBtn = document.getElementById('lock-session-btn');
        const unlockBtn = document.getElementById('unlock-session-btn');
        const endBtn = document.getElementById('end-session-btn');
        if (!codeDisplay || !codeValue || !statusBadge || !startBtn || !lockBtn || !unlockBtn) return;

        // The class this page is for, in the back link and the tab title.
        this._renderHeaderContext();

        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const session = this.classSession;
        if (session && session.state !== 'ended') {
            // A new session replaces the last one's summary.
            if (this._endSummary) this._showEndSummary(null);
            // Session is live (active or locked)
            codeDisplay.style.display = 'flex';
            codeDisplay.classList.remove('unknown');
            statusBadge.title = '';
            codeValue.textContent = session.classCode || '—';
            codeDisplay.title = session.className ? T('dash.code.classTitle', `Class: ${session.className}`, { name: this._shownClassName(session.className) }) : '';
            startBtn.style.display = 'none';
            if (endBtn) endBtn.style.display = 'inline-flex';

            const over = this._lessonTimeIsUp(session);
            const focused = document.activeElement;
            const status = session.startUnconfirmed ? T('dash.status.pending', 'Start unconfirmed') :
                over ? T('dash.status.timeUp', 'Time is up') :
                session.state === 'locked' ? T('dash.status.locked', 'Locked') : T('dash.status.active', 'Active');
            if (statusBadge.textContent !== status) statusBadge.textContent = status;
            if (session.startUnconfirmed) {
                statusBadge.className = 'session-status locked';
                lockBtn.style.display = 'none';
                unlockBtn.style.display = 'none';
            } else if (over || session.state === 'locked') {
                // Once the time has run out the lesson is over on every phone,
                // and there is nothing left to unlock.
                statusBadge.className = 'session-status locked';
                lockBtn.style.display = 'none';
                unlockBtn.style.display = over ? 'none' : 'inline-flex';
                if (focused === lockBtn || (over && focused === unlockBtn)) {
                    (over ? statusBadge : unlockBtn).focus();
                }
            } else {
                statusBadge.className = 'session-status active';
                lockBtn.style.display = 'inline-flex';
                unlockBtn.style.display = 'none';
                if (focused === unlockBtn) lockBtn.focus();
            }
        } else if (this._classSessionRecoveryFailed) {
            // "we could not check" is not "there is no session".
            //
            // Recovery from Firestore failed (a missing composite index, an
            // offline device, a rules change), so the dashboard only ever saw
            // the localStorage mirror. Presenting the Start button here invites
            // a teacher to start a SECOND class session while their real one is
            // still live. Say what actually happened instead, in the page's
            // language like the rest of it.
            codeDisplay.classList.add('unknown');
            codeDisplay.style.display = 'flex';
            codeDisplay.title = '';
            statusBadge.textContent = T('dash.status.unknown', 'Session unknown — reload');
            statusBadge.className = 'session-status locked';
            statusBadge.title = T('dash.status.unknownTitle', 'Could not reach the database to check for a live class session. ' +
                'Any session started elsewhere will not show here until the check succeeds.');
            startBtn.style.display = 'none';
            lockBtn.style.display = 'none';
            unlockBtn.style.display = 'none';
            if (endBtn) endBtn.style.display = 'none';
        } else {
            // No live session. Beside an end summary the instant Start gives
            // way to the summary's "Start a new session", which opens the
            // class's Session tab where the scenario and the timer are
            // chosen.
            codeDisplay.style.display = 'none';
            statusBadge.title = '';
            startBtn.style.display = this._endSummary ? 'none' : 'inline-flex';
            lockBtn.style.display = 'none';
            unlockBtn.style.display = 'none';
            if (endBtn) endBtn.style.display = 'none';
        }
        // An ended lesson shows nothing live: no "Connected", no "Message
        // all" to a class that has gone.
        const endedView = !!this._endSummary && !(session && session.state !== 'ended');
        const conn = document.getElementById('connection-status');
        if (conn) conn.style.display = endedView ? 'none' : '';
        const broadcastBtn = document.getElementById('broadcast-btn');
        if (broadcastBtn) broadcastBtn.style.display = endedView ? 'none' : '';
        // Opened after the lesson ended, the page never held its teams: the
        // file would be empty.
        const exportBtn = document.getElementById('export-btn');
        if (exportBtn) exportBtn.style.display = endedView && !this._endSummary.lesson ? 'none' : '';
    },

    /**
     * The class this page is for: the live session's, else the one that just
     * ended, else the class last chosen in the hub. Null when none is known.
     */
    _dashboardClassName() {
        const s = this.classSession;
        if (s && s.className) return String(s.className);
        if (this._endSummary && this._endSummary.className) return String(this._endSummary.className);
        let selected = null;
        try { selected = localStorage.getItem('marsvet-selected-class'); } catch (_) { selected = null; }
        return selected ? String(selected) : null;
    },

    /**
     * The name a class goes by on screen. The testing class keeps its stored
     * name in every language (it is the class's key in the records) and is
     * read in the teacher's own, as on the hub (mcShownClassName).
     */
    _shownClassName(name) {
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        return name === 'Default Class' ? T('dash.class.sandbox', 'Default Class') : name;
    },

    /**
     * The way back names the class: "← Back to <class>" in the header, and
     * the class in the tab's title (not only "MARS-VET
     * Orchestration").
     */
    _renderHeaderContext() {
        const stored = this._dashboardClassName();
        const name = this._shownClassName(stored);
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const text = document.getElementById('back-link-text');
        if (text) {
            text.textContent = !name ? T('dash.back.myClasses', 'Back to My Classes')
                : stored === 'Default Class' ? T('dash.back.sandbox', 'Back to Default Class')
                    : T('dash.back.class', `Back to ${name}`, { name });
        }
        try {
            document.title = name ? T('dash.docTitleClass', `Live dashboard · ${name} · MARS-VET`, { name })
                : T('dash.docTitle', 'Live dashboard · MARS-VET');
        } catch (_) { /* no document title to set */ }
    },

    /**
     * Before a link to the hub (Back, Open grading, Start a new session):
     * make this page's class the hub's chosen class, so the hub opens on it.
     * The link's own address names the tab (#class-session,
     * #class-grading), which hub.html reads at start.
     */
    rememberClassForHub() {
        const name = this._dashboardClassName();
        if (!name) return;
        try { localStorage.setItem('marsvet-selected-class', name); } catch (_) { /* the hub opens on its last class */ }
    },

    /**
     * The "Needs attention" count is a way to the list it counts: tapping it
     * opens the list.
     */
    showNeedsAttention() {
        const panel = document.getElementById('attn-panel');
        if (!panel) return;
        this.closeTeamSheet();
        if (typeof panel.scrollIntoView === 'function') {
            try { panel.scrollIntoView({ behavior: this._scrollBehavior(), block: 'start' }); } catch (_) { /* old browser */ }
        }
        if (typeof panel.focus === 'function') {
            try { panel.focus({ preventScroll: true }); } catch (_) { /* focus is best-effort */ }
        }
    },

    /**
     * Export session data: the running lesson, or the one that has just ended
     * on this page. Students are in it by pseudonym: the account id
     * (`userId`) and the team's e-mail addresses and names beside a pseudonym
     * would name them, so they are left out.
     */
    exportSession() {
        const ended = (!this.classSession && this._endSummary && this._endSummary.lesson) || null;
        const session = ended ? ended.classSession : this.classSession;
        const untilMs = ended ? this._endSummary.endedMs : Date.now();
        const sessionStartMs = (session && session.startTime)
            ? new Date(session.startTime).getTime()
            : NaN;
        const exportData = {
            exportedAt: new Date().toISOString(),
            classSession: ended && session
                ? { ...session, state: 'ended', endTime: new Date(untilMs).toISOString() }
                : (session || null),
            sessionDuration: Number.isFinite(sessionStartMs)
                ? untilMs - sessionStartMs
                : Date.now() - this.pageOpenedAt,
            groups: ended ? ended.groups : this.groups,
            alerts: ended ? ended.alerts : this.alerts,
            activityLog: this.activityLog.slice(-200)
        };

        const plain = (k, v) => /^(userId|email|roster)$/.test(k) ? undefined
            // Not every `name`: the team's own stays.
            : k === 'members' && Array.isArray(v) ? v.map((m) => ({ ...m, name: undefined })) : v;
        const blob = new Blob([JSON.stringify(exportData, plain, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `mars-vet-session-${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    },

    // ==================== SPATIAL VISUALIZATION ====================

    /**
     * The scenario the class is working on right now: the live class
     * session's scenarioId when one is running, else the selected class's
     * current curriculum week resolved the same way the hub does.
     */
    _activeScenarioId() {
        if (this.classSession && this.classSession.scenarioId) {
            return this.classSession.scenarioId;
        }
        return this._resolveScenarioForClass(this._resolveTeacherClass());
    },

    /**
     * Find a scenario by id: the teacher's own copy once it has been read
     * (_askOwnStory), else the one in the loaded SCENARIOS_DATA buckets.
     */
    _findScenario(scenarioId) {
        const ready = this._readyScenario(scenarioId);
        if (this._ownStory && this._ownStory.id === scenarioId && !this._readyOnly()) {
            return window.MARSVET_DecisionText?.withAnswers(this._ownStory, ready) || this._ownStory;
        }
        return ready;
    },

    _readyScenario(scenarioId) {
        const data = window.SCENARIOS_DATA;
        if (!data || !scenarioId) return null;
        for (const bucket of Object.values(data)) {
            if (!bucket || !Array.isArray(bucket.scenarios)) continue;
            const hit = bucket.scenarios.find(s => s && s.id === scenarioId);
            if (hit) return hit;
        }
        return null;
    },

    _readyOnly() {
        const session = this.classSession;
        const cls = session || this._resolveTeacherClass();
        return session?.readyOnly || window.AppState?.usesReadyStories?.(
            cls?.className || cls?.name, cls?.classId || cls?.specId, session?.teacherId || this.teacherScope?.uid);
    },

    _forgetOwnStory() {
        const read = this._storyRead;
        this._storyRead = null;
        this._ownStory = null;
        if (read?.stop) read.stop();
        const panel = document.getElementById('lesson-answers');
        if (panel) panel.open = false;
    },

    // Keep an open lesson in step with edits and resets in the hub.
    _askOwnStory(scenarioId) {
        const owner = this.classSession?.teacherId || this.teacherScope?.uid;
        const sessionId = this.classSession?.sessionId;
        const id = owner && scenarioId && this.db && !this._readyOnly() ? `${owner}__${scenarioId}` : null;
        const prev = this._storyRead;
        if (prev && prev.id === id && prev.sessionId === sessionId && !prev.failed) return;
        this._forgetOwnStory();
        const read = this._storyRead = { id, sessionId, pending: !!id };
        if (!id) return;
        const receive = doc => {
            if (this._storyRead !== read || doc.metadata?.hasPendingWrites || doc.metadata?.fromCache) return;
            read.pending = false;
            const counts = () => this.STATIONS_PER_SESSION + '/' + this.REPORTS_PER_SESSION;
            const before = counts();
            this._ownStory = doc.exists ? doc.data() : null;
            if (sessionId && before !== counts()) {
                Object.keys(this.groups).forEach(id => this.renderGroupCard(id));
                this.updateKPIs();
            }
            this.renderSpatialMarkers();
            this.updateSpatialVisualization();
            this.renderActivityFeed();
        };
        const failed = () => {
            if (this._storyRead !== read) return;
            read.failed = true;
            this._ownStory = null;
            this._renderLessonAnswers(null);
        };
        const ref = this.db.collection('customScenarios').doc(id);
        if (sessionId && ref.onSnapshot) {
            read.stop = ref.onSnapshot({ includeMetadataChanges: true }, receive, failed);
        } else {
            ref.get().then(receive, failed);
        }
    },

    _renderLessonAnswers(scenario) {
        const panel = document.getElementById('lesson-answers');
        const list = document.getElementById('lesson-answer-list');
        if (!panel || !list) return;
        const points = this.classSession && !this._storyRead?.pending && scenario?.decisionPoints;
        panel.hidden = !points?.length;
        if (panel.hidden) {
            list.textContent = '';
            return;
        }
        const lang = dashLang();
        list.textContent = points.map((dp, i) => {
            const station = scenario.locations?.find(loc => loc.id === (dp.location || dp.locationId));
            const name = station?.name;
            const label = typeof name === 'string' ? name : name?.[lang] || name?.en || name?.el;
            const key = window.MARSVET_DecisionText.answerKey(dp, lang,
                dashT('dash.map.correct', 'Correct answer'), dashT('dash.map.discussion', 'Discussion without a score'));
            return `${i + 1}. ${label ? label + '\n' : ''}${key}`;
        }).join('\n\n\n');
    },

    /**
     * Render the Spatial Overview station markers from the ACTIVE
     * scenario's location names (the old markup hardcoded AC-unit
     * labels — Outdoor Unit / Thermostat / … — for every scenario,
     * including tourism classes). When nothing resolves, fall back to
     * neutral "Station N" labels — never wrong-domain ones.
     */
    renderSpatialMarkers() {
        const container = document.getElementById('spatial-markers');
        if (!container) return;

        const scenarioId = this._activeScenarioId();
        this._askOwnStory(scenarioId);
        const scenario = this._findScenario(scenarioId);
        this._renderLessonAnswers(scenario);

        let locations = null;
        if (scenario && Array.isArray(scenario.locations) && scenario.locations.length) {
            locations = scenario.locations.slice()
                .sort((a, b) => ((a && a.order) || 0) - ((b && b.order) || 0));
        }

        const count = locations
            ? Math.min(locations.length, this.SPATIAL_POSITIONS.length)
            : this.STATIONS_PER_SESSION;
        // Each station's name, for the dots' spoken names: the scenario's
        // title in the page's language (its other side when one is missing).
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const greek = (typeof dashLang === 'function') && dashLang() === 'el';
        const labels = [];
        let html = '';
        for (let i = 0; i < count; i++) {
            const pos = this.SPATIAL_POSITIONS[i % this.SPATIAL_POSITIONS.length];
            const loc = locations && locations[i];
            const nm = loc && loc.name;
            const label = (nm && (typeof nm === 'string' ? nm : (greek ? (nm.el || nm.en) : (nm.en || nm.el)))) ||
                (loc && loc.id) || T('dash.map.station', `Station ${i + 1}`, { n: i + 1 });
            labels.push(String(label));
            const esc = this._escapeHtml(label);
            // Room for the name: to the map's edges, and half-way to any
            // station on about the same line, so two names cannot run into
            // each other ("Front Desk and R…tions H"). The
            const maxW = this._markerLabelWidth(i, count);
            html += `
                <div class="marker-location" data-marker="${i + 1}" style="left: ${pos.x}%; top: ${pos.y}%; max-width: ${maxW}%;" title="${esc}">
                    <span class="marker-icon"><span class="micon micon-map-pin" aria-hidden="true"></span></span>
                    <span class="marker-label">${esc}</span>
                </div>
            `;
        }
        this._stationLabels = labels;
        container.innerHTML = html;
        this._showStationName(this.groups && this.groups[this.selectedGroupId]);
    },

    // The full name remains available when the map shortens it.
    _showStationName(group) {
        const label = group && group.hasProgress && this._stationLabels && this._stationLabels[group.currentLocation];
        if (!label) return;
        const name = document.getElementById('team-station-name');
        if (name) name.textContent = label;
    },

    /**
     * The widest a station's name may be on the map, as a percentage of the
     * map's width: twice the room to the nearer edge, and no more than the
     * gap to any station within 20% of its height. A number between 16 and
     * 100.
     */
    _markerLabelWidth(i, count) {
        const P = this.SPATIAL_POSITIONS;
        const pos = P[i % P.length];
        let half = Math.min(pos.x, 100 - pos.x);
        for (let j = 0; j < count; j++) {
            if (j === i) continue;
            const q = P[j % P.length];
            if (Math.abs(q.y - pos.y) < 20) half = Math.min(half, Math.abs(q.x - pos.x) / 2);
        }
        return Math.max(16, Math.min(100, Math.floor(2 * half - 2)));
    },

    /**
     * One or two letters for a team's dot on the map: the last word of its
     * name, "Team" left out ("Team A" → A, "Team Phoenix" → PH). The legend
     * under the map pairs each dot with the full name.
     */
    _teamMark(name) {
        const words = String(name == null ? '' : name).trim().split(/\s+/)
            .filter((w) => w && !/^team$/i.test(w));
        const word = words.length ? words[words.length - 1] : String(name == null ? '' : name).trim();
        const mark = Array.from(word).slice(0, word.length > 1 ? 2 : 1).join('').toUpperCase();
        return mark || '?';
    },

    /**
     * Update spatial visualization with group positions
     */
    updateSpatialVisualization() {
        const container = document.getElementById('group-positions');
        if (!container) return;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;

        const P = this.SPATIAL_POSITIONS;
        const groups = Object.values(this.groups);
        // Teams at the same station stand side by side above its pin, not
        // stacked eight pixels apart on top of it.
        const slotOf = (g) => ((Number(g.currentLocation) || 0) % P.length + P.length) % P.length;
        const atSlot = {};
        groups.forEach((g) => { const k = slotOf(g); (atSlot[k] = atSlot[k] || []).push(g); });
        const SPACING = 32;
        const LIFT = 52;

        // Keep each row of teams inside its station's share of a scrollable map.
        const map = document.getElementById('spatial-map');
        if (map && map.style) {
            const count = this._stationLabels ? this._stationLabels.length : this.STATIONS_PER_SESSION;
            const widths = Object.keys(atSlot).map(k => atSlot[k].length * SPACING * 100 / this._markerLabelWidth(Number(k), count));
            map.style.minWidth = Math.ceil(Math.max(0, ...widths)) + 4 + 'px';
        }

        let html = '';
        groups.forEach((group) => {
            // Same slots as the station markers so dots land on stations.
            // A group that has not reported its position is drawn at
            // slot 0 like everything else, but the title says so; clustering
            // every dot on station 1 and calling it a position was the
            // Spatial Overview's half of the frozen-progress bug.
            const slot = slotOf(group);
            const pos = P[slot] || P[0];
            const row = atSlot[slot] || [group];
            const dx = (row.indexOf(group) - (row.length - 1) / 2) * SPACING;

            // Movement trail: faded dots at the stations the group already
            // visited (everything in its history except the current one).
            if (this.showTrails && Array.isArray(group.locationHistory) && group.locationHistory.length > 1) {
                group.locationHistory.slice(0, -1).forEach((locIdx, step) => {
                    const tPos = P[locIdx % P.length] || P[0];
                    html += `
                        <div class="group-trail-dot"
                             style="position: absolute; left: calc(${tPos.x}% + ${dx}px); top: calc(${tPos.y}% - ${LIFT}px);
                                    width: 12px; height: 12px; border-radius: 50%;
                                    background: ${group.color}; opacity: 0.35; pointer-events: none;
                                    transform: translate(-50%, -50%);"
                             title="${this._escapeHtml(T('dash.map.visited', String(group.id) + ' — visited (' + (step + 1) + ')', { team: group.id, n: step + 1 }))}"></div>
                    `;
                });
            }

            // group.id is the student-controlled team name — escape it and
            // route the click through data-* instead of an inline JS string.
            const groupIdEsc = this._escapeHtml(group.id);
            const where = group.hasProgress
                ? ((this._stationLabels && this._stationLabels[slot]) || T('dash.map.station', `Station ${slot + 1}`, { n: slot + 1 }))
                : T('dash.map.notReported', 'position not reported yet');
            const whereEsc = this._escapeHtml(where);

            html += `
                <div class="group-position"
                     style="left: calc(${pos.x}% + ${dx}px); top: calc(${pos.y}% - ${LIFT}px); background: ${group.color};"
                     data-group-id="${groupIdEsc}"
                     role="button" tabindex="0"
                     aria-label="${groupIdEsc}, ${whereEsc}"
                     data-on-keydown="Dashboard._activateOnKey(event, this)"
                     data-on-click="Dashboard.selectGroup(this.dataset.groupId)"
                     title="${groupIdEsc} — ${whereEsc}">
                    ${this._escapeHtml(this._teamMark(group.id))}
                </div>
            `;
        });

        const restore = this._keepLiveFocus(container, 'show-trails');
        container.innerHTML = html;
        restore();
        this.renderSpatialLegend();
    },

    /**
     * The map's legend: each team's dot and its name ("Team slot 1-4" left
     * the teacher matching colours to teams by hand).
     */
    renderSpatialLegend() {
        const box = document.getElementById('spatial-legend');
        if (!box) return;
        const groups = Object.values(this.groups || {});
        if (!groups.length) {
            const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
            box.innerHTML = '<div class="legend-item legend-empty">' + T('dash.map.noTeams', 'No teams yet') + '</div>';
            return;
        }
        const trail = (g) => {
            if (!this.showTrails || !g.locationHistory || g.locationHistory.length < 2) return '';
            const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
            const route = g.locationHistory.map(i => T('dash.map.station', `Station ${i + 1}`, { n: i + 1 }));
            return '<br>' + this._escapeHtml(route.join(' → '));
        };
        box.innerHTML = groups.map((g) => `
            <div class="legend-item"><span class="legend-dot" style="background: ${g.color};" aria-hidden="true">${this._escapeHtml(this._teamMark(g.id))}</span> <span><span translate="no">${this._escapeHtml(g.id)}</span>${trail(g)}</span></div>
        `).join('');
    },

    /**
     * Toggle movement trails on the Spatial Overview — faded dots at the
     * stations each team has already visited, in its team colour.
     */
    toggleTrails(show) {
        this.showTrails = !!show;
        this.updateSpatialVisualization();
    },

    // ==================== ACTIVITY FEED ====================

    /**
     * Add item to activity feed
     */
    addActivityItem(event) {
        this.activityLog.push(event);
        // When it arrived, for the feed's order (renderActivityFeed): kept
        // beside the event, not on it, so the export stays as it was.
        if (event && typeof event === 'object') {
            if (!this._activityArrivals) this._activityArrivals = new WeakMap();
            this._activityArrivals.set(event, Date.now());
        }

        // Cap the backing array.
        //
        // Both CONSUMERS of the log were bounded and the producer was not:
        // the DOM feed trims to 50 items at the end of addActivityItem, and the
        // JSON export takes .slice(-200). Neither shrinks `activityLog`
        // itself, so it grew for as long as the dashboard stayed open — which
        // is a whole teaching day, on a page fed by live Firestore listeners
        // for every team in the class.
        //
        // 500 is deliberately above the export's 200 so the cap is invisible to
        // both consumers: the feed and the export see exactly what they saw
        // before. Trimming from the front keeps the newest, which is what both
        // of them read.
        const ACTIVITY_LOG_MAX = 500;
        if (this.activityLog.length > ACTIVITY_LOG_MAX) {
            this.activityLog.splice(0, this.activityLog.length - ACTIVITY_LOG_MAX);
        }

        const feed = document.getElementById('activity-feed');

        // Events can arrive from two shapes:
        //   - Legacy in-memory: { type, message, groupId, timestamp }
        //   - Firestore live feed: { eventType, data, sessionId, teamName, timestamp }
        // Normalize once so the renderer never prints "undefined". An event
        // that cannot be read stays in the log (and the export) unpainted,
        // and does not stop the listener's other changes.
        let normalized;
        try { normalized = Dashboard._normalizeActivityEvent(event); } catch (err) { return; }

        // Respect the feed's filter dropdown: a non-matching event still
        // lands in activityLog (and the export), it just isn't painted while
        // the filter is active — switching filters rebuilds from the log.
        if (!Dashboard._activityMatchesFilter(normalized)) return;
        if (!feed) return;

        // Repaint from the log instead of inserting this one item, so the
        // grouping in renderActivityFeed (a team moving together reads as one
        // row with ×N) applies as events arrive, not only after a filter
        // change. The feed's cap of 50 items is renderActivityFeed's
        // .slice(-50). One repaint per burst: the events listener's first
        // snapshot brings the lesson's events in one synchronous loop.
        if (this._activityRepaintPending) return;
        this._activityRepaintPending = true;
        const repaint = () => {
            this._activityRepaintPending = false;
            this.renderActivityFeed();
        };
        if (typeof queueMicrotask === 'function') queueMicrotask(repaint);
        else Promise.resolve().then(repaint);
    },

    _activityItemHtml(normalized) {
        const iconClasses = {
            group_joined: 'progress',
            progress: 'progress',
            collaboration: 'collaboration',
            alert: 'alert',
            message: 'message',
            broadcast: 'message',
            intervention: 'message',
            session_control: 'message'
        };

        const icons = {
            group_joined: '<span class="micon micon-users" aria-hidden="true"></span>',
            progress: '<span class="micon micon-map-pin" aria-hidden="true"></span>',
            collaboration: '<span class="micon micon-handshake" aria-hidden="true"></span>',
            alert: '<span class="micon micon-triangle-alert" aria-hidden="true"></span>',
            message: '<span class="micon micon-message-circle" aria-hidden="true"></span>',
            broadcast: '<span class="micon micon-megaphone" aria-hidden="true"></span>',
            intervention: '<span class="micon micon-settings" aria-hidden="true"></span>',
            session_control: '<span class="micon micon-play" aria-hidden="true"></span>'
        };

        // A word a student looked up is English content on a Greek page
        // (lang="en"), and a team's name is the class's own (translate="no").
        let titleHtml = Dashboard._escapeHtml(normalized.message);
        if (normalized.term) {
            const termHtml = Dashboard._escapeHtml(normalized.term);
            const at = titleHtml.indexOf(termHtml);
            if (at !== -1) {
                titleHtml = titleHtml.slice(0, at) + '<span lang="en">' + termHtml + '</span>' +
                    titleHtml.slice(at + termHtml.length);
            }
        }
        const core = (typeof window !== 'undefined' && window.MarsI18n) || null;
        const when = (core && typeof core.formatTime === 'function')
            ? core.formatTime(normalized.timestamp, { hour: 'numeric', minute: '2-digit', second: '2-digit' })
            : new Date(normalized.timestamp).toLocaleTimeString();
        return `
            <div class="activity-item${normalized.research ? ' mv-research-only' : ''}">
                <div class="activity-icon ${iconClasses[normalized.type] || 'progress'}">
                    ${icons[normalized.type] || '<span class="micon micon-clipboard-list" aria-hidden="true"></span>'}
                </div>
                <div class="activity-content">
                    <div class="activity-title">${titleHtml}${normalized.count > 1 ? ` <span class="activity-count">×${Number(normalized.count)}</span>` : ''}</div>
                    <div class="activity-meta">
                        ${normalized.groupId ? `<span translate="no">${Dashboard._escapeHtml(normalized.groupId)}</span>` : ''}
                        ${normalized.station && String(normalized.message).indexOf(normalized.station) === -1 ? `<span class="activity-station" title="${Dashboard._escapeHtml(normalized.station)}">${Dashboard._escapeHtml(normalized.station)}</span>` : ''}
                        <span class="activity-time">${when}</span>
                    </div>
                </div>
            </div>
        `;
    },

    /**
     * Does an event pass the Live Activity Feed dropdown filter?
     * Categories map onto the icon classes the feed already assigns:
     * alerts → alert events; progress → station/join progress;
     * collaboration → collaboration events.
     */
    _activityMatchesFilter(normalized) {
        switch (Dashboard.activityFilter || 'all') {
            case 'alerts': return normalized.type === 'alert';
            case 'progress': return normalized.type === 'progress' || normalized.type === 'group_joined';
            case 'collaboration': return normalized.type === 'collaboration';
            default: return true;
        }
    },

    /**
     * Rebuild the feed DOM from activityLog through the active filter —
     * called when the filter dropdown changes, and by addActivityItem.
     *
     * Newest first by the events' own times, not by arrival: a first snapshot
     * that came newest first left the 50 oldest of the last 100 events in the
     * feed, oldest on top. Arrival order breaks
     * ties and places an event with no readable time last. An event that
     * cannot be read is skipped instead of stopping every later repaint.
     * An event stamped more than a minute after it arrived (a device clock
     * running fast) takes its arrival time, so it cannot sit on top of the
     * feed.
     */
    renderActivityFeed() {
        const feed = document.getElementById('activity-feed');
        if (!feed) return;
        const listed = [];
        // This lesson's rows only: the events listener
        // reads all the teacher's events, so another class's report
        // ("Submitted report (187 words)", with no team) sat in the feed. A
        // student event from another lesson, or one that names no team,
        // is left out while a lesson is on screen; the log and the export
        // keep it.
        const lesson = this.classSession;
        const lessonId = lesson && lesson.sessionId;
        this.activityLog.forEach((e, i) => {
            let n;
            try { n = Dashboard._normalizeActivityEvent(e); } catch (err) { return; }
            if (!Dashboard._activityMatchesFilter(n)) return;
            // The student app closes its session record on every page change
            // (the AR view, the report) and the next page picks it up again:
            // neither says that anybody finished or came back. Finishing has
            // its own row (scenario_completion).
            if (e && (e.eventType === 'session_end' || e.eventType === 'session_resume')) return;
            // Logged with every report sent, a hand-in at the lesson's end
            // too: it does not say that the team agreed.
            if (e && e.eventType === 'location_consensus') return;
            // Two events in three are the research log's own (a timer's
            // warning, a guide's line). They have no words for a teacher.
            if (n.unnamed) return;
            if (lesson && e && e.eventType) {
                if (lessonId && e.classSessionId && e.classSessionId !== lessonId) return;
                if (!n.groupId) return;
            }
            let ms = Dashboard._activityMs(n.timestamp);
            const arrived = this._activityArrivals && e && typeof e === 'object' ? this._activityArrivals.get(e) : undefined;
            if (ms !== null && typeof arrived === 'number' && ms > arrived + 60000) {
                ms = arrived;
                n.timestamp = arrived;
            }
            listed.push({ n, i, ms: ms === null ? -Infinity : ms });
        });
        listed.sort((a, b) => (b.ms - a.ms) || (b.i - a.i));
        const items = listed.slice(0, 50).map(x => x.n);
        if (items.length === 0) {
            const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
            feed.innerHTML = `
                <div class="empty-state small">
                    <div class="empty-text">${T('dash.feed.noMatch', 'No matching events yet')}</div>
                </div>
            `;
            return;
        }
        const grouped = Dashboard._groupActivity(items);
        feed.innerHTML = grouped.map(n => Dashboard._activityItemHtml(n)).join('');
    },

    /**
     * A team moving together logs the same moment once per student
     * ("Entered Station 2" four times): one row, with how many there were,
     * as the LA dashboard's feed does. Same team, same text, within a minute
     * of the row's newest, neighbours or not: each student logs two events on
     * arrival (location_visit, hotspot_location_start), so a team's four
     * identical rows are never next to each other. Items come newest first.
     */
    _groupActivity(items) {
        const grouped = [];
        const open = new Map();   // team + text → its row
        items.forEach((n) => {
            const key = [n.message, n.teamKey || n.groupId || '', n.research ? 1 : 0].join('\u0000');
            const row = open.get(key);
            const a = row ? Dashboard._activityMs(row.timestamp) : null;
            const b = Dashboard._activityMs(n.timestamp);
            if (row && a !== null && b !== null && Math.abs(a - b) <= 60000) {
                row.count = (row.count || 1) + 1;
            } else {
                const fresh = Object.assign({}, n);
                grouped.push(fresh);
                open.set(key, fresh);
            }
        });
        return grouped;
    },

    /**
     * An event's time in milliseconds, or null. The dashboard's own items
     * carry Date.now(); the students' LA events carry ISO strings, which
     * subtract to NaN; a Firestore Timestamp has toMillis().
     */
    _activityMs(ts) {
        if (ts === null || ts === undefined || ts === '') return null;
        let ms;
        if (typeof ts === 'number') ms = ts;
        else if (ts instanceof Date) ms = ts.getTime();
        else if (typeof ts.toMillis === 'function') ms = ts.toMillis();
        else if (typeof ts.seconds === 'number') ms = ts.seconds * 1000;
        else ms = Date.parse(ts);
        return Number.isFinite(ms) ? ms : null;
    },

    _escapeHtml(s) {
        return MV.html.escape(s);
    },

    // groupId is the student-controlled team name; interpolated into an
    // attribute selector it must be CSS-escaped or a name containing a
    // double quote breaks every incremental card update for that team.
    // CSS.escape where available (browsers); quote/backslash escaping as
    // the fallback (the Node test harness has no CSS global).
    _cssEscape(s) {
        const str = String(s == null ? '' : s);
        return (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')
            ? CSS.escape(str)
            : str.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    },

    // Map Firestore/LA event shape to the {type, message, groupId, timestamp}
    // the activity renderer expects. Humanises common eventTypes into
    // sentences teachers can read at a glance. Unknown eventTypes fall back
    // to a prettified snake_case label.
    _normalizeActivityEvent(event) {
        // The words in the page's language (dashT; English when a test runs
        // this method alone), and a line the dashboard wrote itself worded
        // again after a language switch (dashReword).
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const RW = (typeof dashReword === 'function') ? dashReword : (s) => s;
        const greek = (typeof dashLang === 'function') && dashLang() === 'el';
        if (!event) {
            return { type: 'progress', message: T('dash.feed.unknown', 'unknown event'), groupId: null, timestamp: Date.now() };
        }
        // Already in legacy shape.
        if (event.message && !event.eventType) {
            return {
                type: event.type || 'progress',
                message: RW(event.message),
                groupId: event.groupId || event.teamName || null,
                timestamp: event.timestamp || Date.now()
            };
        }

        const et = event.eventType || event.type || 'event';
        const data = event.data || {};
        // The team's name: the students' LA
        // events carry their session id, which the sessions listener maps to
        // the team (updateGroup, _sessionTeam), not the team's name. A name
        // that an event does carry may be another class's team's too, so it
        // stands only where neither id is known.
        const sessionTeam = (event.sessionId && Dashboard._sessionTeam && Dashboard._sessionTeam[event.sessionId]) || null;
        const tid = event.teamId || data.teamId || data.team_id || null;
        const idTeam = (tid && Dashboard._teamIdName && Dashboard._teamIdName[tid]) || null;
        const teamName = event.groupId || sessionTeam || idTeam || event.teamName || data.teamName || null;

        // The station by its title, from the scenario, as the Spatial
        // Overview names it, in the page's language; "Station N" when the
        // scenario is not loaded.
        const pickName = (n) => (typeof n === 'string')
            ? (n || null)
            : ((n && typeof n === 'object') ? ((greek ? (n.el || n.en) : (n.en || n.el)) || null) : null);
        const idxRaw = data.locationIndex != null ? data.locationIndex : data.location_index;
        const idx = (idxRaw != null && idxRaw !== '' && Number.isFinite(Number(idxRaw)) && Number(idxRaw) >= 0)
            ? Number(idxRaw) : null;
        let station = (typeof data.locationName === 'string' && data.locationName) ? data.locationName : null;
        // The scenario's name comes first even when the event carries one: the
        // student's device logs it in the student's language, not the page's.
        if (idx !== null) {
            let title = null;
            try {
                // With no lesson on screen the feed lists every lesson's events
                // (_eventInLesson), so the chosen class's story says nothing of
                // an event that names none: "Station N" then, not a station of
                // another story.
                const scenarioId = event.scenarioId || data.scenarioId
                    || (Dashboard.classSession !== null && typeof Dashboard._activeScenarioId === 'function'
                        ? Dashboard._activeScenarioId() : null);
                const sc = typeof Dashboard._findScenario === 'function' ? Dashboard._findScenario(scenarioId) : null;
                const locs = sc && Array.isArray(sc.locations)
                    ? sc.locations.slice().sort((a, b) => ((a && a.order) || 0) - ((b && b.order) || 0)) : null;
                const loc = locs && locs[idx];
                title = (loc && pickName(loc.name)) || null;
            } catch (_) { title = null; }
            station = title || station || T('dash.map.station', `Station ${idx + 1}`, { n: idx + 1 });
        }
        const roleName = (r) => (typeof r === 'string' && r)
            ? T('dash.role.' + r, r.charAt(0).toUpperCase() + r.slice(1)) : null;
        const CONTENT = { introduction: 'the introduction', scenario: 'the scenario', vocabulary: 'the vocabulary list', info_overlay: 'the station information' };
        // A raw id the event carries (a phase, a writing step, a kind of
        // help), worded in the page’s language.
        const word = (group, id) => (id == null || id === '') ? id : T(group + id, String(id));
        let term = null;
        let unnamed = false;

        // eventType → humanised label.
        const phrase = (() => {
            switch (et) {
                case 'session_start':    return T('dash.feed.sessionStart', 'Student started a session');
                case 'session_end':      return T('dash.feed.sessionEnd', 'Student ended a session');
                case 'location_visit':   return station
                    ? T('dash.feed.entered', `Entered ${station}`, { station })
                    : T('dash.feed.enteredAny', 'Entered a station');
                case 'phase_enter':      return data.phaseId
                    ? T('dash.feed.phaseEnter', `Entered phase ${data.phaseId}`, { phase: word('dash.phase.', data.phaseId) })
                    : T('dash.feed.phaseEnterAny', 'Entered phase');
                case 'phase_complete':   return data.phaseId
                    ? T('dash.feed.phaseDone', `Completed phase ${data.phaseId}`, { phase: word('dash.phase.', data.phaseId) })
                    : T('dash.feed.phaseDoneAny', 'Completed phase');
                case 'writing_event':    return data.action
                    ? T('dash.feed.writing', `Writing: ${data.action}`, { action: word('dash.writingAction.', data.action) })
                    : T('dash.feed.writingAny', 'Writing');
                case 'writing_submission': {
                    if (data.wordCount != null) {
                        return Number(data.wordCount) === 1
                            ? T('dash.feed.reportOne', `Submitted report (${data.wordCount} word)`, { words: data.wordCount })
                            : T('dash.feed.report', `Submitted report (${data.wordCount} words)`, { words: data.wordCount });
                    }
                    return T('dash.feed.reportAny', 'Submitted report (submitted)');
                }
                case 'scenario_completion': return T('dash.feed.scenarioDone', 'Finished the scenario');
                case 'location_consensus':  return T('dash.feed.consensus', 'Team reached consensus');
                case 'hint_usage':          return T('dash.feed.hint', `Used hint (${data.hintType || 'scaffold'})`,
                    { type: word('dash.hintType.', data.hintType || 'scaffold') });
                case 'checklist_tick':      return data.checked
                    ? T('dash.feed.checkOn', 'Ticked a checklist item')
                    : T('dash.feed.checkOff', 'Unticked a checklist item');
                case 'scaffolding_selection': return data.level
                    ? T('dash.feed.scaffold', `Scaffolding set to ${data.level}`, { level: word('dash.scaffold.level.', data.level) })
                    : T('dash.feed.scaffoldAny', 'Writing support changed');
                case 'cases_exclusive_info_viewed':
                    return T('dash.feed.exclusive', `${data.role || 'team member'} viewed their exclusive info`,
                        { role: roleName(data.role) || T('dash.role.member', 'team member') });
                case 'cases_collaborative_contribution':
                    return T('dash.feed.contributed', `${data.role || 'team member'} contributed (${data.action || 'action'})`,
                        { role: roleName(data.role) || T('dash.role.member', 'team member'), action: word('dash.contribAction.', data.action || 'action') });
                case 'station_content_delivered':
                    return station
                        ? T('dash.feed.content', `Opened the content of ${station}`, { station })
                        : T('dash.feed.contentAny', 'Opened a station\'s content');
                case 'task_phase_time':
                    return T('dash.feed.phaseTime', `Spent ${data.durationSeconds || '?'}s on ${data.phase || 'phase'}`,
                        { s: data.durationSeconds || '?', phase: word('dash.taskPhase.', data.phase || 'phase') });
                case 'research_condition':
                    return T('dash.feed.condition', `Condition: ${data.condition || ''}`.trim(), { condition: data.condition || '' }).trim();
                // These three read as raw names ("cases info sharing").
                case 'cases_info_sharing':
                    return data.role
                        ? T('dash.feed.shared', `${data.role.charAt(0).toUpperCase() + data.role.slice(1)} shared their piece with the team`,
                            { role: roleName(data.role) })
                        : T('dash.feed.sharedAny', 'Shared a piece with the team');
                case 'hotspot_tap':            return T('dash.feed.clue', 'Tapped a clue in the AR view');
                case 'hotspot_location_start': return T('dash.feed.arStation', 'Opened a station in the AR view');
                // Once per station, when its required clues are all marked.
                case 'hotspot_observation_set': return T('dash.feed.allClues', 'Marked every required clue in the AR view');
                // Logged on leaving a station ({locationIndex, durationSeconds}).
                case 'location_duration': {
                    const where = station || 'a station';
                    const s = Math.round(Number(data.durationSeconds));
                    if (data.durationSeconds == null || !Number.isFinite(s) || s < 0) {
                        return station
                            ? T('dash.feed.left', `Left ${where}`, { station })
                            : T('dash.feed.leftAny', `Left ${where}`);
                    }
                    const took = s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
                    const tookHere = s >= 60
                        ? T('dash.feed.tookMin', took, { m: Math.floor(s / 60), s: s % 60 })
                        : T('dash.feed.tookSec', took, { s });
                    return station
                        ? T('dash.feed.spent', `Spent ${took} at ${where}`, { took: tookHere, station })
                        : T('dash.feed.spentAny', `Spent ${took} at ${where}`, { took: tookHere });
                }
                // Plain names for the event types that read as raw names
                //: "vocabulary interaction", "decision made",
                // "content interaction", "rashomon sharing", "session end".
                case 'vocabulary_interaction':
                    if (typeof data.term === 'string' && data.term) {
                        term = data.term;
                        return T('dash.feed.word', `Looked up the word "${data.term}"`, { term: data.term });
                    }
                    return T('dash.feed.wordAny', 'Looked up a word');
                case 'decision_made':        return T('dash.feed.decision', 'Made a team decision');
                case 'decision_vote':
                    return T('dash.feed.vote', `${roleName(data.role) || 'team member'} voted on the team decision`,
                        { role: roleName(data.role) || T('dash.role.member', 'team member') });
                case 'finding_attempt':      return T('dash.feed.finding', 'Answered a question about a clue');
                // The second is the Undo any teammate presses while the line is up.
                case 'writing_submission_undone':
                case 'writing_submission_undone_by_team': return T('dash.feed.reportUndone', 'Took the report back to change it');
                case 'content_interaction': {
                    const what = CONTENT[data.contentType] || 'a panel';
                    const whatHere = CONTENT[data.contentType]
                        ? T('dash.content.' + data.contentType, what) : T('dash.content.panel', 'a panel');
                    return data.action === 'collapse'
                        ? T('dash.feed.folded', `Folded ${what}`, { what: whatHere })
                        : T('dash.feed.opened', `Opened ${what}`, { what: whatHere });
                }
                case 'rashomon_sharing': {
                    const who = roleName(data.role_shared);
                    const whoEn = (typeof data.role_shared === 'string' && data.role_shared)
                        ? data.role_shared.charAt(0).toUpperCase() + data.role_shared.slice(1) : null;
                    return who
                        ? T('dash.feed.perspective', `${whoEn}'s perspective added to Team pieces`, { role: who })
                        : T('dash.feed.perspectiveAny', 'A perspective added to Team pieces');
                }
                default:
                    unnamed = true;
                    return T('dash.feed.other', et.replace(/_/g, ' '), { type: et.replace(/_/g, ' ') });
            }
        })();

        // Map to one of the iconClass buckets for the existing colour mapping.
        const typeBucket = (() => {
            if (et.startsWith('cases_collaborative')) return 'collaboration';
            if (et.includes('alert'))                 return 'alert';
            if (et === 'session_start' ||
                et === 'writing_submission' ||
                et === 'scenario_completion' ||
                et === 'location_visit')               return 'progress';
            return 'progress';
        })();

        return {
            type: typeBucket,
            message: phrase,
            groupId: teamName,
            // Which team, for folding its same moment into one row
            // (_groupActivity): the students' LA events carry the team's id,
            // not its name. Not shown.
            teamKey: teamName || event.teamId || data.teamId || null,
            // The station's title, shown beside the team when the row's
            // own text does not already name it.
            station: station || null,
            // A word a student looked up: English content, marked so on a
            // Greek page (_activityItemHtml).
            term: term,
            // No words of its own: left out of the feed (renderActivityFeed).
            unnamed: unnamed,
            timestamp: event.timestamp || Date.now(),
            // "Condition: AR_ASYMMETRIC" names the study arm: shown in
            // research mode only, like the other research controls
            // (dashboard.css .mv-research-only).
            research: et === 'research_condition'
        };
    },

    /**
     * Filter activity feed (dropdown above the Live Activity Feed).
     */
    filterActivity(filter) {
        this.activityFilter = filter || 'all';
        this.renderActivityFeed();
    },

    /**
     * Filter groups (dropdown above the Teams Overview).
     */
    filterGroups(filter) {
        this.groupFilter = filter || 'all';
        this.renderGroups();
    },

    // ==================== CHARTS ====================

    /**
     * Initialize charts
     */
    initializeCharts() {
        const ctx = document.getElementById('speaking-distribution-chart');
        if (!ctx) return;

        // The role names in the page's language (relabel() redraws them).
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        this.speakingChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: [T('dash.role.navigator', 'Navigator'), T('dash.role.narrator', 'Narrator'),
                    T('dash.role.recorder', 'Recorder'), T('dash.role.critic', 'Critic')],
                datasets: [{
                    data: [25, 25, 25, 25],
                    backgroundColor: ['#121A24', '#4E5F94', '#11657D', '#0D5DC1'],
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'right',
                        labels: {
                            usePointStyle: true,
                            padding: 12,
                            // 12 px: no text under 12 px on the dashboard.
                            font: { size: 12 }
                        }
                    }
                },
                cutout: '60%'
            }
        });
    },

    /**
     * Update collaboration chart for a group
     */
    updateCollaborationChart(group) {
        if (!group) return;
        // The figures under the chart are drawn with or without the chart:
        // a page whose chart library did not load still shows Hints Used.

        // The chart measured attendance and called it turn-taking.
        //
        // It read `session.collaborationMetrics.turnTaking`, which no writer
        // has ever put on a session document: la-module stamps
        // collaborationMetrics as { interdependenceScore, infoSharingEvents,
        // interdependenceComponents } and nothing else, and turnTaking lives
        // only in cases-framework's in-memory state. So the first branch was
        // dead and every session fell to `+= 1` — one per member present.
        //
        // A four-member team therefore ALWAYS showed Turn Balance 100% and a
        // 25/25/25/25 doughnut, and a 2-of-4 team always showed 33%, however
        // lopsided the real collaboration was. The teacher reads it as
        // equity; it was a register.
        //
        // The turn stream that does exist is the canonical one:
        // cases_collaborative_contribution and its siblings, each carrying a
        // role, buffered here by _recordTeamEvent. Count those.
        const turnCounts = this._teamTurnCounts(group.id);
        const measured = Object.values(turnCounts).reduce((a, b) => a + b, 0);

        // No contribution events yet is NOT a flat distribution — it is no
        // reading. The house rule for the screen is established
        // ("an empty bar and a dash say 'not measured yet'"), and drawing an
        // even doughnut over silence is exactly the confident-zero it forbids.
        const total = measured || 1;
        const data = Object.values(turnCounts).map(v => Math.round((v / total) * 100));

        if (this.speakingChart) {
            this.speakingChart.data.datasets[0].data = data;
            this.speakingChart.update();
        }

        // Update stat bars
        // The team's own size, not a hardcoded 4: the balance counts seats,
        // so a team of three is measured over its three students. The
        // doughnut above still draws all four canonical role slices; in a
        // team of two or three a paired seat's turns are tagged with the role
        // its student picked, so the other role of the pair reads 0% —
        // left alone deliberately: the metric is what fed a teacher's
        // judgement and a research column, not the chart legend.
        // And a dash when nobody has taken a measurable turn yet, for
        // the same reason Info Integration below shows one. A 100% that means
        // "four students opened the app" is worse than no number at all: it
        // is the reading a teacher would act on to leave a lopsided team
        // alone.
        const balance = measured
            ? this.calculateTurnBalance(turnCounts, this._teamSizeForGroup(group))
            : null;
        const balanceBar = document.getElementById('turn-balance-bar');
        const balanceValue = document.getElementById('turn-balance-value');
        if (balanceBar) balanceBar.style.width = `${balance == null ? 0 : balance}%`;
        if (balanceValue) balanceValue.textContent = balance == null ? '—' : `${balance}%`;

        // Info Integration = the group's interdependence score (how much
        // role-exclusive info the team integrated), which is what the
        // session docs actually provide.
        // `|| 0` showed a confident 0% for a group that had simply
        // not reported. An empty bar and a dash say "not measured yet".
        const integration = group.collaborationScore;
        const hasIntegration = typeof integration === 'number' && isFinite(integration);
        const integrationBar = document.getElementById('info-integration-bar');
        const integrationValue = document.getElementById('info-integration-value');
        if (integrationBar) integrationBar.style.width = `${hasIntegration ? integration : 0}%`;
        if (integrationValue) integrationValue.textContent = hasIntegration ? `${integration}%` : '—';

        // Words Submitted / Hints Used from the group's logged events
        // (writing_submission wordCount, hint_usage) — previously dead
        // tiles no code ever updated.
        const stats = this._teamEventStats(group.id);
        const wordValue = document.getElementById('word-count-value');
        if (wordValue) wordValue.textContent = String(stats.wordsSubmitted);
        // Hints Used: the hints the teacher sent from the page plus the help
        // the team opened itself, each named on the line under it. It used to
        // count only the second, and read 0 after the teacher had sent two.
        const sent = (this._hintsSent && this._hintsSent[group.id]) || 0;
        const hintsValue = document.getElementById('hints-used-value');
        if (hintsValue) hintsValue.textContent = String(stats.hintsUsed + sent);
        const hintsNote = document.getElementById('hints-used-note');
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        if (hintsNote) hintsNote.textContent = T('dash.analytics.hintsNote', `${sent} sent by you · ${stats.hintsUsed} opened by the team`,
            { sent, opened: stats.hintsUsed });
    },

    // ==================== TEAM EVENT STATS ====================

    /**
     * Timestamp of an event doc in ms. Handles ISO strings (la-module),
     * epoch numbers, and Firestore Timestamps. 0 when unknown, so a
     * missing stamp never inflates activity.
     */
    _eventTimestampMs(event) {
        const t = event && event.timestamp;
        if (t == null) return 0;
        if (typeof t === 'number') return t;
        if (typeof t === 'string') {
            const ms = Date.parse(t);
            return Number.isFinite(ms) ? ms : 0;
        }
        if (typeof t.toDate === 'function') {
            try { return t.toDate().getTime(); } catch (_) { return 0; }
        }
        if (typeof t.seconds === 'number') return t.seconds * 1000;
        return 0;
    },

    /**
     * Is an event part of the lesson on screen? The events listener reads
     * the teacher's events from ten minutes before the lesson on, so an HVAC lesson's
     * feed listed the Tourism lesson's earlier events (#1068). With a class
     * session on screen, an event stamped with another class session is
     * left out; one with no stamp stays when its session belongs to one of
     * the class's teams or it came after the lesson started. Students'
     * events carry the class session they joined (la-module classSessionId).
     */
    _eventInLesson(event) {
        const lesson = this.classSession;
        if (!lesson || !event) return true;
        if (event.classSessionId) {
            return !lesson.sessionId || event.classSessionId === lesson.sessionId;
        }
        if (event.sessionId && this._sessionTeam && this._sessionTeam[event.sessionId]) return true;
        const startMs = this._activityMs(lesson.startTime);
        if (startMs === null) return true;
        return this._eventTimestampMs(event) >= startMs;
    },

    /**
     * Resolve an event to a group id: via the sessionId → team map built
     * from session docs, else by the team's id: the page never sees a session
     * that was closed before it opened, and a Recorder who had sent the report
     * and put the phone away left the team at 0 words. The name an event
     * carries comes last, as two teams can have the same one (_teamOf).
     */
    _eventGroupId(ev) {
        if (!ev) return null;
        const teamName = ev.teamName || (ev.data && ev.data.teamName) || null;
        return (ev.sessionId && this._sessionTeam[ev.sessionId]) ||
            (ev.teamId && this._teamIdName && this._teamIdName[ev.teamId]) ||
            (teamName && this._teamOf({ teamId: ev.teamId, teamName, teacherUid: ev.teacherUid })) ||
            (ev.teamId ? null : teamName);
    },

    /**
     * Record a compact per-team view of an incoming event (Collaboration
     * Analytics tiles + the shared "active" signal), capped so the buffer
     * can't grow without bound over a long-open tab. Returns the id of the
     * group whose signal was bumped (if any) so the caller can re-render
     * its card — otherwise a group woken by fresh events kept an "idle"
     * badge until the next 30 s tick while the KPI already counted it.
     */
    _recordTeamEvent(event) {
        const data = (event && event.data) || {};
        const record = {
            eventId: (event && event.eventId) || null,
            sessionId: (event && event.sessionId) || null,
            teamName: (event && event.teamName) || data.teamName || null,
            teamId: (event && event.teamId) || data.teamId || null,
            teacherUid: (event && event.teacherUid) || null,
            eventType: (event && event.eventType) || null,
            // WHO took the turn. Without it the collaboration doughnut
            // had nothing role-shaped to count and fell back to counting
            // members present. Kept on the compact record rather than read
            // from the raw event later, because the raw events are not
            // retained.
            role: (typeof data.role === 'string' && data.role) ? data.role : null,
            wordCount: (data.wordCount != null && Number.isFinite(Number(data.wordCount)))
                ? Number(data.wordCount) : 0,
            station: Number.isInteger(data.locationIndex)
                ? `${(event && event.classSessionId) || ''}:${data.locationIndex}` : null,
            tsMs: this._eventTimestampMs(event)
        };
        // Accumulate the tiles before the buffer can evict.
        //
        // Words Submitted and Hints Used were summed over the event buffer, which
        // is capped at 500 and evicts oldest-first — so a team's station-1
        // submission dropped out once the class produced 500 more events and
        // the teacher watched "Words Submitted" GO DOWN. A figure labelled as
        // a total must not shrink.
        //
        // The buffer stays: it is the right shape for the "active" signal,
        // which is about recent activity. The tiles get their own running
        // totals instead, and the turns per role the lesson's events
        // (_lessonEvents).
        //
        // Deduped by eventId for the same reason the export is: two retries
        // for one failed write are still two deliveries, and a counter that
        // cannot be corrected downstream should not trust arriving twice.
        const evId = (event && event.eventId) || null;
        if (evId) {
            if (!this._countedEventIds) this._countedEventIds = new Set();
            if (this._countedEventIds.has(evId)) return null;
            this._countedEventIds.add(evId);
        }
        const gidForTotals = this._eventGroupId(record);
        if (gidForTotals) {
            this._countForTeam(gidForTotals, record);
        } else if (record.eventType === 'writing_submission' || record.eventType === 'hint_usage') {
            record.uncounted = true;   // its session is not here yet: _claimTeamEvents
        }

        this._teamEvents.push(record);
        if (this._teamEvents.length > 500) {
            // A report or a hint whose team is not known yet stays until it is:
            // a page opened late in a lesson reads thousands of events at once.
            const from = this._teamEvents.length - 500;
            this._teamEvents = this._teamEvents.filter((r, i) => i >= from || r.uncounted);
        }

        // A logged student event is an "active" signal for its group.
        const groupId = this._eventGroupId(record);
        if (groupId && this.groups[groupId] && record.tsMs) {
            this.groups[groupId].lastSignalMs =
                Math.max(this.groups[groupId].lastSignalMs || 0, record.tsMs);
            return groupId;
        }
        return null;
    },

    /**
     * Give a team the buffered events that arrived before its session did.
     *
     * An event carries its session's id, and only the session document says
     * which team that is. The two listeners answer in either order, so on a
     * page opened in the middle of a lesson its events so far were often
     * recorded for no team: the card read "idle", Active Teams read 0 and the
     * team's submitted words and hints were never counted.
     */
    _claimTeamEvents(groupId) {
        const group = this.groups[groupId];
        for (const record of this._teamEvents) {
            if (this._eventGroupId(record) !== groupId) continue;
            if (group && record.tsMs) {
                group.lastSignalMs = Math.max(group.lastSignalMs || 0, record.tsMs);
            }
            if (!record.uncounted) continue;
            delete record.uncounted;
            this._countForTeam(groupId, record);
        }
    },

    /**
     * Add a report or a hint to its team's totals. Of a station's reports the
     * newest counts, as on the Analytics page (newestReports): after a send
     * that got no answer in time, the writer's phone and the teammate's that
     * made the report final each log it, and its words counted twice.
     */
    _countForTeam(groupId, record) {
        if (!this._teamTotals) this._teamTotals = {};
        const t = this._teamTotals[groupId]
            || (this._teamTotals[groupId] = { wordsSubmitted: 0, hintsUsed: 0, reports: {} });
        if (record.eventType === 'hint_usage') t.hintsUsed += 1;
        if (record.eventType !== 'writing_submission') return;
        const was = record.station === null ? null : t.reports[record.station];
        if (was && was.tsMs > record.tsMs) return;
        t.wordsSubmitted += (record.wordCount || 0) - (was ? was.wordCount : 0);
        if (record.station !== null) t.reports[record.station] = record;
    },

    /**
     * One team's events of this lesson, each once. This page's own feed keeps
     * 500 for the whole class, a few minutes of a lesson, so shares counted there alone forgot who had
     * taken part before. The attention rail on the page reads the class's
     * lesson so far (AttentionQueue.getTeamEvents).
     */
    _lessonEvents(groupId) {
        const aq = window.AttentionQueue;
        const heard = (aq && typeof aq.getTeamEvents === 'function') ? aq.getTeamEvents(this._realTeamId(groupId)) : [];
        const known = new Set(heard.map((ev) => ev.eventId));
        // An event without an id cannot be matched, so it counts only while
        // the rail holds nothing from the team.
        return heard.concat(this._teamEvents.filter((ev) => this._eventGroupId(ev) === groupId &&
            (ev.eventId ? !known.has(ev.eventId) : !heard.length)));
    },

    /**
     * Turns actually taken, per role, for one group.
     *
     * Reads the SAME canonical set the research export and the leaderboard
     * read (js/contribution-types.js) rather than a fourth private list:
     * three copies of that list had already drifted apart, and a dashboard
     * that counted a different set from the export would put a teacher's
     * live impression and the published number in disagreement.
     *
     * Only the four canonical roles are counted. An event tagged with
     * something else is not a fifth slice; it is a bug somewhere upstream,
     * and silently widening the chart would hide it.
     */
    _teamTurnCounts(groupId) {
        const counts = { navigator: 0, narrator: 0, recorder: 0, critic: 0 };
        const CT = window.MARSVET_ContributionTypes;
        for (const ev of this._lessonEvents(groupId)) {
            if (!ev.role || !Object.prototype.hasOwnProperty.call(counts, ev.role)) continue;
            if (CT && !CT.has(ev.eventType)) continue;
            counts[ev.role] += 1;
        }
        return counts;
    },

    _teamEventStats(groupId) {
        // From the running totals, not from the evicting buffer. See
        // _recordTeamEvent.
        const t = (this._teamTotals && this._teamTotals[groupId])
            || { wordsSubmitted: 0, hintsUsed: 0 };
        return { wordsSubmitted: t.wordsSubmitted, hintsUsed: t.hintsUsed };
    },

    /**
     * How many role slots the team actually has.
     *
     * Deliberately mirrors app.js `_getTeamSize()` (the captain's
     * declared `maxSize`, else 4) rather than counting who is connected. The
     * point of the fix is that the student view and the teacher view must
     * agree for a 3-person team; reading a different source would swap one
     * disagreement for another.
     *
     * It must NOT fall back to the connected-member count. Fewer slots means
     * fewer zeros in the sum, which RAISES balance — so a team whose fourth
     * member has not opened the app yet would be flattered for that absence,
     * the exact error the turn-balance fix warns against ("absent teammates must count against
     * balance").
     */
    _teamSizeForGroup(group) {
        const declared = parseInt(group && group.teamData && group.teamData.maxSize, 10);
        if (declared >= 2 && declared <= 4) return declared;
        return 4;
    },

    /**
     * Calculate turn-taking balance (Gini-like)
     *
     * The formula is the one cases-framework.js uses, and a unit
     * test pins the three sites to identical output for identical input.
     * The caller seeds all four roles at zero however many the team has, so
     * the denominator is `2T(N-1)/N` for the roles actually held (1.5T is that
     * expression at N=4): a 3-person team must not be scored against a role
     * nobody held (a perfectly even trio would read as 67%).
     * The anchors are unchanged at N=4 (see the test).
     */
    calculateTurnBalance(turnCounts, teamSize) {
        // Only the roles that took a turn. The seeded zeros come back below via
        // padding, up to the number of slots the team really has — so a silent
        // teammate still counts against them, while a role the team never had
        // does not.
        const acting = Object.values(turnCounts || {})
            .map(v => Number(v) || 0)
            .filter(v => v > 0);
        const total = acting.reduce((a, b) => a + b, 0);
        if (total === 0) return 0;

        // Never fewer slots than roles that actually took turns: a stale or
        // mis-read team size must not push the deviation past its own maximum
        // and clamp a real team to a flat 0.
        const roleSlots = Math.max(2, acting.length, Number(teamSize) || 4);
        const padded = acting.slice();
        while (padded.length < roleSlots) padded.push(0);

        const expected = total / roleSlots;
        const deviation = padded.reduce((sum, val) => sum + Math.abs(val - expected), 0);
        // Worst case: one role holds every turn and the rest hold none.
        //     |T - T/N| + (N-1)*|0 - T/N|  =  2T(N-1)/N
        const maxDeviation = 2 * total * (roleSlots - 1) / roleSlots;
        const balance = 1 - (deviation / maxDeviation);

        return Math.max(0, Math.round(balance * 100));
    },

    // ==================== MODAL HELPERS ====================

    // Every way into selectGroup, and the alert bar, was a div with an
    // inline onclick and nothing else: no role, no tabindex, no key handler. A
    // keyboard teacher could not select a team at all — and every per-team
    // intervention gates on that selection, so setScaffolding, sendHint,
    // sendEncouragement and getAttention all answered "Please select a team
    // first" with no way to comply.
    //
    // Dispatching a click keeps the existing onclick as the single definition
    // of what activation means, so the data-* escaping around the
    // student-controlled team name is untouched.
    _activateOnKey(ev, el) {
        if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
        ev.preventDefault();
        if (el && typeof el.click === 'function') el.click();
    },

    _MODAL_FOCUSABLE: 'button:not([disabled]), [href], input:not([disabled]), ' +
        'select, textarea, [tabindex]:not([tabindex="-1"])',

    _modalFocusables(el) {
        return Array.prototype.slice.call(el.querySelectorAll(this._MODAL_FOCUSABLE))
            .filter((n) => n.offsetParent !== null || n === document.activeElement);
    },

    openModal(modalId, card) {
        const el = card || document.getElementById(modalId);
        const main = document.querySelector('.dashboard-main');
        if (!main || !el || el.classList.contains('active')) return;
        main.prepend(el);
        el.setAttribute('role', 'dialog');
        // Name it from its own heading, so the dialog announces as something
        // other than "dialog".
        if (!el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) {
            const heading = el.querySelector('h1, h2, h3, h4');
            if (heading) {
                if (!heading.id) heading.id = modalId + '-title';
                el.setAttribute('aria-labelledby', heading.id);
            }
        }

        el.classList.add('active');

        const handler = (ev) => {
            if (ev.key === 'Escape') {
                ev.preventDefault();
                this.closeModal(modalId);
                return;
            }
            if (ev.key !== 'Tab') return;
            const items = this._modalFocusables(el);
            if (!items.length) return;
            const first = items[0];
            const last = items[items.length - 1];
            if (ev.shiftKey && document.activeElement === first) {
                ev.preventDefault();
                last.focus();
            } else if (!ev.shiftKey && document.activeElement === last) {
                ev.preventDefault();
                first.focus();
            }
        };
        el._r42KeyHandler = handler;
        el.addEventListener('keydown', handler);

        // Land on the first real control — a message box or a Cancel — rather
        // than leaving focus on whatever opened the dialog.
        const items = this._modalFocusables(el);
        const target = items.find((n) => !n.classList.contains('modal-close')) || items[0];
        const opener = modalId === 'session-code-modal' && document.activeElement === document.body
            ? document.getElementById('lock-session-btn') : MV.html.opener();
        const restore = MV.html.focusCard(el, target || el, opener);
        el._restoreFocus = () => {
            restore();
            if (!opener || opener.isConnected !== false) return;
            // A live update can replace the report button or alert while its card is open.
            const attr = modalId === 'report-dialog' ? 'data-draft' : 'data-alert-id';
            const value = opener.getAttribute(attr);
            const next = value && document.querySelector(`[${attr}="${this._cssEscape(value)}"]`);
            (next || document.getElementById(modalId === 'alert-modal' ? 'kpi-alerts-card' : 'broadcast-btn'))?.focus();
        };
    },

    /**
     * Close a modal
     */
    closeModal(modalId) {
        const el = document.getElementById(modalId);
        if (!el) return;
        el.classList.remove('active');

        if (el._r42KeyHandler) {
            el.removeEventListener('keydown', el._r42KeyHandler);
            el._r42KeyHandler = null;
        }

        if (modalId === 'session-code-modal') el.remove();
        if (el._restoreFocus) el._restoreFocus();
        el._restoreFocus = null;
    },

    // ==================== DEMO DATA ====================

    /**
     * Load demo data for offline testing
     */
    loadDemoData() {
        // Demo data reflects 2 stations per session (50% progress per station)
        const demoGroups = [
            {
                id: 'Team Alpha',
                teamName: 'Team Alpha',
                currentLocationIndex: 0,  // At station 1
                progressPercentage: 50,   // Station 1 = 50%
                role: 'navigator',
                // Collaboration metrics so the demo cards show a real score
                // (not 0) and any alert is consistent with what is displayed.
                collaborationMetrics: { interdependenceScore: 72 },
                startTime: new Date(Date.now() - 1200000).toISOString()
            },
            {
                id: 'Team Beta',
                teamName: 'Team Beta',
                currentLocationIndex: 1,  // At station 2
                progressPercentage: 100,  // Station 2 = 100%
                role: 'narrator',
                collaborationMetrics: { interdependenceScore: 58 },
                startTime: new Date(Date.now() - 1500000).toISOString()
            },
            {
                id: 'Team Gamma',
                teamName: 'Team Gamma',
                currentLocationIndex: 0,  // At station 1
                progressPercentage: 50,   // Station 1 = 50%
                role: 'recorder',
                // Below the 30% threshold → the real low-collaboration alert
                // fires for Team Gamma, matching its displayed score.
                collaborationMetrics: { interdependenceScore: 25 },
                startTime: new Date(Date.now() - 900000).toISOString()
            }
        ];

        // Add more sessions per team. Marked as live signals so the demo
        // groups count as active under ACTIVE_WINDOW_MS.
        const roles = ['navigator', 'narrator', 'recorder', 'critic'];
        demoGroups.forEach(group => {
            roles.forEach(role => {
                this.updateGroup({
                    ...group,
                    id: `${group.id}_${role}`,
                    role,
                    studentName: `Student (${role})`
                }, true);
            });
        });
        this.updateKPIs();
        this.updateSpatialVisualization();
        // No hardcoded demo alert: with the metrics above, checkGroupAlerts now
        // raises Team Gamma's low-collaboration alert from real data, so the
        // alert and the displayed 25% score can no longer disagree.
    }
};

// Export for global access
window.Dashboard = Dashboard;

// The handlers of the markup this file writes (js/event-actions.js): each
// key is the text of one of its data-on-<event> attributes, and the function
// under it runs that text, with `this` the element and `event` the event.
if (typeof window !== 'undefined' && window.MVActions) window.MVActions.define({
    "Dashboard._activateOnKey(event, this)": function (event) {
        Dashboard._activateOnKey(event, this)
    },
    "Dashboard.selectGroup(this.dataset.groupId)": function (event) {
        Dashboard.selectGroup(this.dataset.groupId)
    },
    "Dashboard.openTeamReport(this.dataset.draft)": function (event) {
        Dashboard.openTeamReport(this.dataset.draft)
    },
    "Dashboard.rememberClassForHub()": function (event) {
        Dashboard.rememberClassForHub()
    },
    "Dashboard.closeModal('report-dialog')": function (event) {
        Dashboard.closeModal('report-dialog')
    },
    "Dashboard.showAlertDetails(this.dataset.alertId)": function (event) {
        Dashboard.showAlertDetails(this.dataset.alertId)
    },
    "Dashboard.closeModal('session-code-modal')": function (event) {
        Dashboard.closeModal('session-code-modal')
    },
});
