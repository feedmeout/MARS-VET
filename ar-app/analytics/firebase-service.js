/**
 * MARS-VET Firebase Service
 *
 * Handles all Firebase operations including:
 * - User authentication (anonymous or email)
 * - Real-time data sync
 * - Session and event storage
 * - User profile management
 */

// Cap on events fetched per session. The query was unbounded
// and multiplied by up to 500 sessions per dashboard snapshot. 500 is far more
// than any single session produces in a lesson, so in practice nothing is
// truncated; it exists so one pathological session cannot stall the dashboard.
const EVENTS_PER_SESSION_LIMIT = 500;
const EVENT_WRITE_CHUNK = 450;

// The read bound on the bulk event reads: getAllSessionsWithEvents and every
// subscribeToAllSessions pass, which feed the LA dashboard, its exports and the
// hub's leaderboard. Production runs on the Spark plan — 50,000 document reads
// a day for the WHOLE platform, and past that every read fails until the daily
// reset, so the platform stops mid-lesson.
//
// Unbounded, a pass read every session of its window in full: up to 500
// sessions x 500 events = 250,000 reads per refresh. The LA dashboard paid
// that twice to open (its first poll and its realtime listener: 501,000),
// again on every return to the tab, the hub's leaderboard twice per render
// (getAllTeams and generateHealthAlerts), and each student heartbeat re-read
// that student's whole log (a class of 30: up to 15,000 reads a minute). It
// went unnoticed only because the per-session query had no composite index
// and failed before reading anything.
//
// The whole window still gets its events — the hub's leaderboard pools every
// run of the term, so a bound that kept only the latest lesson's sessions
// emptied its Done counts and the standings students see — but newest first,
// a page of EVENT_READ_PAGE at a time, under three limits (_windowEvents):
//   - one pass reads at most EVENT_READS_PER_PASS event documents; passes run
//     one at a time, so concurrent callers never spend it twice;
//   - a QUIET session (doc unwritten for EVENT_QUIET_MS: a finished lesson)
//     that the device does not hold yet is history, and one page reads at
//     most EVENT_HISTORY_READS_PER_PAGE of history in its life. What it does
//     not reach comes back with eventsComplete: false and is read on a later
//     visit; the leaderboard counts such a run as still loading, never as not
//     done. A LIVE session costs the pass only, so a lesson in progress is
//     never starved by history;
//   - a quiet session read in full is kept on the device (IndexedDB,
//     EVENT_STORE_DB, at its doc version; cleared at sign-out with the
//     Firestore cache), and a finished session's doc never moves again, so it
//     is read once per device: the next page, the LA dashboard in the hub's
//     frame and tomorrow's visit take it at no reads (a session watched live
//     is read once more, whole, on the first visit after it goes quiet: only
//     that copy is kept). Within a page an unchanged session is never read
//     again, and a changed one reads only what it logged after the newest
//     event held.
// Worst case per page: 3,000 history reads, plus the live lesson (each of its
// events about once, and one read per heartbeat), plus the sessions query
// (<= 500, unchanged) and, past a full one, LESSON_LOOK_BACK once, on the
// dashboard only. The hub runs two pages (itself and the dashboard frame),
// so a visit on a device that holds nothing costs at most 6,000 history
// reads, and one that holds the history costs only the live lesson. A class of
// 30 logs about 30 sessions of ~60 events a lesson (~1,800 reads), so a cold
// device fills in about a lesson and a half per visit, and only once.
const EVENT_READS_PER_PASS = 3000;
const EVENT_READ_PAGE = 100;
const EVENT_HISTORY_READS_PER_PAGE = 3000;
// Twice la-module's session keepalive (LA_SESSION_KEEPALIVE_MS, 5 min: a live
// session's doc is written at least every ~6 min), and comfortably past the
// few seconds between a replayed session doc and the events written after it
// (syncLocalStorageToFirebase), so a session read once it is quiet is read
// whole.
const EVENT_QUIET_MS = 10 * 60 * 1000;
// How long one page read may take before the pass gives up on it (_timedRead).
const EVENT_READ_TIMEOUT_MS = 20 * 1000;
// Sessions of one class and story that start less than half a day apart are one
// lesson (_markCut), and the most session documents a page reads past the end
// of a full window to find the lessons that go on there (_olderSessions).
const LESSON_SPAN_MS = 12 * 60 * 60 * 1000;
const LESSON_LOOK_BACK = 200;
// How long a page leaves that read alone after it failed.
const LESSON_LOOK_BACK_PAUSE_MS = 10 * 60 * 1000;
// The most sessions whose events one page keeps in memory: one full window
// (500) and room to switch class, least recently read dropped first, and
// never a session of the window being returned.
const EVENT_CACHE_SESSIONS = 600;
// The device store, and the most sessions it keeps (oldest stored dropped
// first). firebase-config.js deletes it by the name below at sign-out.
const EVENT_STORE_DB = 'marsvet-la-events';
const EVENT_STORE_SESSIONS = 2000;
// A session the store did not have is looked up again after the interval below: the
// other page of the hub (the dashboard in its frame, or the hub around it)
// may have read and kept it since.
const EVENT_STORE_RECHECK_MS = 60 * 1000;

// The localStorage replay (syncLocalStorageToFirebase) re-sent every local
// session not yet retired on EVERY page load. A session was retired only once
// it had an endTime, which only beforeunload stamped — and mobile Safari rarely
// fires it — so a classroom iPad re-saved the doc of every session it had ever
// recorded on each navigation, all term: a write each, several times a lesson.
//
// A session is now also retired once it is SETTLED: quiet for la-module's
// resume window (LA_SESSION_RESUME_MAX_AGE_MS, read from la-module.js where it
// is loaded), after which no tab can pick it up again, so nothing more will be
// added to it. It is sent one last time and never again. (A retired session
// that a tab does pick up again is un-retired by la-module.js
// _reopenRetiredSession.) The teacher pages (hub, LA dashboard) run the
// replay without la-module.js, so the window is repeated here for them;
// tests/unit/session-writes-and-replay-settle.test.mjs covers the replay's
// use of this window; keep the two values equal.
const LOCAL_RESUME_WINDOW_FALLBACK_MS = 2 * 60 * 60 * 1000;
// A retired session's local copy (la_session_*) is deleted once it has been
// quiet this long. Not sooner: the student progress page and the local
// standings (leaderboard-system.js getLocalCompletedSessions) are built from
// these copies, so they are the student's own record of the study on this
// device. A session not retired — anything not yet uploaded — is never
// deleted, however old.
const LOCAL_SYNCED_SESSION_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

class FirebaseService {
    constructor() {
        this.db = null;
        this.auth = null;
        this.currentUser = null;
        this.isInitialized = false;
        // The offline queue is PERSISTED to localStorage (loaded in init):
        // a memory-only queue would break "your work is safe — we'll sync when
        // you're back online" on any reload while offline.
        this.offlineQueue = [];
        // The ids of the events whose live save has not been answered yet.
        this._savingEvents = new Set();
        this.guestMode = false; // Set to true for guest users (no data collection)

        // Per-teacher read scope, resolved lazily from the signed-in user's
        // /teachers doc. null = not a teacher (student/anonymous context).
        this._teacherScopePromise = null;

        // Trailing debounce for the sessions snapshot handler.
        // Every student's session doc is rewritten every few minutes (and on
        // each station move), so a class of 30 produces a steady drip of
        // snapshots; coalescing them into one
        // pass is the difference between 30 event refetches and 1. Instance
        // property rather than a constant so tests can drive it with fake
        // timers.
        this._sessionsDebounceMs = 250;

        // The events already read, per session, shared by every bulk read on
        // the page (see _windowEvents and the read bound at the top), the
        // pass in progress, the history the page may still read, and when
        // (and at which doc version) each session was last looked up in the
        // device store.
        this._eventsCache = new Map();
        this._eventsPass = Promise.resolve();
        // The sessions around the end of a full window, per class asked for
        // (_olderSessions).
        this._olderDocs = new Map();
        // Where the account's newest sessions stop, when they are not all of
        // them, and the sessions from before that, per class asked for
        // (getEarlierSessions).
        this._windowStart = null;
        this._earlierDocs = new Map();
        this._historyReadsLeft = EVENT_HISTORY_READS_PER_PAGE;
        this._storeChecked = new Map();
        this._eventsOwner = null;

        // Initialize if Firebase is configured. The promise is kept so a read
        // can wait for init() to finish (see resolveTeacherScope).
        if (window.IS_FIREBASE_CONFIGURED) {
            this._initPromise = this.init();
        }
    }

    // localStorage key for the persisted offline queue.
    static get OFFLINE_QUEUE_KEY() { return 'marsvet-fb-offline-queue'; }

    /**
     * The uid of the teacher whose class session the student joined
     * (written by session-join.js). Stamped onto sessions/events so
     * firestore.rules can scope teacher reads server-side. Null outside a
     * class session — such records are admin-only on the server.
     */
    _activeClassTeacherUid() {
        try {
            const j = JSON.parse(localStorage.getItem('marsvet-active-class-session') || 'null');
            return (j && j.teacherUid) || null;
        } catch (_) {
            return null;
        }
    }

