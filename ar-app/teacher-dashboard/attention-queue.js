/**
 * MARS-VET — Teacher Attention Queue
 * ---------------------------------------------------
 * Queue controller for the .attn-panel surface. Replaces the flat roster
 * in the teacher hub with a prioritised list of "who needs help right
 * now?" cards, computed from state the existing modules already track
 * (TeamManager localStorage, classSessions doc, events / pendingSubmissions
 * / client_errors / help-requests collections).
 *
 * Public API:
 *   window.AttentionQueue.mount(el)       — attach panel + listeners
 *   window.AttentionQueue.unmount()       — detach
 *   window.AttentionQueue.dismiss(id)     — hide one card (persists per session)
 *   window.AttentionQueue.dismissAll()    — hide every current card
 *   window.AttentionQueue.refresh()       — force re-evaluation
 *
 * Lifecycle rules (see isSessionCurrent):
 *   - Signals are only computed for the teacher's CURRENT class session
 *     (state active/locked; never for an ended session).
 *   - A session that is past its scheduled window AND whose own class's
 *     teams have produced no student signal for SESSION_IDLE_EXPIRY_MS is
 *     treated as abandoned; the queue goes quiet instead of showing
 *     "825 minutes" alerts the next morning. Activity from OTHER classes
 *     never counts as freshness evidence for the session.
 *   - Manual dismissals persist (per teacher × session × alert) across
 *     reloads; a dismissed card does not resurrect. A team that worked again
 *     and then stopped, or a second pause, is a new event with a new card.
 *
 * Signals (see teacher-dashboard/attention-spec.json — copy, actions and
 * ordering all live there). Adding a signal: extend the spec + add an
 * evaluator + (optionally) wire an action handler.
 */
