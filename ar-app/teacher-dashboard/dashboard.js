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

    // Data stores
    groups: {},
    alerts: [],
    activityLog: [],
    unsubscribers: [],
    // sessionId (sessions/{id} doc id) → group id, so events (which carry
    // only sessionId) can be attributed to a team.
    _sessionTeam: {},
    // Compact per-team event records (word counts, hint usage, timestamps)
    // aggregated for the Collaboration Analytics tiles and the shared
    // "active" definition below.
    _teamEvents: [],
    // Hints the teacher sent from the page, per team: Send hint, and the
    // Needs attention list's Send hint (the 'mv:teacher-hint-sent' event
    // attention-queue.js fires). The "sent by you" half of Hints Used: the
    // 2 Dec user test sent two hints and read "Hints Used 0".
    _hintsSent: {},
    // Which encouragement each team gets next, so the button can show the
    // words before they are sent (they used to be picked at random on send).
    _encourageNext: {},
    // The scaffolding level the teacher set for each team on the page, so
    // the HIGH/LOW buttons light for the chosen team only.
    _scaffoldSet: {},
    // What the end-of-session summary says, once a session ends while the
    // page is open (_showEndSummary). Null otherwise.
    _endSummary: null,
    // How long a send button rests after a send that landed, so one tap
    // cannot send twice (the user test sent the same hint twice).
    SEND_HOLD_MS: 2000,
    // At the layout's single-column width the chosen team opens as a sheet
    // over the page (dashboard.css, same breakpoint).
    SHEET_QUERY: '(max-width: 1200px)',

    // Charts
    speakingChart: null,

    // Stations per session — the denominator for a group's derived progress
    // and the "Station n/N" labels. ResearchConfig when loaded, else the
    // default. (The session clock is `durationMs` on the classSessions doc;
    // no other study-calendar constant is read on the dashboard.)
    get STATIONS_PER_SESSION() {
        return window.ResearchConfig?.STATIONS_PER_SESSION || 2;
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
    // `stuckDuration: 5 minutes at the same location` went on 2 Dec 2026.
    // Teams spend far longer than five minutes at a station by design, so
    // five minutes after the page opened every team in the class had a red
    // banner and a "!" while the rail beside it named only the team that had
    // stalled. The stuck alert follows the rail's own rule now (no new
    // location for 10 minutes and no hotspot activity in the last 5,
    // attention-queue.js evalTeamStuck), read through AttentionQueue.stuckTeams
    // (checkGroupAlerts).

    /**
     * Initialize the dashboard
     */
    async init() {
        console.log('Initializing MARS-VET Orchestration Dashboard...');

        // Initialize Firebase
        if (window.IS_FIREBASE_CONFIGURED) {
            try {
                if (!firebase.apps.length) {
                    firebase.initializeApp(window.FIREBASE_CONFIG);
                }
                window.MARSVET_initAppCheck && window.MARSVET_initAppCheck();
                this.db = firebase.firestore();
                this.auth = firebase.auth();

                // Enable offline persistence
                await this.db.enablePersistence({ synchronizeTabs: true }).catch(() => {});

                // Use the teacher's REAL session. The orchestration dashboard is opened from
                // hub.html (signed in with email/password) in the same origin,
                // so Firebase rehydrates that session here. The orchestration
                // writes the dashboard makes (hints / nudges / messages /
                // interventions) are gated to real teachers in firestore.rules,
                // so forcing an anonymous sign-in here (the old behaviour) both
                // downgraded the shared session AND would now fail every write.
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

                this.updateConnectionStatus('online');
                console.log('Firebase initialized successfully');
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

        // The chosen-team panel: a sheet on narrow screens, the words each
        // quick action sends, and the hints the attention list sends.
        this._wireTeamPanel();
        this._renderTeamActions();

        // Periodic re-evaluation: alerts, plus KPIs/card statuses so groups
        // age out of "active" (see ACTIVE_WINDOW_MS) without a data change.
        setInterval(() => {
            this.checkAlerts();
            this.updateKPIs();
            this.renderGroups();
        }, 30000);

        // Initialize CEFR management
        await this.initCEFRManagement();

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
            // (the two used to disagree on one screen). The queue
            // re-renders its panel on every refresh, so a childList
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
        }
        // The rail's drafts listener has delivered: the cards' writing line
        // and "Last active" read it. They waited for the team's next
        // heartbeat, so a page opened on a class read "Writing: —" for up
        // to a minute (re-test 3 Dec).
        if (!this._draftsWired && typeof window.addEventListener === 'function') {
            this._draftsWired = true;
            window.addEventListener('mv:team-drafts', () => {
                Object.keys(this.groups || {}).forEach((id) => {
                    try { this.renderGroupCard(id); } catch (_) { /* drawn at the next heartbeat */ }
                });
            });
        }

        this.isInitialized = true;
        console.log('Dashboard initialized');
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
            if (id && this.groups && this.groups[id]) this.updateGroupDetails(id);
            else this._paintNoneChosen();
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
        dot.className = 'status-dot ' + status;
        text.textContent = status === 'online' ? T('dash.conn.online', 'Connected') :
                          status === 'connecting' ? T('dash.conn.connecting', 'Connecting...') : T('dash.conn.offline', 'Offline');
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
        const sessionsUnsubscribe = sessionsQuery
            .where('endTime', '==', null)
            .onSnapshot(snapshot => {
                snapshot.docChanges().forEach(change => {
                    // A learner mid-erasure must vanish from the live
                    // dashboard too, not just from exports.
                    if (window.MarsErasure.isErasing(change.doc)) return;
                    const data = { id: change.doc.id, ...change.doc.data() };

                    if (!this._sessionBelongsToCurrentClass(data)) {
                        // Stale session from another class / earlier run —
                        // also clean it up if it was previously added.
                        const groupKey = data.teamName || data.id;
                        if (change.type === 'removed' || this.groups[groupKey]) {
                            this.removeGroup(groupKey);
                        }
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
                        // Groups are keyed by `teamName || id` everywhere they
                        // are created and looked up — including the stale
                        // branch fifteen lines above, which gets it right.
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
                        this.removeSession(data);
                    }
                });

                this.updateKPIs();
                this.updateSpatialVisualization();
            }, error => {
                console.error('Sessions listener error:', error);
            });

        this.unsubscribers.push(sessionsUnsubscribe);

        // Listen to events (activity feed + per-team stats + "active" signal)
        const eventsUnsubscribe = eventsQuery
            .orderBy('timestamp', 'desc')
            .limit(100)
            .onSnapshot(snapshot => {
                const bumpedGroups = new Set();
                snapshot.docChanges().forEach(change => {
                    if (window.MarsErasure.isErasing(change.doc)) return;
                    if (change.type === 'added') {
                        const event = { id: change.doc.id, ...change.doc.data() };
                        // The lesson on screen only (#1068): the query
                        // reads the teacher's last 100 events from any lesson.
                        if (!this._eventInLesson(event)) return;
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
            }, error => {
                console.error('Events listener error:', error);
            });

        this.unsubscribers.push(eventsUnsubscribe);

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
     * caps at 100. The teams listener subscribed to EVERY team document in the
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
        const onTeams = snapshot => {
                snapshot.docChanges().forEach(change => {
                    if (window.MarsErasure.isErasing(change.doc)) return;
                    const data = { id: change.doc.id, ...change.doc.data() };
                    const owner = data.createdBy;
                    if (ownerUid && owner && owner !== 'teacher' && owner !== ownerUid) return;
                    // Team docs carry `name`, not `teamName`
                    // (team-manager.js builds `name:`), so the guard never
                    // passed and teamData never attached. Fixed, but it is only
                    // the fast path: the teams listener does not re-fire for
                    // unchanged docs, so when the teams snapshot lands before
                    // the sessions snapshot creates the group there is still
                    // nothing to attach to. _realTeamId resolves from the
                    // session docs for that case.
                    if (this.groups[data.name]) {
                        this.groups[data.name].teamData = data;
                        // Was renderGroupCard(data.teamName) — undefined, so
                        // even a group that DID match never re-rendered.
                        this.renderGroupCard(data.name);
                    }
                });
            };
        const onTeamsError = error => {
                console.error('Teams listener error:', error);
            };
        const unsubs = ownerUid
            ? [ownerUid, 'teacher'].map((owner) =>
                teamsQuery.where('createdBy', '==', owner).onSnapshot(onTeams, onTeamsError))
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
            // all (user test, 2 Dec), and the details kept the old team.
            this._clearSelection();
        } catch (_) { /* pre-render teardown — nothing on screen yet */ }
        try { localStorage.removeItem('marsvet-active-session'); } catch (_) {}
        this._clearSessionAutoLock();
        if (this._classSessionUnsub) {
            try { this._classSessionUnsub(); } catch (_) {}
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
            // Cleared per attempt: a retry that succeeds must not leave the
            // "unknown" badge standing.
            this._classSessionRecoveryFailed = false;
            try {
                const snapshot = await this.db.collection('classSessions')
                    .where('teacherId', '==', uid)
                    .where('state', 'in', ['active', 'locked'])
                    .orderBy('startTime', 'desc')
                    .limit(1)
                    .get();
                if (!snapshot.empty) {
                    const fbSession = { ...snapshot.docs[0].data(), sessionId: snapshot.docs[0].id };
                    if (!this.classSession ||
                        new Date(fbSession.startTime) > new Date(this.classSession.startTime)) {
                        this.classSession = fbSession;
                        this._persistLocalSessionRecord();
                    }
                }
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
        // page opens on it ended (R1, re-test 3 Dec).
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
        const session = this.classSession;
        if (!session || !session.sessionId || session.state !== 'active') return;

        // The server decides whether students are locked out, so it is asked
        // before local state changes; a failed write leaves the session
        // active here too, and says so.
        const lockedAt = new Date().toISOString();
        if (this.db) {
            const ok = await this._sessionWrite(() => this.db.collection('classSessions').doc(session.sessionId).update({
                state: 'locked',
                lockedAt: lockedAt,
                lockedReason: 'time-expired',
            }));
            if (!ok) {
                this.addActivityItem({
                    type: 'alert',
                    message: T('dash.do.autoLockFailed', 'Session time is up but the session was NOT locked — students can still submit. Check your connection and press Lock.'),
                    timestamp: Date.now(),
                    severity: 'warning',
                });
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
            try { this._classSessionUnsub(); } catch (_) {}
            this._classSessionUnsub = null;
        }
        if (!this.db || !this.classSession || !this.classSession.sessionId) return;

        this._classSessionUnsub = this.db.collection('classSessions')
            .doc(this.classSession.sessionId)
            .onSnapshot(doc => {
                if (!doc.exists) return;
                const data = { ...doc.data(), sessionId: doc.id };
                if (data.state === 'ended') {
                    // Ended elsewhere (the hub, another device): the same
                    // summary as an End pressed here, counted before the
                    // teams go.
                    const summary = this._endSummaryFor(this.classSession || data, data.endTime);
                    this._clearClassSession();
                    this._showEndSummary(summary);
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
            }, error => {
                console.warn('[Dashboard] Class session listener error:', error);
            });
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
                try { this._classSessionUnsub(); } catch (_) {}
                this._classSessionUnsub = null;
            }
        } else if (nextId !== prevId) {
            this._watchClassSessionDoc();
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
     * A session whose local record vanished: if its doc says it ended, the
     * page shows the end summary and lets the teams go, as when End is
     * pressed here. A read only; anything else leaves the page as it was.
     * @private
     */
    async _checkEndedElsewhere(prev) {
        if (!this.db || !prev || !prev.sessionId) return;
        let doc = null;
        try {
            const ref = this.db.collection('classSessions').doc(prev.sessionId);
            doc = await this._withTimeout(ref.get(), this.WRITE_TIMEOUT_MS);
        } catch (_) { return; }
        const data = (doc && doc.exists && typeof doc.data === 'function') ? (doc.data() || {}) : null;
        if (!data || data.state !== 'ended') return;
        if (this.classSession) return;   // a new session was adopted meanwhile
        const summary = this._endSummaryFor(prev, data.endTime);
        this._clearClassSession();
        this._showEndSummary(summary);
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
        // that ended: then no team is live (R1, re-test 3 Dec: after End, a
        // reload or Back showed the class's four teams "active" again, since
        // their devices' session docs stay open).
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
        // Identity first. la-module stamps classCode and classId onto every
        // session doc from the join blob, so when either side carries one the
        // answer is definitive and no clock is consulted.
        const claimed = this.classSession;
        const sameCode = sessionData.classCode && claimed.classCode &&
            String(sessionData.classCode) === String(claimed.classCode);
        const sameClassId = sessionData.classId && claimed.classId &&
            String(sessionData.classId) === String(claimed.classId);
        if (sameCode || sameClassId) return true;
        // A session that names a DIFFERENT class is not ours, whatever its
        // clock says — the check here is the concurrent-class half of the fix.
        if ((sessionData.classCode && claimed.classCode) ||
            (sessionData.classId && claimed.classId)) return false;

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
     * Update or add a group.
     *
     * `isLiveChange` marks a session-doc change observed while the page
     * was already listening (Firestore change.type 'modified') — a live
     * signal for the shared ACTIVE_WINDOW_MS "active" definition. Initial
     * 'added' docs only count via their own timestamps, since the first
     * snapshot replays docs that may be arbitrarily old.
     */
    updateGroup(sessionData, isLiveChange = false) {
        const groupId = sessionData.teamName || sessionData.id;

        if (!this.groups[groupId]) {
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
                color: this.getGroupColor(Object.keys(this.groups).length)
            };

            // At the time the team's session started (decision 34,
            // the demo review), not when this page first saw it: on load
            // every team "joined" at once and sat on top of the feed.
            const startedMs = this._activityMs(sessionData.startTime)
                || this._activityMs(this.classSession && this.classSession.startTime);
            const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
            this.addActivityItem({
                type: 'group_joined',
                groupId,
                message: T('dash.feed.joined', `${groupId} joined the session`, { team: groupId }),
                timestamp: startedMs || Date.now()
            });
        }

        // Let events (which carry only sessionId) resolve to the group.
        if (sessionData.id) this._sessionTeam[sessionData.id] = groupId;
        // …and the feed's rows, which carry the team's id (decision 32).
        if (sessionData.teamId && sessionData.teamName) {
            if (!this._teamIdName) this._teamIdName = {};
            this._teamIdName[sessionData.teamId] = groupId;
        }

        // Update group data
        const group = this.groups[groupId];
        // The group.sessions push used to be unconditional, and updateGroup runs on
        // 'added' AND 'modified'. la-module re-saves each session doc every
        // 60s, so group.sessions accumulated ONE COPY PER HEARTBEAT rather
        // than one per member.
        //
        // The Speaking Distribution doughnut and the Turn Balance stat then
        // counted those copies: session docs carry no
        // collaborationMetrics.turnTaking, so the chart fell to
        // `turnCounts[session.role] += 1` per entry. A member connected 40
        // minutes contributed ~40 to their slice while one who just joined
        // contributed 1 — a chart of who has been connected longest,
        // labelled as who is speaking. The array also grew unbounded for as
        // long as the tab stayed open.
        //
        // memberCount at the render site already deduped by id, which is the
        // clearest evidence the accumulation was known about and worked
        // around rather than fixed.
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
        const reportedLocation = sessionData.currentLocationIndex;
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
        const reportedProgress = sessionData.progressPercentage;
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
     * One member's session ended. Drop that session, keep the group
     * until its last one goes.
     *
     * Keyed the same way every other lookup is (`teamName || id`), and
     * matched by the same session key updateGroup dedupes on, so a doc that
     * arrived as `added` and leaves as `removed` is the same row both times.
     */
    removeSession(sessionData) {
        const groupId = sessionData.teamName || sessionData.id;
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
        // The fourth was the danger red (#B3261E): in the user test a
        // teacher read Team D's red dot as "this team has a problem". A team
        // colour must not look like an alert.
        const colors = ['#121A24', '#11657D', '#0D5DC1', '#6B4FA0', '#4E5F94', '#2D9D93', '#C28E0E', '#A8612C'];
        return colors[index % colors.length];
    },

    /**
     * Render all groups
     */
    renderGroups() {
        const container = document.getElementById('groups-grid');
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
                        : T('dash.teams.waitingText', 'Teams appear here when students join the session.')}</div>
                </div>
            `;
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
            return;
        }

        container.innerHTML = visible.map(groupId => this.createGroupCardHTML(groupId)).join('');
    },

    /**
     * Does a group pass the Teams Overview dropdown filter?
     * Categories mirror the card badge: "active" is the shared
     * ACTIVE_WINDOW_MS definition, "struggling" is an unresolved alert,
     * "completed" is the session status.
     */
    _groupMatchesFilter(groupId) {
        const group = this.groups[groupId];
        if (!group) return false;
        switch (this.groupFilter || 'all') {
            case 'active':
                return group.status !== 'completed' && this._isGroupActive(group);
            case 'struggling':
                return this.alerts.some(a => a.groupId === groupId && !a.resolved);
            case 'completed':
                return group.status === 'completed';
            default:
                return true;
        }
    },

    /**
     * Render a single group card
     */
    renderGroupCard(groupId) {
        const container = document.getElementById('groups-grid');
        const existingCard = container.querySelector(`[data-group-id="${this._cssEscape(groupId)}"]`);

        // Respect the Teams Overview filter on incremental updates too — a
        // card that no longer matches leaves, one that starts matching joins.
        if (!this._groupMatchesFilter(groupId)) {
            if (existingCard) existingCard.remove();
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
        // green "active" beside the rail's card (re-test 3 Dec).
        const stuckNow = this.alerts.some(a => a.groupId === groupId && a.type === 'stuck_group' && !a.resolved);
        const statusClass = stuckNow ? 'stuck' : this._groupStatusClass(group);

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
        const seatSize = this._teamSizeForGroup(group);
        const activeRoles = new Set();
        group.sessions.map(s => s.role).filter(Boolean)
            .forEach(r => this._seatRoles(r, seatSize).forEach(x => activeRoles.add(x)));

        // Distinct member sessions — group.sessions accumulates every doc
        // UPDATE, so its raw length overcounts (and read "1 MEMBERS" when
        // it happened to be right).
        const memberCount = new Set(group.sessions.map(s => s.id).filter(Boolean)).size ||
            group.sessions.length;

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
        // The team's name is the class's own data: the page's language does
        // not apply to it (translate="no").
        return `
            <div class="group-card ${isSelected ? 'selected' : ''} ${isStruggling ? 'struggling' : ''}"
                 data-group-id="${groupIdEsc}"
                 role="button" tabindex="0" aria-pressed="${isSelected ? 'true' : 'false'}"
                 onkeydown="Dashboard._activateOnKey(event, this)"
                 onclick="Dashboard.selectGroup(this.dataset.groupId)">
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
                        <span>${group.hasProgress ? `${group.progress}%` : '—'}</span>
                    </div>
                    <div class="progress-bar">
                        <div class="progress-fill" style="width: ${group.hasProgress ? group.progress : 0}%"></div>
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
        // the feed (re-test 3 Dec, R19).
        const sent = all.filter((d) => d.submitted && drafts.indexOf(d) === -1).length;
        const latest = drafts.reduce((a, d) =>
            (!a || (d.updatedAtMs || 0) > (a.updatedAtMs || 0)) ? d : a, null);
        if (!latest) return { state: 'not-started', words: 0, sent };
        const counted = String(latest.text || '').trim().split(/\s+/).filter(Boolean).length;
        const words = (latest.submitted && Number.isFinite(latest.wordCount) && latest.wordCount > 0)
            ? latest.wordCount : counted;
        if (latest.submitted) return { state: 'submitted', words, sent };
        return words > 0 ? { state: 'drafting', words, sent } : { state: 'not-started', words: 0, sent };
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
     * now", from its devices' heartbeats (re-test 3 Dec, R19). The heartbeat
     * time stands in only while neither feed has anything from the team.
     */
    _teamLastActivityMs(group) {
        let last = 0;
        for (const ev of this._teamEvents || []) {
            if (ev.tsMs > last && this._eventGroupId(ev) === group.id) last = ev.tsMs;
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
            : sent === 1 ? T('dash.writing.sentOne', ' · 1 report sent')
                : T('dash.writing.sent', ` · ${sent} reports sent`, { n: sent });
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
     * Narrower than the single-column breakpoint the panel opens as a sheet
     * titled with the team's name; on the 390 px phone of the user test a
     * tap on a team only changed its border, with the details a screen and a
     * half further down and the actions a screen below those.
     */
    selectGroup(groupId) {
        if (!groupId || !this.groups[groupId]) return;
        // The HIGH/LOW buttons belong to the team they were set for.
        const previous = this.selectedGroupId;
        if (previous && previous !== groupId) this._scaffoldSet[previous] = this._activeScaffoldLevel();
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
    },

    /**
     * No team chosen: the selection is dropped everywhere it shows (the
     * card, the details, the actions, the sheet). Runs when the chosen team
     * leaves and when the session ends.
     */
    _clearSelection() {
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
     * dropped rather than used: Send hint after End threw on the missing
     * group in the user test and showed nothing at all.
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

    /** The status word a team's card and panel show. */
    _groupStatusClass(group) {
        return group.status === 'completed' ? 'completed' :
            group.status === 'paused' ? 'paused' :
            this._isGroupActive(group) ? 'active' : 'idle';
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
    },

    /**
     * The team panel follows the selection: its title bar names the team,
     * and on a narrow screen it opens as a sheet; on a wide one it is
     * brought into view if it sits below the fold.
     */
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
    },

    /** The sheet's title bar: the team's colour, name and status. */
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
            const word = group ? this._groupStatusClass(group) : '';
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
        if (r.top >= 64 && r.top < vh * 0.5) return;
        try { head.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) { /* old browser */ }
    },

    /**
     * Open the team sheet (narrow screens). A dialog while open: focus moves
     * to its title, Tab stays inside, Escape and the backdrop close it, and
     * focus goes back to the team's card.
     */
    _openTeamSheet() {
        const panel = document.getElementById('team-panel');
        if (!panel) return;
        if (!panel.classList.contains('open')) this._sheetOpener = document.activeElement || null;
        panel.classList.add('open');
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        const backdrop = document.getElementById('team-panel-backdrop');
        if (backdrop) backdrop.hidden = false;
        if (document.documentElement && document.documentElement.classList) {
            document.documentElement.classList.add('sheet-open');
        }
        // On the document, not the sheet: Escape must work wherever focus
        // is, including after a button in the sheet was pressed.
        if (!this._sheetKeyHandler) this._sheetKeyHandler = (ev) => this._onSheetKey(ev);
        if (typeof document.addEventListener === 'function') document.addEventListener('keydown', this._sheetKeyHandler);
        panel.scrollTop = 0;
        const title = document.getElementById('team-panel-title');
        if (title && typeof title.focus === 'function') {
            try { title.focus({ preventScroll: true }); } catch (_) { /* focus is best-effort */ }
        }
    },

    /** Close the team sheet; the selection stays. */
    closeTeamSheet() {
        const panel = document.getElementById('team-panel');
        if (!panel) return;
        const wasOpen = panel.classList.contains('open');
        panel.classList.remove('open');
        panel.removeAttribute('role');
        panel.removeAttribute('aria-modal');
        if (this._sheetKeyHandler && typeof document.removeEventListener === 'function') {
            document.removeEventListener('keydown', this._sheetKeyHandler);
        }
        const backdrop = document.getElementById('team-panel-backdrop');
        if (backdrop) backdrop.hidden = true;
        if (document.documentElement && document.documentElement.classList) {
            document.documentElement.classList.remove('sheet-open');
        }
        if (!wasOpen) return;
        // Back to the team's card: it may have been redrawn since the sheet
        // opened, so it is looked up again.
        const id = this.selectedGroupId;
        let back = id ? document.querySelector(`.group-card[data-group-id="${this._cssEscape(id)}"]`) : null;
        if (!back) back = this._sheetOpener;
        this._sheetOpener = null;
        if (back && typeof back.focus === 'function' && back.isConnected !== false) {
            try { back.focus(); } catch (_) { /* the opener may be gone */ }
        }
    },

    _onSheetKey(ev) {
        const panel = document.getElementById('team-panel');
        if (!panel || !panel.classList.contains('open')) return;
        // A dialog over the sheet (Quick Message, a confirmation) has the keys.
        if (ev.defaultPrevented || document.querySelector('.modal.active, .mv-dialog-overlay')) return;
        if (ev.key === 'Escape') {
            ev.preventDefault();
            this.closeTeamSheet();
            return;
        }
        if (ev.key !== 'Tab') return;
        const items = this._modalFocusables(panel);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        const inside = panel.contains(document.activeElement);
        if (ev.shiftKey && (document.activeElement === first || !inside)) {
            ev.preventDefault();
            last.focus();
        } else if (!ev.shiftKey && (document.activeElement === last || !inside)) {
            ev.preventDefault();
            first.focus();
        }
    },

    /**
     * Once, at start: a sheet left open when the window widens closes, and
     * a hint sent from the Needs attention list counts as one the teacher
     * sent.
     */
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
        const seatSize = this._teamSizeForGroup(group);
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
        const progressText = group.hasProgress ? `${group.progress}%` : '—';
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
        container.innerHTML = `
            <div class="group-details-grid">
                <div class="detail-item">
                    <div class="detail-item-label">${T('dash.details.station', 'Station')}</div>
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
     * from a team to its report (re-test 3 Dec, R2). Empty until a report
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
            const line = T('dash.details.reportLine', `Station ${n} · ${words} words`, { n, words });
            return '<li class="team-report"><span>' + Dashboard._escapeHtml(line) + '</span>' +
                '<button type="button" class="btn btn-secondary btn-sm" data-draft="' + Dashboard._escapeHtml(String(d.id || '')) + '"' +
                ' onclick="Dashboard.openTeamReport(this.dataset.draft)">' + T('dash.details.readReport', 'Read report') + '</button></li>';
        }).join('');
        return '<div class="role-list-title">' + T('dash.details.reports', 'Reports sent') + '</div>' +
            '<ul class="team-reports">' + rows + '</ul>' +
            '<a class="btn btn-primary btn-sm team-grade-link" href="../hub.html#class-grading" onclick="Dashboard.rememberClassForHub()">' +
            T('dash.end.openGrading', 'Open grading') + '</a>';
    },

    /** The chosen team's report, as the team sent it, in a dialog. */
    openTeamReport(draftId) {
        const group = this.groups[this.selectedGroupId];
        const d = group && (this._teamLessonDrafts(group) || []).find((x) => x.submitted && String(x.id) === String(draftId));
        if (!d || typeof document.createElement !== 'function') return;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        let dlg = document.getElementById('report-dialog');
        if (!dlg) {
            dlg = document.createElement('dialog');
            dlg.id = 'report-dialog';
            dlg.className = 'report-dialog';
            dlg.setAttribute('aria-labelledby', 'report-dialog-title');
            document.body.appendChild(dlg);
        }
        const n = (Number(d.locationIndex) || 0) + 1;
        const title = T('dash.report.title', `${group.id} · station ${n} report`, { team: group.id, n });
        dlg.innerHTML = '<h2 id="report-dialog-title">' + Dashboard._escapeHtml(title) + '</h2>' +
            '<div class="report-text" translate="no">' + Dashboard._escapeHtml(String(d.text || '')) + '</div>' +
            '<div class="report-actions">' +
            '<a class="btn btn-primary" href="../hub.html#class-grading" onclick="Dashboard.rememberClassForHub()">' + T('dash.end.openGrading', 'Open grading') + '</a>' +
            '<button type="button" class="btn btn-secondary" onclick="this.closest(\'dialog\').close()">' + T('dash.panel.close', 'Close') + '</button>' +
            '</div>';
        if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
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
     * signal from any member session, and not explicitly completed.
     */
    _isGroupActive(group) {
        if (!group || group.status === 'completed' || group.status === 'paused') return false;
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
            .map(id => this.groups[id].progress)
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
        // Stuck: the attention rail's rule, read from the rail
        // (AttentionQueue.stuckTeams): nothing from the team for 5 minutes
        // (re-test 3 Dec: the rule timed the team at its station, so a team
        // working at one station was flagged in real lessons). The alert used to
        // time the group at its station from when the page first saw it and
        // fire at five minutes, and teams spend far longer than that at a
        // station by design: with the live dashboard open five minutes, every
        // team had a red banner and a "!" while the rail beside it named only
        // the team that had stalled (2 Dec 2026, the teacher demo story). The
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
                suggestions: [T('dash.alert.s.sendHint', 'Send a hint'), T('dash.alert.s.checkHelp', 'Check if they need help'),
                    T('dash.alert.s.adjustScaffold', 'Adjust scaffolding level')]
            });
        } else if (stuck === false) {
            this._clearRuleAlerts(group.id, 'stuck_group');
        }

        // Collaboration dropping: a role that took part has gone quiet while
        // its teammates carry on (js/collab-trend.js). Replaces the
        // score-below-30% alert, which could not fire once the running
        // maximum had passed 30.
        const trend = this._collabTrend(group);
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
        }
    },

    /**
     * The "collaboration dropping" reading for one group, from the team's
     * buffered events and the class session's start (js/collab-trend.js).
     * Null when the rule is not loaded or no class session is running.
     */
    _collabTrend(group) {
        const CTr = window.MARSVET_CollabTrend;
        if (!CTr || !group) return null;
        const s = this.classSession;
        const sinceMs = (s && s.state !== 'ended' && s.startTime) ? new Date(s.startTime).getTime() : NaN;
        if (!Number.isFinite(sinceMs)) return null;
        const events = this._teamEvents.filter((ev) => this._eventGroupId(ev) === group.id);
        return CTr.assess(events, { sinceMs, now: Date.now() });
    },

    /**
     * The team-stuck rule's reading for one group, from the attention rail
     * on the page (attention-queue.js stuckTeams), which reads the class's
     * events of the last hour. The rule's teams are team docs; a group is a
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
        // leaves that alert to the panel (the owner's review, 8 Dec 2026:
        // the one message twice, one above the other). Other alerts stay.
        let phone = false;
        try { phone = !!(window.matchMedia && window.matchMedia('(max-width: 600px)').matches); } catch (e) { phone = false; }
        const leaveToPanel = phone && !!document.getElementById('attn-panel');
        const activeAlerts = this.alerts.filter(
            a => !a.resolved && (!a.groupId || this.groups[a.groupId])
                && !(leaveToPanel && a.type === 'stuck_group')
        );
        const alertBar = document.getElementById('alert-bar');
        const alertBarInner = document.getElementById('alert-bar-inner');

        if (activeAlerts.length === 0) {
            alertBar.classList.remove('active');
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
                 onkeydown="Dashboard._activateOnKey(event, this)"
                 onclick="Dashboard.showAlertDetails('${alert.id}')">
                <span><span class="micon micon-triangle-alert" aria-hidden="true"></span></span>
                <span>${Dashboard._escapeHtml(RW(alert.message))}</span>
            </div>
        `).join('');
        const overflowChip = overflow > 0
            ? `<div class="alert-item alert-overflow" style="opacity: 0.85; font-style: italic;">${T('dash.alert.more', `+${overflow} more`, { n: overflow })}</div>`
            : '';
        alertBarInner.innerHTML = items + overflowChip;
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
        const previous = this._activeScaffoldLevel();
        const paint = (lvl) => document.querySelectorAll('.scaffold-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.level === lvl);
        });
        paint(level);

        const applied = await this._writeScaffolding(level);
        if (!applied) paint(previous);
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
            // _writeScaffolding used to write
            //   { type:'scaffolding_change', groupId:<display name>, level,
            //     timestamp: serverTimestamp() }
            // which the student listener could never consume. THREE
            // independent mismatches, each fatal on its own:
            //   1. the query is .where('teamId','==',this.teamId) and the doc
            //      carried no teamId field at all;
            //   2. groupId's value is a DISPLAY NAME, not the team doc id;
            //   3. the handler tests data.kind === 'scaffolding-bump', not
            //      data.type.
            // attention-queue.js already writes the contract the student side
            // implements, and the rules tests encode the same shape — that is
            // the intended one, so match it.
            //
            // ⚠ createdAt must stay an ISO STRING. app.js does
            //   const isLive = !data.createdAt || data.createdAt >= sinceIso;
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
            // Deadlined: an offline write never settles, and the caller's
            // button and optimistic paint wait on the returned promise.
            return this._withTimeout(this.db.collection('interventions').add({
                teamId,
                kind,
                delta: (level === 'high') ? 1 : 0,
                createdAt: new Date().toISOString()
            }), this.WRITE_TIMEOUT_MS).then(() => {
                this.addActivityItem({
                    type: 'intervention',
                    groupId,
                    message: T('dash.do.scaffoldSet', `Scaffolding set to ${level} for ${groupId}`,
                        { team: groupId, level: T('dash.scaffold.level.' + level, String(level)) }),
                    timestamp: Date.now()
                });
                return true;
            }).catch((err) => {
                console.warn('[Dashboard] Scaffolding change delivery failed:', err);
                this.addActivityItem({
                    type: 'alert',
                    groupId,
                    message: T('dash.do.scaffoldFailed', `Could not change scaffolding for ${groupId} — the change was not applied. Check your connection and try again.`,
                        { team: groupId }),
                    timestamp: Date.now()
                });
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
     * Every quick action answers the teacher now. In the user test (2 Dec)
     * Send Hint changed nothing on screen: two testers pressed it again and
     * sent the same hint twice, the only trace was in the feed two screens
     * down, and "Hints Used" still read 0. Now the button says "Sending…",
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
            this._afterSend('hint-btn', T('dash.do.hintSent', `Hint sent to ${teamName}`, { team: teamName }));
            if (this.selectedGroupId === teamName && this.groups[teamName]) {
                this.updateCollaborationChart(this.groups[teamName]);
            }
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
        if (sent) {
            this._encourageNext[teamName] = (this._encourageNext[teamName] || 0) + 1;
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
        if (sent) {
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
     * Groups are keyed by display name. Students listen on
     * `where('teamId', '==', this.teamId)` where this.teamId is the team DOC
     * ID, so a display name never matches and every teacher message — hints,
     * Encourage, Attention, group message, Broadcast — silently went nowhere.
     * (Extend Time was in that list until it was removed: it asserted a state
     * change nothing performed.)
     *
     * `teamData` was supposed to supply the id but never attaches: the teams
     * listener guards on `data.teamName` and team docs carry `name`
     * (team-manager.js builds `name:`). Correcting that field alone is NOT
     * enough — the listener only attaches when the group already exists, and
     * will not re-fire for unchanged docs, so when the teams snapshot lands
     * before the sessions snapshot creates the group (common) teamData is
     * still never attached.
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

    sendMessageToGroup(groupId, message, type = 'info', playSound = false) {
        // Canned messages arrive as {en, el}; the student app shows textEl
        // when its UI language is Greek. Teacher-typed free text stays a
        // plain string and is delivered as-is.
        const isPair = message && typeof message === 'object';
        const textEn = isPair ? message.en : message;
        const textEl = isPair ? (message.el || null) : null;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        // What the feed quotes: the side of a pair in the page's language.
        const quoted = { en: String(textEn).substring(0, 50), el: String((isPair && textEl) ? textEl : textEn).substring(0, 50) };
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
            // to the SAME real team id (they used to be distinct display
            // names) `teamId + '__' + Date.now()` collides and one .set()
            // silently overwrites the other.
            const docId = `${teamId}__${Date.now()}__${Math.random().toString(36).slice(2, 8)}`;
            // The feed used to say "sent" whether or not the write landed.
            //
            // The rejection went to console.warn and the activity item below
            // ran UNCONDITIONALLY and SYNCHRONOUSLY — before the write had even
            // been attempted over the network. A teacher watching the feed saw
            // confirmation of a delivery that never happened, which is the same
            // class as a message written where no student could read it
            // and the questionnaire's dead Submit: a control that appears to work must not
            // report success it does not have.
            //
            // The branch immediately above already got the reporting right for its
            // own failure. The write below is the other exit from the same function.
            //
            // Deadlined: an offline write never settles, and every caller's
            // busy marker and modal wait on the returned promise.
            return this._withTimeout(this.db.collection('hints').doc(docId).set({
                teamId,
                text: textEn,
                textEl,
                url: null,
                kind: type || 'hint',
                // The broadcast modal's "Play alert sound on devices"
                // checkbox — the student app plays a short chime when set.
                sound: !!playSound,
                createdAt: new Date().toISOString()
            }), this.WRITE_TIMEOUT_MS).then(() => {
                this.addActivityItem({
                    type: 'message',
                    groupId,
                    message: T('dash.do.messageSentLog', `Message sent to ${groupId}: "${String(textEn).substring(0, 50)}..."`,
                        { team: groupId, text: quoted }),
                    timestamp: Date.now()
                });
                return true;
            }).catch((err) => {
                console.warn('[Dashboard] Group message delivery failed:', err);
                this.addActivityItem({
                    type: 'alert',
                    groupId,
                    message: T('dash.do.notDelivered', `Could not deliver to ${groupId} — the message was not sent. Check your connection and try again.`, { team: groupId }),
                    timestamp: Date.now()
                });
                return false;
            });
        }

        // No database at all (offline dev / unconfigured). Nothing was sent, so
        // nothing may claim it was — the old code logged "sent" here too.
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
        if (sent) textarea.value = '';
        if (sent) this._afterSend('group-send-btn', T('dash.do.messageSent', `Message sent to ${groupId}`, { team: groupId }));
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

    /** The broadcast's Send button names how many teams it goes to. */
    _paintBroadcastButton() {
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const n = Object.keys(this.groups || {}).length;
        const btn = document.getElementById('broadcast-send-btn');
        if (btn && !btn.disabled) {
            btn.textContent = n
                ? T(n === 1 ? 'dash.broadcast.sendAllOne' : 'dash.broadcast.sendAllN', `Send to all ${n} ${n === 1 ? 'team' : 'teams'}`, { n })
                : T('dash.broadcast.sendAll', 'Send to all teams');
        }
    },

    /**
     * Send broadcast to all groups
     */
    async sendBroadcast() {
        const type = document.getElementById('broadcast-type').value;
        const message = document.getElementById('broadcast-message').value.trim();
        const playSound = document.getElementById('broadcast-sound').checked;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;

        if (!message) {
            this._toast(T('dash.do.typeFirst', 'Type a message first.'));
            return;
        }

        // The button did not disable, so a teacher who tapped twice on a
        // slow connection broadcast twice. `_busy` is released in the finally
        // below, so a throw cannot strand the control disabled.
        const done = this._beginBusy('broadcast-send-btn');
        const groupIds = Object.keys(this.groups);
        let results = [];
        try {
            results = await Promise.all(groupIds.map(groupId =>
                this.sendMessageToGroup(groupId, message, type, playSound)));
        } finally {
            done();
        }

        // sendBroadcast used to log one flat "Broadcast sent to all groups"
        // regardless of what happened, and log it BEFORE any write had
        // resolved. A broadcast that reached nobody read identically to one
        // that reached everyone. The toast says the same as the feed, where
        // the teacher is looking.
        const ok = results.filter(Boolean).length;
        const total = groupIds.length;
        const teams = (n) => `${n} ${n === 1 ? 'team' : 'teams'}`;
        // The count in the page's language, for the words below.
        const teamsHere = (n) => T(n === 1 ? 'dash.n.teamsOne' : 'dash.n.teams', teams(n), { n });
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
                message: T('dash.do.broadcastLog', `Broadcast sent to all ${teams(total)}: "${message.substring(0, 50)}..."`,
                    { teams: teamsHere(total), text: message.substring(0, 50) }),
                timestamp: Date.now()
            });
            this._toast(T('dash.do.broadcastToast', `Message sent to all ${teams(total)}`, { teams: teamsHere(total) }));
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
        this.closeModal('broadcast-modal');
        document.getElementById('broadcast-message').value = '';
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
        this.closeModal('group-message-modal');
        // The words stay for a retry when the message did not go.
        if (sent) {
            box.value = '';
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
    // SubjectsRegistry, so teacher-created subjects resolve via the
    // week-match fallback in _resolveScenarioForClass instead).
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
     * scenario declares that week).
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

        if (this.db) {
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
                try {
                    const priorSnap = await this.db.collection('classSessions')
                        .where('teacherId', '==', _ownerUid).get();
                    // Bounded by the same budget as the publish below (as
                    // hub.html does). Offline the get() is served from cache
                    // — the dashboard listens to its own prior session doc — and
                    // an offline update never settles, so an unbounded await
                    // here parked Start with no message at all, before the
                    // honest "NOT started" path was reached. On timeout:
                    // warn and carry on to it.
                    await this._withTimeout(Promise.all(priorSnap.docs
                        .filter(d => (d.data() || {}).state === 'active')
                        .filter(d => d.id !== session.sessionId)
                        .filter(d => {
                            const prior = (d.data() || {}).classId;
                            const priorName = (d.data() || {}).className;
                            return (prior != null && session.classId != null && prior === session.classId)
                                || (!!priorName && priorName === session.className);
                        })
                        .map(d => d.ref.update({ state: 'ended', endedReason: 'superseded' }))), this.WRITE_TIMEOUT_MS);
                } catch (e) {
                    console.warn('Could not end prior active sessions:', e);
                }
            }

            // The publish that decides whether ANY student can join. Bounded
            // and confirmed before the dashboard adopts the session: an offline
            // write used to park here forever (dead Start button), and a
            // rejected one was announced as started. Nothing is adopted on
            // failure — Start early-returns while a local record exists, so
            // a phantom record would leave the teacher no way to retry; a
            // write that lands late is recovered by _initClassSession on
            // reload and superseded by the sweep on the next Start.
            const published = await this._sessionWrite(() => this.db.collection('classSessions').doc(session.sessionId).set(session));
            if (!published) {
                this.updateSessionLockUI();
                this.addActivityItem({
                    type: 'alert',
                    message: T('dash.do.notStarted', 'The session was NOT started, so students cannot join. Check your connection and press Start again.'),
                    timestamp: Date.now()
                });
                return;
            }
        }

        this.classSession = session;
        this._persistLocalSessionRecord();
        this._refreshClassSessionCutoff();
        this._watchClassSessionDoc();
        this._armSessionAutoLock();
        this.updateSessionLockUI();
        this.renderSpatialMarkers();

        this.addActivityItem({
            type: 'session_control',
            message: T('dash.do.started', `Session started for ${session.className}. Code: ${session.classCode}`,
                { class: session.className, code: session.classCode }),
            timestamp: Date.now()
        });

        // Show popup with session code for students
        this.showSessionCodePopup(session.classCode);

        console.log(`Class session started with code: ${session.classCode}`);
    },

    /**
     * Show popup with session code
     */
    showSessionCodePopup(code) {
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const modal = document.createElement('div');
        modal.className = 'modal-overlay';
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
                    <button class="btn btn-primary" onclick="document.getElementById('session-code-modal').remove()">
                        ${T('dash.code.gotIt', 'Got it')}
                    </button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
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

        // Lock and End used to ask the same thing ("…will not be able to
        // submit" / "…will prevent any further submissions"), so a teacher
        // could not tell the pause from the finish. Lock pauses and can be
        // undone, so it is not dressed as a danger; End is (below).
        if (await mvConfirm(T('dash.lock.message', 'Pause submissions: students cannot send their reports while the session is locked. You can unlock it at any time.'),
            { title: T('dash.lock.title', 'Lock the session?'), okText: T('dash.lock.ok', 'Lock'), cancelText: T('dash.dialog.cancel', 'Cancel') })) {
            // The server decides whether students are locked out, so it is
            // asked BEFORE local state changes (hub.html lockClassSession,
            // same order). A failed write leaves the session active here too, and
            // the auto-lock timer armed, and says so.
            const lockedAt = new Date().toISOString();
            if (this.db) {
                const ok = await this._sessionWrite(() => this.db.collection('classSessions').doc(session.sessionId).update({
                    state: 'locked',
                    lockedAt: lockedAt
                }));
                if (!ok) {
                    this.addActivityItem({
                        type: 'alert',
                        message: T('dash.do.lockFailed', 'The session was NOT locked — students can still submit. Check your connection and try again.'),
                        timestamp: Date.now()
                    });
                    return;
                }
            }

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

            console.log('Session locked');
        }
    },

    /**
     * Unlock the current class session (same classSessions doc).
     */
    async unlockCurrentSession() {
        const session = this.classSession;
        if (!session || !session.sessionId || session.state === 'ended') return;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;

        // Same order as lock: confirm on the server, then adopt. Showing
        // "Active" over a doc still LOCKED left the class frozen while the
        // teacher had been told they could submit again.
        if (this.db) {
            const ok = await this._sessionWrite(() => this.db.collection('classSessions').doc(session.sessionId).update({
                state: 'active',
                lockedAt: firebase.firestore.FieldValue.delete()
            }));
            if (!ok) {
                this.addActivityItem({
                    type: 'alert',
                    message: T('dash.do.unlockFailed', 'The session was NOT unlocked — students still cannot submit. Check your connection and try again.'),
                    timestamp: Date.now()
                });
                return;
            }
        }

        session.state = 'active';
        delete session.lockedAt;

        this._persistLocalSessionRecord();
        this.updateSessionLockUI();

        this.addActivityItem({
            type: 'session_control',
            message: T('dash.do.unlocked', 'Session UNLOCKED - submissions enabled'),
            timestamp: Date.now()
        });

        console.log('Session unlocked');
    },

    /**
     * End the current class session for good (same semantics as the hub's
     * End Session: state 'ended' + endTime, local record removed).
     */
    async endCurrentSession() {
        const session = this.classSession;
        if (!session || !session.sessionId || session.state === 'ended') return;
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;

        if (!await mvConfirm(T('dash.endq.message', 'Finish the session for everyone: students can no longer send their reports. It cannot be undone.'),
            { title: T('dash.endq.title', 'End the session?'), okText: T('dash.endq.ok', 'End session'), cancelText: T('dash.dialog.cancel', 'Cancel'), danger: true })) return;

        // The write is confirmed BEFORE the dashboard lets go of its handle
        // (hub.html endClassSession): _clearClassSession removes the
        // local record and the doc listener, so an End that failed used to
        // leave a doc still ACTIVE — still admitting students — with no way
        // to reach it from here.
        const endTime = new Date().toISOString();
        if (this.db) {
            const ok = await this._sessionWrite(() => this.db.collection('classSessions').doc(session.sessionId).update({
                state: 'ended',
                endTime: endTime
            }));
            if (!ok) {
                this.addActivityItem({
                    type: 'alert',
                    message: T('dash.do.endFailed', 'The session was NOT ended — students can still join and submit. Check your connection and press End again.'),
                    timestamp: Date.now()
                });
                return;
            }
        }

        // Counted before the teams go with the session.
        const summary = this._endSummaryFor(session, endTime);
        this._clearClassSession();
        this._refreshClassSessionCutoff();
        this.updateSessionLockUI();

        this.addActivityItem({
            type: 'session_control',
            message: T('dash.do.ended', 'Session ended. Final submissions recorded.'),
            timestamp: Date.now()
        });
        this._showEndSummary(summary);

        console.log('Session ended');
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
        };
    },

    // The last lesson that ended on this page, kept in this browser so a
    // reload or Back can say how many teams took part (the classSessions doc
    // does not record it).
    ENDED_RECORD_KEY: 'marsvet-ended-session',

    _loadEndedRecord() {
        try {
            const rec = JSON.parse(localStorage.getItem(this.ENDED_RECORD_KEY) || 'null');
            return (rec && typeof rec === 'object' && rec.className) ? rec : null;
        } catch (_) { return null; }
    },

    /**
     * No live session, and the page's class (the hub's chosen class) has a
     * lesson that ended: the page opens ended, with the summary, no teams, no
     * alerts and no Start (R1, re-test 3 Dec: after End, Back or a reload
     * showed the lesson live again, "Connected" with its four teams "active").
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
     * "Waiting for Groups" (user test, 2 Dec). Null hides it.
     */
    _showEndSummary(summary, opts) {
        this._endSummary = summary || null;
        // Kept for a reload or Back (_restoreEndedView), and the rail is
        // asked again at once: it said "All teams making progress… continue
        // monitoring" until its next 20 s check.
        if (summary && !(opts && opts.quiet)) {
            try {
                localStorage.setItem(this.ENDED_RECORD_KEY, JSON.stringify({
                    sessionId: summary.sessionId || null, className: summary.className,
                    endedMs: summary.endedMs, teams: summary.teams,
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
            try { box.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) { /* old browser */ }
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
        if (summary.className) facts.push(String(summary.className));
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
            codeValue.textContent = session.classCode || '—';
            codeDisplay.title = session.className ? T('dash.code.classTitle', `Class: ${session.className}`, { name: session.className }) : '';
            startBtn.style.display = 'none';
            if (endBtn) endBtn.style.display = 'inline-flex';

            if (session.state === 'locked') {
                statusBadge.textContent = T('dash.status.locked', 'Locked');
                statusBadge.className = 'session-status locked';
                lockBtn.style.display = 'none';
                unlockBtn.style.display = 'inline-flex';
            } else {
                statusBadge.textContent = T('dash.status.active', 'Active');
                statusBadge.className = 'session-status active';
                lockBtn.style.display = 'inline-flex';
                unlockBtn.style.display = 'none';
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
            codeDisplay.style.display = 'none';
            statusBadge.textContent = T('dash.status.unknown', 'Session unknown — reload');
            statusBadge.className = 'session-status locked';
            statusBadge.title = T('dash.status.unknownTitle', 'Could not reach Firestore to check for a live class session. ' +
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
        // all" to a class that has gone (R1, re-test 3 Dec).
        const endedView = !!this._endSummary && !(session && session.state !== 'ended');
        const conn = document.getElementById('connection-status');
        if (conn) conn.style.display = endedView ? 'none' : '';
        const broadcastBtn = document.getElementById('broadcast-btn');
        if (broadcastBtn) broadcastBtn.style.display = endedView ? 'none' : '';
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
     * The way back names the class: "← Back to <class>" in the header, and
     * the class in the tab's title. The page used to say only "MARS-VET
     * Orchestration", with no class and no way back (user test, 2 Dec).
     */
    _renderHeaderContext() {
        const name = this._dashboardClassName();
        const T = (typeof dashT === 'function') ? dashT : (k, f) => f;
        const text = document.getElementById('back-link-text');
        if (text) text.textContent = name ? T('dash.back.class', `Back to ${name}`, { name }) : T('dash.back.myClasses', 'Back to My Classes');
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
     * The "Needs attention" count is a way to the list it counts: in the
     * user test a teacher tapped it and nothing happened.
     */
    showNeedsAttention() {
        const panel = document.getElementById('attn-panel');
        if (!panel) return;
        this.closeTeamSheet();
        if (typeof panel.scrollIntoView === 'function') {
            try { panel.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) { /* old browser */ }
        }
        if (typeof panel.focus === 'function') {
            try { panel.focus({ preventScroll: true }); } catch (_) { /* focus is best-effort */ }
        }
    },

    /**
     * Export session data
     */
    exportSession() {
        const sessionStartMs = (this.classSession && this.classSession.startTime)
            ? new Date(this.classSession.startTime).getTime()
            : null;
        const exportData = {
            exportedAt: new Date().toISOString(),
            classSession: this.classSession || null,
            sessionDuration: Number.isFinite(sessionStartMs)
                ? Date.now() - sessionStartMs
                : Date.now() - this.pageOpenedAt,
            groups: this.groups,
            alerts: this.alerts,
            activityLog: this.activityLog.slice(-200)
        };

        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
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
     * Find a scenario by id across the loaded SCENARIOS_DATA buckets.
     */
    _findScenario(scenarioId) {
        const data = window.SCENARIOS_DATA;
        if (!data || !scenarioId) return null;
        for (const bucket of Object.values(data)) {
            if (!bucket || !Array.isArray(bucket.scenarios)) continue;
            const hit = bucket.scenarios.find(s => s && s.id === scenarioId);
            if (hit) return hit;
        }
        return null;
    },

    /**
     * Render the Spatial Overview station markers from the ACTIVE
     * scenario's location names (the old markup hardcoded AC-unit
     * labels — Outdoor Unit / Thermostat / … — for every scenario,
     * including tourism classes). Teacher-created scenarios are looked up
     * in customScenarios; when nothing resolves, fall back to neutral
     * "Station N" labels — never wrong-domain ones.
     */
    async renderSpatialMarkers() {
        const container = document.getElementById('spatial-markers');
        if (!container) return;

        const token = (this._spatialRenderToken = (this._spatialRenderToken || 0) + 1);
        const scenarioId = this._activeScenarioId();
        let scenario = this._findScenario(scenarioId);
        if (!scenario && scenarioId && this.db) {
            try {
                const snap = await this.db.collection('customScenarios')
                    .where('id', '==', scenarioId).limit(1).get();
                if (!snap.empty) scenario = snap.docs[0].data();
            } catch (_) { /* fall through to generic labels */ }
        }
        if (token !== this._spatialRenderToken) return; // superseded render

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
            // each other ("Front Desk and R…tions H" in the user test). The
            // name wraps onto up to three lines inside that width.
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
        // stacked eight pixels apart on top of it (pins 2, 3 and 4 hid one
        // another in the user test).
        const slotOf = (g) => ((Number(g.currentLocation) || 0) % P.length + P.length) % P.length;
        const atSlot = {};
        groups.forEach((g) => { const k = slotOf(g); (atSlot[k] = atSlot[k] || []).push(g); });
        const SPACING = 32;
        const LIFT = 52;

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
                     onkeydown="Dashboard._activateOnKey(event, this)"
                     onclick="Dashboard.selectGroup(this.dataset.groupId)"
                     title="${groupIdEsc} — ${whereEsc}">
                    ${this._escapeHtml(this._teamMark(group.id))}
                </div>
            `;
        });

        container.innerHTML = html;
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
        box.innerHTML = groups.map((g) => `
            <div class="legend-item"><span class="legend-dot" style="background: ${g.color};" aria-hidden="true">${this._escapeHtml(this._teamMark(g.id))}</span> <span translate="no">${this._escapeHtml(g.id)}</span></div>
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
        // snapshot brings up to 100 events in one synchronous loop.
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
     * Newest first by the events' own times, not by arrival: the events
     * listener's first snapshot arrives newest first, so the feed showed the
     * 50 oldest of the last 100 events, oldest on top. Arrival order breaks
     * ties and places an event with no readable time last. An event that
     * cannot be read is skipped instead of stopping every later repaint.
     * An event stamped more than a minute after it arrived (a device clock
     * running fast) takes its arrival time, so it cannot sit on top of the
     * feed (decision 33, the demo review).
     */
    renderActivityFeed() {
        const feed = document.getElementById('activity-feed');
        if (!feed) return;
        const listed = [];
        // This lesson's rows only (re-test 3 Dec, R19): the events listener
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
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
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
        // The team's name (decision 32, the demo review): the students' LA
        // events carry their session id, which the sessions listener maps to
        // the team (updateGroup, _sessionTeam), not the team's name.
        const sessionTeam = (event.sessionId && Dashboard._sessionTeam && Dashboard._sessionTeam[event.sessionId]) || null;
        const tid = event.teamId || data.teamId || data.team_id || null;
        const idTeam = (tid && Dashboard._teamIdName && Dashboard._teamIdName[tid]) || null;
        const teamName = event.teamName || data.teamName || event.groupId || sessionTeam || idTeam || null;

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
        // A Greek page names the station from the scenario in Greek even when
        // the event carries a name: the student's device logs it in the
        // student's language, English unless the student switched.
        if ((!station || greek) && idx !== null) {
            let title = null;
            try {
                const scenarioId = event.scenarioId || data.scenarioId
                    || (typeof Dashboard._activeScenarioId === 'function' ? Dashboard._activeScenarioId() : null);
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
        // help), worded in Greek on a Greek page; English keeps the id.
        const word = (group, id) => (id == null || id === '') ? id : T(group + id, String(id));
        let term = null;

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
                    ? T('dash.feed.writing', `Writing ${data.action}`, { action: word('dash.writingAction.', data.action) })
                    : T('dash.feed.writingAny', 'Writing');
                case 'writing_submission': {
                    if (data.wordCount != null) {
                        return T('dash.feed.report', `Submitted report (${data.wordCount} words)`, { words: data.wordCount });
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
                    : T('dash.feed.scaffoldAny', 'Scaffolding set to');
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
                // (decision 32): "vocabulary interaction", "decision made",
                // "content interaction", "rashomon sharing", "session end".
                case 'vocabulary_interaction':
                    if (typeof data.term === 'string' && data.term) {
                        term = data.term;
                        return T('dash.feed.word', `Looked up the word "${data.term}"`, { term: data.term });
                    }
                    return T('dash.feed.wordAny', 'Looked up a word');
                case 'decision_made':        return T('dash.feed.decision', 'Made a team decision');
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
                        ? T('dash.feed.perspective', `${whoEn}'s perspective added to the Story Timeline`, { role: who })
                        : T('dash.feed.perspectiveAny', 'A perspective added to the Story Timeline');
                }
                default:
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
        // session docs actually provide. (updateCollaborationChart used to write
        // #info-integration-* while the markup declared #info-sharing-*,
        // throwing a TypeError on every group selection.)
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
     * the teacher's last 100 events from any lesson, so an HVAC lesson's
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
     * Resolve an event to a group id: explicit teamName (top-level or in
     * data), else via the sessionId → team map built from session docs.
     */
    _eventGroupId(ev) {
        if (!ev) return null;
        return ev.teamName ||
            (ev.data && ev.data.teamName) ||
            (ev.sessionId && this._sessionTeam[ev.sessionId]) ||
            null;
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
            sessionId: (event && event.sessionId) || null,
            teamName: (event && event.teamName) || data.teamName || null,
            eventType: (event && event.eventType) || null,
            // WHO took the turn. Without it the collaboration doughnut
            // had nothing role-shaped to count and fell back to counting
            // members present. Kept on the compact record rather than read
            // from the raw event later, because the raw events are not
            // retained.
            role: (typeof data.role === 'string' && data.role) ? data.role : null,
            wordCount: (data.wordCount != null && Number.isFinite(Number(data.wordCount)))
                ? Number(data.wordCount) : 0,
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
        // The buffer stays: it is the right shape for the "active" signal and
        // the per-role turn counts, both of which are about recent activity.
        // The tiles get their own running totals instead.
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
            if (!this._teamTotals) this._teamTotals = {};
            const t = this._teamTotals[gidForTotals]
                || (this._teamTotals[gidForTotals] = { wordsSubmitted: 0, hintsUsed: 0 });
            if (record.eventType === 'writing_submission') t.wordsSubmitted += record.wordCount || 0;
            else if (record.eventType === 'hint_usage') t.hintsUsed += 1;
        }

        this._teamEvents.push(record);
        if (this._teamEvents.length > 500) {
            this._teamEvents.splice(0, this._teamEvents.length - 500);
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
     * Aggregate the buffered events for one group.
     */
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
        for (const ev of this._teamEvents) {
            if (!ev.role || !Object.prototype.hasOwnProperty.call(counts, ev.role)) continue;
            if (this._eventGroupId(ev) !== groupId) continue;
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
     * An earlier fix corrected the DENOMINATOR here (0.75T -> 1.5T); the follow-up fixes what
     * that constant was standing in for: 1.5T is `2T(N-1)/N` evaluated at N=4,
     * and the caller seeds all four roles at zero however many the team has. So
     * a 3-person team carried the Critic's seeded zero into the sum and was
     * scored against a role nobody held — a perfectly even trio read as 67%,
     * the same defect cases-framework.js already fixed on the student side.
     *
     * The formula below is now the one cases-framework.js uses, and a unit
     * test pins the three sites to identical output for identical input.
     * Three byte-identical copies that disagreed about what
     * `values` CONTAINED is how that defect survived; the guard against a
     * fourth copy is that agreement test, not the comment.
     *
     * All four of the earlier fix's anchors are unchanged at N=4 — see the test.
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

    /**
     * Open a modal
     */
    // The five dashboard modals (broadcast, group message, alert,
    // diagnostic, session code) were plain divs that only gained a CSS class.
    // No role, no aria-modal, no focus move, no Escape, no focus restore —
    // grep found zero matches for focus(, keydown, Escape, role="dialog" or
    // aria-modal across dashboard.js and index.html. A teacher opened
    // "Send message to team", and focus stayed on the button behind the
    // overlay; Tab walked the dashboard underneath while the dialog sat on
    // screen, and Escape did nothing.
    //
    // The focus bug is the same defect the student app fixed and pinned (in
    // modal-focus-management and ar-overlay-dialog-a11y); it never reached
    // the teacher side. Wiring it here rather than in the five markup blocks
    // covers the two modals that are BUILT at runtime (diagnostic, session
    // code) with the same code path, and keeps every caller unchanged.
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

    openModal(modalId) {
        const el = document.getElementById(modalId);
        if (!el) return;

        this._modalOpeners = this._modalOpeners || {};
        this._modalOpeners[modalId] = document.activeElement;

        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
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
            // Keep Tab inside the dialog: without the trap it walked the dashboard
            // underneath, which is still fully interactive behind the overlay.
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
        if (target && typeof target.focus === 'function') {
            try { target.focus(); } catch (_) { /* focus is best-effort */ }
        }
    },

    /**
     * Close a modal
     */
    closeModal(modalId) {
        const el = document.getElementById(modalId);
        if (!el) return;
        el.classList.remove('active');
        el.removeAttribute('aria-modal');

        if (el._r42KeyHandler) {
            el.removeEventListener('keydown', el._r42KeyHandler);
            el._r42KeyHandler = null;
        }

        // Hand focus back to whatever opened the dialog. Without the hand-back it
        // fell to body, dropping the teacher at the top of the dashboard.
        const opener = this._modalOpeners && this._modalOpeners[modalId];
        if (opener && typeof opener.focus === 'function') {
            try { opener.focus(); } catch (_) { /* the opener may be gone */ }
        }
        if (this._modalOpeners) this._modalOpeners[modalId] = null;
    },

    // ==================== CEFR MANAGEMENT ====================
    //
    // Inert on the shipped page: nothing under ar-app/ defines
    // window.CEFRLearnerModel / CEFRContentAdapter / CEFRDiagnosticQuiz, and
    // teacher-dashboard/index.html has no #cefr-panel, so every method below
    // returns at its element guard. Kept for a deployment that ships those
    // modules; initCEFRManagement does nothing until one does.

    /**
     * Initialize CEFR management components
     */
    async initCEFRManagement() {
        // No CEFR module and no panel: register none of the listeners below
        // (nothing dispatches those events) and log nothing. The three fields
        // are what the block would have resolved to anyway.
        const cefrShipped = !!(window.CEFRLearnerModel || window.CEFRContentAdapter ||
            window.CEFRDiagnosticQuiz || document.getElementById('cefr-panel'));
        if (!cefrShipped) {
            this.cefrAdaptiveModeEnabled = false;
            this.cefrAutonomousModeEnabled = false;
            this.cefrSessionOverride = null;
            return;
        }

        console.log('[Dashboard] Initializing CEFR management...');

        // Initialize CEFR modules if available
        if (window.CEFRLearnerModel) {
            await window.CEFRLearnerModel.init();
        }
        if (window.CEFRContentAdapter) {
            await window.CEFRContentAdapter.init();
        }
        if (window.CEFRDiagnosticQuiz) {
            await window.CEFRDiagnosticQuiz.init();
        }

        // Load saved state
        this.cefrAdaptiveModeEnabled = window.CEFRContentAdapter?.adaptiveModeEnabled || false;
        this.cefrAutonomousModeEnabled = window.CEFRLearnerModel?.autonomousMode || false;
        this.cefrSessionOverride = null;

        // Listen for CEFR events
        window.addEventListener('cefr-suggestion', (e) => {
            this.handleCEFRSuggestion(e.detail);
        });

        window.addEventListener('cefr-mode-changed', (e) => {
            this.cefrAdaptiveModeEnabled = e.detail.enabled;
            this.updateCEFRToggleUI();
        });

        // Listen for autonomous mode changes
        window.addEventListener('cefr-autonomous-mode-changed', (e) => {
            this.cefrAutonomousModeEnabled = e.detail.enabled;
            this.updateCEFRToggleUI();
        });

        // Listen for auto-adjustments
        window.addEventListener('cefr-auto-adjustment', (e) => {
            this.handleCEFRAutoAdjustment(e.detail);
        });

        // Render CEFR panel
        this.renderCEFRPanel();

        // Load student profiles
        await this.loadStudentProfiles();

        console.log('[Dashboard] CEFR management initialized');
    },

    /**
     * Render CEFR management panel
     */
    renderCEFRPanel() {
        const panelContainer = document.getElementById('cefr-panel');
        if (!panelContainer) return;

        panelContainer.innerHTML = `
            <div class="panel-header">
                <div class="panel-title">CEFR Level Management</div>
            </div>

            <div class="cefr-controls">
                <!-- Global Toggle -->
                <div class="cefr-toggle-section">
                    <label class="toggle-container">
                        <input type="checkbox" id="cefr-adaptive-toggle"
                               ${this.cefrAdaptiveModeEnabled ? 'checked' : ''}
                               onchange="Dashboard.toggleAdaptiveMode(this.checked)">
                        <span class="toggle-slider"></span>
                        <span class="toggle-label">Enable Adaptive CEFR Mode</span>
                    </label>
                    <div class="toggle-help">
                        When enabled, content adapts to each student's individual CEFR level.
                        When disabled, all students receive the same difficulty.
                    </div>
                </div>

                <!-- Autonomous Mode Toggle (Research Feature) -->
                <div class="cefr-autonomous-section" id="cefr-autonomous-section"
                     style="${this.cefrAdaptiveModeEnabled ? '' : 'opacity: 0.5; pointer-events: none;'}">
                    <label class="toggle-container">
                        <input type="checkbox" id="cefr-autonomous-toggle"
                               ${this.cefrAutonomousModeEnabled ? 'checked' : ''}
                               onchange="Dashboard.toggleAutonomousMode(this.checked)">
                        <span class="toggle-slider"></span>
                        <span class="toggle-label">Autonomous Adjustment Mode</span>
                        <span class="badge badge-research">Research</span>
                    </label>
                    <div class="toggle-help autonomous-help">
                        <strong>For research comparison:</strong> When enabled, the system
                        automatically applies CEFR level adjustments based on engagement patterns
                        without requiring teacher approval. Level changes are still logged for analysis.
                    </div>
                    <div class="autonomous-settings" id="autonomous-settings"
                         style="${this.cefrAutonomousModeEnabled ? '' : 'display: none;'}">
                        <label>Confidence Threshold:
                            <select id="autonomous-threshold" onchange="Dashboard.setAutonomousThreshold(this.value)">
                                <option value="0.5" ${this.getAutonomousThreshold() === 0.5 ? 'selected' : ''}>50% (More adjustments)</option>
                                <option value="0.6" ${this.getAutonomousThreshold() === 0.6 ? 'selected' : ''}>60% (Default)</option>
                                <option value="0.7" ${this.getAutonomousThreshold() === 0.7 ? 'selected' : ''}>70% (Conservative)</option>
                                <option value="0.8" ${this.getAutonomousThreshold() === 0.8 ? 'selected' : ''}>80% (Very conservative)</option>
                            </select>
                        </label>
                    </div>
                </div>

                <!-- Session Override -->
                <div class="cefr-session-override" id="cefr-session-override-section"
                     style="${this.cefrAdaptiveModeEnabled ? '' : 'opacity: 0.5; pointer-events: none;'}">
                    <label for="cefr-session-override">Session-Wide Override:</label>
                    <select id="cefr-session-override" onchange="Dashboard.setSessionOverride(this.value)">
                        <option value="">Individual Levels</option>
                        <option value="A1">A1 - Beginner</option>
                        <option value="A2">A2 - Elementary</option>
                        <option value="B1">B1 - Intermediate</option>
                        <option value="B2">B2 - Upper Intermediate</option>
                    </select>
                    <div class="override-help">Override all individual levels for the current session</div>
                </div>
            </div>

            <!-- Student CEFR Management -->
            <div class="cefr-students-section" id="cefr-students-section">
                <div class="section-header">
                    <span>Student Levels</span>
                    <button class="btn btn-sm" onclick="Dashboard.refreshStudentProfiles()">
                        Refresh
                    </button>
                </div>
                <div class="student-profiles-list" id="student-profiles-list">
                    <div class="loading">Loading student profiles...</div>
                </div>
            </div>

            <!-- Adjustment Suggestions -->
            <div class="cefr-suggestions-section" id="cefr-suggestions-section">
                <div class="section-header">
                    <span>Level Adjustment Suggestions</span>
                    <span class="badge" id="suggestions-count">0</span>
                </div>
                <div class="suggestions-list" id="suggestions-list">
                    <div class="empty-suggestions">No pending suggestions</div>
                </div>
            </div>
        `;
    },

    /**
     * Toggle adaptive CEFR mode
     */
    toggleAdaptiveMode(enabled) {
        if (window.CEFRContentAdapter) {
            window.CEFRContentAdapter.setAdaptiveMode(enabled);
        }

        this.cefrAdaptiveModeEnabled = enabled;

        // If adaptive mode is disabled, also disable autonomous mode
        if (!enabled && this.cefrAutonomousModeEnabled) {
            this.toggleAutonomousMode(false);
        }

        this.updateCEFRToggleUI();

        this.addActivityItem({
            type: 'cefr_management',
            message: `CEFR adaptive mode ${enabled ? 'enabled' : 'disabled'}`,
            timestamp: Date.now()
        });
    },

    /**
     * Toggle autonomous CEFR adjustment mode
     * In autonomous mode, the system auto-applies level changes without teacher approval
     */
    toggleAutonomousMode(enabled) {
        if (window.CEFRLearnerModel) {
            window.CEFRLearnerModel.setAutonomousMode(enabled);
        }

        this.cefrAutonomousModeEnabled = enabled;
        this.updateCEFRToggleUI();

        // Show/hide autonomous settings
        const settingsEl = document.getElementById('autonomous-settings');
        if (settingsEl) {
            settingsEl.style.display = enabled ? '' : 'none';
        }

        this.addActivityItem({
            type: 'cefr_management',
            message: `CEFR autonomous adjustment mode ${enabled ? 'enabled' : 'disabled'} (research feature)`,
            timestamp: Date.now()
        });
    },

    /**
     * Set autonomous mode confidence threshold
     */
    setAutonomousThreshold(threshold) {
        const thresholdValue = parseFloat(threshold);
        if (window.CEFRLearnerModel) {
            window.CEFRLearnerModel.setAutonomousMode(this.cefrAutonomousModeEnabled, thresholdValue);
        }

        this.addActivityItem({
            type: 'cefr_management',
            message: `Autonomous mode confidence threshold set to ${(thresholdValue * 100).toFixed(0)}%`,
            timestamp: Date.now()
        });
    },

    /**
     * Get current autonomous threshold
     */
    getAutonomousThreshold() {
        if (window.CEFRLearnerModel) {
            return window.CEFRLearnerModel.autonomousModeConfidenceThreshold || 0.6;
        }
        return 0.6;
    },

    /**
     * Handle CEFR auto-adjustment event (when autonomous mode applies a change)
     */
    handleCEFRAutoAdjustment(adjustment) {
        // Add to activity feed
        this.addActivityItem({
            type: 'cefr_auto_adjustment',
            message: `Auto-applied: ${adjustment.email} level changed ${adjustment.currentLevel} → ${adjustment.suggestedLevel} (${(adjustment.confidence * 100).toFixed(0)}% confidence)`,
            timestamp: Date.now()
        });

        // Refresh student profiles to show new level
        this.loadStudentProfiles();

        // Create informational alert (not warning)
        this.createAlert({
            type: 'cefr_auto_adjustment',
            groupId: adjustment.email,
            severity: 'info',
            message: `Autonomous adjustment applied: ${adjustment.email} moved from ${adjustment.currentLevel} to ${adjustment.suggestedLevel}`,
            suggestions: [
                'Review student engagement data',
                'Monitor student performance at new level',
                'Adjustment can be manually overridden if needed'
            ]
        });
    },

    /**
     * Update CEFR toggle UI
     */
    updateCEFRToggleUI() {
        // Update adaptive mode toggle
        const adaptiveToggle = document.getElementById('cefr-adaptive-toggle');
        if (adaptiveToggle) {
            adaptiveToggle.checked = this.cefrAdaptiveModeEnabled;
        }

        // Update autonomous mode toggle
        const autonomousToggle = document.getElementById('cefr-autonomous-toggle');
        if (autonomousToggle) {
            autonomousToggle.checked = this.cefrAutonomousModeEnabled;
        }

        // Update autonomous section visibility/opacity
        const autonomousSection = document.getElementById('cefr-autonomous-section');
        if (autonomousSection) {
            autonomousSection.style.opacity = this.cefrAdaptiveModeEnabled ? '1' : '0.5';
            autonomousSection.style.pointerEvents = this.cefrAdaptiveModeEnabled ? 'auto' : 'none';
        }

        // Show/hide autonomous settings
        const autonomousSettings = document.getElementById('autonomous-settings');
        if (autonomousSettings) {
            autonomousSettings.style.display = this.cefrAutonomousModeEnabled ? '' : 'none';
        }

        // Update override section
        const overrideSection = document.getElementById('cefr-session-override-section');
        if (overrideSection) {
            overrideSection.style.opacity = this.cefrAdaptiveModeEnabled ? '1' : '0.5';
            overrideSection.style.pointerEvents = this.cefrAdaptiveModeEnabled ? 'auto' : 'none';
        }
    },

    /**
     * Set session-wide CEFR override
     */
    setSessionOverride(level) {
        this.cefrSessionOverride = level || null;

        if (window.CEFRContentAdapter) {
            if (level) {
                window.CEFRContentAdapter.setSessionOverride(level);
            } else {
                window.CEFRContentAdapter.clearSessionOverride();
            }
        }

        this.addActivityItem({
            type: 'cefr_management',
            message: level ? `Session CEFR override set to ${level}` : 'Session CEFR override cleared',
            timestamp: Date.now()
        });
    },

    /**
     * Load all student profiles
     */
    async loadStudentProfiles() {
        const container = document.getElementById('student-profiles-list');
        if (!container) return;

        try {
            let profiles = [];

            if (window.CEFRLearnerModel) {
                profiles = await window.CEFRLearnerModel.getAllProfiles();
            }

            // Also add students from active sessions that don't have profiles yet
            const activeStudents = new Set();
            Object.values(this.groups).forEach(group => {
                group.sessions.forEach(session => {
                    if (session.studentEmail || session.studentName) {
                        activeStudents.add(session.studentEmail || session.studentName);
                    }
                });
            });

            // Create entries for students without profiles
            activeStudents.forEach(studentId => {
                if (!profiles.find(p => p.email === studentId)) {
                    profiles.push({
                        email: studentId,
                        cefrLevel: null,
                        setBy: null,
                        isNewStudent: true
                    });
                }
            });

            this.renderStudentProfiles(profiles);
            await this.loadPendingSuggestions();
        } catch (error) {
            console.error('[Dashboard] Error loading student profiles:', error);
            container.innerHTML = '<div class="error">Error loading profiles</div>';
        }
    },

    /**
     * Refresh student profiles
     */
    async refreshStudentProfiles() {
        await this.loadStudentProfiles();
    },

    /**
     * Render student profiles list
     */
    renderStudentProfiles(profiles) {
        const container = document.getElementById('student-profiles-list');
        if (!container) return;

        if (profiles.length === 0) {
            container.innerHTML = '<div class="empty-profiles">No students enrolled</div>';
            return;
        }

        const levelColors = {
            'A1': '#4CAF50',
            'A2': '#8BC34A',
            'B1': '#2196F3',
            'B2': '#673AB7'
        };

        container.innerHTML = profiles.map(profile => {
            const hasLevel = profile.cefrLevel !== null;
            const hasDiagnostic = profile.lastDiagnostic;
            const diagnosticMismatch = hasDiagnostic &&
                profile.lastDiagnostic.suggestedLevel !== profile.cefrLevel;

            // profile.email originates from learnerProfiles, so escape it
            // everywhere and pass it through data-* attributes rather than
            // inline JS strings (an email containing a quote would otherwise
            // break out of the onchange/onclick handler).
            //
            // The comment here used to call that collection
            // "anonymous-writable". It never was: `allow write` has been
            // `isTeacher()` throughout. Its READ was the open one, and it is
            // teacher-only now too. Corrected because a comment that overstates
            // where untrusted data comes from is as misleading as one that
            // understates it — the escaping below is still right, and still
            // required, because a teacher-entered email is user input too.
            const emailEsc = this._escapeHtml(profile.email);
            return `
                <div class="student-profile-item" data-student="${emailEsc}">
                    <div class="student-info">
                        <span class="student-name">${emailEsc}</span>
                        ${diagnosticMismatch ? `
                            <span class="diagnostic-mismatch" title="Diagnostic suggested ${this._escapeHtml(profile.lastDiagnostic.suggestedLevel)}">
                                <span class="micon micon-triangle-alert" aria-hidden="true"></span>
                            </span>
                        ` : ''}
                    </div>

                    <div class="student-level-controls">
                        <select class="cefr-level-select"
                                aria-label="English level for ${emailEsc}"
                                data-email="${emailEsc}"
                                onchange="Dashboard.setStudentLevel(this.dataset.email, this.value)"
                                style="border-color: ${hasLevel ? levelColors[profile.cefrLevel] : '#ccc'}">
                            <option value="" ${!hasLevel ? 'selected' : ''}>Not Set</option>
                            <option value="A1" ${profile.cefrLevel === 'A1' ? 'selected' : ''}>A1</option>
                            <option value="A2" ${profile.cefrLevel === 'A2' ? 'selected' : ''}>A2</option>
                            <option value="B1" ${profile.cefrLevel === 'B1' ? 'selected' : ''}>B1</option>
                            <option value="B2" ${profile.cefrLevel === 'B2' ? 'selected' : ''}>B2</option>
                        </select>

                        <button class="btn btn-sm btn-diagnostic"
                                data-email="${emailEsc}"
                                onclick="Dashboard.runDiagnostic(this.dataset.email)"
                                title="Run diagnostic quiz">
                            <span class="micon micon-clipboard-list" aria-hidden="true"></span>
                        </button>
                    </div>

                    ${hasLevel ? `
                        <div class="level-meta">
                            Set by: ${profile.setBy || 'unknown'}
                        </div>
                    ` : ''}
                </div>
            `;
        }).join('');
    },

    /**
     * Set a student's CEFR level
     */
    async setStudentLevel(email, level) {
        if (!level) return;

        try {
            if (window.CEFRLearnerModel) {
                await window.CEFRLearnerModel.setLevel(email, level, 'teacher');
            }

            this.addActivityItem({
                type: 'cefr_management',
                message: `Set ${email} CEFR level to ${level}`,
                timestamp: Date.now()
            });

            // Update the UI
            await this.loadStudentProfiles();
        } catch (error) {
            console.error('[Dashboard] Error setting student level:', error);
            mvAlert('Error setting student level. Please try again.');
        }
    },

    /**
     * Run diagnostic quiz for a student
     */
    async runDiagnostic(email) {
        // Open diagnostic modal
        const modal = document.getElementById('diagnostic-modal');
        if (!modal) {
            // Create modal if it doesn't exist
            this.createDiagnosticModal();
        }

        this.currentDiagnosticStudent = email;
        document.getElementById('diagnostic-student-name').textContent = email;

        // Get available quizzes
        let quizzes = [];
        if (window.CEFRDiagnosticQuiz) {
            quizzes = window.CEFRDiagnosticQuiz.getAvailableQuizzes();
        }

        const quizSelect = document.getElementById('diagnostic-quiz-select');
        quizSelect.innerHTML = quizzes.map(q => `
            <option value="${q.id}">${q.name.en || q.name} (${q.totalQuestions} questions)</option>
        `).join('');

        this.openModal('diagnostic-modal');
    },

    /**
     * Create diagnostic modal
     */
    createDiagnosticModal() {
        const modalHtml = `
            <div class="modal-overlay" id="diagnostic-modal">
                <div class="modal">
                    <div class="modal-header">
                        <h3>Run Diagnostic Quiz</h3>
                        <button class="modal-close" aria-label="Close" onclick="Dashboard.closeModal('diagnostic-modal')">×</button>
                    </div>
                    <div class="modal-body">
                        <p>Running diagnostic for: <strong id="diagnostic-student-name"></strong></p>

                        <div class="form-group">
                            <label for="diagnostic-quiz-select">Select Quiz:</label>
                            <select id="diagnostic-quiz-select" class="form-control"></select>
                        </div>

                        <div class="form-group">
                            <label>
                                <input type="checkbox" id="diagnostic-send-link" checked>
                                Send quiz link to student
                            </label>
                        </div>

                        <div class="diagnostic-info">
                            <p><strong>Note:</strong> The diagnostic quiz will assess vocabulary
                            and grammar recognition (not writing). Results will suggest a CEFR level
                            which you can then confirm or override.</p>
                        </div>
                    </div>
                    <div class="modal-footer">
                        <button class="btn btn-secondary" onclick="Dashboard.closeModal('diagnostic-modal')">Cancel</button>
                        <button class="btn btn-primary" onclick="Dashboard.startDiagnosticQuiz()">Start Quiz</button>
                    </div>
                </div>
            </div>
        `;

        document.body.insertAdjacentHTML('beforeend', modalHtml);
    },

    /**
     * Start diagnostic quiz
     */
    async startDiagnosticQuiz() {
        const quizId = document.getElementById('diagnostic-quiz-select').value;
        const sendLink = document.getElementById('diagnostic-send-link').checked;

        if (!quizId || !this.currentDiagnosticStudent) return;

        try {
            // Delivery is a shareable link; email/notification delivery is out of scope.
            // No diagnostic.html ships under ar-app/ (the hosting root), and
            // the page cannot be probed for: firebase.json rewrites every
            // unknown path to /index.html with a 200, so a HEAD or GET of
            // /diagnostic.html "succeeds" on the deployed site. Flip QUIZ_PAGE_SHIPPED
            // when the quiz page ships with the CEFR modules; until then a
            // link that lands a student on the landing page is not handed
            // to a teacher as something to share.
            const QUIZ_PAGE_SHIPPED = false;
            const quizUrl = `${window.location.origin}/diagnostic.html?quiz=${quizId}&student=${encodeURIComponent(this.currentDiagnosticStudent)}`;
            if (!QUIZ_PAGE_SHIPPED) {
                mvAlert('The diagnostic quiz page (diagnostic.html) is not part of the current deployment, so there is no link to share.');
                return;
            }

            if (sendLink) {
                // Copy to clipboard
                await navigator.clipboard.writeText(quizUrl);
                mvAlert(`Quiz link copied to clipboard!\n\nShare the link with the student:\n${quizUrl}`);
            }

            this.addActivityItem({
                type: 'cefr_management',
                message: `Diagnostic quiz initiated for ${this.currentDiagnosticStudent}`,
                timestamp: Date.now()
            });

            this.closeModal('diagnostic-modal');
        } catch (error) {
            console.error('[Dashboard] Error starting diagnostic:', error);
            mvAlert('Error starting diagnostic. Please try again.');
        }
    },

    /**
     * Load pending CEFR adjustment suggestions
     */
    async loadPendingSuggestions() {
        const container = document.getElementById('suggestions-list');
        const badge = document.getElementById('suggestions-count');
        if (!container) return;

        try {
            let suggestions = [];

            if (window.CEFRLearnerModel) {
                suggestions = await window.CEFRLearnerModel.getPendingSuggestions();
            }

            if (badge) {
                badge.textContent = suggestions.length;
                badge.style.display = suggestions.length > 0 ? 'inline-block' : 'none';
            }

            if (suggestions.length === 0) {
                container.innerHTML = '<div class="empty-suggestions">No pending suggestions</div>';
                return;
            }

            container.innerHTML = suggestions.map(suggestion => {
                // studentEmail / evidence come from Firestore (low-trust);
                // escape for HTML and route identifiers through data-* so the
                // action handlers never embed user data in an inline JS string.
                const emailEsc = this._escapeHtml(suggestion.studentEmail);
                const sidEsc = this._escapeHtml(suggestion.id);
                return `
                <div class="suggestion-item" data-suggestion-id="${sidEsc}">
                    <div class="suggestion-header">
                        <span class="suggestion-student">${emailEsc}</span>
                        <span class="suggestion-time">${(typeof window !== 'undefined' && window.MarsI18n && window.MarsI18n.lang() === 'el') ? window.MarsI18n.formatDate(suggestion.timestamp) : new Date(suggestion.timestamp).toLocaleDateString()}</span>
                    </div>

                    <div class="suggestion-content">
                        <div class="level-change">
                            <span class="current-level">${this._escapeHtml(suggestion.currentLevel)}</span>
                            <span class="arrow">→</span>
                            <span class="suggested-level ${suggestion.type === 'lower_level' ? 'lower' : 'higher'}">
                                ${this._escapeHtml(suggestion.suggestedLevel)}
                            </span>
                        </div>
                        <div class="suggestion-reason">${this._escapeHtml(suggestion.evidence)}</div>
                    </div>

                    <div class="suggestion-actions">
                        <button class="btn btn-sm btn-success"
                                data-email="${emailEsc}" data-sid="${sidEsc}"
                                onclick="Dashboard.acceptSuggestion(this.dataset.email, this.dataset.sid)">
                            Accept
                        </button>
                        <button class="btn btn-sm btn-secondary"
                                data-email="${emailEsc}" data-sid="${sidEsc}"
                                onclick="Dashboard.dismissSuggestion(this.dataset.email, this.dataset.sid)">
                            Dismiss
                        </button>
                    </div>
                </div>
            `;
            }).join('');
        } catch (error) {
            console.error('[Dashboard] Error loading suggestions:', error);
            container.innerHTML = '<div class="error">Error loading suggestions</div>';
        }
    },

    /**
     * Handle incoming CEFR suggestion
     */
    handleCEFRSuggestion(suggestion) {
        // Add to activity feed
        this.addActivityItem({
            type: 'cefr_suggestion',
            message: `Level adjustment suggested for ${suggestion.email}: ${suggestion.currentLevel} → ${suggestion.suggestedLevel}`,
            timestamp: Date.now()
        });

        // Refresh suggestions list
        this.loadPendingSuggestions();

        // Create alert
        this.createAlert({
            type: 'cefr_suggestion',
            groupId: suggestion.email,
            severity: 'info',
            message: `CEFR adjustment suggested: ${suggestion.email} may need to move from ${suggestion.currentLevel} to ${suggestion.suggestedLevel}`,
            suggestions: [
                'Review student engagement data',
                'Check scaffolding usage patterns',
                'Accept or dismiss the suggestion'
            ]
        });
    },

    /**
     * Accept a CEFR adjustment suggestion
     */
    async acceptSuggestion(email, suggestionId) {
        try {
            if (window.CEFRLearnerModel) {
                await window.CEFRLearnerModel.acceptSuggestion(email, suggestionId);
            }

            this.addActivityItem({
                type: 'cefr_management',
                message: `Accepted CEFR level adjustment for ${email}`,
                timestamp: Date.now()
            });

            // Refresh both lists
            await this.loadStudentProfiles();
        } catch (error) {
            console.error('[Dashboard] Error accepting suggestion:', error);
            mvAlert('Error accepting suggestion. Please try again.');
        }
    },

    /**
     * Dismiss a CEFR adjustment suggestion
     */
    async dismissSuggestion(email, suggestionId) {
        try {
            if (window.CEFRLearnerModel) {
                await window.CEFRLearnerModel.dismissSuggestion(email, suggestionId);
            }

            this.addActivityItem({
                type: 'cefr_management',
                message: `Dismissed CEFR level suggestion for ${email}`,
                timestamp: Date.now()
            });

            // Refresh suggestions list
            await this.loadPendingSuggestions();
        } catch (error) {
            console.error('[Dashboard] Error dismissing suggestion:', error);
            mvAlert('Error dismissing suggestion. Please try again.');
        }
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