    _loadOfflineQueue() {
        try {
            const raw = localStorage.getItem(FirebaseService.OFFLINE_QUEUE_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            if (Array.isArray(parsed) && parsed.length > 0) {
                this.offlineQueue.push(...parsed);
            }
        } catch (_) { /* corrupt queue — start fresh */ }
    }

    _persistOfflineQueue() {
        try {
            if (this.offlineQueue.length === 0) {
                localStorage.removeItem(FirebaseService.OFFLINE_QUEUE_KEY);
            } else {
                localStorage.setItem(FirebaseService.OFFLINE_QUEUE_KEY,
                    JSON.stringify(this.offlineQueue));
            }
        } catch (_) { /* quota — in-memory queue still works for the current run */ }
    }

    _enqueueOffline(item) {
        if (this.keepAfterErasure && !this.keepAfterErasure(item)) return;
        const { userId, ...data } = item.data;
        if (data.teacherUid === undefined) data.teacherUid = this._activeClassTeacherUid();
        item.data = data;
        this.offlineQueue.push(item);
        this._persistOfflineQueue();
    }

    /**
     * Check if data writes should be blocked (guest mode, or Do Not Track).
     * @returns {boolean} true if writes should be blocked
     */
    _isWriteBlocked() {
        // Check local guestMode flag
        if (this.guestMode) return true;
        // Check the consent record as backup.
        //
        // ConsentManager first, then js/guest-mode.js. ConsentManager alone
        // was not enough: it lives in app.js, which scene-viewer.html does not
        // load, so on the AR surface the whole consent check was unreachable and a
        // declined student's writes went through unblocked. guest-mode.js
        // carries the same rule with no dependency on app.js, and
        // ConsentManager delegates to it, so the two cannot disagree.
        if (window.ConsentManager
            ? window.ConsentManager.isGuestMode()
            : !!(window.MARSVET_isGuestMode && window.MARSVET_isGuestMode())) {
            this.guestMode = true; // Cache for future checks
            return true;
        }
        // Do Not Track, honoured here and nowhere else on purpose.
        //
        // The DNT gate covers exactly the passive telemetry: saveSession,
        // saveEvent, saveEventsBatch, and the localStorage replay of sessions
        // and events (syncLocalStorageToFirebase).
        // It does NOT cover the student's own work — pendingSubmissions,
        // teamDrafts and teamDecisions are written by session-lock.js and
        // app.js against Firestore directly and never pass through here, so
        // honouring DNT costs a student nothing they were doing.
        //
        // NOT cached into this.guestMode like the check above. Guest mode is a
        // decision the student made once; DNT is a browser setting they can
        // change mid-session, and caching it would ignore them turning it ON
        // — the direction that matters.
        if (window.MARSVET_doNotTrack && window.MARSVET_doNotTrack()) {
            if (!this._dntAnnounced) {
                this._dntAnnounced = true;
            }
            return true;
        }
        return false;
    }

    async init() {
        try {
            // Initialize Firebase (js/fb/fb-init.js). It also asks for the
            // offline cache, at once, before anything reads: see below.
            const fb = MV.fb.ensure({ appCheck: true, persistence: 'multiTab', onMissingConfig: 'throw' });

            this.db = fb.db;

            // Offline persistence was NEVER enabled on the student app.
            //
            // The old code used the modular v9 cache API:
            //
            //     this.db.settings({ localCache: firebase.firestore.persistentLocalCache({
            //         tabManager: firebase.firestore.persistentMultipleTabManager() }) })
            //
            // `persistentLocalCache` and `persistentMultipleTabManager` are
            // MODULAR factories. index.html loaded firebase-firestore-compat.js
            // 9.22.0 then, whose `firebase.firestore` namespace does not have them —
            // so the expression threw `TypeError: ... is not a function` before
            // settings() was ever reached.
            //
            // And the catch only handled err.code 'failed-precondition' and
            // 'unimplemented'. A TypeError has no `.code`, so BOTH branches
            // missed and the error was swallowed in silence. No cache was ever
            // configured, and nothing said so.
            //
            // The consequence is the offline data loss the app explicitly
            // promises will not happen: with no IndexedDB cache, a write made
            // offline lives only in the SDK's volatile in-memory mutation
            // queue, and a reload, tab close or mobile background-eviction
            // (routine on a phone mid-class) discards it permanently — while
            // offline-manager tells the student "we're holding your team's
            // response on the device, and it will upload automatically the
            // moment the connection returns".
            //
            // enablePersistence is the compat API, and it is what dashboard.js
            // has been using correctly all along.
            //
            // MV.fb.ensure made the call, enablePersistence({ synchronizeTabs:
            // true }), before returning: it must run before any other
            // Firestore call, or the SDK rejects it outright. fb.persistence
            // is the promise it returned (a synchronous throw comes back as a
            // rejection), AWAITED here; init() is already async and every
            // caller goes through isInitialized, so nothing races it.
            //
            // Since the 12.x SDK the promise only says the cache was asked
            // for: it resolves at once, and the SDK opens IndexedDB at the
            // first Firestore call, where a failure (a cache left by a newer
            // SDK, a browser without IndexedDB) falls back to the memory cache
            // with the SDK's own console warning, "Falling back to memory
            // cache". So persistenceEnabled says the cache was asked for and
            // not refused at once, and the catch below fires only on an SDK
            // that still opens IndexedDB here (9.22.0 did).
            // tests/e2e/sdk-upgrade.spec.mjs shows both.
            this.persistenceEnabled = false;
            try {
                if (!fb.persistence) {
                    // No enablePersistence on this Firestore: the SDK was
                    // swapped for the modular build. Say so rather than
                    // repeating the silence described above.
                    console.error('Firebase: enablePersistence unavailable — ' +
                        'offline writes will NOT survive a reload');
                } else {
                    await fb.persistence;
                    this.persistenceEnabled = true;
                }
            } catch (err) {
                // Widened deliberately. The two known codes stay named because
                // they are expected and benign-ish; everything else is logged
                // as an error, because a swallowed persistence failure is
                // exactly what let the defect survive to launch.
                if (err && err.code === 'failed-precondition') {
                    console.warn('Firebase: another tab holds persistence — offline writes are memory-only here');
                } else if (err && err.code === 'unimplemented') {
                    console.warn('Firebase: this browser does not support offline persistence');
                } else {
                    console.error('Firebase: could not enable offline persistence:', err);
                }
            }

            this.auth = fb.auth;

            // Resolves once the persisted auth state has been restored, so
            // read-scope resolution never races the auth rehydration.
            this._authReady = new Promise(resolve => {
                const unsub = this.auth.onAuthStateChanged(() => { unsub(); resolve(); });
            });

            // Listen for auth state changes
            this.auth.onAuthStateChanged(user => {
                this.currentUser = user;
                // The read scope is tied to the signed-in user — re-resolve
                // on any change.
                this._teacherScopePromise = null;
                if (user) {
                    this.processOfflineQueue();
                }
            });

            // Restore anything a previous offline run left behind.
            this._loadOfflineQueue();

            // Listen for network status to sync offline data
            window.addEventListener('online', () => {
                this.processOfflineQueue();
            });

            // Also check localStorage for any unsaved data on init
            this.syncLocalStorageToFirebase();

            this.isInitialized = true;

        } catch (error) {
            console.error('Firebase initialization error:', error);
        }
    }

    // ==========================================
    // AUTHENTICATION
    // ==========================================

    /**
     * Sign in anonymously - for quick start without registration
     */
    async signInAnonymously() {
        if (!this.auth) return null;

        try {
            const result = await this.auth.signInAnonymously();
            return result.user;
        } catch (error) {
            console.error('Firebase: Anonymous sign-in error:', error);
            return null;
        }
    }

    /**
     * Ensure an authenticated session exists before a Firestore write.
     *
     * Many startup/consent-time writes (pseudonymised_ids, teams,
     * roleRotationHistory) target collections whose rules require
     * request.auth != null. Those writes can fire before any sign-in
     * has happened, and would then fail with "Missing or insufficient
     * permissions" and silently fall back to localStorage. ensureAuth()
     * guarantees an anonymous session first.
     *
     * Idempotent and concurrency-safe: returns the current user if already
     * signed in, otherwise performs a single shared anonymous sign-in even
     * if called many times at once. Skips entirely in guest mode (guests
     * deliberately do not write research data).
     *
     * IMPORTANT: ensureAuth() must decide AFTER the persisted auth
     * session has been restored. Checking auth.currentUser synchronously
     * races Firebase's async auth rehydration — at boot currentUser is still
     * null even for a student signed in with email/password, so a boot-time
     * caller (pseudonymised-id sync) would sign in anonymously and REPLACE the
     * student's real session. The rostered-teams query would then fail
     * (rules require the token email) and the login gate would bounce the
     * student out on the next visit. Awaiting _authReady (the
     * first onAuthStateChanged tick) guarantees an existing session — email
     * OR anonymous — is never downgraded.
     *
     * @returns {Promise<Object|null>} the auth user, or null if unavailable
     */
    async ensureAuth() {
        if (!this.auth) return null;
        if (this.guestMode) return null;
        // Wait for auth-state rehydration before deciding anything.
        await this._authSettled();
        // Never downgrade an existing session (real email user or anonymous).
        if (this.auth.currentUser) return this.auth.currentUser;
        // Coalesce concurrent callers onto one sign-in attempt.
        if (!this._ensureAuthPromise) {
            this._ensureAuthPromise = this.signInAnonymously()
                .finally(() => { this._ensureAuthPromise = null; });
        }
        return this._ensureAuthPromise;
    }

    /**
     * Resolves once the persisted sign-in has been restored (the first
     * onAuthStateChanged tick). Raced against a timeout because a wedged auth
     * IndexedDB can stall that tick indefinitely and callers only need
     * best-effort auth.
     *
     * The session and event writers wait on it too: firestore.rules takes a
     * session or an event only with its writer's uid as userId, and a write
     * made at boot, before the restore, would carry none.
     * @private
     */
    _authSettled() {
        if (!this._authReady) return Promise.resolve();
        return Promise.race([
            this._authReady,
            new Promise(resolve => setTimeout(resolve, 6000))
        ]);
    }

    /**
     * The uid a session or event is stamped with (userId). The auth object
     * has the account before the onAuthStateChanged listener copies it to
     * currentUser.
     * @private
     */
    _writerUid() {
        const user = (this.auth && this.auth.currentUser) || this.currentUser;
        return (user && user.uid) || null;
    }

    /**
     * Sign out
     */
    async signOut() {
        if (!this.auth) return;
        await this.auth.signOut();
    }

    // ==========================================
    // SESSION & EVENT STORAGE
    // ==========================================

    /**
     * Save session to Firebase.
     * GUEST MODE: No data is written for guest users.
     */
    async saveSession(sessionData, opts = {}) {
        if (this._isWriteBlocked()) {
            return;
        }

        if (!this.db) {
            if (opts.requeue !== false) this._enqueueOffline({ type: 'session', data: sessionData });
            return;
        }

        try {
            await this._authSettled();
            // merge:true — the live-session heartbeat re-saves the session doc every
            // few minutes, and other writers (condition-system.js) merge partial
            // fields onto the same doc; a full .set() would wipe theirs.
            await this.db.collection('sessions').doc(sessionData.sessionId).set({
                ...sessionData,
                // Ownership stamp for server-side per-teacher isolation.
                teacherUid: sessionData.teacherUid === undefined ? this._activeClassTeacherUid() : sessionData.teacherUid,
                userId: this._writerUid(),
                savedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
            return true;
        } catch (error) {
            console.error('Firebase: Session save error:', error);
            if (opts.requeue !== false) this._enqueueOffline({ type: 'session', data: sessionData });
            return false;
        }
    }

    /**
     * Save event to Firebase (real-time).
     * GUEST MODE: No data is written for guest users.
     */
    /**
     * @returns {Promise<boolean>} true only when the event is IN Firestore.
     *   The caller marks it synced on true, which is what keeps the
     *   localStorage replay from writing it a second time — see logEvent.
     */
    async saveEvent(event) {
        if (this._isWriteBlocked()) {
            return false;
        }

        if (!this.db) {
            this._enqueueOffline({ type: 'event', data: event });
            return false;
        }

        this._savingEvents?.add(event.eventId);
        try {
            await this._authSettled();
            await this._eventRef(event).set(this._eventDoc(event));
            return true;
        } catch (error) {
            console.error('Firebase: Event save error:', error);
            this._enqueueOffline({ type: 'event', data: event });
            return false;
        } finally {
            this._savingEvents?.delete(event.eventId);
        }
    }

    /**
     * Where one event is stored: under its own id (a random one for a row
     * that carries none).
     *
     * The SDK sends a write again when the line drops or the page closes
     * before the answer came, and the next page's replay sends the event once
     * more. Each copy lands on the document that is there and changes nothing
     * in it but the time of saving (firestore.rules, /events).
     * @private
     */
    _eventRef(event) {
        const events = this.db.collection('events');
        return event?.eventId ? events.doc(event.eventId) : events.doc();
    }

    /**
     * The stored shape of one event.
     *
     * _synced is bookkeeping the WRITER owns (see logEvent): it says the
     * event has already reached Firestore, so the localStorage replay must
     * skip it. It travels with the event through localStorage and must never
     * reach the research data.
     * @private
     */
    _eventDoc(event) {
        const { _synced, ...rest } = event || {};
        return {
            ...rest,
            teacherUid: rest.teacherUid === undefined ? this._activeClassTeacherUid() : rest.teacherUid,
            userId: this._writerUid(),
            savedAt: firebase.firestore.FieldValue.serverTimestamp()
        };
    }

    /**
     * One batch of events; answers with those that landed.
     *
     * The rules judge a batch whole, so one event they refuse held back all
     * the others, and the same batch was refused again on every load. A
     * refused batch goes up again in halves, down to the single event.
     * Any other failure (no connection, the day's limit) would meet every
     * event alike, and so does a refusal of the account itself: after twelve
     * in a row the rest waits for the next load.
     * @private
     */
    async _commitEvents(events, refused) {
        if (refused.inARow > 12) return [];
        try {
            const batch = this.db.batch();
            events.forEach(event => batch.set(this._eventRef(event), this._eventDoc(event)));
            await batch.commit();
            refused.inARow = 0;
            return events;
        } catch (error) {
            console.error('Firebase: Batch save error:', error);
            if (error?.code !== 'permission-denied' && error?.code !== 'invalid-argument') return [];
            refused.inARow++;
            if (events.length < 2) return [];
            const half = Math.ceil(events.length / 2);
            return [
                ...await this._commitEvents(events.slice(0, half), refused),
                ...await this._commitEvents(events.slice(half), refused),
            ];
        }
    }

    /**
     * Batch save multiple events.
     * GUEST MODE: No data is written for guest users.
     * @param {Set} [opts.saved] takes the events that landed, for a caller
     *   that has to know which ones when not all did.
     */
    async saveEventsBatch(events, opts = {}) {
        if (this._isWriteBlocked()) return;
        if (!this.db || events.length === 0) return;
        await this._authSettled();

        // Firestore rejects any WriteBatch over 500 writes. One giant
        // batch meant a long-offline tablet replaying its queue (cap 2000)
        // failed as a unit, re-enqueued in full, and stayed wedged for ever
        // even on a healthy network — the queue could only shrink by the cap
        // dropping its oldest entries. Chunked: each chunk commits
        // atomically, so a retry can never duplicate a subset of a
        // committed chunk (the same property, now per chunk).
        let allOk = true;
        const refused = { inARow: 0 };
        for (let i = 0; i < events.length; i += EVENT_WRITE_CHUNK) {
            const slice = events.slice(i, i + EVENT_WRITE_CHUNK);
            const landed = new Set(await this._commitEvents(slice, refused));
            landed.forEach(event => opts.saved?.add(event));
            const left = slice.filter(event => !landed.has(event));
            if (!left.length) continue;
            // What did not land is re-enqueued, not dropped;
            // committed events stay committed. The localStorage
            // replay opts OUT of the re-enqueue: unsynced events
            // will be retried, and holding the same
            // events in the offline queue too would send them twice. The
            // second time changes nothing in the database, but it costs
            // one of the day's writes.
            if (opts.requeue !== false) {
                left.forEach(event => this._enqueueOffline({ type: 'event', data: event }));
            }
            allOk = false;
        }
        if (!allOk) this._capOfflineQueue();
        return allOk;
    }

    /**
     * Bound the offline queue.
     *
     * Re-enqueueing on failure is what makes unbounded growth newly possible:
     * a PERMANENT failure (a rules denial, a malformed event) would otherwise
     * re-add the same batch on every retry until the tab dies. Keep the
     * NEWEST, as la-module's saveToLocalStorage does, and say once what was dropped rather than losing
     * events silently — which is the bug the cap exists to stop.
     * @private
     */
    _capOfflineQueue() {
        const MAX_QUEUED = 2000;
        if (this.offlineQueue.length <= MAX_QUEUED) return;
        const dropped = this.offlineQueue.length - MAX_QUEUED;
        this.offlineQueue = this.offlineQueue.slice(-MAX_QUEUED);
        if (!this._queueCapWarned) {
            this._queueCapWarned = true;
            console.warn(`Firebase: offline queue exceeded ${MAX_QUEUED} items; ` +
                         `dropped the ${dropped} oldest to keep accepting new ones.`);
        }
        this._persistOfflineQueue();
    }

    /**
     * Process offline queue when connection is restored
     */
    async processOfflineQueue() {
        if (this._replaying || this.offlineQueue.length === 0) return;
        // A guest or a tracking preference can pause a shared device's uploads.
        if (!this.db || this._isWriteBlocked()) return;

        // Offline writes wait for a connection. The online event retries them.
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

        // Keep unsent rows on disk while another write waits or fails.
        // A withdrawal or a new save can change the queue during an upload.
        const sessions = [], events = [];
        for (const item of this.offlineQueue) {
            // A retry keeps the original teacher and uses the current writer.
            if (item.data.teacherUid === undefined) item.data.teacherUid = null;
            delete item.data.userId;
            if (item.type === 'event') events.push(item);
            else if (item.type === 'session') sessions.push(item);
        }
        this._replaying = true;
        try {
            const saved = new Set();
            for (const item of sessions) {
                if (await this.saveSession(item.data, { requeue: false })) saved.add(item);
            }
            if (saved.size) {
                this.offlineQueue = this.offlineQueue.filter(row => !saved.has(row));
                this._persistOfflineQueue();
            }
            for (let i = 0; i < events.length; i += EVENT_WRITE_CHUNK) {
                const chunk = events.slice(i, i + EVENT_WRITE_CHUNK);
                const landed = new Set();
                const all = await this.saveEventsBatch(chunk.map(row => row.data), { requeue: false, saved: landed });
                const sent = new Set(chunk.filter(row => all || landed.has(row.data)));
                if (sent.size) {
                    this.offlineQueue = this.offlineQueue.filter(row => !sent.has(row));
                    this._markLocalEvents([...sent].map(row => row.data));
                    if (i + EVENT_WRITE_CHUNK < events.length) this._persistOfflineQueue();
                }
            }
        } finally {
            this._replaying = false;
            this._persistOfflineQueue();
        }
    }

    /**
     * Mark the device's own copies of events that are in Firestore now.
     *
     * An event whose live save failed is in two places, the offline queue and
     * the session's copy, and each would send it.
     * @private
     */
    _markLocalEvents(events) {
        const bySession = new Map();
        for (const event of events) {
            if (!event?.sessionId || !event.eventId) continue;
            if (!bySession.has(event.sessionId)) bySession.set(event.sessionId, new Set());
            bySession.get(event.sessionId).add(event.eventId);
        }
        bySession.forEach((sent, sessionId) => this._markSessionEvents(sessionId, sent));
    }

    /**
     * Mark one session's events, on the page and in its stored copy, as sent.
     * False when the device had no room for the marks: they are kept in
     * memory for the next replay on this page.
     * @private
     */
    _markSessionEvents(sessionId, sent) {
        const mark = events => {
            for (const e of events || []) {
                if (e && sent.has(e.eventId)) e._synced = true;
            }
        };
        const current = this._readLocalSession(sessionId);
        if (window.LA && window.LA.sessionId === sessionId) mark(window.LA.events);
        if (!current) return true;
        mark(current.events);
        try {
            localStorage.setItem(`la_session_${sessionId}`, JSON.stringify(current));
            return true;
        } catch (error) {
            if (!this._unpersistedEventMarks) this._unpersistedEventMarks = new Map();
            this._unpersistedEventMarks.set(sessionId,
                new Set([...(this._unpersistedEventMarks.get(sessionId) || []), ...sent]));
            console.warn('Firebase: could not store event marks', sessionId, error);
            return false;
        }
    }

    /**
     * Sync any localStorage data that hasn't been pushed to Firebase.
     *
     * A session is RETIRED (la_synced_sessions) once it is finished — ended,
     * or settled (_localSessionFinished) — and its last upload landed, and a
     * retired session is never sent again; until then it is re-sent on every
     * load. See LOCAL_RESUME_WINDOW_FALLBACK_MS at the top for why settled
     * counts, and la-module.js _reopenRetiredSession for a retired session a
     * tab picks up again. Retired copies are pruned after
     * LOCAL_SYNCED_SESSION_RETENTION_MS (_pruneLocalSessions).
     */
    async syncLocalStorageToFirebase() {
        if (!this.db) return;
        // Nothing can be sent while writes are blocked (guest mode, Do Not
        // Track), so nothing may be marked as sent either: saveEventsBatch
        // returns without writing, and that read as a batch that landed, so a
        // finished session was retired with its events never uploaded — and,
        // retired, it would now be pruned. Left alone, it is sent if the
        // block lifts, as an unfinished one always was.
        if (this._isWriteBlocked()) return;

        try {
            // Get all session IDs from localStorage
            const sessionIds = JSON.parse(localStorage.getItem('la_sessions') || '[]');
            const syncedSessions = JSON.parse(localStorage.getItem('la_synced_sessions') || '[]');

            for (const sessionId of sessionIds) {
                // Skip if already synced
                if (syncedSessions.includes(sessionId)) continue;
                // The analytics page keeps its sample sessions in the same
                // list. They are made up, and none of them is study data.
                if (String(sessionId).startsWith('demo_')) continue;

                const data = localStorage.getItem(`la_session_${sessionId}`);
                if (data) {
                    const parsed = JSON.parse(data);
                    // An event in the offline queue is sent from there and
                    // marked then (_markLocalEvents); one whose live save is
                    // under way is marked by it, or joins the queue. Read
                    // with the copy above, before anything is awaited. Until
                    // they are marked the session is not finished with.
                    const queued = new Set(this._savingEvents);
                    for (const row of this.offlineQueue || []) {
                        if (row?.type === 'event' && row.data?.eventId) queued.add(row.data.eventId);
                    }

                    // Save session. Not queued when it fails: the copy here is
                    // sent again on the next load, and the queue outlives the
                    // student, so a row the rules refuse was tried for ever.
                    const sessionOk = !parsed.session || await this.saveSession(
                        { ...parsed.session, teacherUid: parsed.session.teacherUid ?? null }, { requeue: false }) !== false;

                    // Both writers mark confirmed events on the object so truncation cannot shift the mark.
                    const countKey = `la_synced_count_${sessionId}`;
                    const legacyCount = localStorage.getItem(countKey);
                    const remembered = this._unpersistedEventMarks?.get(sessionId);
                    if (legacyCount !== null || remembered) {
                        (parsed.events || []).forEach((e, i) => {
                            if (e && (remembered?.has(e.eventId) || (i < Number(legacyCount) && e._synced === undefined))) e._synced = true;
                        });
                    }
                    const unsent = (parsed.events || []).filter((e) => !(e && e._synced));
                    const freshEvents = unsent.filter((e) => !(e?.eventId && queued.has(e.eventId)))
                        .map(e => ({ ...e, teacherUid: e?.teacherUid ?? null }));
                    let batchOk = true;
                    if (freshEvents.length > 0 || legacyCount !== null || remembered) {
                        const landed = new Set();
                        if (freshEvents.length) batchOk = await this.saveEventsBatch(freshEvents, { requeue: false, saved: landed }) === true;
                        if (batchOk || landed.size) {
                            const left = new Set(batchOk ? [] : freshEvents.filter(e => !landed.has(e)).map(e => e.eventId));
                            const sent = new Set((parsed.events || []).map(e => e && e.eventId)
                                .filter(id => id && !queued.has(id) && !left.has(id)));
                            if (this._markSessionEvents(sessionId, sent)) {
                                this._unpersistedEventMarks?.delete(sessionId);
                                if (legacyCount !== null) localStorage.removeItem(countKey);
                            }
                        }
                    }
                    if (freshEvents.length < unsent.length) batchOk = false;

                    // Mark as synced — but only FINISHED sessions: ended, or
                    // settled (_localSessionFinished). A session still in
                    // progress at sync time must be re-synced on the next
                    // load, or Firestore keeps a stale mid-run snapshot
                    // forever (endTime, weekNumber and any later events would
                    // never land). Checked again on the copy as it is NOW,
                    // after the awaits above: the page may have resumed it
                    // meanwhile (which clears its endTime).
                    // A failed batch, or a failed session row, must not mark
                    // the session synced either: doing so retires a session
                    // whose data never arrived, and nothing would ever look at
                    // it again.
                    if (parsed.session && batchOk && this._localSessionFinished(parsed) &&
                            this._localSessionFinished(this._readLocalSession(sessionId)) && sessionOk) {
                        // Re-read, not the list read before the awaits: a
                        // session la-module un-retired meanwhile must stay so.
                        const retired = JSON.parse(localStorage.getItem('la_synced_sessions') || '[]');
                        if (!retired.includes(sessionId)) retired.push(sessionId);
                        try {
                            localStorage.setItem('la_synced_sessions', JSON.stringify(retired));
                            this._unpersistedEventMarks?.delete(sessionId);
                        }
                        catch (error) { console.warn('Firebase: could not retire session', sessionId, error); }
                    }
                }
            }

            this._pruneLocalSessions();
        } catch (error) {
            console.error('Firebase: localStorage sync error:', error);
        }
    }

    /**
     * la-module.js's resume window (see LOCAL_RESUME_WINDOW_FALLBACK_MS).
     * Read when the replay runs, not when this file loads: la-module.js loads
     * after it.
     * @private
     */
    _localResumeWindowMs() {
        return (typeof LA_SESSION_RESUME_MAX_AGE_MS === 'number')
            ? LA_SESSION_RESUME_MAX_AGE_MS
            : LOCAL_RESUME_WINDOW_FALLBACK_MS;
    }

    /** One local session copy ({ session, events }), or null. @private */
    _readLocalSession(sessionId) {
        try {
            const parsed = JSON.parse(localStorage.getItem(`la_session_${sessionId}`) || 'null');
            return (parsed && typeof parsed === 'object') ? parsed : null;
        } catch (e) {
            return null;
        }
    }

    /**
     * The newest moment a local session copy records — its start, its end,
     * the heartbeat's lastActivityAt, its newest event — or 0 when it
     * records none.
     * @private
     */
    static _localSessionLastActivityMs(parsed) {
        const s = (parsed && parsed.session) || {};
        const times = [s.startTime, s.endTime, s.lastActivityAt];
        for (const e of (Array.isArray(parsed && parsed.events) ? parsed.events : [])) {
            if (e) times.push(e.timestamp);
        }
        let last = 0;
        for (const t of times) {
            const ms = (typeof t === 'string') ? Date.parse(t) : NaN;
            if (isFinite(ms) && ms > last) last = ms;
        }
        return last;
    }

    /**
     * Is this local session finished, as far as the replay is concerned?
     * Ended (an endTime), or SETTLED: quiet for the resume window, so no tab
     * can pick it up again — which is what finishes the sessions no unload
     * handler ever ended. A copy that records no time at all cannot be
     * settled (it is re-sent, as before), and a missing copy is not finished:
     * there is nothing to tell.
     * @private
     */
    _localSessionFinished(parsed) {
        if (!parsed || !parsed.session) return false;
        if (parsed.session.endTime) return true;
        const last = FirebaseService._localSessionLastActivityMs(parsed);
        return last > 0 && Date.now() - last >= this._localResumeWindowMs();
    }

    /**
     * Delete the local copies of RETIRED sessions quiet for
     * LOCAL_SYNCED_SESSION_RETENTION_MS: the copy (la_session_*), its
     * index entry (la_sessions) and its high-water mark. Never a session
     * that is not retired — retired means its last upload landed — and
     * never one whose age the copy cannot tell.
     *
     * The id stays in la_synced_sessions: should a page that still holds
     * the session in memory write it again, the replay must keep treating it
     * as sent rather than send its events a second time.
     *
     * A session id carries its start time (la-module generateSessionId), and
     * a session lasts hours, not months, so a copy is opened only when its
     * id says it may be old enough.
     * @private
     */
    _pruneLocalSessions() {
        try {
            const retired = new Set(JSON.parse(localStorage.getItem('la_synced_sessions') || '[]'));
            if (!retired.size) return;
            const index = JSON.parse(localStorage.getItem('la_sessions') || '[]');
            if (!Array.isArray(index)) return;
            const now = Date.now();
            const expired = (sessionId) => {
                if (!retired.has(sessionId)) return false;
                const m = /^sess_(\d+)_/.exec(String(sessionId));
                if (m && now - Number(m[1]) < LOCAL_SYNCED_SESSION_RETENTION_MS) return false;
                const parsed = this._readLocalSession(sessionId);
                const last = parsed ? FirebaseService._localSessionLastActivityMs(parsed) : 0;
                return last > 0 && now - last >= LOCAL_SYNCED_SESSION_RETENTION_MS;
            };
            const keep = [];
            for (const sessionId of index) {
                if (!expired(sessionId)) { keep.push(sessionId); continue; }
                localStorage.removeItem(`la_session_${sessionId}`);
                localStorage.removeItem(`la_synced_count_${sessionId}`);
            }
            if (keep.length !== index.length) {
                localStorage.setItem('la_sessions', JSON.stringify(keep));
            }
        } catch (e) {
            // Storage unreadable: keep everything, prune on a later load.
        }
    }

    // ==========================================
    // TEACHER READ SCOPE (server-side per-teacher isolation)
    // ==========================================

    /**
     * Resolve the signed-in user's read scope over the research
     * collections. firestore.rules only allows:
     *   - a teacher to read sessions/events stamped with THEIR uid
     *     (queries must carry where('teacherUid','==',uid) — rules are not
     *     filters, an unscoped query is denied outright), or
     *   - a verified admin (teachers/{uid}.isAdmin) to read everything.
     *
     * Returns { uid, isAdmin } for a signed-in teacher, or null for
     * everyone else (anonymous students, guests, no auth). With a null
     * scope the read methods below run unscoped and the server denies
     * them — callers already treat that as "no remote data" and fall
     * back to localStorage.
     *
     * The answer waits for init() and the auth restore, so a teacher's read
     * never runs before their scope is known.
     */
    async resolveTeacherScope() {
        // init() assigns this.auth (and _authReady) only after
        // enablePersistence settles, which can take seconds on a cold
        // IndexedDB, and the LA dashboard starts its first poll and its
        // realtime listener at DOMContentLoaded, inside that window. Both
        // found no auth here, resolved no scope and ran UNSCOPED: for an
        // activated non-admin teacher the rules denied them ("Missing or
        // insufficient permissions" from getAllSessionsWithEvents and
        // subscribeToAllSessions), and the realtime listener stayed dead for
        // the life of the page, while a read made after init() resolved the
        // teacher's scope and succeeded. init() catches its own errors, so
        // the wait cannot throw.
        if (this._initPromise) await this._initPromise;
        if (!this.db || !this.auth) return null;
        // The demonstration environment runs BOTH roles on one stand-in
        // account, and seeds /teachers/fake-teacher-uid so the hub's auth gate
        // passes. The test below ("non-anonymous AND has a teachers doc")
        // therefore matched on the STUDENT pages too, resolving a teacher
        // scope for a student — so every read filtered on
        // teacherUid == 'fake-teacher-uid' while the demo's own writes stamp
        // null, because a sandbox has no class session to join and
        // _activeClassTeacherUid() reads a key nothing ever writes. Reads and
        // writes disagreed on every record, so every scoped read came back
        // empty and stayed empty: the demo's progress page and teacher hub
        // showed nothing at all, no matter how much the visitor did.
        //
        // A demo has exactly one tenant and no other teacher's data to keep
        // apart, so it reads unscoped — which is also what the null-scope
        // contract above already means everywhere else.
        try {
            if (sessionStorage.getItem('marsvet-demo-mode') === '1') return null;
        } catch (e) { /* no sessionStorage — not the demo */ }
        if (this._teacherScopePromise) return this._teacherScopePromise;
        this._teacherScopePromise = (async () => {
            try {
                if (this._authReady) await this._authReady;
                const user = this.auth.currentUser;
                if (!user || user.isAnonymous) return null;
                const doc = await this.db.collection('teachers').doc(user.uid).get();
                if (!doc.exists) return null;
                return { uid: user.uid, isAdmin: doc.data().isAdmin === true };
            } catch (err) {
                // Transient failure — uncache so the next call retries
                // instead of pinning the dashboard to an empty scope.
                console.warn('Firebase: teacher scope resolution failed:', err);
                this._teacherScopePromise = null;
                return null;
            }
        })();
        return this._teacherScopePromise;
    }

    /**
     * Base query over a research collection, scoped to the caller's own
     * teacherUid stamp unless they are an admin.
     */
    async _scopedCollection(name) {
        const scope = await this.resolveTeacherScope();
        let query = this.db.collection(name);
        if (scope && !scope.isAdmin) {
            query = query.where('teacherUid', '==', scope.uid);
        }
        return query;
    }

    /**
     * The visible docs of a snapshot over `sessions` or
     * `events`, both of which the right-to-erasure cascade tags.
     *
     * MARK tags a withdrawing learner's docs and PURGE deletes them seven days
     * later; in between they are still in Firestore answering queries. Every
     * read below goes through here, because FirebaseService is where a snapshot
     * stops being a snapshot: `getAllSessionsWithEvents` feeds BOTH the
     * leaderboard (hub.html, student-progress.html, the LA dashboard) and the
     * LA dashboard's own tables, and `subscribeToAllSessions` drives that
     * dashboard live. Filtering in the consumers left FirebaseService as the one
     * place all of them share and none of them guarded.
     *
     * Fails CLOSED, like the rail's guard: every page that loads FirebaseService
     * loads erasure-filter.js first and a test pins that, so the fallback is
     * unreachable — but an empty table is a better failure than a withdrawn
     * learner's sessions in a teacher's export.
     */
    /**
     * True for documents seeded by the automated end-to-end suite. The suite
     * drives the real pages against the real project (the app ships one
     * firebase config), so its probe sessions land in the production
     * database under reserved names. They are test fixtures, not research
     * data, and must never surface on teacher dashboards, grades, or
     * exports. The reserved names: any teamName/className starting with
     * "E2E ", plus the literal "e2e-team".
     */
    static _isE2eProbe(v) {
        const t = String((v && v.teamName) || '');
        const c = String((v && v.className) || '');
        return t === 'e2e-team' || t.indexOf('E2E ') === 0 || c.indexOf('E2E ') === 0;
    }

    _visibleDocs(snapshot) {
        const docs = (snapshot && snapshot.docs) || [];
        const filter = (typeof window !== 'undefined') && window.MarsErasure;
        if (filter && typeof filter.keep === 'function') {
            return filter.keep(docs)
                .filter((d) => !FirebaseService._isE2eProbe(d.data && d.data()));
        }
        if (!FirebaseService._warnedNoErasureFilter) {
            FirebaseService._warnedNoErasureFilter = true;
            console.error('[Firebase] MarsErasure missing — refusing to return ' +
                'unfiltered research reads');
        }
        return [];
    }

    // ==========================================
    // REAL-TIME LISTENERS (for teacher dashboard)
    // ==========================================
    //
    // The on*Update listeners attach asynchronously (the read scope has to
    // resolve first) but still return an unsubscribe function synchronously.

    /**
     * Listen to sessions in real-time
     */
    onSessionsUpdate(callback) {
        if (!this.db) return () => {};

        let unsub = null;
        let cancelled = false;
        this._scopedCollection('sessions').then(query => {
            if (cancelled) return;
            unsub = query
                .orderBy('savedAt', 'desc')
                .limit(100)
                .onSnapshot(snapshot => {
                    const sessions = [];
                    this._visibleDocs(snapshot).forEach(doc => {
                        sessions.push({ id: doc.id, ...doc.data() });
                    });
                    callback(sessions);
                }, error => {
                    console.error('Firebase: Sessions listener error:', error);
                });
        });
        return () => { cancelled = true; if (unsub) unsub(); };
    }

    /**
     * Listen to events in real-time (for specific session or all)
     */
    onEventsUpdate(callback, sessionId = null) {
        if (!this.db) return () => {};

        let unsub = null;
        let cancelled = false;
        this._scopedCollection('events').then(base => {
            if (cancelled) return;
            let query = base
                .orderBy('savedAt', 'desc')
                .limit(500);

            if (sessionId) {
                query = query.where('sessionId', '==', sessionId);
            }

            unsub = query.onSnapshot(snapshot => {
                const events = [];
                this._visibleDocs(snapshot).forEach(doc => {
                    events.push({ id: doc.id, ...doc.data() });
                });
                callback(events);
            }, error => {
                console.error('Firebase: Events listener error:', error);
            });
        });
        return () => { cancelled = true; if (unsub) unsub(); };
    }

    /**
     * Listen to active sessions (sessions without endTime)
     */
    onActiveSessionsUpdate(callback) {
        if (!this.db) return () => {};

        let unsub = null;
        let cancelled = false;
        this._scopedCollection('sessions').then(query => {
            if (cancelled) return;
            unsub = query
                .where('endTime', '==', null)
                .onSnapshot(snapshot => {
                    const sessions = [];
                    this._visibleDocs(snapshot).forEach(doc => {
                        sessions.push({ id: doc.id, ...doc.data() });
                    });
                    callback(sessions);
                }, error => {
                    console.error('Firebase: Active sessions listener error:', error);
                });
        });
        return () => { cancelled = true; if (unsub) unsub(); };
    }

    // ==========================================
    // AGGREGATION QUERIES (for analytics)
    // ==========================================

    /**
     * Get sessions by specialization
     */
    async getSessionsBySpecialization(specialization) {
        if (!this.db) return [];

        try {
            const base = await this._scopedCollection('sessions');
            const snapshot = await base
                .where('specialization', '==', specialization)
                .orderBy('startTime', 'desc')
                .get();

            return this._visibleDocs(snapshot).map(doc => ({ id: doc.id, ...doc.data() }));
        } catch (error) {
            console.error('Firebase: Query error:', error);
            return [];
        }
    }

    /**
     * Get every session recorded in Firestore, newest first, with each
     * session's events attached under a plain .events array to match the
     * shape the legacy localStorage path produces. Used by the teacher-
     * side LA dashboard so that data written from any student's browser
     * shows up for any teacher that opens the dashboard.
     *
     * @param {number} [limit=500] - Upper bound on sessions returned.
     * @param {{classId?: string, className?: string, markCut?: boolean, strict?: boolean}} [opts] -
     *   strict: from the server, or an error: for a file that would look
     *   complete. Any other read may be answered from the device's own copy,
     *   and one that fails gives an empty list. markCut: false for a caller that never looks at `cut` (_markCut): it
     *   saves the read past a full window. With a classId the window is that
     *   class's own, and its lessons from before a rename are in it. When
     *   className is given (or the read by id fails), the
     *   fetch window is scoped to that class SERVER-SIDE. Without it, the
     *   newest `limit` sessions across ALL the caller's classes share one
     *   budget — a few weeks into a term the early weeks fall out of the
     *   window and the selected class's Done counts and trends silently
     *   shrink, because the post-hoc class filter ran only after the fetch.
     */
    async getAllSessionsWithEvents(limit = 500, opts = {}) {
        const strict = !!(opts && opts.strict);
        if (!this.db) {
            if (strict && window.IS_FIREBASE_CONFIGURED) throw new Error('no database');
            return [];
        }
        await this._cacheOwner();

        const markCut = !(opts && opts.markCut === false);
        if (opts && opts.classId) {
            try {
                const own = await this._ownSessions(opts.classId);
                const snap = await own.orderBy('startTime', 'desc').limit(limit).get();
                const before = markCut ? this._olderSessions(own, snap, limit, 'id:' + opts.classId) : [];
                const sessions = this._visibleDocs(snap).map(doc => ({ id: doc.id, ...doc.data() }));
                return this._markCut(await this._windowEvents(sessions), await before);
            } catch (err) {
                // Its index is still being built, or the read failed: by name, as below.
                console.warn('[Firebase] the sessions of the class could not be read by its id:', err);
            }
        }

        let sessionDocs = [];
        let older = [];
        try {
            // "All" means all the caller may read: a teacher's own stamped
            // sessions, or everything for an admin. Students resolve a null
            // scope, get denied here, and fall back to localStorage.
            const base = await this._scopedCollection('sessions');
            const scoped = (opts && opts.className)
                ? base.where('className', '==', opts.className)
                : base;
            const newest = scoped
                .orderBy('startTime', 'desc')
                .limit(limit);
            const snap = await (strict ? this._timedRead(newest.get({ source: 'server' })) : newest.get());
            if (markCut) older = this._olderSessions(scoped, snap, limit, (opts && opts.className) || '');
            sessionDocs = this._visibleDocs(snap);
            if (scoped === base) this._noteWindow(snap, limit);
        } catch (err) {
            if (strict) throw err;
            // The class-scoped shape needs its composite index; if that (or a
            // transient failure) rejects, fall back to the unscoped window —
            // the consumers' post-hoc class filter still applies, so the fallback
            // degrades to the old behaviour rather than an empty board.
            if (opts && opts.className) {
                console.warn('[Firebase] class-scoped sessions query failed — using the unscoped window:', err);
                try {
                    const base = await this._scopedCollection('sessions');
                    const snap = await base
                        .orderBy('startTime', 'desc')
                        .limit(limit)
                        .get();
                    if (markCut) older = this._olderSessions(base, snap, limit);
                    sessionDocs = this._visibleDocs(snap);
                } catch (err2) {
                    console.warn('[Firebase] getAllSessionsWithEvents sessions query failed:', err2);
                    return [];
                }
            } else {
                console.warn('[Firebase] getAllSessionsWithEvents sessions query failed:', err);
                return [];
            }
        }

        // Same N+1 as the snapshot handler: getAllSessionsWithEvents awaited every
        // session's events one after another. Concurrent now, and under the
        // read bound (_windowEvents); a per-session failure still degrades to
        // an empty list rather than killing the batch, and is retried.
        const sessions = sessionDocs.map(doc => ({ id: doc.id, ...doc.data() }));
        return this._markCut(await this._windowEvents(sessions), await older);
    }

    /**
     * The signed-in teacher's own sessions, of one class by its id or of all.
     * An admin's too: every teacher's first class is C01, so with no answer on
     * who is signed in there is no such read.
     * @private
     */
    async _ownSessions(classId) {
        const scope = await this.resolveTeacherScope();
        if (!scope) throw new Error('no teacher is signed in');
        const own = this.db.collection('sessions').where('teacherUid', '==', scope.uid);
        return classId ? own.where('classId', '==', classId) : own;
    }

    /** Where a window of the account's newest sessions stops; null when it holds them all. @private */
    _noteWindow(snap, limit) {
        this._windowStart = (snap.size >= limit && snap.docs.length)
            ? snap.docs[snap.docs.length - 1].data().startTime : null;
    }

    /** Whether the account has sessions that its window of the newest ones leaves out. */
    get windowIsFull() {
        return !!this._windowStart;
    }

    /**
     * The teacher's own sessions, of one class or of all, that the window of
     * the account's newest ones leaves out, with their events, newest first
     * (some of the window's last can be among them). None while the window
     * holds everything, and nothing is read then. A page reads them once, and
     * after that only what has left the window since. Null while the index is
     * still being built. Any other failure throws: a caller must not take part
     * of a class for all of it.
     */
    async getEarlierSessions(classId = null, limit = 2000) {
        if (!this.db) return [];
        await this._cacheOwner();
        const until = this._windowStart;
        if (!until) return [];
        const before = this._earlierDocs.get(classId);
        const read = (async () => {
            const held = (before && await before.catch(() => null)) || { until: '', sessions: new Map(), full: false };
            if (until <= held.until) return held;
            const own = (await this._ownSessions(classId)).where('startTime', '<=', until);
            // From the server only: without a connection the device's own copy
            // can hold a part of the class.
            const snap = await this._timedRead((held.until ? own.where('startTime', '>=', held.until) : own)
                .orderBy('startTime', 'desc').limit(limit).get({ source: 'server' }));
            const sessions = new Map(this._visibleDocs(snap).map(doc => [doc.id, { id: doc.id, ...doc.data() }]));
            held.sessions.forEach((session, id) => { if (!sessions.has(id)) sessions.set(id, session); });
            return { until, sessions, full: held.full || snap.size >= limit };
        })();
        this._earlierDocs.set(classId, read);
        try {
            const { sessions, full } = await read;
            return this._markCut(await this._windowEvents([...sessions.values()]), full ? null : []);
        } catch (err) {
            if (!err || err.code !== 'failed-precondition') throw err;
            console.warn('[Firebase] the earlier sessions need an index that is not ready:', err);
            return null;
        }
    }

    /**
     * A full window ends at its limit, part way through a lesson: the reports
     * and completions of that lesson's earlier sessions are not in it. Its
     * entries carry `cut: true`, so a page that scores teams can leave the
     * lesson out instead of counting its stations as not done. Classes that
     * worked at the same time are each cut there, and a lesson that begins at
     * the window's end is whole. So a lesson is cut when a session of its class
     * and story, less than half a day before, is outside the window.
     * @param {Array<{session}>} entries  the window, newest first
     * @param {Array<Object>|null} older  the sessions before it, newest first
     *   (_olderSessions). When they could not be read (null), the lesson of the
     *   window's oldest session counts as cut.
     * @private
     */
    _markCut(entries, older) {
        const outside = older || entries.slice(-1).map((entry) => entry.session);
        const story = (s) => JSON.stringify([s.teacherUid || null, s.classId || s.className || s.classCode || null, s.scenarioId || null]);
        const last = new Map();
        for (const s of outside) if (!last.has(story(s))) last.set(story(s), Date.parse(s.startTime));
        const isCut = ({ session }) => Date.parse(session.startTime) < last.get(story(session)) + LESSON_SPAN_MS;
        // One lesson that fills the window is all there is to show.
        if (entries.every(isCut)) return entries;
        entries.filter(isCut).forEach((entry) => { entry.cut = true; });
        return entries;
    }

    /**
     * The sessions of the half day before a full window, newest first; none
     * for a window that holds everything, null when they could not be read.
     * One read per page and class: as new sessions push the window on, those
     * that leave it are already held. The live view asks at every snapshot, so
     * a read that failed is left alone for LESSON_LOOK_BACK_PAUSE_MS.
     * @private
     */
    async _olderSessions(base, snap, limit, className = '') {
        if (!(snap.size >= limit) || !snap.docs.length) return [];
        const oldest = snap.docs[snap.docs.length - 1];
        const past = (docs) => {
            const at = docs.findIndex((doc) => doc.id === oldest.id);
            return at < 0 ? null : this._visibleDocs({ docs: docs.slice(at + 1) }).map((doc) => doc.data());
        };
        try {
            const held = this._olderDocs.get(className);
            if (held && held.failedAt) {
                if (Date.now() - held.failedAt < LESSON_LOOK_BACK_PAUSE_MS) return null;
            } else if (held) {
                const known = past(await held);
                if (known) return known;
            }
            const since = new Date(Date.parse(oldest.data().startTime) - LESSON_SPAN_MS).toISOString();
            const read = this._timedRead(base.where('startTime', '>', since)
                .orderBy('startTime', 'desc')
                .startAfter(oldest)
                .limit(LESSON_LOOK_BACK)
                .get()).then((got) => snap.docs.concat(got.docs));
            this._olderDocs.set(className, read);
            read.catch(() => this._olderDocs.set(className, { failedAt: Date.now() }));
            return past(await read);
        } catch (err) {
            console.warn('[Firebase] the sessions before the window could not be read:', err);
            return null;
        }
    }

    /**
     * The events of a window of sessions, under the read bound at the top of
     * the file. Both bulk reads come through here and share one cache, and
     * passes run one at a time: a caller that arrives while one is running
     * (the LA dashboard's first poll and its realtime listener, the hub's
     * getAllTeams and generateHealthAlerts) waits for it and finds its reads
     * held, so the budget is never spent twice.
     *
     * @param {Array<Object>} sessions  newest first, as the window query
     *   returned them
     * @param {Set<string>} [changed]  ids a snapshot reported as modified
     * @returns {Promise<Array<{session, events: Array, eventsComplete: boolean}>>}
     *   eventsComplete is false while the page holds fewer of the session's
     *   events than it will: not reached yet (history past the page's budget,
     *   or the pass's), read in part, or a read that failed and will be
     *   retried. A session cut at EVENTS_PER_SESSION_LIMIT is complete: its
     *   newest 500 are all the view keeps, as getEventsForSession always has.
     */
    _windowEvents(sessions, changed = null) {
        const pass = this._eventsPass.then(() => this._windowEventsPass(sessions, changed));
        this._eventsPass = pass.catch(() => {});
        return pass;
    }

    /**
     * The signed-in teacher, for whom the page holds what it has read: another
     * teacher signing in on the same page starts from nothing. A null scope
     * from a transient failure keeps the page's cache. Asked before a window
     * is read, or the new account's own would be cleared with the old one's.
     * @private
     */
    async _cacheOwner() {
        const scope = await this.resolveTeacherScope();
        const owner = (scope && scope.uid) || null;
        if (owner && this._eventsOwner && owner !== this._eventsOwner) {
            this._eventsCache.clear();
            this._storeChecked.clear();
            this._olderDocs.clear();
            this._earlierDocs.clear();
            this._windowStart = null;
        }
        if (owner) this._eventsOwner = owner;
        return owner;
    }

    /** One pass of _windowEvents. @private */
    async _windowEventsPass(sessions, changed) {
        const keyOf = (session) => session.sessionId || session.id;
        // The device store is per signed-in teacher: a page with no teacher
        // scope (a student, the demo) keeps nothing there.
        const owner = await this._cacheOwner();
        await this._loadFromStore(owner, sessions, keyOf);

        const jobs = [];
        const queued = new Set();   // one read per session at a time
        for (const session of sessions) {
            const key = keyOf(session);
            const version = this._sessionVersion(session);
            const step = this._nextRead(this._eventsCache.get(key), version,
                !!changed && changed.has(key));
            if (!step || queued.has(key)) continue;
            queued.add(key);
            jobs.push({ key, version, step, live: !this._isQuiet(session) });
        }
        await this._readWindow(jobs);

        // Keep on the device what was read whole while quiet, and drop a kept
        // copy that the page has since read on past (see _readStep).
        const keep = new Map();
        const drop = [];
        for (const session of sessions) {
            const key = keyOf(session);
            const held = this._eventsCache.get(key);
            if (!held || !owner) continue;
            if (held.stored && !held.fresh) {
                held.stored = false;
                drop.push(owner + '|' + key);
            } else if (!held.stored && held.fresh && !held.older &&
                    held.version === this._sessionVersion(session)) {
                held.stored = true;
                keep.set(owner + '|' + key, {
                    v: held.version,
                    // JSON, not the live objects: a Firestore Timestamp does
                    // not survive IndexedDB's structured clone as itself.
                    events: JSON.parse(JSON.stringify(held.events)),
                });
            }
        }
        await this._storeWrite(keep, drop);

        const inWindow = new Set(sessions.map(keyOf));
        for (const key of [...this._eventsCache.keys()]) {
            if (this._eventsCache.size <= EVENT_CACHE_SESSIONS) break;
            if (inWindow.has(key)) continue;
            this._eventsCache.delete(key);
            // Looked for in the device store again at its next use, however soon.
            this._storeChecked.delete(key);
        }

        return sessions.map((session) => {
            const held = this._eventsCache.get(keyOf(session));
            return {
                session,
                events: held ? held.events : [],
                eventsComplete: !!held && !held.older &&
                    held.version === this._sessionVersion(session),
            };
        });
    }

    /**
     * The next read a session needs, or null when the page holds all of it:
     * its newest page ('first'), what it logged since the newest event held
     * ('newer'; a changed doc, or one a snapshot reported modified), or the
     * page before the oldest held ('older'; a session longer than a page).
     * @private
     */
    _nextRead(held, version, forced = false) {
        if (!held || (!held.events.length && held.version !== version)) return 'first';
        const last = held.events[held.events.length - 1];
        if (held.version !== version || forced) {
            // Nothing to read on from (no ISO timestamp): its newest page again.
            return (last && typeof last.timestamp === 'string') ? 'newer' : 'first';
        }
        if (held.older && typeof held.events[0].timestamp === 'string') return 'older';
        return null;
    }

    /**
     * Run one pass's reads, newest session first, a page each, never more
     * than EVENT_READS_PER_PASS documents in the pass nor a history read past
     * the page's EVENT_HISTORY_READS_PER_PAGE. Each read reserves a full page
     * and gives back what it did not use (a query that returns nothing still
     * costs one read). A session with more than a page goes to the back of
     * the queue, so every session gets its first page before any gets its
     * second; what the budget does not reach waits for the next pass.
     * @private
     */
    async _readWindow(jobs) {
        let spent = 0;
        let reserved = 0;
        // Resolves when a read in flight finishes, for the workers waiting on
        // the budget it gives back.
        let settled = null;
        let settle = null;
        const fits = (job) => spent + reserved + EVENT_READ_PAGE <= EVENT_READS_PER_PASS &&
            (job.live || this._historyReadsLeft >= EVENT_READ_PAGE);
        const worker = async () => {
            for (;;) {
                const at = jobs.findIndex(fits);
                if (at === -1) {
                    // Nothing fits now: wait for a read in flight to give back
                    // what it did not use, or stop when none is left to.
                    if (reserved === 0) return;
                    await (settled || (settled = new Promise((resolve) => { settle = resolve; })));
                    continue;
                }
                const [job] = jobs.splice(at, 1);
                reserved += EVENT_READ_PAGE;
                if (!job.live) this._historyReadsLeft -= EVENT_READ_PAGE;
                const { cost, ok, unbilled } = await this._readStep(job);
                reserved -= EVENT_READ_PAGE;
                spent += cost;
                if (!job.live) this._historyReadsLeft += EVENT_READ_PAGE - (unbilled ? 0 : cost);
                const next = ok && this._nextRead(this._eventsCache.get(job.key), job.version);
                if (next) jobs.push({ ...job, step: next });
                if (settle) { const wake = settle; settled = settle = null; wake(); }
            }
        };
        await Promise.all(Array.from({ length: EVENT_READS_PER_PASS / EVENT_READ_PAGE }, worker));
    }

    /**
     * One read for one session (see _nextRead), merged into the page's
     * cache. Returns what it cost and whether it worked: a failed read
     * leaves the entry as it was, so the next pass retries it instead of
     * keeping an empty or partial list as the answer.
     *
     * `fresh` marks an entry read from its newest end after the session had
     * gone quiet — the only kind kept on the device. Reading on with 'newer'
     * means the doc moved, and an event replayed with an OLDER timestamp than
     * the newest held (an offline queue landing after newer live writes) is
     * not read that way, so such an entry is good for the current page only.
     * @private
     */
    async _readStep({ key, version, step, live }) {
        let held = this._eventsCache.get(key);
        // A new entry for a first read; a copy the store holds at an older
        // version is never taken (_loadFromStore matches the version) and is
        // overwritten when the new entry is kept.
        if (!held || step === 'first') {
            held = { version: null, events: [], older: false, fresh: false, stored: false };
        }
        // Re-inserted so the Map's order is least recently read first, which
        // is the order _windowEventsPass evicts in.
        this._eventsCache.delete(key);
        this._eventsCache.set(key, held);
        try {
            if (step === 'first') {
                const got = await this._timedRead(this._readSessionEvents(key, { limit: EVENT_READ_PAGE }));
                held.events = got;
                held.older = got.length >= EVENT_READ_PAGE;
                held.fresh = !live;
                held.version = version;
                return { cost: Math.max(1, got.length), ok: true };
            }
            const ids = new Set(held.events.map((e) => e.id));
            if (step === 'newer') {
                // From the newest timestamp held, EXCLUSIVE: the inclusive
                // read re-bought the newest held event (or events) on every
                // read of a changed session, that is on every heartbeat seen.
                // Exclusive is exact because every event of that timestamp
                // is already held: a read takes all it finds past its cursor,
                // and la-module never gives two events of a session the same
                // millisecond (_nextEventTimestamp). The one exception is a
                // read that filled its page, which may have stopped inside
                // a run of events sharing its last timestamp (an older
                // build's burst): the read after it is inclusive, and the
                // ids drop what is already held.
                const since = held.events[held.events.length - 1].timestamp;
                const got = await this._timedRead(this._readSessionEvents(key,
                    { limit: EVENT_READ_PAGE, since, sinceInclusive: held.cut === true }));
                const add = got.filter((e) => !ids.has(e.id));
                if (add.length || held.version !== version) held.fresh = false;
                held.events = held.events.concat(add).slice(-EVENTS_PER_SESSION_LIMIT);
                // A full page may have more behind it: stay stale, so the
                // next read goes on from here.
                held.cut = got.length >= EVENT_READ_PAGE;
                held.version = held.cut ? null : version;
                return { cost: Math.max(1, got.length), ok: true };
            }
            const before = held.events[0].timestamp;
            const got = await this._timedRead(this._readSessionEvents(key, { limit: EVENT_READ_PAGE, before }));
            const add = got.filter((e) => !ids.has(e.id));
            held.events = add.concat(held.events);
            held.older = got.length >= EVENT_READ_PAGE && add.length > 0;
            if (held.events.length >= EVENTS_PER_SESSION_LIMIT) {
                held.events = held.events.slice(-EVENTS_PER_SESSION_LIMIT);
                held.older = false;
            }
            return { cost: Math.max(1, got.length), ok: true };
        } catch (err) {
            // Charged a full page: a read given up on may still be billed when
            // it lands, and a query failing for every session (an index still
            // building) spends the pass's budget instead of being retried
            // without end.
            // That failure (failed-precondition) bills nothing, though, so it
            // is charged to the current pass only and handed back to the page's
            // history budget: a tab left open while a new index builds reads
            // the history once the index is ready, instead of having spent its
            // whole allowance on refusals. A read that found no connection
            // (unavailable) bills nothing either.
            console.warn('[Firebase] events read failed for one session; retrying on the next pass:', err);
            return { cost: EVENT_READ_PAGE, ok: false,
                unbilled: !!(err && (err.code === 'failed-precondition' || err.code === 'unavailable')) };
        }
    }

    /**
     * A read that never settles (a wedged connection) must not hold every
     * later pass behind it, since passes run one at a time: give up after
     * EVENT_READ_TIMEOUT_MS, and the next pass retries it.
     * @private
     */
    _timedRead(read) {
        let timer = null;
        const timeout = new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(new Error('events read timed out')), EVENT_READ_TIMEOUT_MS);
        });
        return Promise.race([read, timeout]).finally(() => clearTimeout(timer));
    }