(function () {
    'use strict';

    // Resolve attention-spec.json relative to attention-queue.js's own location
    // so the panel works whether mounted from ar-app/hub.html or
    // ar-app/teacher-dashboard/index.html. The copy alongside the script
    // is the spec — there is no second copy anywhere.
    function specUrl() {
        try {
            var src = document.currentScript && document.currentScript.src;
            if (!src) {
                var s = document.querySelector('script[src*="attention-queue.js"]');
                src = s && s.src;
            }
            if (src) {
                return src.replace(/attention-queue\.js.*$/, 'attention-spec.json');
            }
        } catch (_) {}
        return 'teacher-dashboard/attention-spec.json';
    }

    var POLL_INTERVAL_MS = 20 * 1000;     // re-evaluate every 20 s
    var HEAR_AGAIN_MS = 20 * 1000;        // the connection is back: what was held up arrives first
    // How often to re-read the class's team docs while a lesson is
    // live, so "who has joined" is not frozen at page-load. Well inside
    // SESSION_START_GRACE_MIN below, and slower than the poll because it is a
    // real query rather than a re-evaluation.
    var TEAM_HYDRATE_MS = 60 * 1000;
    var SESSION_START_GRACE_MIN = 8;      // "not-joined" trigger threshold

    // Staleness. Class sessions default to 45 min (hub.html
    // startClassSession) and only ever auto-transition
    // ACTIVE→LOCKED — nothing ends them, so 'marsvet-active-session' can
    // describe a class that finished yesterday. A session is treated as
    // over once it is past its scheduled window (start + autoLock
    // duration) AND no student signal (event / help request / draft /
    // submission) has arrived for SESSION_IDLE_EXPIRY_MS:
    var SESSION_IDLE_EXPIRY_MS = 2 * 60 * 60 * 1000;   // 2 h of silence
    var DEFAULT_SESSION_DURATION_MS = 45 * 60 * 1000;  // hub default

    // Persistent manual dismissals: teacher×session×alert → dismissed-at
    // (ms), stored in localStorage so a dismissed card survives reload.
    // Entries expire after the TTL — far beyond any alertable window —
    // to keep the store from growing forever.
    var DISMISS_STORE_KEY = 'marsvet-attn-dismissed-v1';
    var DISMISS_TTL_MS = 24 * 60 * 60 * 1000;          // 24 h

    var state = {
        mountEl: null,
        spec: null,
        signals: [],
        filter: 'all',                    // all | high | med | low
        dismissed: {},                    // dismissKey -> dismissTimestamp (ms)
        dismissedLoaded: false,           // lazy-load flag for the store
        sessionCurrent: false,            // set by computeSignals each pass
        unsubFns: [],                     // teardown fns
        subscribedSessionId: null,        // sessionId we currently listen on
        subscribedTeamKey: null,          // Team ids the scoped listeners cover
        subscribedUid: null,              // The account they were asked for with
        pollHandle: null,
        langListener: null,
        shownListener: null,
        // See hydrateTeamsIfStale. The rail's idea of who has JOINED a
        // team comes from the local team cache, which nothing refreshes
        // during a lesson.
        lastTeamHydrateAt: 0,
        teamHydrateInFlight: false,
        // The teamDrafts listener's channel keys, and whether its first
        // snapshot has landed (getTeamDrafts).
        draftKeys: null,
        draftsLoaded: false,
        // The events listener: null while none is armed, false once armed
        // until its first snapshot lands, then true. Until then the events
        // cache is empty, and an empty cache reads as "no team has moved":
        // every full team in a session older than ten minutes came up stuck
        // for the moment between mount and the first snapshot (computeSignals,
        // stuckTeams).
        eventsLoaded: null,
        eventsFrom: null,                 // { id, since }: see eventsSince
        // AppState.onClassChange has no way to unsubscribe, so the rail
        // subscribes once per page (mount).
        classChangeHooked: false,
    };

    // ─── Spec + i18n ──────────────────────────────────────────────────────

    function L(obj) {
        if (!obj) return '';
        var lang = currentLang();
        return obj[lang] || obj.en || '';
    }

    // The queue follows the HOST surface's language source, so one surface
    // is never mixed-language. Every teacher page (the hub and the live
    // dashboard) runs the teacher language layer, js/i18n-core.js
    // (MarsI18n), which holds the teacher's choice for all of them; the hub's
    // HubI18n resolves through it too. Without the layer the queue keeps to
    // its host's own source and, with none, to English. It does not read the
    // raw marsvet_language key itself: a page whose chrome did not follow
    // that key showed a Greek "Χρειάζονται προσοχή" panel inside English
    // chrome (the hub, when its Greek was off).
    function currentLang() {
        if (window.MarsI18n && typeof window.MarsI18n.lang === 'function') {
            return window.MarsI18n.lang() === 'el' ? 'el' : 'en';
        }
        if (window.HubI18n && typeof window.HubI18n.getLanguage === 'function') {
            return window.HubI18n.getLanguage();
        }
        if (window.LoginI18n && typeof window.LoginI18n.getLanguage === 'function') {
            return window.LoginI18n.getLanguage();
        }
        return 'en';
    }

    // Resolve a hub-i18n catalogue entry when hub-i18n.js is loaded
    // (hub.html), else fall back to the inline bilingual object — the
    // standalone dashboard page does not ship hub-i18n.js, so the queue
    // must stay bilingual on its own. Reads HubI18n.map directly and
    // resolves through L() so the string uses the same language as the
    // rest of the panel (which, per currentLang(), is the host surface's
    // own language).
    function hubText(key, bilingual) {
        try {
            var entry = window.HubI18n && window.HubI18n.map && window.HubI18n.map[key];
            if (entry) return L(entry);
        } catch (_) {}
        return L(bilingual);
    }

    // User-authored text, which is a different problem from UI chrome.
    //
    // L() answers "what is the given string in the READER's language". That is right
    // for authored chrome, where both sides are always populated, and wrong for
    // something a student typed: they wrote in ONE language and the other side
    // is an empty string. index.html builds a help note as
    //
    //     note: { en: lang === 'en' ? note : '', el: lang === 'el' ? note : '' }
    //
    // so a Greek student produces { en: '', el: 'Δεν καταλαβαίνω…' }. With the
    // queue in English (currentLang above: the teacher's language, English
    // when nothing says otherwise), L() read obj.en, got '', fell back to obj.en
    // again, and rendered BLANK. The teacher saw a help alert with no question
    // attached — the one piece of information the student sent.
    //
    // Content is shown in whatever language it was written in. A reader's
    // language preference cannot translate what someone else typed.
    function contentText(v) {
        if (v == null) return '';
        if (typeof v === 'string') return v.trim();
        if (typeof v !== 'object') return String(v);
        var lang = currentLang();
        var order = [lang, lang === 'en' ? 'el' : 'en'];
        for (var i = 0; i < order.length; i++) {
            var s = v[order[i]];
            if (typeof s === 'string' && s.trim()) return s.trim();
        }
        // Any other populated string field. Defensive on purpose: rendering
        // blank because the shape was unexpected is the entire finding, so an
        // unknown key is better shown than swallowed.
        for (var k in v) {
            if (Object.prototype.hasOwnProperty.call(v, k) &&
                typeof v[k] === 'string' && v[k].trim()) return v[k].trim();
        }
        return '';
    }

    function interpolate(template, tokens) {
        if (!template) return '';
        return String(template).replace(/\{(\w+)\}/g, function (_, key) {
            var v = tokens && tokens[key];
            if (v == null) return '{' + key + '}';
            return (typeof v === 'object') ? L(v) : String(v);
        });
    }

    function loadSpec() {
        if (state.spec) return Promise.resolve(state.spec);
        return fetch(specUrl(), { cache: 'force-cache' })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (data) {
                if (data) state.spec = data;
                return state.spec;
            })
            .catch(function () { return null; });
    }

    // ─── State accessors ──────────────────────────────────────────────────

    function getCurrentSession() {
        // The hub stores the active session in localStorage; cross-page
        // it can also be on window.currentSession. Either works.
        if (typeof window.currentSession !== 'undefined' && window.currentSession) {
            return window.currentSession;
        }
        try {
            var raw = localStorage.getItem('marsvet-active-session');
            return raw ? JSON.parse(raw) : null;
        } catch (_) {
            return null;
        }
    }

    function sessionIsLive(session) {
        if (!session) return false;
        return session.state === 'active' || session.state === 'locked';
    }

    // The clock ends the lesson even when the automatic lock is not saved.
    function timeRanOut(session, now) {
        return sessionIsLive(session) && !!window.AppState &&
            typeof window.AppState.lessonTimeIsUp === 'function' && window.AppState.lessonTimeIsUp(session, now);
    }

    // The class the teacher has open, where the host page keeps one apart
    // from the session's: the hub's My Classes selection (AppState). The
    // live dashboard shows the session's class and selects none, so there
    // it is null and no card says "not the class you have open".
    function openClassName() {
        try {
            var as = window.AppState;
            if (as && typeof as.getSelectedClassName === 'function') {
                return as.getSelectedClassName() || null;
            }
        } catch (_) {}
        return null;
    }

    // A session that is OPEN for student progress. A LOCKED session blocks
    // submissions by design (usually the auto-lock at time-up), so progress
    // signals (not-joined / team-stuck / idle-writer) are suppressed for it —
    // the one actionable card for a locked class is 'not-unlocked'.
    function sessionIsOpen(session, now) {
        return !!session && session.state === 'active' && !timeRanOut(session, now);
    }

    // Is the team in the PAPER arm? Signals derived from AR app
    // telemetry must not be raised against a team that is not in the app; see
    // evalTeamStuck. team.condition is written by team-manager.js as one of its
    // CLASS_CONDITIONS (AR_… / PAPER_…). An unset condition is treated as AR, which is the
    // pre-existing behaviour and the safe direction: a missing arm keeps the
    // signal rather than silencing it.
    function isPaperArmTeam(team) {
        return String((team && team.condition) || '').indexOf('PAPER') === 0;
    }

    // Is the team in the "Same tool" study, whose condition decides the
    // writing help? Its students' app takes no change of it (app.js
    // _applyScaffoldingBump), so no card offers one.
    function isHelpFixedTeam(team) {
        return /_(UN)?SCAFFOLDED$/.test(String((team && team.condition) || ''));
    }

    // Newest student-produced timestamp attributable to the session's OWN
    // class. Used to decide whether an over-schedule session is still
    // genuinely running. Freshness evidence must be scoped to the session
    // under evaluation: the events feed is teacher-wide and the drafts /
    // submissions listeners are collection-wide, so a fresh signal from
    // ANOTHER class's team must not keep an unrelated 13-hour-old locked
    // session's "Unlock now" alert alive. Signals only count when they
    // come from one of the class's teams (matched by team id or code);
    // help requests without a team are still counted because their
    // subscription is already scoped to the session's classCode.
    function latestStudentSignalMs(session, teams) {
        var keys = {};
        (teams || []).forEach(function (t) {
            if (!t) return;
            if (t.id) keys[t.id] = true;
            if (t.code) keys[t.code] = true;
        });
        var latest = 0;
        function bump(ts) { if (ts && ts > latest) latest = ts; }
        caches.recentEvents.forEach(function (e) {
            if (!e.teamId || !keys[e.teamId]) return;
            bump(e.timestamp ? new Date(e.timestamp).getTime() : 0);
        });
        caches.helpRequests.forEach(function (r) {
            if (r.teamId && !keys[r.teamId]) return; // another class's team
            bump(r.createdAtMs);
        });
        caches.submissions.forEach(function (s) {
            if (!s.teamId || !keys[s.teamId]) return;
            bump(s.recordedAtMs); bump(s.finalizedAtMs);
        });
        caches.teamDrafts.forEach(function (d) {
            if (!d.teamKey || !keys[d.teamKey]) return;
            bump(d.updatedAtMs);
        });
        return latest;
    }

    // Staleness gate — the fix for "825 minutes" alerts the next morning.
    // A session is CURRENT (alertable) when:
    //   - it exists and is ACTIVE or LOCKED (never ENDED — the teacher
    //     ending a session is final, alerts must not resurrect for it);
    //   - AND we are within its scheduled window (start → start + autoLock
    //     duration, default 45 min) + SESSION_IDLE_EXPIRY_MS grace,
    //     OR a student signal (event / help request / draft / submission)
    //     FROM THE SESSION'S OWN CLASS arrived within the last
    //     SESSION_IDLE_EXPIRY_MS (lastSignalMs comes from
    //     latestStudentSignalMs(session, teams)) — a class the teacher
    //     runs long stays alertable exactly as long as ITS students keep
    //     doing things, while another class's activity cannot resurrect it.
    function isSessionCurrent(session, lastSignalMs, now) {
        if (!session) return false;
        if (session.state !== 'active' && session.state !== 'locked') return false;
        var startMs = new Date(session.startTime).getTime();
        if (!isFinite(startMs)) return false;
        var durationMs = (typeof session.durationMs === 'number' && session.durationMs > 0)
            ? session.durationMs
            : (session.autoLockAfterMinutes
                ? session.autoLockAfterMinutes * 60 * 1000
                : DEFAULT_SESSION_DURATION_MS);
        var lockedAtMs = session.lockedAtMs ||
            (session.lockedAt ? new Date(session.lockedAt).getTime() : 0);
        var anchor = Math.max(
            startMs + durationMs,
            isFinite(lockedAtMs) ? lockedAtMs : 0,
            lastSignalMs || 0
        );
        return (now - anchor) <= SESSION_IDLE_EXPIRY_MS;
    }

    // Class → spec-id resolution is delegated to the shared AppState helper
    // (js/app-state.js, loaded by both hub.html and the dashboard page).
    // It resolves via the SYNCED cls.specId — reading localStorage
    // marsvet-classes when getClasses() is absent, as on dashboard pages —
    // and returns null (never the raw class name) when unresolvable.
    function getClassSpecId(rawClassName) {
        var classId = (window.AppState && typeof window.AppState.getClassSpecId === 'function')
            ? window.AppState.getClassSpecId(rawClassName)
            : null;
        return classId;
    }

    function getTeams(session) {
        if (!window.TeamManager || !session) return [];
        var classId = getClassSpecId(session.className);
        // Null guard: never query by a null/raw-name classId —
        // getAllTeams(null) would return EVERY class's teams and
        // resurrect cross-class alerts.
        if (!classId) return [];
        try {
            return window.TeamManager.getAllTeams(classId) || [];
        } catch (_) {
            return [];
        }
    }

    function getDb() {
        if (window.db) return window.db;
        try {
            if (window.firebase && firebase.apps && firebase.apps.length) {
                return firebase.firestore();
            }
        } catch (_) {}
        return null;
    }

    /**
     * Every snapshot below must pass through the erasure
     * filter before anything is read out of it.
     *
     * Three of the four collections the module subscribes to are in the
     * right-to-erasure cascade (help-requests, pendingSubmissions, events).
     * MARK tags a withdrawing learner's docs and PURGE deletes them seven days
     * later; for those seven days the docs are still in Firestore, still
     * answering queries. The tag's field name belongs to erasure-filter.js and
     * is deliberately not repeated here — so a withdrawn student's
     * free-text help note stayed on the teacher's attention rail, and their
     * events kept driving the stuck-team signal, for a week after they asked
     * to be gone.
     *
     * client_errors is not in the cascade today. It goes through here anyway:
     * the rule the module obeys is "every read is filtered", which cannot rot
     * when a collection joins the cascade later. The filter is a no-op for
     * docs that carry no tag, so it costs nothing.
     *
     * Fails CLOSED. Both host pages load erasure-filter.js before attention-queue.js
     * and a test pins that ordering, so the fallback is unreachable — but if
     * it ever becomes reachable, an empty rail plus a console error is the
     * failure to have. The alternative is showing the rows of someone who
     * withdrew, which is what the guard exists to stop.
     */
    var warnedNoFilter = false;
    function keepVisible(snap) {
        var docs = (snap && snap.docs) || [];
        var filter = window.MarsErasure;
        if (filter && typeof filter.keep === 'function') return filter.keep(docs);
        if (!warnedNoFilter) {
            warnedNoFilter = true;
            console.error('[AttentionQueue] MarsErasure missing — refusing to ' +
                'render unfiltered Firestore reads');
        }
        return [];
    }

    // ─── Live caches populated by Firestore listeners ─────────────────────

    var caches = {
        helpRequests: [],     // { id, teamId, studentId, note: {en,el}, createdAtMs, seenMs }
        permissionErrors: [], // { id, sessionId, studentId, timestamp }
        recentEvents: [],     // { teamId, eventType, timestamp }  (the lesson so far, eventsSince)
        submissions: [],      // { id, teamId, scenarioId, locationIndex, wordCount, status, finalizedAt }
        teamDrafts: [],       // { id, teamKey, scenarioId, locationIndex, words, text, submitted, wordCount, updatedAtMs }
        // LA session id -> team id (or null) for every session that logged an
        // event through the teacher-scoped events listener. The map is what ties
        // an anonymous client_errors doc back to the teacher's students.
        sessionTeams: {},
        // { id, from, to }: each pause of a lesson that this page has seen.
        // The phones stand on the paused screen meanwhile and no team can do
        // anything, so this time is taken off a silence: at Unlock after six
        // minutes of pause every team came up as stuck, and every Recorder as
        // not writing. Only this time: a short pause does not clear the card
        // of a team that was silent before it.
        pauses: [],
    };

    // ─── Persistent dismissals ────────────────────────────────────────────
    //
    // A manual "×" (or Clear all) must survive a page refresh — the old
    // in-memory map with cooldown resurrection meant dismissed cards came
    // back on every reload. Keys are teacher × session × alert-id, so a
    // dismissal never leaks into another teacher's view on a shared
    // machine, and never suppresses the same alert in a NEW session.

    // The signed-in account's uid: what firestore.rules compare a
    // request's `teacherUid` with.
    function authUid() {
        try {
            var u = window.firebase && firebase.auth && firebase.auth().currentUser;
            return (u && u.uid) || null;
        } catch (_) { return null; }
    }

    function teacherKey() {
        try {
            if (window.MARSVET_TEACHER_SCOPE && window.MARSVET_TEACHER_SCOPE.uid) {
                return window.MARSVET_TEACHER_SCOPE.uid;
            }
            if (window.currentTeacher && window.currentTeacher.uid) {
                return window.currentTeacher.uid;
            }
        } catch (_) {}
        return 'local';
    }

    function dismissKey(alertId) {
        var session = getCurrentSession();
        var sid = (session && session.sessionId) || 'no-session';
        return teacherKey() + '|' + sid + '|' + alertId;
    }

    function loadDismissed() {
        var map = {};
        try {
            var raw = localStorage.getItem(DISMISS_STORE_KEY);
            var parsed = raw ? JSON.parse(raw) : null;
            if (parsed && typeof parsed === 'object') {
                var cutoff = Date.now() - DISMISS_TTL_MS;
                Object.keys(parsed).forEach(function (k) {
                    if (typeof parsed[k] === 'number' && parsed[k] >= cutoff) {
                        map[k] = parsed[k];
                    }
                });
            }
        } catch (_) {}
        return map;
    }

    function saveDismissed() {
        try {
            localStorage.setItem(DISMISS_STORE_KEY, JSON.stringify(state.dismissed));
        } catch (_) {}
    }

    function ensureDismissedLoaded() {
        if (state.dismissedLoaded) return;
        state.dismissed = loadDismissed();
        state.dismissedLoaded = true;
    }

    // Put away by the teacher? A dismissal answers what the card said then. A
    // team that has worked since and stopped again, or a later pause that was
    // forgotten (`sinceMs`, where a signal has one), is news: with one × early
    // in the lesson the rail said nothing of that team until the End.
    function isDismissed(s) {
        var at = state.dismissed[dismissKey(s.id)];
        return !!at && !(s.sinceMs > at);
    }

    // ─── Signal evaluators (one pure fn per signal) ───────────────────────
    //
    // Each evaluator takes (session, teams, now) and returns 0..N signals.
    // A signal is { id, signal, who, priority, tokens, scenario, ago }.
    // The `id` is a stable key per (signal × subject) — used for dedupe
    // and dismissal.
    //
    // `who` names a team by its NAME, falling back to the code only when a
    // team has no name. The Teams tab shows names and no longer shows the
    // MARS-XXXX code (team-manager-ui.js), so a card labelled by code named
    // a team the teacher could not find anywhere else on the screen.

    function evalNotJoined(session, teams, now) {
        // Active sessions only: once the session locks (auto-lock at
        // time-up included) nobody can meaningfully join any more, so an
        // empty slot stops being actionable.
        if (!sessionIsOpen(session, now)) return [];
        var startedAt = new Date(session.startTime).getTime();
        var minutesSinceStart = Math.floor((now - startedAt) / 60000);
        if (minutesSinceStart < SESSION_START_GRACE_MIN) return [];

        var out = [];
        teams.forEach(function (team) {
            // Against the teacher's roster, and the captain's pick for a team
            // without one. A team capped below its roster reported `missing <= 0`,
            // so the student who could not get in never raised a card — the one
            // signal that would have surfaced the lockout to the teacher. And
            // a team that had lost a student for good was reported as not
            // complete in every lesson, by the size it was formed with.
            var rosterLen = (team.roster && team.roster.length) || 0;
            // The guard here is not `!team.isConfigured || !team.maxSize`:
            // both of those are set by the FIRST STUDENT TO JOIN
            // (team-manager.js sets captainId/maxSize/isConfigured together on
            // that join, and clears them again when the last member leaves). So
            // a team NOBODY managed to join is unconfigured by definition and
            // would return here before the capacity check runs. The one team
            // in the room in the most trouble, the four students who cannot
            // get in at all, would be the one team the panel never mentions.
            //
            // A team the teacher has rostered is knowable even with zero
            // members: the roster is the capacity. Only a team that is both
            // unconfigured AND unrostered has nothing to report.
            var capacity = rosterLen || team.maxSize || 0;
            if (!capacity) return;
            var joined = team.members ? team.members.length : 0;
            var missing = capacity - joined;
            if (missing <= 0) return;
            out.push({
                id: 'not-joined:' + team.id,
                signal: 'not-joined',
                priority: 'high',
                who: team.name || team.code,
                tokens: { minutes: String(minutesSinceStart), joined: String(joined), total: String(capacity) },
                // One student away: the others are at work, so the card must
                // not say that the team hasn't joined.
                some: joined > 0,
                scenario: { en: 'session setup', el: 'ρύθμιση μαθήματος' },
                agoMin: minutesSinceStart,
                meta: { teamId: team.id, missingSlots: missing },
            });
        });
        return out;
    }

    // A team's events and drafts carry its doc id, or its code from a phone
    // that never found the doc.
    function isTeamKey(team, key) {
        return !!key && (key === team.id || (!!team.code &&
            (key === team.code || key === 'code_' + String(team.code).trim().toUpperCase())));
    }

    // The number of stations of a ready-made story; 0 for a story of the
    // teacher's own, which the page does not hold.
    function storyStations(scenarioId) {
        var data = window.SCENARIOS_DATA || {};
        for (var sector in data) {
            var hit = ((data[sector] && data[sector].scenarios) || [])
                .filter(function (s) { return s && s.id === scenarioId; })[0];
            if (hit) return (hit.locations || []).length;
        }
        return 0;
    }

    // Has the team finished the lesson's story? It has sent the report of
    // every station, or its phones logged the end of the story, which the
    // student app opens only once every report is sent (a story of the
    // teacher's own may have any number of stations). A draft written after
    // that is work again: the Recorder pressed Undo.
    function hasFinished(session, team) {
        var startMs = new Date(session.startTime).getTime();
        function mine(key) { return isTeamKey(team, key); }
        var sent = {}, openMs = 0;
        caches.teamDrafts.forEach(function (d) {
            if (!mine(d.teamKey) || !(d.updatedAtMs >= startMs)) return;
            if (d.submitted) sent[d.locationIndex] = true;
            else openMs = Math.max(openMs, d.updatedAtMs);
        });
        var stations = storyStations(session.scenarioId);
        if (stations && Object.keys(sent).length >= stations) return true;
        return caches.recentEvents.some(function (e) {
            if (e.eventType !== 'scenario_completion' || !mine(e.teamId)) return false;
            var at = new Date(e.timestamp).getTime();
            return at >= startMs && at >= openMs;
        });
    }

    // The teams the two rules about work that stalls are asked about: one that
    // has finished opens, shares and writes nothing more, and needs no help.
    function teamsAtWork(session, teams) {
        return teams.filter(function (team) { return !hasFinished(session, team); });
    }

    function evalTeamStuck(session, teams, now) {
        // Active sessions only: a locked session cannot advance by design,
        // and the 'not-unlocked' card already owns that condition.
        if (!sessionIsOpen(session, now)) return [];
        // A team is stuck when NOTHING has come from it for a while: no
        // event of any kind (a clue opened, a piece shared, a station
        // entered), no change to its Recorder's draft, no help request, no
        // report. The rule does not time the team at its station (no new
        // location for 10 minutes and no scene tap for 5): a team reading,
        // sharing and writing at one station, as every station asks, would be
        // flagged as stuck. Activity counts
        // from the session's start: an earlier lesson's draft is not work.
        var IDLE_MIN = 5;
        var NEVER_STARTED_MIN = 10;
        var startMs = new Date(session.startTime).getTime();
        var last = {};
        function bump(key, ts) {
            if (!key || !ts || !isFinite(ts) || ts < startMs) return;
            if (!last[key] || ts > last[key]) last[key] = ts;
        }
        (caches.recentEvents || []).forEach(function (e) {
            bump(e.teamId, e.timestamp ? new Date(e.timestamp).getTime() : 0);
        });
        // The open draft: a sent report counts through its submission and
        // its event (a draft marked sent also stands for a station left).
        (caches.teamDrafts || []).forEach(function (d) { if (!d.submitted) bump(d.teamKey, d.updatedAtMs); });
        (caches.helpRequests || []).forEach(function (r) {
            bump(r.teamId, r.createdAtMs);
        });
        (caches.submissions || []).forEach(function (sub) {
            bump(sub.teamId, sub.recordedAtMs);
            bump(sub.teamId, sub.finalizedAtMs);
        });

        var out = [];
        teams.forEach(function (team) {
            if (!team.members || team.members.length === 0) return;
            // A PAPER-arm team is not in the app and logs nothing the rule
            // reads, so it would be flagged all lesson: an attention bias by
            // study arm, on one of the study's two independent variables.
            if (isPaperArmTeam(team)) return;
            var seen = Math.max(last[team.id] || 0, (team.code && last[team.code]) || 0,
                (team.code && last['code_' + String(team.code).trim().toUpperCase()]) || 0);
            var missing = ((team.roster && team.roster.length) || team.maxSize || 0) - team.members.length;
            // A team with empty slots that has done nothing at all hasn't
            // started: the 'not-joined' card's condition, not this one.
            if (!seen && missing > 0) return;
            // A team that joined and never did anything is timed from the
            // session's start, and given longer to begin.
            var since = seen || startMs;
            var silentMs = (caches.pauses || []).reduce(function (ms, p) {
                return p.id === session.sessionId ? ms - Math.max(0, p.to - Math.max(p.from, since)) : ms;
            }, now - since);
            var idleMin = Math.floor(silentMs / 60000);
            if (!isFinite(idleMin) || idleMin < (seen ? IDLE_MIN : NEVER_STARTED_MIN)) return;
            out.push({
                id: 'team-stuck:' + team.id,
                signal: 'team-stuck',
                priority: 'med',
                who: team.name || team.code,
                tokens: { minutes: String(idleMin) },
                agoMin: idleMin,
                sinceMs: since,
                meta: { teamId: team.id },
            });
        });
        return out;
    }

    var IDLE_WRITER_THRESHOLD_MIN = 5;

    function evalIdleWriter(session, teams, now) {
        // Active sessions only — a locked session blocks submitting, so
        // nudging the Recorder to keep typing would contradict the lock.
        if (!sessionIsOpen(session, now)) return [];
        // The Recorder's live draft (teamDrafts) updates every few seconds
        // while they type (app.js _publishDraft: a 2.5 s pause, at most 10 s
        // apart) and is overwritten with submitted:true on submission —
        // it is the real "is anyone typing?" signal. (The evaluator used
        // to watch pendingSubmissions, but a 'pending' doc there is a
        // 30-second undo window, not writing activity — any doc old enough
        // to trip the 5-min threshold was an orphan from a crashed client,
        // so the card mislabelled a commit failure as an idle Recorder.)
        var startMs = new Date(session.startTime).getTime();
        var out = [];
        caches.teamDrafts.forEach(function (d) {
            if (d.submitted) return;
            if (!d.updatedAtMs || d.updatedAtMs < startMs) return; // earlier session's draft
            // The draft channel keys on team id, falling back to 'code_' and
            // the team code — match either, and skip drafts from teams outside
            // the class.
            var team = teams.filter(function (t) {
                return t.id === d.teamKey || t.code === d.teamKey ||
                    (!!t.code && d.teamKey === 'code_' + String(t.code).trim().toUpperCase());
            })[0];
            if (!team) return;
            var since = d.updatedAtMs;
            var silentMs = (caches.pauses || []).reduce(function (ms, p) {
                return p.id === session.sessionId ? ms - Math.max(0, p.to - Math.max(p.from, since)) : ms;
            }, now - since);
            var idleMin = Math.floor(silentMs / 60000);
            if (idleMin < IDLE_WRITER_THRESHOLD_MIN) return;
            // What the team typed, as its card on the live page counts it
            // ("Drafting · 6 words"): the text of a template holds some 140
            // printed words as well. Counted when the snapshot was cached (see
            // the teamDrafts subscription); a row without the count falls back.
            var wordCount = (typeof d.typedWords === 'number') ? d.typedWords
                : (typeof d.words === 'number') ? d.words
                : (d.text ? String(d.text).trim().split(/\s+/).filter(Boolean).length : 0);
            var meta = { teamId: team.id, draftId: d.id };
            if (isHelpFixedTeam(team)) meta.helpFixed = true;
            out.push({
                id: 'idle-writer:' + d.id,
                signal: 'idle-writer',
                priority: 'med',
                // The role in the reader's language (as ROLE_NAMES below).
                who: (team.name || team.code) + ' · ' +
                    ((typeof currentLang === 'function' && currentLang() === 'el') ? 'Καταγραφέας' : 'Recorder'),
                tokens: { minutes: String(idleMin), wordCount: String(wordCount) },
                agoMin: idleMin,
                meta: meta,
            });
        });
        return out;
    }

    // Role names for the collab-dropping card, in both languages.
    var ROLE_NAMES = {
        navigator: { en: 'Navigator', el: 'Πλοηγός' },
        narrator: { en: 'Narrator', el: 'Αφηγητής' },
        recorder: { en: 'Recorder', el: 'Καταγραφέας' },
        critic: { en: 'Critic', el: 'Κριτικός' },
    };

    // A team whose collaboration is DROPPING: a role that took part earlier
    // in the session has logged nothing for a full window while its
    // teammates kept contributing. The rule, its window and its floor live
    // in js/collab-trend.js, which the live dashboard's per-team alert reads
    // too, so the rail and the card cannot disagree about a team. Same
    // gates as team-stuck: an ACTIVE session only (a locked one cannot
    // collaborate by design), and never a PAPER-arm team, which logs no app
    // telemetry and would read as silent all lesson — an attention bias by
    // study arm. No rule loaded means no card, not a guess.
    function evalCollabDropping(session, teams, now) {
        if (!sessionIsOpen(session, now)) return [];
        var CTr = window.MARSVET_CollabTrend;
        if (!CTr || typeof CTr.assess !== 'function') return [];
        var sinceMs = new Date(session.startTime).getTime();
        if (!isFinite(sinceMs)) return [];
        var byTeam = {};
        caches.recentEvents.forEach(function (e) {
            if (!e.teamId || !e.role) return;
            (byTeam[e.teamId] = byTeam[e.teamId] || []).push({
                role: e.role,
                eventType: e.eventType,
                tsMs: new Date(e.timestamp).getTime(),
            });
        });
        var out = [];
        teams.forEach(function (team) {
            if (!team || isPaperArmTeam(team)) return;
            var evs = (byTeam[team.id] || []).concat(
                (team.code && team.code !== team.id) ? (byTeam[team.code] || []) : []);
            if (!evs.length) return;
            var r = CTr.assess(evs, { sinceMs: sinceMs, now: now });
            if (!r || !r.dropping) return;
            // Authored chrome, so resolved in the reader's language here and
            // handed to interpolate as a string, as help-requested's
            // placeholder is.
            var roles = r.quietRoles.map(function (role) {
                return L(ROLE_NAMES[role] || { en: role, el: role });
            }).join(', ');
            out.push({
                id: 'collab-dropping:' + team.id,
                signal: 'collab-dropping',
                priority: 'low',
                who: team.name || team.code,
                tokens: { minutes: String(r.quietMin), roles: roles },
                agoMin: r.quietMin,
                meta: { teamId: team.id, quietRoles: r.quietRoles },
            });
        });
        return out;
    }

    // client_errors docs carry the anonymous LA session id and the uid of the
    // teacher whose class the device joined (the read is scoped by it), but
    // no class or team. A report is attributed here: its session id must have
    // logged an event through the teacher-scoped events listener, and when
    // that event named a team the team must be one of the class's. A
    // report nobody in the teacher's classes could have filed is dropped
    // rather than shown as a HIGH card for a student who is not in the room.
    function evalPermissionDenied(session, teams, now) {
        if (!session) return [];
        var sessionStart = new Date(session.startTime).getTime();
        var keys = {};
        (teams || []).forEach(function (t) {
            if (!t) return;
            if (t.id) keys[t.id] = true;
            if (t.code) keys[t.code] = true;
        });
        var out = [];
        caches.permissionErrors.forEach(function (err) {
            var ts = err.timestampMs || (err.timestamp && new Date(err.timestamp).getTime());
            if (!ts || ts < sessionStart) return;
            if (!err.studentId ||
                !Object.prototype.hasOwnProperty.call(caches.sessionTeams, err.studentId)) return;
            var teamId = caches.sessionTeams[err.studentId] || null;
            if (teamId && !keys[teamId]) return; // another class of the same teacher
            var agoMin = Math.max(1, Math.floor((now - ts) / 60000));
            out.push({
                id: 'permission-denied:' + (err.studentId || err.id),
                signal: 'permission-denied',
                priority: 'high',
                who: err.studentId || 'student',
                tokens: {},
                agoMin: agoMin,
                // teamId lets 'send-fix-link' address that one team instead
                // of every joined team in the class.
                meta: { errorId: err.id, teamId: teamId },
            });
        });
        return out;
    }

    function evalHelpRequested(session, teams, now) {
        if (!session) return [];
        var sessionStart = new Date(session.startTime).getTime();
        var out = [];
        caches.helpRequests.forEach(function (req) {
            var ts = req.createdAtMs;
            if (!ts) return;
            // A time from before the lesson is a fast clock on this computer:
            // the listener asks by the class code, which is new in every
            // lesson. Left out, the request was never shown, while the student
            // read that the teacher had been told.
            var agoMin = Math.max(1, Math.floor((now - Math.max(ts, sessionStart)) / 60000));
            var team = teams.filter(function (t) { return t.id === req.teamId; })[0];
            out.push({
                id: 'help-requested:' + req.id,
                signal: 'help-requested',
                priority: 'high',
                // A role the student's device names is worded in Greek on a
                // Greek page; anything else is shown as it came.
                who: (team ? (team.name || team.code) + ' · ' : '') + (req.role
                    ? ((typeof currentLang === 'function' && currentLang() === 'el' && typeof ROLE_NAMES !== 'undefined' &&
                        ROLE_NAMES[String(req.role).toLowerCase()])
                        ? ROLE_NAMES[String(req.role).toLowerCase()].el : req.role)
                    : (req.studentId || L({ en: 'student', el: 'μαθητής' }))),
                // The note resolves as CONTENT (show what was written),
                // the "no note" placeholder as CHROME (show it in the reader's
                // language). Resolved to a string here so interpolate does not
                // put it back through L().
                tokens: {
                    minutes: String(agoMin),
                    note: contentText(req.note) || L({ en: '(no note)', el: '(χωρίς σημείωση)' }),
                },
                agoMin: agoMin,
                meta: { requestId: req.id, teamId: req.teamId },
            });
        });
        return out;
    }

    function evalSubmissionFlagged(session, teams, now) {
        if (!session) return [];
        // Recommended bands match the writing-task-timer defaults: 60..250
        // words of free writing sit in the "expected" range; outside that is
        // flagged.
        var MIN_WORDS = 60;
        var MAX_WORDS = 250;
        var sessionStart = new Date(session.startTime).getTime();
        var out = [];
        caches.submissions.forEach(function (sub) {
            if (sub.status !== 'final') return;
            // The pendingSubmissions listener is collection-wide and final
            // docs persist forever, so scope to the CURRENT session's window and
            // the CURRENT class's teams — otherwise last week's submissions (or
            // another class's) would sit flagged in the queue indefinitely.
            var ts = sub.finalizedAtMs ||
                (sub.finalizedAt && new Date(sub.finalizedAt).getTime());
            if (!ts || ts < sessionStart) return;
            var team = teams.filter(function (t) { return t.id === sub.teamId; })[0];
            if (!team) return;
            var w = sub.wordCount || 0;
            var reason = null;
            // Worded at render time in the reader's language (interpolate
            // resolves a {en, el} token through L).
            // A form has no word target, as in the student's own review before
            // sending (app.js): its blanks are short, and all twelve filled in
            // read "low word count (25)". What it can lack is a blank.
            var form = caches.teamDrafts.filter(function (d) { return d.id === sub.id && d.blanks; })[0];
            if (form && form.filled < form.blanks) reason = {
                en: 'blanks filled: ' + form.filled + ' of ' + form.blanks,
                el: 'συμπληρωμένα κενά: ' + form.filled + ' από ' + form.blanks,
            };
            else if (!form && w < MIN_WORDS) reason = { en: 'low word count (' + w + ')', el: 'λίγες λέξεις (' + w + ')' };
            else if (w > MAX_WORDS) reason = { en: 'unusually long (' + w + ' words)', el: 'ασυνήθιστα μεγάλη (' + w + ' λέξεις)' };
            if (!reason) return;
            out.push({
                id: 'submission-flagged:' + sub.id,
                signal: 'submission-flagged',
                priority: 'low',
                who: team.name || team.code,
                tokens: { reason: reason, time: (typeof window !== 'undefined' && window.MarsI18n && typeof window.MarsI18n.formatTime === 'function')
                    ? window.MarsI18n.formatTime(ts, { hour: 'numeric', minute: '2-digit', second: '2-digit' })
                    : new Date(ts).toLocaleTimeString() },
                agoMin: Math.max(1, Math.floor((now - ts) / 60000)),
                meta: { submissionId: sub.id, teamId: sub.teamId },
            });
        });
        return out;
    }

    // Minutes a session must sit LOCKED before we surface "students can't
    // submit". Short enough to catch a forgotten lock, long enough to
    // not nag during a brief intentional lock.
    var NOT_UNLOCKED_THRESHOLD_MIN = 3;

    function evalNotUnlocked(session, teams, now) {
        if (!session) return [];
        // Re-keyed (was a dead read of window.MarsvetClassCalendar, which
        // nothing ever produced). The app has no per-day unlock calendar —
        // only the live session's lock state. A LOCKED session blocks every
        // student from submitting their report (see hub.html
        // lock/unlockClassSession), so a pause the teacher forgot is
        // exactly the "class can't proceed" condition the not-unlocked signal is for.
        // The lock at the end of the lesson's time is no pause: Unlock would
        // tell the teacher that students can send again, and none could.
        if (session.state !== 'locked' || timeRanOut(session, now)) return [];
        var lockedAtMs = session.lockedAtMs ||
            (session.lockedAt && new Date(session.lockedAt).getTime());
        if (!lockedAtMs) return [];
        var minsLocked = Math.floor((now - lockedAtMs) / 60000);
        if (minsLocked < NOT_UNLOCKED_THRESHOLD_MIN) return [];
        var key = session.className + ':' + (session.scenarioId || '');
        return [{
            id: 'not-unlocked:' + key,
            signal: 'not-unlocked',
            priority: 'high',
            who: session.className,
            tokens: { scenario: session.scenarioId || '', minutes: String(minsLocked) },
            agoMin: minsLocked,
            sinceMs: lockedAtMs,
            meta: { scenarioId: session.scenarioId || '', className: session.className, sessionId: session.sessionId, lockedAt: session.lockedAt },
        }];
    }

    var EVALUATORS = [
        evalNotJoined,
        evalTeamStuck,
        evalIdleWriter,
        evalCollabDropping,
        evalPermissionDenied,
        evalHelpRequested,
        evalSubmissionFlagged,
        evalNotUnlocked,
    ];

    // ─── Aggregation, ordering, dismissal ─────────────────────────────────

    // js/connection-watch.js. Without a connection nothing comes from any team,
    // and the rules would name them all as stuck. The cards stay as they were.
    function offlineSince() {
        var c = (typeof window !== 'undefined' && window.MARSVET_Connection) || null;
        return (c && c.offlineSince) || null;
    }
    function refusedSince() {
        var c = (typeof window !== 'undefined' && window.MARSVET_Connection) || null;
        return (c && c.refusedSince) || null;
    }
    function cannotHear() {
        var c = (typeof window !== 'undefined' && window.MARSVET_Connection) || null;
        return !!(c && (c.offlineSince || (c.backAt && Date.now() - c.backAt < HEAR_AGAIN_MS)));
    }

    // The rules that wait, by the card each raises, while the database refuses
    // the page what shows a team at work: its silence says nothing then, and
    // their cards stay as they were. The other rules go on, a request for help
    // above all.
    function waitingRules() {
        var c = (typeof window !== 'undefined' && window.MARSVET_Connection) || null;
        if (!c || !c.refused || !c.refused(['events', 'teamDrafts', 'pendingSubmissions'])) return {};
        var rules = { 'team-stuck': evalTeamStuck, 'idle-writer': evalIdleWriter, 'collab-dropping': evalCollabDropping };
        // With the day's limit reached the teams are not read again either
        // (hydrateTeamsIfStale), so who has joined is not known.
        if (c.limitReached) rules['not-joined'] = evalNotJoined;
        return rules;
    }

    // Listen, and ask again after a refusal (js/connection-watch.js). Not
    // before the sign-in is back: that refusal is right, and syncSubscriptions
    // asks again with the account.
    function listen(news, query, next, untold) {
        function warn(err) { console.warn('[AttentionQueue] ' + news + ' listener:', err); }
        var c = window.MARSVET_Connection;
        if (!c || !c.listen || !authUid()) return query.onSnapshot(next, warn);
        return c.listen(query, next, { news: untold ? null : news, refused: warn });
    }

    // The pauses of the lesson: the one that runs, and those that are over,
    // which its record keeps (js/app-state.js changeLesson). A page loaded
    // after a pause would otherwise count it as silence.
    function notePauses(session, now) {
        if (!session) return;
        function note(from, to) {
            var held = caches.pauses.filter(function (p) {
                return p.id === session.sessionId && p.from === from;
            })[0];
            if (held) held.to = to;
            else caches.pauses.push({ id: session.sessionId, from: from, to: to });
        }
        (Array.isArray(session.pauses) ? session.pauses : []).forEach(function (p) {
            var from = Date.parse(p && p.from), to = Math.min(Date.parse(p && p.to), now);
            if (to > from) note(from, to);
        });
        if (session.state === 'locked') {
            note(Math.min(session.lockedAtMs || Date.parse(session.lockedAt || '') || now, now), now);
        }
    }

    function computeSignals() {
        ensureDismissedLoaded();
        var session = getCurrentSession();
        var now = Date.now();
        notePauses(session, now);
        if (cannotHear()) {
            state.signals = state.signals.filter(function (s) { return !isDismissed(s); });
            // A lesson started, or a page opened, without a connection: the
            // rail has not judged it yet, and said that no lesson was running.
            if (!state.sessionCurrent) state.sessionCurrent = isSessionCurrent(session, 0, now);
            return;
        }

        var teams = getTeams(session);

        // Staleness gate first: a session the teacher ended, or one whose
        // OWN class has been silent past its window, produces NO signals
        // at all — whatever the evaluators would say about its frozen
        // state, and whatever other classes' students are doing.
        state.sessionCurrent = isSessionCurrent(
            session, latestStudentSignalMs(session, teams), now);
        if (!state.sessionCurrent || timeRanOut(session, now)) {
            state.signals = [];
            return;
        }
        var waiting = waitingRules();
        var all = state.signals.filter(function (s) { return waiting[s.signal]; });
        var atWork = teamsAtWork(session, teams);
        EVALUATORS.forEach(function (fn) {
            if (Object.keys(waiting).some(function (card) { return waiting[card] === fn; })) return;
            // No reading of the events yet, so no team-stuck card: the rule
            // reads an empty cache as nobody having moved (state.eventsLoaded).
            if (fn === evalTeamStuck && state.eventsLoaded === false) return;
            try {
                var sigs = fn(session, (fn === evalTeamStuck || fn === evalCollabDropping) ? atWork : teams, now);
                if (sigs && sigs.length) all = all.concat(sigs);
            } catch (e) {
                console.warn('[AttentionQueue] evaluator threw:', e);
            }
        });

        // Drop manually dismissed cards. Dismissals persist for the rest of
        // the session (and across reloads) — no cooldown resurrection — or
        // until the same thing happens anew (isDismissed).
        var filtered = all.filter(function (s) { return !isDismissed(s); });

        // Sort by spec.ordering, then most-recent first within each tier.
        var spec = state.spec;
        var ordering = (spec && spec.ordering) || [];
        var rank = {};
        ordering.forEach(function (slug, i) { rank[slug] = i; });
        filtered.sort(function (a, b) {
            var ra = rank[a.signal] == null ? 99 : rank[a.signal];
            var rb = rank[b.signal] == null ? 99 : rank[b.signal];
            if (ra !== rb) return ra - rb;
            return (b.tokens && parseInt(b.tokens.minutes, 10) || 0) -
                   (a.tokens && parseInt(a.tokens.minutes, 10) || 0);
        });

        state.signals = filtered;
    }

    // ─── Rendering ────────────────────────────────────────────────────────

    var ICON_FOR = {
        'not-joined':        'user-plus',
        'team-stuck':        'map-pin',
        'idle-writer':       'pen-line',
        'collab-dropping':   'users',
        'permission-denied': 'shield-alert',
        'help-requested':    'hand',
        'submission-flagged':'triangle-alert',
        'not-unlocked':      'lock',
    };

    function escapeHtml(s) {
        return MV.html.escape(s);
    }

    // Render minutes-ago at display time (language can change between
    // evaluator passes) and in hours+minutes once it grows past an hour —
    // "13 h 45 min" scans better than "825 min".
    function formatAgo(min, lang) {
        min = Math.max(0, Math.floor(min || 0));
        var minUnit = lang === 'el' ? ' λεπ.' : ' min';
        if (min < 60) return min + minUnit;
        var h = Math.floor(min / 60);
        var m = min % 60;
        var hUnit = lang === 'el' ? ' ώ.' : ' h';
        return m ? (h + hUnit + ' ' + m + minUnit) : (h + hUnit);
    }

    function renderEmpty(lang, live, hiddenByFilter, silence) {
        // Two different kinds of calm: "class is running and nobody needs
        // help" vs "there is no running class" (no session, session ended,
        // or session idle past the staleness window).
        var title, body;
        // And a third state that is not calm at all. The panel keyed
        // its empty state on the FILTERED count, so a teacher who had tapped
        // High and left it there (the control has no reset and persists for
        // the life of the page) was told "No current alerts - nothing
        // needs attention right now" while medium and low cards sat behind the
        // filter. The one surface whose job is to say who needs help was
        // actively reporting the opposite.
        if (hiddenByFilter > 0) {
            title = lang === 'el' ? 'Καμία ειδοποίηση σε αυτό το φίλτρο'
                                  : 'No alerts at the selected urgency';
            body = lang === 'el'
                ? (hiddenByFilter === 1
                    ? '1 ειδοποίηση είναι κρυμμένη από το φίλτρο. Επιλέξτε «Όλα» για να τη δείτε.'
                    : hiddenByFilter + ' ειδοποιήσεις είναι κρυμμένες από το φίλτρο. Επιλέξτε «Όλα» για να τις δείτε.')
                : hiddenByFilter + ' alert' + (hiddenByFilter === 1 ? ' is' : 's are')
                  + ' hidden by the current filter. Choose "All" to see them.';
        } else if (silence === 'offline') {
            title = lang === 'el' ? 'Δεν έρχονται νέα από τις ομάδες' : 'No news from the teams';
            body = lang === 'el'
                ? 'Η σελίδα έχασε τη σύνδεση και συνεχίζει μόνη της μόλις επιστρέψει. Ως τότε, κοιτάξτε τις ομάδες στην τάξη.'
                : 'The page has lost its connection and goes on by itself when it is back. Until then, look at the teams in the classroom.';
        } else if (silence === 'refused') {
            title = lang === 'el' ? 'Δεν έρχονται νέα από τις ομάδες' : 'No news from the teams';
            body = window.MARSVET_Connection.limitReached
                ? (lang === 'el'
                    ? 'Η εφαρμογή έφτασε το όριό της για σήμερα. Λειτουργεί ξανά από τις 10:00 το πρωί, και η σελίδα ξαναδοκιμάζει μόνη της. Ως τότε, κοιτάξτε τις ομάδες στην τάξη.'
                    : 'The app has reached its limit for today. It works again at 10:00 in the morning, Greek time, and the page keeps trying by itself. Until then, look at the teams in the classroom.')
                : (lang === 'el'
                    ? 'Η βάση δεδομένων δεν απαντά σε αυτή τη σελίδα, και η σελίδα ξαναδοκιμάζει μόνη της. Ως τότε, κοιτάξτε τις ομάδες στην τάξη.'
                    : 'The database does not answer this page, and the page keeps trying by itself. Until then, look at the teams in the classroom.');
        } else if (silence === 'over') {
            title = lang === 'el' ? 'Ο χρόνος τελείωσε' : 'Time is up';
            body = lang === 'el'
                ? 'Η εφαρμογή προσπαθεί να στείλει τις ημιτελείς αναφορές. Ελέγξτε ποιες λάβατε και μετά κλείστε το μάθημα.'
                : 'The app tries to send unfinished reports. Check which reports you received, then end the session.';
        } else if (live) {
            title = lang === 'el' ? 'Δεν υπάρχουν ενεργές ειδοποιήσεις' : 'No current alerts';
            body = lang === 'el'
                ? 'Συνεχίστε να παρακολουθείτε τις ομάδες όσο δουλεύουν. Οι ειδοποιήσεις που έχετε κλείσει δεν εμφανίζονται.'
                : 'Keep checking on the teams as they work. Dismissed alerts are hidden.';
        } else {
            title = lang === 'el' ? 'Κανένα μάθημα σε εξέλιξη' : 'No active session';
            body = lang === 'el'
                ? 'Οι ειδοποιήσεις εμφανίζονται εδώ όσο γίνεται μάθημα.'
                : 'Alerts appear here while a class session is running.';
        }
        return '' +
            '<div class="attn-card-empty">' +
                '<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                    '<path d="M12 22q7-3 9-9V5l-9-3-9 3v8q2 6 9 9Z"/>' +
                    '<path d="m9 12 2 2 4-4"/>' +
                '</svg>' +
                '<h4>' + escapeHtml(title) + '</h4>' +
                '<p>' + escapeHtml(body) + '</p>' +
            '</div>';
    }

    /**
     * The rail could not load its signal definitions.
     *
     * Deliberately NOT styled as the calm .attn-card-empty shield: that mark
     * means "checked, all clear", and the failure card is the opposite. It says the check
     * did not happen, and offers the one action that fixes a failed fetch.
     */
    function renderSpecFailure() {
        if (!state.mountEl) return;
        var lang = currentLang();
        var title = lang === 'el' ? 'Οι ειδοποιήσεις δεν φορτώθηκαν' : 'Alerts could not load';
        var body = lang === 'el'
            ? 'Αυτός ο πίνακας ΔΕΝ ελέγχει αυτή τη στιγμή τους μαθητές σας. Ανανεώστε τη σελίδα — αν συνεχιστεί, ελέγξτε τη σύνδεσή σας.'
            : 'The alerts panel is NOT currently checking on your students. Reload the page — if it persists, check your connection.';
        state.mountEl.innerHTML = '' +
            '<div class="attn-card-empty attn-card-failed" role="alert">' +
                '<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                    '<path d="M10.3 3.3 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.3a2 2 0 0 0-3.4 0Z"/>' +
                    '<path d="M12 9v4"/><path d="M12 17h.01"/>' +
                '</svg>' +
                '<h4>' + escapeHtml(title) + '</h4>' +
                '<p>' + escapeHtml(body) + '</p>' +
            '</div>';
    }

    // The testing class keeps its stored name in every language; on screen it
    // goes by one in the teacher's own (dashboard.js _shownClassName).
    function shownClass(name) {
        return name === 'Default Class' ? L({ en: 'Default Class', el: 'Δοκιμαστική τάξη' }) : name;
    }

    /**
     * The line that says which class a card is about.
     *
     * Every signal is scoped to the session's class, but no card said so.
     * The hub keeps one class open in My Classes while a lesson can be
     * running in another, and with Demo · HVAC & Refrigeration open the rail
     * showed "Team C stuck at the same location" for a team of Demo · Tourism
     * & Hospitality, a team the open class does not have. The not-unlocked card is headed by the class
     * itself, so it only says when the class is not the open one.
     *
     * `where` is { className, otherClass } from render().
     */
    function classLineHtml(item, where) {
        if (!where || !where.className) return '';
        var parts = [];
        if (item.who !== where.className) {
            parts.push(L({ en: 'Class: ', el: 'Τάξη: ' }) + shownClass(where.className));
        }
        if (where.otherClass) {
            // Greek awaits a native speaker's review.
            parts.push(parts.length
                ? L({ en: 'not the class you have open', el: 'όχι η τάξη που έχετε ανοιχτή' })
                : L({ en: 'Not the class you have open', el: 'Όχι η τάξη που έχετε ανοιχτή' }));
        }
        if (!parts.length) return '';
        return '<p class="attn-class' + (where.otherClass ? ' attn-class--other' : '') + '">' +
            escapeHtml(parts.join(' — ')) + '</p>';
    }

    function renderCard(item, where) {
        var spec = state.spec && state.spec.signals[item.signal];
        if (!spec) return '';
        var lang = currentLang();
        var headline = L((item.some && spec.headlineSome) || spec.headline);
        var detail = interpolate(L(spec.detail), item.tokens || {});
        var ago = (item.agoMin != null) ? formatAgo(item.agoMin, lang) : (item.ago || '');
        var dismissLabel = hubText('hub.attn.dismiss', {
            en: 'Hide the alert', el: 'Απόκρυψη αυτής της ειδοποίησης',
        });
        var actions = (spec.actions || []).filter(function (a) {
            // add-scaffolding, or its old id from a cached spec
            return !(item.meta && item.meta.helpFixed && /-scaffolding$/.test(a.id));
        }).map(function (a) {
            return '<button class="attn-action ' + escapeHtml(a.kind) + '" type="button" ' +
                'data-attn-action="' + escapeHtml(a.id) + '" data-attn-id="' + escapeHtml(item.id) + '">' +
                escapeHtml(L(a.label)) + '</button>';
        }).join('');

        return '' +
            '<li class="attn-card" data-priority="' + escapeHtml(spec.priority) +
                '" data-signal="' + escapeHtml(item.signal) + '" data-attn-id="' + escapeHtml(item.id) + '">' +
                '<div class="attn-icon"><i data-lucide="' +
                    escapeHtml(ICON_FOR[item.signal] || 'circle') + '"></i></div>' +
                '<div class="attn-body">' +
                    '<div class="attn-headline">' +
                        '<span class="who">' + escapeHtml(shownClass(item.who || '')) + '</span>' +
                        '<span class="what">' + escapeHtml(headline) + '</span>' +
                    '</div>' +
                    '<p class="attn-detail">' + escapeHtml(detail) + '</p>' +
                    classLineHtml(item, where) +
                    '<div class="attn-meta">' +
                        '<time>' + escapeHtml(ago) + '</time>' +
                        (item.scenario
                            ? '<span class="sep"></span><span class="scenario">' + escapeHtml(L(item.scenario)) + '</span>'
                            : '') +
                    '</div>' +
                '</div>' +
                '<div class="attn-actions">' + actions + '</div>' +
                '<button class="attn-dismiss" type="button" aria-label="' + escapeHtml(dismissLabel) +
                    '" title="' + escapeHtml(dismissLabel) + '" data-attn-dismiss="' + escapeHtml(item.id) + '">' +
                    '<i data-lucide="x" style="width:14px; height:14px;"></i>' +
                '</button>' +
            '</li>';
    }

    // The rail is rebuilt wholesale on every refresh, and refresh runs on
    // a 20-second poll plus every Firestore snapshot — including teamDrafts,
    // which the module's own comment notes is rewritten every few seconds
    // while a Recorder types. Each rebuild destroyed the real buttons inside the
    // rail (filters, Send hint, Message team, Dismiss, Clear all) and dropped
    // focus to body, so a keyboard teacher tabbing to a card's action was
    // thrown back to the top of a 16,000-line page, over and over, for the
    // whole lesson. The hub's mount is aria-live, so a screen reader also
    // re-read the rail each time.
    //
    // Two halves: don't rebuild when nothing changed (which silences the
    // needless re-announcements too), and when a rebuild IS warranted, put
    // focus back on the equivalent control. Identity comes from the data
    // attributes the rail already stamps on its own buttons.
    function attnFocusKey(el) {
        if (!el || el.nodeType !== 1 || typeof el.getAttribute !== 'function') return null;
        const q = (v) => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        if (el.hasAttribute && el.hasAttribute('data-attn-clear-all')) return '[data-attn-clear-all]';
        const filter = el.getAttribute('data-attn-filter');
        if (filter !== null) return '[data-attn-filter="' + q(filter) + '"]';
        const dismiss = el.getAttribute('data-attn-dismiss');
        if (dismiss !== null) return '[data-attn-dismiss="' + q(dismiss) + '"]';
        const action = el.getAttribute('data-attn-action');
        if (action !== null) {
            const id = el.getAttribute('data-attn-id');
            return '[data-attn-action="' + q(action) + '"]'
                + (id !== null ? '[data-attn-id="' + q(id) + '"]' : '');
        }
        return null;
    }

    function render() {
        if (!state.mountEl || !state.spec) return;
        var lang = currentLang();
        var visible = state.signals.filter(function (s) {
            if (state.filter === 'all') return true;
            var p = state.spec.signals[s.signal] && state.spec.signals[s.signal].priority;
            return p === state.filter;
        });
        var count = visible.length;
        // The footer "Live" pip must not pulse unconditionally, or it keeps
        // flashing after the teacher ends the session (it reads as a
        // session-live indicator). It is tied to the actual session state AND
        // to the staleness gate: a locked-and-abandoned session from
        // yesterday is not live in any sense a teacher cares about.
        var session = getCurrentSession();
        var live = state.sessionCurrent && sessionIsLive(session);
        // Session exists but the queue has gone quiet on it (idle past the
        // staleness window) — say so instead of pretending it is live.
        var idle = !state.sessionCurrent && sessionIsLive(session);
        // Which class the cards are about (classLineHtml): the session's.
        var className = (session && session.className) ? String(session.className) : '';
        var openClass = openClassName();
        var where = {
            className: className,
            otherClass: !!(className && openClass && openClass !== className),
        };
        var filtersLabel = {
            all:  { en: 'All',  el: 'Όλα' },
            high: { en: 'High', el: 'Υψηλή' },
            med:  { en: 'Med',  el: 'Μέση' },
            low:  { en: 'Low',  el: 'Χαμηλή' },
        };
        function btn(key) {
            var pressed = state.filter === key;
            return '<button type="button" data-attn-filter="' + key + '" aria-pressed="' + pressed + '">' +
                escapeHtml(L(filtersLabel[key])) + '</button>';
        }

        var footerLabel;
        var offline = live && offlineSince();
        var over = live && timeRanOut(session, Date.now());
        var refused = !offline && !over && live && refusedSince();
        var silence = offline ? 'offline' : over ? 'over' : refused ? 'refused' : '';
        if (offline || refused) {
            var clock = (window.MarsI18n && typeof window.MarsI18n.formatTime === 'function')
                ? window.MarsI18n.formatTime(offline || refused) : new Date(offline || refused).toTimeString().slice(0, 5);
            footerLabel = (offline ? (lang === 'el' ? 'Χωρίς σύνδεση από τις ' : 'No connection since ')
                : (lang === 'el' ? 'Χωρίς νέα από τις ' : 'No news since ')) + clock;
        } else if (silence === 'over') {
            footerLabel = lang === 'el' ? 'Ο χρόνος του μαθήματος τελείωσε' : 'The session time is up';
        } else if (live) {
            footerLabel = lang === 'el' ? 'Ζωντανή ενημέρωση' : 'Live';
        } else if (idle) {
            footerLabel = lang === 'el'
                ? 'Το μάθημα δεν έχει κίνηση — οι ειδοποιήσεις σταμάτησαν'
                : 'Session idle — alerts paused';
        } else {
            footerLabel = lang === 'el' ? 'Κανένα μάθημα σε εξέλιξη' : 'No live session';
        }
        var clearAllLabel = hubText('hub.attn.clearAll', {
            en: 'Clear all', el: 'Εκκαθάριση όλων',
        });

        // The urgency filters are a GROUP OF TOGGLE BUTTONS, not a tab strip.
        //
        // They were marked role="tablist", which axe reports as a critical
        // violation — and it is a real one, not a technicality. role="tablist"
        // promises the tabs pattern: children with role="tab", a
        // role="tabpanel" named by aria-controls, and arrow-key navigation
        // between tabs with only one of them in the tab order. The filter group has
        // none of that. Each button filters ONE list in place and every button
        // is separately tabbable, so a screen-reader user was told to expect
        // tabs, then found buttons and arrow keys that did nothing.
        //
        // The buttons also carried aria-pressed, which a tab must NOT have —
        // tabs report selection with aria-selected. So the old markup was
        // internally contradictory as well: pressed-state semantics inside a
        // container claiming selection semantics.
        //
        // The honest fix is to describe what is actually there. aria-pressed on
        // a button is exactly right for a filter toggle, so the buttons are
        // already correct and are left alone; the container becomes a named
        // group, which keeps the "four filters belong together" grouping without
        // promising an interaction model that does not exist. Making them real
        // tabs instead would mean writing arrow-key handling and a tabpanel for
        // a list that is filtered rather than swapped.
        var filtersLabelText = hubText('hub.attn.filtersLabel', {
            en: 'Filter by urgency', el: 'Φίλτρο κατά προτεραιότητα',
        });

        var html = '' +
            '<div class="attn-panel-header">' +
                '<h3>' + (lang === 'el' ? 'Χρειάζονται προσοχή' : 'Needs attention') + '</h3>' +
                '<span class="attn-count"' + (count === 0 ? ' data-zero' : '') + '>' + count + '</span>' +
                '<div class="attn-filters" role="group" aria-label="' +
                        escapeHtml(filtersLabelText) + '">' +
                    btn('all') + btn('high') + btn('med') + btn('low') +
                '</div>' +
            '</div>' +
            (count === 0
                ? renderEmpty(lang, live, state.signals.length - count, silence)
                : '<ul class="attn-queue">' +
                    visible.map(function (s) { return renderCard(s, where); }).join('') + '</ul>') +
            '<div class="attn-panel-footer">' +
                '<span class="live-dot" aria-hidden="true"' + (live && !silence ? '' : ' style="animation:none;background:#B6BDC6;box-shadow:none;"') + '></span>' +
                '<span>' + escapeHtml(footerLabel) + '</span>' +
                (state.signals.length > 0
                    ? '<button class="attn-clear-all" type="button" data-attn-clear-all>' +
                        escapeHtml(clearAllLabel) + '</button>'
                    : '') +
            '</div>';

        // Nothing changed since the last paint: leave the DOM — and therefore
        // the teacher's focus, and the live region — completely alone.
        if (state.lastRenderHtml === html && state.lastRenderMount === state.mountEl) return;

        const active = (typeof document !== 'undefined') ? document.activeElement : null;
        const restore = (active && state.mountEl.contains && state.mountEl.contains(active))
            ? attnFocusKey(active)
            : null;

        state.mountEl.innerHTML = html;
        state.lastRenderHtml = html;
        state.lastRenderMount = state.mountEl;

        if (window.lucide && typeof window.lucide.createIcons === 'function') {
            try { window.lucide.createIcons({ icons: window.lucide.icons }); } catch (_) { window.lucide.createIcons(); }
        }

        if (restore) {
            const again = state.mountEl.querySelector(restore) ||
                state.mountEl.querySelector('[data-attn-filter][aria-pressed="true"]');
            if (again && typeof again.focus === 'function') {
                try { again.focus(); } catch (_) { /* focus is best-effort */ }
            }
        }
    }

    // Re-evaluate then render. The two are separate so an external caller
    // (e.g. a Firestore snapshot handler) can request a refresh without
    // re-running every evaluator twice. Also re-syncs Firestore
    // subscriptions to the current session — sessions can start, end, or
    // be replaced any time after mount, so refresh() needs to be cheap and
    // idempotent.
    function refresh() {
        // Not before the panel is mounted: a reloaded hub finds its lesson and
        // refreshes the rail first. The lesson was then noted as followed while
        // its events, which wait for the panel, were never asked for, and no
        // "stuck" card came up for the rest of it. mount() refreshes.
        if (state.mountEl) syncSubscriptions();
        hydrateTeamsIfStale();
        computeSignals();
        render();
    }

    /**
     * Pull the class's team docs down from the cloud while a lesson is live.
     *
     * Students join a team by writing members[] straight to the cloud
     * team doc from their own phone. The hub has no 'teams' listener, and
     * every refreshClassTeamsFromCloud call site is user-initiated: the
     * once-per-class latch in mcRenderTeamsSubtab, the roster panel's Refresh
     * button, the condition path, and the delete flows. So the members[] the
     * rail reads is frozen at whatever it was the last time the teacher opened
     * the Teams tab for that class — normally BEFORE the lesson began.
     *
     * The rail's error is directional, and both directions mislead:
     *
     *  - Cached as members: [] — the normal state for a team's first lesson,
     *    and for the documented workflow where the teacher rosters students as
     *    they log in. Every rostered team then raises a false HIGH "not
     *    joined" card 8 minutes in and keeps it all lesson, while
     *    evalTeamStuck's own guard silences the MED "stuck" card for every
     *    team in the class. A healthy team is flagged and a stuck one is
     *    hidden, in the same pass.
     *  - Cached with LAST lesson's members — nothing ever clears them, there
     *    is no leaveTeam. From the second lesson on, "stuck" works again but
     *    "not joined" goes quiet even for a student who really never arrived.
     *
     * Throttled to a minute rather than run on the 20 s poll: one minute is
     * far inside the 8-minute join grace, and the hydration is a per-tick read against
     * every team doc in the class. Fire-and-forget — the tick in progress uses
     * whatever is cached and the repaint happens when the data lands.
     *
     * Not in a tab behind another one, where nobody reads the rail: the tab
     * brought to the front asks at once (mount).
     */
    function hydrateTeamsIfStale() {
        if (state.teamHydrateInFlight) return;
        if (document.hidden) return;
        var session = getCurrentSession();
        if (!session) return;
        if (!window.TeamManager
            || typeof window.TeamManager.refreshClassTeamsFromCloud !== 'function') return;
        var classId = getClassSpecId(session.className);
        if (!classId) return;
        // The same staleness gate computeSignals uses, not a
        // bare state check. A teacher who closes the tab without pressing End
        // leaves the record reading 'active' overnight (the session-clock hunk
        // in the same round documents exactly that). `state !== 'ended'`
        // passes it, so the rail queried every team doc in that class once a
        // minute for as long as the tab stayed open, repainting a rail
        // isSessionCurrent had already emptied — a continuous background read
        // with no consumer. isSessionCurrent is the module's own answer to
        // "is the lesson still happening", and it is what the alerts obey.
        var teams = getTeams(session);
        if (!isSessionCurrent(session, latestStudentSignalMs(session, teams), Date.now())) return;
        var now = Date.now();
        if (state.lastTeamHydrateAt && (now - state.lastTeamHydrateAt) < TEAM_HYDRATE_MS) return;
        state.lastTeamHydrateAt = now;
        state.teamHydrateInFlight = true;
        Promise.resolve(window.TeamManager.refreshClassTeamsFromCloud(classId))
            .then(function () {
                state.teamHydrateInFlight = false;
                // Only repaint if the rail is still mounted on the same session.
                if (!state.mountEl) return;
                computeSignals();
                render();
            })
            .catch(function () {
                // Offline: keep the cached view rather than blanking the rail.
                state.teamHydrateInFlight = false;
            });
    }

    // Tear down + re-subscribe iff the current session differs from the
    // one we're already subscribed to. No-op when the session hasn't
    // changed, so calling syncSubscriptions() every refresh tick stays cheap.
    function syncSubscriptions() {
        var session = getCurrentSession();
        var nextId = session ? session.sessionId || null : null;
        // The pendingSubmissions and teamDrafts listeners are scoped
        // to the class's team ids, and a team can join after the queue
        // mounted. Re-arm when the SET changes as well as when the session
        // does, or a team that joins mid-lesson is invisible to the queue for
        // the rest of it. Same shape as the dashboard's class-switch fix.
        var nextTeamKey = nextId ? teamScopeKey(session) : null;
        // And when the account changes. A reloaded hub mounts the rail with
        // the lesson it remembers before the teacher's sign-in is back; the
        // rules refuse a listener asked for then, for good, and no request
        // for help reached the rail for the rest of the lesson.
        var nextUid = authUid();
        if (nextId === state.subscribedSessionId &&
            nextTeamKey === state.subscribedTeamKey &&
            nextUid === state.subscribedUid) return;
        unsubscribeAll(state.subscribedSessionId && nextId !== state.subscribedSessionId);
        state.subscribedSessionId = nextId;
        state.subscribedTeamKey = nextTeamKey;
        state.subscribedUid = nextUid;
        if (nextId) subscribeAll();
    }

    // Sorted so an unchanged set always produces the same key regardless of
    // the order TeamManager returns it in — otherwise every tick would look
    // like a change and tear the listeners down and back up.
    function teamScopeKey(session) {
        return teamIdsFor(session).join('|');
    }

    /**
     * The values a scoped listener must match on — and there are TWO forms.
     *
     * pendingSubmissions.teamId is the team DOC ID (session-lock's
     * writePendingSubmission takes it straight from ctx.teamId). But
     * teamDrafts.teamId is app.js's CHANNEL KEY:
     *
     *     marsvetTeamChannelKey(teamId, teamCode)
     *       teamId  -> String(teamId)
     *       else    -> 'code_' + CODE.toUpperCase()
     *       else    -> 'noteam'
     *
     * so a device that has not resolved its team doc — an anonymous student,
     * or one whose roster read was denied — publishes under 'code_ABCD'.
     * Scoping on doc ids alone would have made every one of those drafts
     * invisible to the queue, which is exactly why the idle-writer evaluator
     * matches "either" today. Both forms go into the `in` list.
     */
    function teamIdsFor(session) {
        var ids = [];
        var add = function (v) {
            if (v && ids.indexOf(v) === -1) ids.push(v);
        };
        var me = authUid();
        getTeams(session).forEach(function (t) {
            if (!t) return;
            // A colleague's team in this device's cache (every teacher has a
            // C01) would make the rules refuse the whole chunk it sits in.
            if (t.createdBy && t.createdBy !== 'teacher' && me && t.createdBy !== me) return;
            add(t.id);
            if (t.code) add('code_' + String(t.code).trim().toUpperCase());
        });
        return ids.sort();
    }

    // An `in` takes a bounded list, and truncating silently would make the
    // queue quietly blind to the rest, so it chunks. 9, not Firestore's 30:
    // firestore.rules look up each team's owner (teacherOwnsTeam), and a
    // request may read at most 10 documents, the caller's teachers doc
    // being one of them.
    var IN_LIMIT = 9;
    function chunkTeamIds(ids) {
        var out = [];
        for (var i = 0; i < ids.length; i += IN_LIMIT) {
            out.push(ids.slice(i, i + IN_LIMIT));
        }
        return out;
    }

    /**
     * Attach one onSnapshot per team-id chunk, rebuild the cache from ALL
     * chunks, and refresh once. Each chunk owns its slice so a later delivery
     * cannot wipe an earlier one.
     */
    function subscribeByTeam(db, collection, chunks, mapDoc, onCache) {
        var listeners = state.unsubFns;
        var slices = chunks.map(function () { return []; });
        chunks.forEach(function (chunk, i) {
            try {
                var unsub = listen(collection, db.collection(collection)
                    .where('teamId', 'in', chunk), function (snap) {
                        if (listeners !== state.unsubFns) return;
                        var rows = [];
                        keepVisible(snap).forEach(function (doc) { rows.push(mapDoc(doc)); });
                        slices[i] = rows;
                        onCache(Array.prototype.concat.apply([], slices));
                        refresh();
                    });
                state.unsubFns.push(unsub);
            } catch (e) {
                console.warn('[AttentionQueue] ' + collection + ' subscribe failed:', e);
            }
        });
    }

    // ─── Event delegation ─────────────────────────────────────────────────

    function onClick(e) {
        var target = e.target.closest('[data-attn-action], [data-attn-dismiss], [data-attn-filter], [data-attn-clear-all]');
        if (!target || !state.mountEl.contains(target)) return;

        if (target.hasAttribute('data-attn-filter')) {
            state.filter = target.getAttribute('data-attn-filter');
            render();
            return;
        }

        if (target.hasAttribute('data-attn-clear-all')) {
            api.dismissAll();
            return;
        }

        if (target.hasAttribute('data-attn-dismiss')) {
            // The next card moves up under the finger: the second tap of a
            // double tap on × hid it too, for good and unread.
            if (Date.now() - (state.dismissTapAt || 0) < 500) return;
            state.dismissTapAt = Date.now();
            var id = target.getAttribute('data-attn-dismiss');
            api.dismiss(id);
            return;
        }

        if (target.hasAttribute('data-attn-action')) {
            var action = target.getAttribute('data-attn-action');
            var sigId = target.getAttribute('data-attn-id');
            var signal = state.signals.filter(function (s) { return s.id === sigId; })[0];
            if (signal) handleAction(action, signal);
        }
    }

    // ─── Action handlers ──────────────────────────────────────────────────
    //
    // Each handler dispatches against the existing modules where they
    // exist, and stubs out (toast + console.warn) the rest. The visual
    // layer is the priority here; the receiving UIs are not built yet.

    /**
     * @param {string} msg
     * @param {string} [tone] 'error' for a failure the teacher has to act on.
     *
     * The tone exists because the rail had no way to say "that did not
     * work". Errors are announced as an alert rather than a status, and stay
     * up longer: a teacher who has just been told the class is still frozen
     * needs time to read it, and a polite status is exactly what a screen
     * reader will hold until the user is idle.
     */
    function toast(msg, tone) {
        var isError = tone === 'error';
        var el = document.createElement('div');
        el.className = 'attn-toast' + (isError ? ' attn-toast-error' : '');
        el.setAttribute('role', isError ? 'alert' : 'status');
        el.style.cssText =
            'position:fixed; bottom:24px; left:50%; transform:translateX(-50%);' +
            ' background:' + (isError ? '#96201A' : '#121A24') + '; color:#F7F9FB;' +
            ' padding:10px 18px; border-radius:4px; max-width:min(560px, 90vw);' +
            ' text-align:center; line-height:1.45;' +
            ' font-family:var(--font-ui, sans-serif); font-size:13px; font-weight:600;' +
            ' box-shadow:0 4px 16px rgba(0,0,0,0.25); z-index:10001;';
        el.textContent = msg;
        document.body.appendChild(el);
        setTimeout(function () { el.remove(); }, isError ? 7000 : 3200);
    }

    // Every action now has a real handler; stubbed() remains only for the
    // genuinely-unavailable cases (offline, cloud storage not configured).
    function stubbed(actionId) {
        var lang = currentLang();
        console.warn('[AttentionQueue] action unavailable:', actionId);
        toast(lang === 'el'
            ? 'Η ενέργεια δεν είναι διαθέσιμη αυτή τη στιγμή — απαιτείται σύνδεση'
            : 'The action is unavailable right now — a cloud connection is required');
    }

    // Open a My Classes section (Teams / Grading / Session) with the given
    // class selected. On hub.html the real navigation globals exist
    // (mcSelectClass → gotoTab → mcV2ShowTab); on the standalone
    // teacher-dashboard page they don't, so fall back to navigating to the
    // hub itself — the selected class is shared through AppState's
    // localStorage key, so the hub opens on the right class.
    function openHubSection(subtab, className) {
        if (className) {
            try {
                if (typeof window.mcSelectClass === 'function') {
                    window.mcSelectClass(className);
                } else if (window.AppState && typeof window.AppState.setSelectedClass === 'function') {
                    window.AppState.setSelectedClass(className);
                } else {
                    localStorage.setItem('marsvet-selected-class', className);
                }
            } catch (_) {}
        }
        var onHub = typeof window.mcV2ShowTab === 'function' &&
            document.getElementById('mc-sub-' + subtab);
        if (onHub) {
            try {
                if (typeof window.gotoTab === 'function') window.gotoTab('my-classes');
                window.mcV2ShowTab(subtab);
                var pane = document.getElementById('mc-sub-' + subtab);
                if (pane && typeof pane.scrollIntoView === 'function') {
                    pane.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
                return true;
            } catch (e) {
                console.warn('[AttentionQueue] hub navigation failed:', e);
                return false;
            }
        }
        // Standalone dashboard page → hand over to the hub.
        try {
            var hubUrl = (window.location.pathname.indexOf('/teacher-dashboard/') !== -1)
                ? '../hub.html' : 'hub.html';
            window.location.href = hubUrl;
            return true;
        } catch (_) { return false; }
    }

    // Without a connection a write is not lost: Firestore keeps it and sends it
    // when the line is back. Until then nothing answered the button, so the
    // teacher pressed it again and the team got the hint twice. Each write below
    // passes through here, and one that is not answered in three seconds says so.
    function sayWhileWaiting(write) {
        var timer = setTimeout(function () {
            toast(currentLang() === 'el'
                ? 'Δεν στάλθηκε ακόμη: η σύνδεση είναι αργή ή χάθηκε. Θα σταλεί μόνο του μόλις επανέλθει η σύνδεση. Μην το πατήσετε ξανά και κρατήστε την καρτέλα ανοιχτή.'
                : 'Not sent yet: the connection is slow or lost. It goes out by itself when you are back online. Do not press it again, and keep the tab open.',
                'error');
        }, 3000);
        function answered() { clearTimeout(timer); }
        write.then(answered, answered);
        return write;
    }

    // A hint carries both languages: `text` (English) and `textEl` (Greek).
    // The student app shows textEl when the student's UI language is Greek
    // (app.js _initTeacherHintsListener), the same contract the standalone
    // dashboard's messages use. The teacher's own chrome language does not
    // choose the student's.
    function writeHintDoc(teamId, payload) {
        var db = getDb();
        if (!db) return Promise.resolve(false);
        var id = teamId + '__' + Date.now();
        return sayWhileWaiting(db.collection('hints').doc(id).set({
            teamId: teamId,
            text: payload.text || '',
            textEl: payload.textEl || null,
            url: payload.url || null,
            kind: payload.kind || 'hint',
            createdAt: new Date().toISOString(),
        })).then(function () { return true; }).catch(function () { return false; });
    }

    function handleAction(actionId, signal) {
        var lang = currentLang();
        var meta = signal.meta || {};
        switch (actionId) {
            case 'send-code-again':
                // There is no push channel to a student who never joined —
                // the honest action is putting the class code back in the
                // teacher's hands (shown + copied) so they can share it.
                var session = getCurrentSession();
                if (session && session.classCode) {
                    var codeMsg = (lang === 'el' ? 'Κωδικός τάξης: ' : 'Class code: ') + session.classCode;
                    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                        navigator.clipboard.writeText(session.classCode).then(function () {
                            toast(codeMsg + (lang === 'el' ? ' — αντιγράφηκε' : ' — copied'));
                        }, function () { toast(codeMsg); });
                    } else {
                        toast(codeMsg);
                    }
                } else {
                    toast(lang === 'el'
                        ? 'Δεν υπάρχει κωδικός τάξης — ξεκινήστε πρώτα ένα μάθημα'
                        : 'No class code — start a live session first');
                }
                return;

            case 'reassign-role':
                // Open the REAL team manager: My Classes → Teams, with the
                // session's class selected. (The old handler rendered the
                // panel into a hidden pane and called a mcOpenSubtab()
                // helper that never existed, so the "Opened team manager"
                // toast fired while nothing visible happened.)
                var sess = getCurrentSession();
                if (openHubSection('teams', sess && sess.className)) {
                    toast(lang === 'el' ? 'Άνοιξε η διαχείριση ομάδων' : 'Team manager opened');
                } else {
                    stubbed(actionId);
                }
                return;

            case 'send-hint':
                // team-stuck fires when nothing has come from the team for
                // a while, so the hint sends it back into the scene.
                // The hint lands on the location screen (app.js), where the
                // button is labelled "AR View" / "Προβολή AR"; the AR view is
                // a 2D scene, so there is no marker to look for.
                writeHintDoc(meta.teamId, {
                    text: 'Teacher hint: open AR View again and look closely — there may be clues you missed.',
                    textEl: 'Υπόδειξη εκπαιδευτικού: ανοίξτε ξανά την Προβολή AR και κοιτάξτε προσεκτικά — ίσως υπάρχουν στοιχεία που σας ξέφυγαν.',
                    kind: 'location',
                }).then(function (ok) {
                    // The toast names the team, as the live dashboard's own
                    // Send hint does, and a hint that landed is announced to
                    // the page: the live dashboard counts it in Hints Used
                    // ('mv:teacher-hint-sent', teacher-dashboard/dashboard.js);
                    // the hub has no listener.
                    var who = signal.who || (lang === 'el' ? 'ομάδα' : 'the team');
                    toast(ok
                        ? (lang === 'el' ? 'Η υπόδειξη στάλθηκε — ' + who : 'Hint sent to ' + who)
                        : (lang === 'el' ? 'Η υπόδειξη δεν έφτασε — ' + who + '. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.' : 'The hint did not reach ' + who + '. Check your connection and try again.'),
                        ok ? undefined : 'error');
                    if (ok && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function'
                        && typeof CustomEvent === 'function') {
                        try {
                            window.dispatchEvent(new CustomEvent('mv:teacher-hint-sent', { detail: { teamId: meta.teamId } }));
                        } catch (e) { /* a page that cannot dispatch counts nothing */ }
                    }
                });
                return;

            case 'send-nudge':
                var nDb = getDb();
                if (!nDb) { stubbed(actionId); return; }
                // Both languages, as in writeHintDoc: the student app reads
                // textEl from nudges docs too, and the teacher's chrome
                // language does not choose the student's. Team-addressed
                // Greek copy uses the plural, like the dashboard's canned
                // messages. Greek awaits a native speaker's review.
                sayWhileWaiting(nDb.collection('nudges').add({
                    teamId: meta.teamId,
                    text: 'Keep going — you are on the right track.',
                    textEl: 'Συνεχίστε να γράφετε — είστε σε καλό δρόμο!',
                    createdAt: new Date().toISOString(),
                })).then(function () {
                    toast(lang === 'el' ? 'Υπενθύμιση στάλθηκε' : 'Nudge sent');
                }).catch(function () { stubbed(actionId); });
                return;

            case 'nudge-turns':
                // collab-dropping: a role went quiet while its teammates
                // carried on. A hint to the team, in both languages (the
                // student app shows textEl when its UI is Greek); it names no
                // student, since the card knows a role, not who holds it.
                // Greek awaits a native speaker's review.
                if (!meta.teamId) { stubbed(actionId); return; }
                writeHintDoc(meta.teamId, {
                    text: 'Teacher note: make sure every role gets a turn — ask your quietest teammate what their role found.',
                    textEl: 'Σημείωση εκπαιδευτικού: φροντίστε να πάρει τον λόγο κάθε ρόλος — ρωτήστε το πιο σιωπηλό μέλος της ομάδας τι βρήκε ο ρόλος του.',
                    kind: 'turns',   // not one of the hints the live page counts
                }).then(function (ok) {
                    toast(ok
                        ? (lang === 'el' ? 'Υπενθύμιση στάλθηκε' : 'Nudge sent')
                        : (lang === 'el' ? 'Αποτυχία αποστολής' : 'Send failed'));
                });
                return;

            // `lower-scaffolding` is the same button under its old id.
            // loadSpec fetches the spec with force-cache, so a teacher's
            // browser can keep the copy from before the rename for a while,
            // and that copy's button must raise support too, not fall
            // through to the stub.
            case 'lower-scaffolding':
            case 'add-scaffolding':
                var sDb = getDb();
                if (!sDb || !meta.teamId) { stubbed(actionId); return; }
                // "Add scaffolding" on the idle-writer card raises the team
                // to full writing support for the current lesson. It is the
                // same intervention as the HIGH button of the dashboard's
                // scaffolding control (dashboard.js _writeScaffolding), with
                // the same document. The student app applies a bump as HIGH
                // for the week it was sent in and replays it only on the day
                // it was sent (app.js _applyScaffoldingBump,
                // _isCurrentLessonDay), so it lasts for this lesson only, and
                // the dashboard's LOW button takes it back off. It never takes
                // a team below the level its condition assigns.
                //
                // The id was `lower-scaffolding` and the case sent a reset,
                // which removes a bump and does nothing else. The button was
                // labelled "Add scaffolding" ("Αύξησε υποστήριξη"), on a card
                // about a writer who has stopped, so it gave no team any
                // support. The id now says what the label says.
                sayWhileWaiting(sDb.collection('interventions').add({
                    teamId: meta.teamId,
                    kind: 'scaffolding-bump',
                    delta: 1,
                    createdAt: new Date().toISOString(),
                })).then(function () {
                    // Greek awaits a native speaker's review.
                    toast(lang === 'el'
                        ? 'Η βοήθεια στο γράψιμο αυξήθηκε για το τρέχον μάθημα'
                        : 'Writing support raised for the current lesson');
                }).catch(function () { stubbed(actionId); });
                return;

            case 'send-fix-link':
                // permission-denied signals come from client_errors docs,
                // which carry only an anonymous session id — no team. The
                // old handler fell back to writing a hint addressed to
                // that session id, which no student listener matches, so
                // "Fix steps sent" was a silent no-op. Without a team we
                // now send the fix steps to every joined team in the
                // class (harmless where it doesn't apply, and the affected
                // student is guaranteed to be on one of them).
                //
                // The steps name no particular permission: the card fires on
                // any NotAllowedError, and the app opens no camera. `kind`
                // keeps its stored value; the student app reads it only to
                // pick the nudge style.
                var fixPayload = {
                    text: "Allow the site in your browser's site settings, then reload the page.",
                    textEl: 'Δώστε άδεια σε αυτόν τον ιστότοπο στις ρυθμίσεις ιστότοπου του περιηγητή σας και μετά φορτώστε ξανά τη σελίδα.',
                    url: 'https://support.google.com/chrome/answer/114662',
                    kind: 'camera-permission',
                };
                var fixTargets;
                if (meta.teamId) {
                    fixTargets = [meta.teamId];
                } else {
                    fixTargets = getTeams(getCurrentSession())
                        .filter(function (t) { return t.members && t.members.length > 0; })
                        .map(function (t) { return t.id; });
                }
                if (!fixTargets.length) {
                    toast(lang === 'el'
                        ? 'Καμία ομάδα με μέλη για αποστολή οδηγιών'
                        : 'No joined teams to send the fix steps to');
                    return;
                }
                Promise.all(fixTargets.map(function (tid) {
                    return writeHintDoc(tid, fixPayload);
                })).then(function (results) {
                    var ok = results.some(function (r) { return r; });
                    toast(ok
                        ? (lang === 'el' ? 'Οδηγίες στάλθηκαν' : 'Fix steps sent')
                        : (lang === 'el' ? 'Αποτυχία αποστολής' : 'Send failed'));
                });
                return;

            case 'mark-handled':
                var hDb = getDb();
                if (!hDb || !meta.requestId) { stubbed(actionId); return; }
                hDb.collection('help-requests').doc(meta.requestId).delete()
                    .then(function () {
                        toast(lang === 'el' ? 'Επιλύθηκε' : 'Marked resolved');
                    })
                    .catch(function () { stubbed(actionId); });
                return;

            case 'open-submission':
                // Submission review lives in My Classes → Grading. (There is
                // no window.openSubmissionReview global to call.)
                var subSess = getCurrentSession();
                if (openHubSection('grading', subSess && subSess.className)) {
                    toast(lang === 'el' ? 'Άνοιξε η βαθμολόγηση' : 'Grading opened');
                } else {
                    stubbed(actionId);
                }
                return;

            case 'unlock-now':
                var paused = getCurrentSession();
                if (!paused || paused.state !== 'locked' || timeRanOut(paused, Date.now()) ||
                    paused.sessionId !== meta.sessionId || paused.lockedAt !== meta.lockedAt) { refresh(); return; }
                if (typeof window.unlockClassSession === 'function') {
                    try {
                        Promise.resolve(window.unlockClassSession(paused))
                            .catch(function () { return false; })
                            .then(function (ok) {
                                refresh();
                                if (ok) {
                                    toast(lang === 'el' ? 'Ξεκλειδώθηκε' : 'Unlocked');
                                } else {
                                    toast(lang === 'el'
                                        ? 'ΔΕΝ ξεκλειδώθηκε — οι μαθητές ακόμη δεν μπορούν να στείλουν. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.'
                                        : 'NOT unlocked — students still cannot submit. Check your connection and try again.',
                                        'error');
                                }
                            });
                    } catch (_) { stubbed(actionId); }
                    return;
                }
                var page = window.Dashboard;
                if (!page || !page.classSession || page.classSession.sessionId !== paused.sessionId ||
                    page.classSession.lockedAt !== paused.lockedAt) { refresh(); return; }
                page.unlockCurrentSession().then(function (ok) {
                    refresh();
                    if (ok) { toast(lang === 'el' ? 'Ξεκλειδώθηκε' : 'Unlocked'); return; }
                    toast(lang === 'el'
                        ? 'ΔΕΝ ξεκλειδώθηκε — οι μαθητές ακόμη δεν μπορούν να στείλουν. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.'
                        : 'NOT unlocked — students still cannot submit. Check your connection and try again.',
                        'error');
                });
                return;

            default:
                stubbed(actionId);
        }
    }

    // ─── Firestore listeners (live caches) ────────────────────────────────

    function subscribeAll() {
        /** Have the live dashboard draw its cards again from this file's feeds. */
        function drawCards() {
            try {
                if (typeof window.CustomEvent === 'function') window.dispatchEvent(new CustomEvent('mv:team-drafts'));
            } catch (_) { /* the cards read them at the next heartbeat */ }
        }
        // Each set of listeners has its own list, including while sign-in finishes.
        var listeners = state.unsubFns;
        var db = getDb();
        if (!db) return;

        var session = getCurrentSession();
        if (!session) return;
        var sessionStartMs = new Date(session.startTime).getTime();

        // help-requests — fires the help-requested signal.
        try {
            // Scoped to this teacher as well as the class: the rules let a
            // teacher read only the requests stamped with their own uid.
            var unsubHelp = listen('help-requests', db.collection('help-requests')
                .where('classCode', '==', session.classCode || '__none__')
                .where('teacherUid', '==', authUid() || '__none__'), function (snap) {
                    if (listeners !== state.unsubFns) return;
                    var before = caches.helpRequests;
                    caches.helpRequests = [];
                    keepVisible(snap).forEach(function (doc) {
                        var d = doc.data() || {};
                        // The server's time, and without one (a phone with an
                        // older app, whose own clock may be wrong) the moment
                        // this page had the request. Never later than that.
                        var held = before.filter(function (r) { return r.id === doc.id; })[0];
                        var seen = (held && held.seenMs) || Date.now();
                        var at = d.createdAt && typeof d.createdAt.toMillis === 'function' ? d.createdAt.toMillis() : seen;
                        caches.helpRequests.push({
                            id: doc.id,
                            teamId: d.teamId || null,
                            studentId: d.studentId || null,
                            role: d.role || null,
                            note: d.note || null,
                            createdAtMs: Math.min(at, seen),
                            seenMs: seen,
                        });
                    });
                    refresh();
                });
            state.unsubFns.push(unsubHelp);
        } catch (e) { console.warn('[AttentionQueue] help-requests subscribe failed:', e); }

        // client_errors — pull NotAllowedError reports from the current session window.
        // Scoped to this teacher: a report carries the uid of the teacher whose
        // class session the device joined (js/error-reporting.js), and the
        // rules let a teacher read only those. It carries no class or team,
        // so evalPermissionDenied still attributes each report through the
        // teacher-scoped events feed (caches.sessionTeams) before it can card.
        try {
            var unsubErrs = listen('client_errors', db.collection('client_errors')
                .where('teacherUid', '==', authUid() || '__none__')
                .where('timestamp', '>=', new Date(sessionStartMs).toISOString()), function (snap) {
                    if (listeners !== state.unsubFns) return;
                    caches.permissionErrors = [];
                    keepVisible(snap).forEach(function (doc) {
                        var d = doc.data() || {};
                        var msg = (d.message || '') + ' ' + (d.stack || '');
                        if (msg.indexOf('NotAllowedError') === -1) return;
                        caches.permissionErrors.push({
                            id: doc.id,
                            studentId: d.sessionId || null,
                            timestamp: d.timestamp || null,
                            timestampMs: d.timestamp ? new Date(d.timestamp).getTime() : null,
                        });
                    });
                    refresh();
                }, true);
            state.unsubFns.push(unsubErrs);
        } catch (e) { console.warn('[AttentionQueue] client_errors subscribe failed:', e); }

        // The two listeners below must not subscribe to the ENTIRE collections
        // with no where clause and filter per class in the evaluator.
        //
        // teamDrafts is rewritten every few seconds while a Recorder types, and
        // pendingSubmissions is never pruned on commit — one 'final' doc per
        // submission ever made, across every class and school, growing all
        // semester. Unscoped, every open teacher hub would download both
        // collections in full and then receive a live snapshot, re-materialise
        // the arrays and re-render, for every keystroke of every Recorder in the
        // whole deployment. That is a cross-tenant read storm that has nothing to do with
        // the class in front of that teacher.
        //
        // Scoped by teamId. That needs no schema change and no new index:
        // both collections already carry teamId (session-lock's
        // writePendingSubmission and app.js's _publishDraft both write it),
        // and getTeams() resolves the class's teams synchronously from
        // TeamManager. The evaluator's own per-class filters stay — they are
        // cheap and they still guard the id-vs-code cases — but they are no
        // longer the ONLY thing standing between a teacher and every other
        // class's traffic.
        //
        // No teams resolved means no listener at all, not an unscoped one:
        // an empty cache is the honest answer, and an unscoped listener would
        // read the whole deployment to say the same thing.
        // A team's report from a different story can arrive after the new lesson starts.
        function sameStory(row) {
            return !session.scenarioId || !row.scenarioId || row.scenarioId === session.scenarioId;
        }
        var teamChunks = chunkTeamIds(teamIdsFor(session));

        // pendingSubmissions — drives idle-writer + submission-flagged.
        subscribeByTeam(db, 'pendingSubmissions', teamChunks, function (doc) {
            var d = doc.data() || {};
            var recordedAtMs = null;
            if (d.recordedAt && typeof d.recordedAt.toMillis === 'function') {
                recordedAtMs = d.recordedAt.toMillis();
            }
            var finalizedAtMs = null;
            if (d.finalizedAt && typeof d.finalizedAt.toMillis === 'function') {
                finalizedAtMs = d.finalizedAt.toMillis();
            }
            return {
                id: doc.id,
                teamId: d.teamId,
                scenarioId: d.scenarioId,
                locationIndex: d.locationIndex,
                wordCount: d.wordCount || 0,
                status: d.status,
                recordedAt: d.recordedAt,
                recordedAtMs: recordedAtMs,
                finalizedAt: d.finalizedAt,
                finalizedAtMs: finalizedAtMs,
            };
        }, function (rows) { caches.submissions = rows.filter(sameStory); });

        // teamDrafts — the Recorder's live draft channel (app.js
        // _publishDraft writes { teamId, scenarioId, text, updatedAt } after
        // a 2.5 s pause in the typing, at most 10 s apart, and overwrites
        // the doc with submitted:true on submission). Drives idle-writer, and its
        // updatedAt keeps the staleness gate honest while a class runs long.
        // The live dashboard's team cards read the same cache for their
        // writing status (getTeamDrafts below), so the keys it covers are
        // recorded, and nothing is reported until the first snapshot lands.
        state.draftKeys = teamChunks.length ? Array.prototype.concat.apply([], teamChunks) : null;
        state.draftsLoaded = false;
        subscribeByTeam(db, 'teamDrafts', teamChunks, function (doc) {
            var d = doc.data() || {};
            var text = d.text || '';
            var wordsIn = function (s) { return s ? String(s).trim().split(/\s+/).filter(Boolean).length : 0; };
            return {
                id: doc.id,
                teamKey: d.teamId || '',
                scenarioId: d.scenarioId || '',
                locationIndex: (typeof d.locationIndex === 'number') ? d.locationIndex : null,
                // What the rail itself needs from the text is its length in
                // words, counted once per delivery here rather than on every
                // 20-second re-evaluation. The text stays in the cache only
                // for getTeamDrafts' reader: dashboard.js _teamWritingStatus
                // counts a drafting team's words from it.
                words: wordsIn(text),
                // What the team has typed, for the card's "Drafting · N
                // words": on the structured template only the blanks
                // (fields, in template order), never the template's printed
                // labels and placeholders, which the text carries as well; a
                // free text is all typed.
                typedWords: Array.isArray(d.fields)
                    ? d.fields.reduce(function (n, f) { return n + wordsIn(f); }, 0)
                    : wordsIn(text),
                // A form's blanks, and those with something in them. The words
                // of an option nobody ticked ("[ ] Other: ___") are not asked
                // for (app.js _isUntickedOption).
                blanks: Array.isArray(d.fields) ? d.fields.length - (text.match(/^\s*\[ \][^\[\]_]*___+\s*$/gm) || []).length : 0,
                filled: Array.isArray(d.fields) ? d.fields.filter(function (f) { return wordsIn(f); }).length : 0,
                text: text,
                submitted: !!d.submitted,
                wordCount: (typeof d.wordCount === 'number') ? d.wordCount : null,
                updatedAtMs: (typeof d.updatedAt === 'number') ? d.updatedAt : null,
            };
        }, function (rows) {
            caches.teamDrafts = rows.filter(sameStory);
            state.draftsLoaded = true;
            // The live dashboard's cards read the drafts (getTeamDrafts).
            drawCards();
        });

        // events — the lesson so far, used by team-stuck. The events collection is
        // teacher-scoped server-side (firestore.rules): a non-admin teacher
        // may only query their own teacherUid stamp, so wait for the host
        // page (hub.html or dashboard.js) to publish the resolved scope on
        // window.MARSVET_TEACHER_SCOPE before attaching. Without a scope the
        // query would be denied outright.
        state.eventsLoaded = false;
        waitForTeacherScope(function (scope) {
            if (!state.mountEl || listeners !== state.unsubFns) return;
            try {
                var sinceIso = eventsSince();
                var evtQuery = db.collection('events');
                if (scope && !scope.isAdmin) {
                    evtQuery = evtQuery.where('teacherUid', '==', scope.uid);
                }
                var unsubEvts = listen('events', evtQuery
                    .where('timestamp', '>=', sinceIso), function (snap) {
                        if (listeners !== state.unsubFns) return;
                        var first = !state.eventsLoaded;
                        state.eventsLoaded = true;
                        caches.recentEvents = [];
                        var sessionTeams = {};
                        var delivered = {};
                        keepVisible(snap).forEach(function (doc) {
                            var d = doc.data() || {};
                            // Every doc here passed the teacherUid scope, so
                            // its LA session id is one of the teacher's
                            // students — record it (with its team, when the
                            // event names one) for client_errors attribution,
                            // BEFORE the team guard below drops team-less docs.
                            if (d.classSessionId && session.sessionId && d.classSessionId !== session.sessionId) return;
                            // A phone that sends an event again, unsure that
                            // the first reached the server, leaves a second
                            // document of it.
                            if (d.eventId && delivered[d.eventId]) return;
                            if (d.eventId) delivered[d.eventId] = true;
                            if (d.sessionId) {
                                sessionTeams[d.sessionId] = d.teamId ||
                                    (d.data && (d.data.teamId || d.data.team_id)) ||
                                    sessionTeams[d.sessionId] || null;
                            }
                            // The handler read d.data.teamId only, and NOTHING
                            // writes a team id inside an event's `data`:
                            // trackLocationVisit writes { locationIndex,
                            // locationName, scenarioId, timestamp } and
                            // logHotspotTap writes { locationKey, hotspotId,
                            // marked, order, role, condition }. So every doc
                            // hit the early return and the recentEvents cache stayed
                            // empty for the whole class — which is what made
                            // team-stuck fire on healthy teams and stay
                            // silent on stuck ones.
                            //
                            // la-module now stamps teamId at the TOP LEVEL of
                            // every event, beside teacherUid. The data.* reads
                            // are kept as a fallback: they cost nothing and
                            // any producer that does put a team id in its
                            // payload still joins.
                            var teamId = d.teamId ||
                                (d.data && (d.data.teamId || d.data.team_id)) || null;
                            if (!teamId) return;
                            caches.recentEvents.push({
                                eventId: d.eventId || null,
                                teamId: teamId,
                                eventType: d.eventType,
                                timestamp: d.timestamp,
                                // WHO acted, for collab-dropping. Only the
                                // four roles; anything else is no role.
                                role: (d.data && typeof d.data.role === 'string' &&
                                    ['navigator', 'narrator', 'recorder', 'critic'].indexOf(d.data.role) !== -1)
                                    ? d.data.role : null,
                            });
                        });
                        caches.sessionTeams = sessionTeams;
                        refresh();
                        // The cards count the shares per role in the events
                        // (getTeamEvents). Later ones reach them by the
                        // page's own feed.
                        if (first) drawCards();
                    });
                state.unsubFns.push(unsubEvts);
            } catch (e) { console.warn('[AttentionQueue] events subscribe failed:', e); }
        });
    }

    // Poll briefly for the teacher scope the host page resolves after auth.
    // Calls back with the scope, or with null after ~15s so the evaluator
    // degrades to "no recent events" rather than never attaching.
    function waitForTeacherScope(cb, attempt) {
        attempt = attempt || 0;
        if (window.MARSVET_TEACHER_SCOPE) { cb(window.MARSVET_TEACHER_SCOPE); return; }
        if (attempt >= 30) { cb(null); return; }
        setTimeout(function () { waitForTeacherScope(cb, attempt + 1); }, 500);
    }

    function now() { return Date.now(); }

    /**
     * From when on the events are read: ten minutes before the lesson started
     * (the time a device's clock may be slow, dashboard.js
     * CLASS_MEMBERSHIP_SKEW_MS), to the ten minutes. Nothing on the page counts
     * an earlier lesson's events, and an hour back from a lesson that follows
     * another read the whole of the other. The time is the same whenever a page
     * opens, so a page opened again asks the same question, which the browser's
     * own copy answers but for what is new; in a double period an hour back was
     * another question every ten minutes, paid in full, and left out the first
     * part of the lesson. An hour after its time is up a lesson that nobody
     * ended is history: then, and with no lesson, an hour back.
     * The live dashboard's feed (dashboard.js) asks from the same time, so
     * the two are one query, and the database delivers and counts each event
     * once: a class of 28 logs some 3,300 in a lesson, and its plan has
     * 50,000 reads a day. One time for the whole lesson: the rail asks again
     * whenever the class's teams change, and from another time that is a second
     * query, so the lesson so far and every later event were read twice.
     */
    function eventsSince() {
        var session = getCurrentSession() || {};
        var id = session.sessionId || null;
        if (id && state.eventsFrom && state.eventsFrom.id === id) return state.eventsFrom.since;
        var slot = 10 * 60 * 1000;
        var hourAgo = now() - 60 * 60 * 1000;
        var start = Math.min(Date.parse(session.startTime), now()) || 0;
        var length = Number(session.durationMs) || Number(session.autoLockAfterMinutes) * 60000 || 0;
        var from = start + length >= hourAgo ? start - slot : hourAgo;
        var since = new Date(Math.floor(from / slot) * slot).toISOString();
        state.eventsFrom = { id: id, since: since };
        return since;
    }

    function unsubscribeAll(clearLesson) {
        if (clearLesson) {
            state.signals = [];
            state.lastTeamHydrateAt = 0;
            caches.helpRequests = [];
            caches.permissionErrors = [];
            caches.recentEvents = [];
            caches.teamDrafts = [];
            caches.submissions = [];
            caches.sessionTeams = {};
        }
        state.unsubFns.forEach(function (fn) {
            try { fn(); } catch (_) {}
        });
        state.unsubFns = [];
        state.draftKeys = null;
        state.draftsLoaded = false;
        state.eventsLoaded = null;
    }

    // ─── Mount / unmount ──────────────────────────────────────────────────

    var api = {
        mount: function (el) {
            if (!el) return;
            if (state.mountEl && state.mountEl !== el) api.unmount();
            state.mountEl = el;
            el.addEventListener('click', onClick);

            loadSpec().then(function (spec) {
                if (!spec) {
                    // An empty rail is not a neutral outcome here.
                    //
                    // The panel's entire job is to surface the students who
                    // need the teacher. A blank one reads as "nobody needs
                    // you", which is the single most misleading thing it can
                    // say, so it must not do so silently, with
                    // the only trace a console.warn no teacher will ever see.
                    //
                    // The signal definitions live in attention-spec.json; if
                    // that fetch fails, nothing can be evaluated at all. Say
                    // so, and say what it means for what they are looking at.
                    console.warn('[AttentionQueue] spec failed to load — rendering the failure state');
                    renderSpecFailure();
                    return;
                }
                // refresh() drives syncSubscriptions() so we don't need
                // to call subscribeAll() directly — it picks up whatever
                // session is currently active (or no-ops if none).
                refresh();
                if (state.pollHandle) clearInterval(state.pollHandle);
                state.pollHandle = setInterval(refresh, POLL_INTERVAL_MS);
            });

            // Re-render on language toggle so headlines/actions translate live.
            state.langListener = function () { render(); };
            document.addEventListener('marsvet-language-changed', state.langListener);
            // And when the connection goes or comes back.
            document.addEventListener('marsvet-connection', state.langListener);
            state.shownListener = function () { if (!document.hidden) refresh(); };
            document.addEventListener('visibilitychange', state.shownListener);

            // And when the teacher opens another class in My Classes, so each
            // card's class line (classLineHtml) says at once whether it is
            // about the open class. render() is a no-op while unmounted.
            if (!state.classChangeHooked && window.AppState &&
                typeof window.AppState.onClassChange === 'function') {
                state.classChangeHooked = true;
                try { window.AppState.onClassChange(function () { render(); }); } catch (_) {}
            }
        },

        unmount: function () {
            state.subscribedSessionId = null;
            state.subscribedTeamKey = null;
            state.subscribedUid = null;
            // The element is emptied below, so the render dedupe must forget
            // the last paint — otherwise a remount on the same element whose
            // first render matches it short-circuits and leaves it blank.
            state.lastRenderHtml = null;
            state.lastRenderMount = null;
            if (state.pollHandle) {
                clearInterval(state.pollHandle);
                state.pollHandle = null;
            }
            unsubscribeAll(true);
            if (state.mountEl) {
                state.mountEl.removeEventListener('click', onClick);
                state.mountEl.innerHTML = '';
                state.mountEl = null;
            }
            if (state.langListener) {
                document.removeEventListener('marsvet-language-changed', state.langListener);
                document.removeEventListener('marsvet-connection', state.langListener);
                document.removeEventListener('visibilitychange', state.shownListener);
                state.langListener = null;
            }
        },

        // Hide one card for the rest of the session, or until the same thing
        // happens anew (isDismissed). Persisted (per teacher × session ×
        // alert) so it survives reloads.
        dismiss: function (id) {
            ensureDismissedLoaded();
            state.dismissed[dismissKey(id)] = Date.now();
            saveDismissed();
            refresh();
        },

        // Hide every current card (the footer "Clear all" button).
        dismissAll: function () {
            ensureDismissedLoaded();
            var now = Date.now();
            // Only what the teacher can actually see. With an urgency
            // filter active the button dismissed the hidden cards too, so "Clear
            // all" on a two-card High view silently buried every Med and Low
            // alert in the class - and dismissals persist across reloads, so
            // they did not come back. The button's own label is scoped to the
            // filtered count, and now so is its effect.
            state.signals.forEach(function (s) {
                if (state.filter !== 'all') {
                    var spec = state.spec && state.spec.signals[s.signal];
                    if (!spec || spec.priority !== state.filter) return;
                }
                state.dismissed[dismissKey(s.id)] = now;
            });
            saveDismissed();
            refresh();
        },

        refresh: refresh,
        eventsSince: eventsSince,

        /**
         * The Recorder drafts the queue is listening to, for the live
         * dashboard's per-team writing status (dashboard.js
         * _teamWritingStatus) — one listener on teamDrafts per page, not two.
         * Null until the scoped listener has delivered its first snapshot, so
         * an empty cache never reads as "nobody has started writing".
         * `teamKeys` are the channel keys the listener covers; a team outside
         * them is unknown to the feed, not draft-less.
         */
        getTeamDrafts: function () {
            if (!state.draftKeys || !state.draftsLoaded) return null;
            return {
                teamKeys: state.draftKeys.slice(),
                drafts: caches.teamDrafts.map(function (d) {
                    var c = {};
                    Object.keys(d).forEach(function (k) { c[k] = d[k]; });
                    return c;
                }),
            };
        },

        /**
         * The teams the team-stuck rule names now, for the live dashboard's
         * own stuck alert (dashboard.js checkGroupAlerts). The dashboard used
         * a rule of its own, five minutes at one station, and teams spend
         * longer than that at a station by design: five minutes after the page
         * opened every team had a banner while the rail named the one that had
         * stalled. Reading the rule here, over the rail's own events, the two
         * cannot disagree about a team.
         *
         * Every team the rule names, a team whose card was dismissed
         * included: a dismissal hides a card on the surface it was made on.
         * Null while the rule has no reading: the rail is not mounted, its
         * events listener has not delivered (state.eventsLoaded), or the page
         * has no connection. [] when no lesson is open for progress.
         *
         * @returns {Array<{teamId: string, who: string, minutes: number}>|null}
         */
        stuckTeams: function () {
            if (!state.mountEl || state.eventsLoaded !== true || cannotHear() || waitingRules()['team-stuck']) return null;
            var session = getCurrentSession();
            var teams = getTeams(session);
            var t = Date.now();
            if (!isSessionCurrent(session, latestStudentSignalMs(session, teams), t)) return [];
            return evalTeamStuck(session, teamsAtWork(session, teams), t).map(function (s) {
                return { teamId: s.meta.teamId, who: s.who, minutes: s.agoMin };
            });
        },

        // One team's events of this lesson, for the shares per role on the
        // live dashboard: what the feed holds, up to an hour before the page
        // opened.
        getTeamEvents: function (teamId) {
            var session = getCurrentSession();
            if (!state.mountEl || !session || !teamId) return [];
            var startMs = new Date(session.startTime).getTime();
            var team = getTeams(session).filter(function (t) { return t.id === teamId; })[0] || { id: teamId };
            return caches.recentEvents.filter(function (e) { return isTeamKey(team, e.teamId); }).map(function (e) {
                return { eventId: e.eventId, eventType: e.eventType, role: e.role, tsMs: new Date(e.timestamp).getTime() };
            }).filter(function (e) { return e.tsMs >= startMs; });
        },

        // The ids of the teams that have finished the lesson's story, for the
        // live dashboard's cards.
        finishedTeams: function () {
            var session = getCurrentSession();
            if (!state.mountEl || !session) return [];
            return getTeams(session).filter(function (t) { return hasFinished(session, t); })
                .map(function (t) { return t.id; });
        },

        // Exposed for tests / power use.
        _state: state,
        _caches: caches,
        _test: {
            evalNotJoined: evalNotJoined,
            evalTeamStuck: evalTeamStuck,
            evalIdleWriter: evalIdleWriter,
            evalCollabDropping: evalCollabDropping,
            evalPermissionDenied: evalPermissionDenied,
            evalHelpRequested: evalHelpRequested,
            evalSubmissionFlagged: evalSubmissionFlagged,
            evalNotUnlocked: evalNotUnlocked,
            isSessionCurrent: isSessionCurrent,
            latestStudentSignalMs: latestStudentSignalMs,
            computeSignals: computeSignals,
            formatAgo: formatAgo,
            dismissKey: dismissKey,
            handleAction: handleAction,
        },
    };

    window.AttentionQueue = api;
})();