    /**
     * Has nothing written the session's doc for EVENT_QUIET_MS? savedAt is
     * the server's time of the last saveSession, which every heartbeat and
     * endSession goes through; la-module's lastActivityAt and endTime (the
     * student device's clock, which may be wrong by days) stand in only for
     * a doc without it, and a doc with none of them predates the heartbeat.
     * @private
     */
    _isQuiet(session) {
        const at = session && session.savedAt;
        const saved = (at && typeof at.toMillis === 'function') ? at.toMillis() : at;
        const times = (typeof saved === 'number' && isFinite(saved)) ? [saved]
            : [Date.parse(session && session.lastActivityAt), Date.parse(session && session.endTime)]
                .filter((t) => isFinite(t));
        return !times.length || Date.now() - Math.max(...times) >= EVENT_QUIET_MS;
    }

    /**
     * Take from the device store the quiet sessions the page does not hold
     * whole, when the store has them at their current doc version. A session
     * is looked up again only once its version moves or
     * EVENT_STORE_RECHECK_MS has passed.
     * @private
     */
    async _loadFromStore(owner, sessions, keyOf) {
        if (!owner) return;
        const want = new Map();
        for (const session of sessions) {
            const key = keyOf(session);
            const version = this._sessionVersion(session);
            const held = this._eventsCache.get(key);
            if (held && !held.older && held.version === version) continue;
            const checked = this._storeChecked.get(key);
            if (!this._isQuiet(session) || (checked && checked.version === version &&
                    Date.now() - checked.at < EVENT_STORE_RECHECK_MS)) continue;
            this._storeChecked.set(key, { version, at: Date.now() });
            want.set(owner + '|' + key, { key, version });
        }
        const got = await this._storeGet([...want.keys()]);
        for (const [storeKey, rec] of got) {
            const { key, version } = want.get(storeKey);
            // An empty copy may be one kept while the connection was down
            // (see _readSessionEvents): one read settles it.
            if (!rec || rec.v !== version || !Array.isArray(rec.events) || !rec.events.length) continue;
            this._eventsCache.delete(key);
            this._eventsCache.set(key, { version, events: rec.events, older: false, fresh: true, stored: true });
        }
    }

    /**
     * The device store: IndexedDB EVENT_STORE_DB, store 'sessions' keyed
     * `${teacherUid}|${sessionId}` -> { v: doc version, events }, and 'meta'
     * holding the keys in the order they were stored, so it keeps the newest
     * EVENT_STORE_SESSIONS. It holds what the Firestore cache would hold for
     * the same reads, and firebase-config.js deletes it with that cache at
     * sign-out (MARSVET_clearFirestoreCache). Every failure (no IndexedDB, a
     * private window, a full disk) leaves the page with its memory cache
     * only. Each call opens and closes its own connection, so nothing here
     * holds the database open against the sign-out's delete.
     * @private
     */
    async _storeRun(mode, fn) {
        if (typeof indexedDB === 'undefined' || this._storeBroken) return false;
        const db = await new Promise((resolve) => {
            try {
                const req = indexedDB.open(EVENT_STORE_DB, 1);
                req.onupgradeneeded = () => {
                    req.result.createObjectStore('sessions');
                    req.result.createObjectStore('meta');
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => { this._storeBroken = true; resolve(null); };
                req.onblocked = () => resolve(null);
            } catch (err) {
                this._storeBroken = true;
                resolve(null);
            }
        });
        if (!db) return false;
        return new Promise((resolve) => {
            try {
                const tx = db.transaction(['sessions', 'meta'], mode);
                tx.oncomplete = () => { db.close(); resolve(true); };
                tx.onerror = tx.onabort = () => { db.close(); resolve(false); };
                fn(tx.objectStore('sessions'), tx.objectStore('meta'));
            } catch (err) {
                try { db.close(); } catch (_) { /* already closed */ }
                resolve(false);
            }
        });
    }

    /** @private */
    async _storeGet(keys) {
        const out = new Map();
        if (!keys.length) return out;
        await this._storeRun('readonly', (store) => {
            keys.forEach((k) => {
                const req = store.get(k);
                req.onsuccess = () => { if (req.result) out.set(k, req.result); };
            });
        });
        return out;
    }

    /** @private */
    async _storeWrite(puts, drops) {
        if (!puts.size && !drops.length) return;
        await this._storeRun('readwrite', (store, meta) => {
            const req = meta.get('order');
            req.onsuccess = () => {
                const moved = new Set([...puts.keys(), ...drops]);
                const order = (Array.isArray(req.result) ? req.result : []).filter((k) => !moved.has(k));
                drops.forEach((k) => store.delete(k));
                puts.forEach((rec, k) => { store.put(rec, k); order.push(k); });
                while (order.length > EVENT_STORE_SESSIONS) store.delete(order.shift());
                meta.put(order, 'order');
            };
        });
    }

    /**
     * What changes whenever a session's device writes its doc: savedAt (a
     * server timestamp on every saveSession) and la-module's lastActivityAt
     * and endTime. An equal version means nothing has written the doc since
     * its events were read — the heartbeat writes it every few minutes while
     * the session is live, so a finished session's version never moves
     * again.
     * @private
     */
    _sessionVersion(session) {
        const at = session && session.savedAt;
        const savedAt = (at && typeof at.toMillis === 'function') ? at.toMillis() : at;
        return [savedAt, session && session.lastActivityAt, session && session.endTime]
            .map((v) => (v == null ? '' : String(v)))
            .join('|');
    }

    /**
     * Subscribe to all sessions with their events, in real time.
     *
     * Instead of a 10-second polling loop, any change to
     * any session doc fires the listener within ~100ms of the write, so
     * the dashboard reflects student activity in near-real-time without
     * burning 6 reads/minute per open dashboard tab.
     *
     * The callback receives the same `[{ session, events }, ...]` shape
     * that `getAllSessionsWithEvents` returns, so existing render code
     * doesn't need to change. Each pass reads events through the same
     * bounded, cached path (_windowEvents) rather than a second onSnapshot
     * per session, which would multiply listener count.
     *
     * @param {(data: Array<{session, events: Array}>, err?: Error) => void} onChange
     * @param {number} [limit=500] - Upper bound on sessions in the snapshot.
     * @returns {() => void} unsubscribe function. Call on page unload.
     */
    subscribeToAllSessions(onChange, limit = 500) {
        if (!this.db) {
            console.warn('[Firebase] subscribeToAllSessions: db not ready');
            return () => {};
        }
        if (typeof onChange !== 'function') {
            throw new TypeError('subscribeToAllSessions requires an onChange callback');
        }

        // Scope resolution is async; attach once it settles but hand back
        // the unsubscribe function synchronously.
        let unsub = null;
        let cancelled = false;
        this._cacheOwner().then(() => this._scopedCollection('sessions')).then(base => {
            if (cancelled) return;
            unsub = this._attachSessionsSnapshot(base, onChange, limit);
        });
        return () => { cancelled = true; if (unsub) unsub(); };
    }

    _attachSessionsSnapshot(base, onChange, limit) {
        // Refetching events for EVERY session doc, serially, on every
        // snapshot would not scale: with ~30 students heartbeating a session
        // doc each minute, every heartbeat re-fires the snapshot and would
        // trigger up to `limit` (500) sequential unbounded queries, so reads
        // would scale as N²·M per minute per open dashboard. The handler
        // therefore does three things:
        //   1. only sessions whose doc version moved, or that
        //      snap.docChanges() reports modified, are refetched; the rest
        //      come from the page's shared events cache, under the read bound
        //      (_windowEvents). The first snapshot reports every doc as
        //      'added', and those are read like any poll's: the dashboard's
        //      first poll has usually just read them.
        //   2. the refetches run concurrently, not one await after another.
        //   3. a trailing debounce coalesces bursts of session writes into one
        //      pass, accumulating changed ids across the coalesced snapshots so
        //      none is missed.
        let pendingSnap = null;
        const pendingChanged = new Set();
        let timer = null;
        let disposed = false;

        const flush = async () => {
            timer = null;
            const snap = pendingSnap;
            pendingSnap = null;
            const changed = new Set(pendingChanged);
            pendingChanged.clear();
            if (!snap || disposed) return;

            this._noteWindow(snap, limit);
            const sessions = this._visibleDocs(snap).map(doc => ({ id: doc.id, ...doc.data() }));
            // Per-session failure must not lose the rest of the batch; the
            // cache (bounded by entries) is the page's, shared with the poll.
            const before = this._olderSessions(base, snap, limit);
            const out = await this._windowEvents(sessions, changed);
            const older = await before;
            // Unsubscribed while the fetches were in flight: the caller has
            // gone, so do not render into it.
            if (disposed) return;
            this._markCut(out, older);

            try {
                onChange(out);
            } catch (err) {
                console.error('[Firebase] subscribeToAllSessions callback error:', err);
            }
        };

        const unsub = base
            .orderBy('startTime', 'desc')
            .limit(limit)
            .onSnapshot((snap) => {
                pendingSnap = snap;
                // docChanges() is the delta; on the first snapshot every doc is
                // reported as 'added'. Accumulate across coalesced snapshots.
                const changes = (typeof snap.docChanges === 'function') ? snap.docChanges() : [];
                for (const change of changes) {
                    if (change.type !== 'modified') continue;
                    const data = change.doc.data() || {};
                    pendingChanged.add(data.sessionId || change.doc.id);
                }
                if (timer) clearTimeout(timer);
                timer = setTimeout(() => { flush(); }, this._sessionsDebounceMs);
            }, (err) => {
                console.warn('[Firebase] subscribeToAllSessions snapshot error:', err);
                try { onChange([], err); } catch { /* ignore */ }
            });

        // Unsubscribing must also cancel a debounced flush still in flight —
        // both the pending timer and a flush already awaiting its fetches
        // (flush re-checks `disposed` after the await) — or a torn-down
        // dashboard fires onChange after the caller has gone.
        return () => {
            disposed = true;
            if (timer) { clearTimeout(timer); timer = null; }
            try { unsub(); } catch { /* already detached */ }
        };
    }

    /**
     * Get sessions by team
     */
    async getSessionsByTeam(teamName) {
        if (!this.db) return [];

        try {
            const base = await this._scopedCollection('sessions');
            const snapshot = await base
                .where('teamName', '==', teamName)
                .orderBy('startTime', 'desc')
                .get();

            return this._visibleDocs(snapshot).map(doc => ({ id: doc.id, ...doc.data() }));
        } catch (error) {
            console.error('Firebase: Query error:', error);
            return [];
        }
    }

    /**
     * Get events for a session
     */
    async getEventsForSession(sessionId, limit = EVENTS_PER_SESSION_LIMIT) {
        if (!this.db) return [];

        try {
            return await this._readSessionEvents(sessionId, { limit });
        } catch (error) {
            console.error('Firebase: Query error:', error);
            return [];
        }
    }

    /**
     * One session's events, oldest first. Throws on failure, so the bulk
     * reads can tell a failed read from an empty session (_readStep).
     *
     * `since` reads only the events after that timestamp (at or after it with
     * `sinceInclusive`: see _readStep for when), and `before` the newest ones
     * at or before it (inclusive: two events of an older build can share a
     * millisecond, and the caller drops the ones it already holds). Every
     * per-session event comes from la-module, which stamps an ISO string, and
     * a range only matches values of its own type.
     *
     * Indexes: events (sessionId ASC, timestamp DESC), which also serves
     * `before`, and (sessionId ASC, timestamp ASC), each with a teacherUid
     * twin for a non-admin teacher's scope. Both directions must stay declared:
     * without the descending pair, on a real Firestore every newest-first
     * read fails ("The query requires an index") and the LA dashboard's
     * per-session event lists come back empty; the emulators do not enforce
     * indexes.
     * @private
     */
    async _readSessionEvents(sessionId, { limit = EVENTS_PER_SESSION_LIMIT, since = null, sinceInclusive = false, before = null } = {}) {
        const base = await this._scopedCollection('events');
        // The events query was unbounded. One dashboard multiplied
        // it by up to 500 sessions on every heartbeat.
        //
        // Ordered DESC + limit, then reversed: taking the most recent N and
        // handing them back ascending. Ascending + limit would have kept the
        // OLDEST N and quietly hidden current activity from a live
        // dashboard — the opposite of what it is for. Below the limit the
        // output is byte-identical to before, so no consumer changes.
        const bySession = base.where('sessionId', '==', sessionId);
        let query;
        if (since && sinceInclusive) query = bySession.where('timestamp', '>=', since).orderBy('timestamp', 'asc');
        else if (since) query = bySession.where('timestamp', '>', since).orderBy('timestamp', 'asc');
        else if (before) query = bySession.where('timestamp', '<=', before).orderBy('timestamp', 'desc');
        else query = bySession.orderBy('timestamp', 'desc');
        // From the server, or not at all: with no connection a plain get()
        // answers from the Firestore cache, an empty list for a lesson the
        // device never read, and that list was kept as the whole of it.
        const snapshot = await query.limit(limit).get({ source: 'server' });

        const events = this._visibleDocs(snapshot)
            .map(doc => ({ id: doc.id, ...doc.data() }));
        return since ? events : events.reverse();
    }

    /**
     * Get aggregated stats
     */
    async getAggregatedStats() {
        if (!this.db) return null;

        try {
            // All sessions the caller may read (own stamp, or all for admin)
            const base = await this._scopedCollection('sessions');
            const sessionsSnapshot = await base.get();
            const sessions = this._visibleDocs(sessionsSnapshot).map(doc => doc.data()).filter(s => !s.teamRecord);

            // Calculate stats
            const totalSessions = sessions.length;
            const completedSessions = sessions.filter(s => s.endTime).length;
            const uniqueTeams = new Set(sessions.map(s => s.teamName)).size;

            // Role distribution
            const roleCounts = {};
            sessions.forEach(s => {
                roleCounts[s.role] = (roleCounts[s.role] || 0) + 1;
            });

            // Specialization distribution
            const specCounts = {};
            sessions.forEach(s => {
                if (s.specialization) {
                    specCounts[s.specialization] = (specCounts[s.specialization] || 0) + 1;
                }
            });

            return {
                totalSessions,
                completedSessions,
                uniqueTeams,
                roleCounts,
                specCounts,
                avgSessionDuration: this.calculateAvgDuration(sessions)
            };
        } catch (error) {
            console.error('Firebase: Stats calculation error:', error);
            return null;
        }
    }

    calculateAvgDuration(sessions) {
        const completed = sessions.filter(s => s.startTime && s.endTime);
        if (completed.length === 0) return 0;

        const totalSeconds = completed.reduce((sum, s) => {
            const start = new Date(s.startTime);
            const end = new Date(s.endTime);
            return sum + (end - start) / 1000;
        }, 0);

        return Math.round(totalSeconds / completed.length);
    }
}

// Create global instance
window.FirebaseService = new FirebaseService();

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = FirebaseService;
}
