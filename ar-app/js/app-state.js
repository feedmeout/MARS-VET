/**
 * MARS-VET AppState
 *
 * Single source of truth for teacher-hub UI state that needs to be shared
 * across the class-centric "My Classes" view.
 *
 * Phase 1 of the Teacher UX Refactor introduces a single piece of state:
 *
 *   - selectedClassName: which class (by raw name from getClasses()) the
 *     teacher is currently viewing in the My Classes pane.
 *
 * Subscribers can react to changes via onClassChange(fn). The selection is
 * persisted to localStorage under 'marsvet-selected-class' so it survives
 * page reloads. If the stored class no longer exists (deleted by the
 * teacher), it is silently cleared on restore.
 *
 * The module intentionally depends on nothing except browser globals — it
 * must load before the inline scripts in hub.html that define getClasses().
 * It uses typeof-guards when reaching for getClasses() and PseudonymisedIds
 * so that early calls are safe.
 */
(function () {
    'use strict';

    var STORAGE_KEY = 'marsvet-selected-class';

    // Lessons that go on although this computer's clock says that they are
    // over (timeLeftByTheSite), each with the end by this computer's clock.
    var goesOnUntil = {};

    var AppState = {
        selectedClassName: null,
        _listeners: [],

        /**
         * Has the lesson's time run out? Every student's phone goes by the
         * same clock: at its end the phone hands in what the team has written
         * and stays locked, whatever the session's state says. So a Lock
         * before the end is a pause, and after the end Unlock opens nothing.
         *
         * @param {object|null} session a classSessions record
         * @param {number} [now] ms, for tests
         */
        lessonTimeIsUp: function (session, now) {
            if (!session || goesOnUntil[session.sessionId] > (now || Date.now())) return false;
            var start = Number(session.liveStartTimeMs) || new Date(session.startTime).getTime();
            var length = Number(session.durationMs) || Number(session.autoLockAfterMinutes) * 60 * 1000;
            return start > 0 && length > 0 && (now || Date.now()) >= start + length;
        },

        /**
         * The time a lesson still has by the site's clock, in ms, when this
         * computer's own clock says that it is over; 0 when it is over, when
         * the two clocks agree to five minutes, or when nothing answers.
         *
         * A lesson is timed by the computer that started it. Another one
         * whose clock is hours ahead (the time set by hand, in the wrong time
         * zone) closed the running lesson for the whole class as its hub or
         * live page opened, and closed it again after every Unlock. The answer
         * is kept for lessonTimeIsUp, so the page shows the lesson as it is.
         */
        timeLeftByTheSite: async function (session) {
            var left = await AppState._askTheSite(session);
            if (left > 0) goesOnUntil[session.sessionId] = Date.now() + left;
            else delete goesOnUntil[session.sessionId];
            return left;
        },

        /**
         * The right time, in ms: the site's own answer carries it. Rejects
         * without an answer in four seconds. (AbortSignal.timeout would be
         * shorter, but Chrome 90 and Safari 15 do not have it.)
         */
        siteTime: async function () {
            var stop = new AbortController();
            var timer = setTimeout(function () { stop.abort(); }, 4000);
            try {
                var answer = await fetch('/version.json?_=' + Date.now(), { cache: 'no-store', signal: stop.signal });
                return Date.parse(answer.headers.get('date')) + (Number(answer.headers.get('age')) || 0) * 1000;
            } finally { clearTimeout(timer); }
        },

        _askTheSite: async function (session) {
            try {
                var asked = Date.now();
                var right = await AppState.siteTime();
                if (!(asked - right >= 5 * 60 * 1000)) return 0;
                var start = Number(session.liveStartTimeMs) || new Date(session.startTime).getTime();
                var length = Number(session.durationMs) || Number(session.autoLockAfterMinutes) * 60 * 1000;
                // A start still to come was stamped by a computer as far ahead as this one.
                return start <= right + 60 * 1000 ? Math.max(0, start + length - right) || 0 : 0;
            } catch (e) {
                // No answer now: an earlier one stands.
                return Math.max(0, goesOnUntil[session.sessionId] - Date.now()) || 0;
            }
        },

        // A research pin or a team still in an arm keeps the delivered story.
        // The testing class's ready team is in an arm only to have one to try:
        // there a teacher tries a story of their own.
        usesReadyStories: function (name, classId, owner) {
            if (!name) return false;
            var assigned = value => /^(AR|PAPER)_/.test(value);
            try {
                var pins = typeof getConditionAssignments === 'function' ? getConditionAssignments()
                    : JSON.parse(localStorage.getItem('marsvet-condition-assignments') || '{}');
                var pin = pins && pins[name];
                var storedOwner = localStorage.getItem('marsvet-classes-owner-uid');
                if ((!owner || !storedOwner || storedOwner === owner) &&
                    assigned(typeof pin === 'string' ? pin : pin?.condition)) return true;
            } catch (e) { /* look for a team assignment */ }
            try {
                if (!classId || !window.TeamManager) return false;
                return window.TeamManager.getAllTeams(classId).some(team => team &&
                    team.code !== (window.TeamManager.TEST_TEAM_CODE || 'MARS-1234') &&
                    (!owner || !team.createdBy || team.createdBy === owner) && assigned(team.condition));
            } catch (e) { return false; }
        },

        // A delayed pause or unlock must never reopen an ended lesson.
        changeLesson: function (db, session, fields) {
            var ref = db.collection('classSessions').doc(session.sessionId);
            var expected = session.state;
            var lockedAt = session.lockedAt;
            var pauses = Number(session.pausedCount) || 0;
            var sent = false;
            return db.runTransaction(async function (tx) {
                var snapshot = await tx.get(ref);
                var live = snapshot.exists && snapshot.data();
                // When the answer to a write is lost, Firestore runs this
                // again: what it finds then is this very change.
                if (sent && live && live.state === fields.state && live.endTime === fields.endTime &&
                    (fields.state !== 'locked' || live.lockedAt === fields.lockedAt)) return;
                // Every open page locks the lesson at its end: one of them is first.
                if (fields.lockedReason === 'time-expired' && live && live.state === 'locked' &&
                    AppState.lessonTimeIsUp(live)) return;
                if (!live || live.state === 'ended' || (fields.state !== 'ended' && (
                    live.state !== expected || live.lockedAt !== lockedAt ||
                    (Number(live.pausedCount) || 0) !== pauses ||
                    (fields.state === 'active' && (live.state !== 'locked' || AppState.lessonTimeIsUp(live))) ||
                    (fields.state === 'locked' && live.state !== 'active') ||
                    (fields.lockedReason === 'time-expired' && !AppState.lessonTimeIsUp(live))
                ))) throw new Error('lesson-changed');
                sent = true;
                // Unlock removes lockedAt. The same write leaves the pause in
                // the lesson, so a teacher page opened later still knows that
                // the teams could not work then (attention-queue.js).
                if (fields.state === 'active' && live.lockedAt) {
                    fields = Object.assign({}, fields, {
                        pauses: (live.pauses || []).concat({ from: live.lockedAt, to: new Date().toISOString() })
                    });
                }
                tx.update(ref, fields);
            });
        },

        /**
         * Set the currently selected class name.
         * No-op if the value is unchanged. Persists to localStorage and
         * notifies all listeners (errors in listeners are caught so a single
         * bad subscriber cannot break the rest).
         *
         * @param {string|null} name Raw class name, or null to clear.
         */
        setSelectedClass: function (name) {
            var next = (typeof name === 'string' && name.length > 0) ? name : null;
            if (this.selectedClassName === next) return;

            this.selectedClassName = next;

            try {
                if (next === null) {
                    localStorage.removeItem(STORAGE_KEY);
                } else {
                    localStorage.setItem(STORAGE_KEY, next);
                }
            } catch (e) {
                // localStorage may be unavailable (private mode, quota, etc.).
                // Ignore — in-memory state is still authoritative for the session.
            }

            var listeners = this._listeners.slice();
            for (var i = 0; i < listeners.length; i++) {
                try {
                    listeners[i](next);
                } catch (err) {
                    if (typeof console !== 'undefined' && console.error) {
                        console.error('[AppState] listener threw:', err);
                    }
                }
            }
        },

        /**
         * @returns {string|null} The raw name of the currently selected class.
         */
        getSelectedClassName: function () {
            return this.selectedClassName;
        },

        /**
         * Read the teacher's class list. Uses the host page's getClasses()
         * when defined (hub.html); otherwise falls back to the same persisted
         * 'marsvet-classes' list directly, so pages that don't define
         * getClasses (e.g. the teacher dashboard) can still resolve spec ids.
         *
         * @returns {Array<Object>}
         */
        _readClasses: function () {
            try {
                if (typeof getClasses === 'function') {
                    return getClasses() || [];
                }
            } catch (e) { /* fall through to localStorage */ }
            try {
                var raw = localStorage.getItem('marsvet-classes');
                var parsed = raw ? JSON.parse(raw) : null;
                return Array.isArray(parsed) ? parsed : [];
            } catch (e) {
                return [];
            }
        },

        /**
         * Canonical class → pseudonymised spec-id (C##) resolution.
         * SINGLE SOURCE OF TRUTH for every read path that queries Firestore
         * by classId (teams carousel, roster panel, attention queue, …).
         *
         * Resolution order:
         *  1. Already a spec id ("C##") → returned as-is.
         *  2. The class record's SYNCED `specId` — stamped by saveClasses()
         *     into teacherClasses/{uid} and hydrated back into the local
         *     class list. The specId is the only value every device agrees on;
         *     the device-local PseudonymisedIds map is NOT synced and used
         *     to hand out DIFFERENT C## ids per device, which made teams
         *     invisible (and overwritable) on any new browser.
         *  3. The Default Class sandbox → its fixed reserved id (C00).
         *  4. LEGACY MIGRATION ONLY: the device-local pseudonym map. When it
         *     resolves, the id is written back into the class record and
         *     saved (saveClasses → teacherClasses/{uid}) so it syncs and
         *     step 2 wins on every device from then on.
         *  5. null — NEVER the raw class name. A raw-name Firestore query
         *     can never match teams stored under classId = "C##"; returning
         *     the name only masks the miss (and lets a caller create teams
         *     under a bogus id).
         *
         * @param {string|Object|null} classNameOrObj Raw class name, a class
         *   record ({name, specId, …}), or an already-resolved "C##" id.
         * @returns {string|null} The spec id, or null when unresolvable.
         */
        getClassSpecId: function (classNameOrObj) {
            if (!classNameOrObj) return null;

            var isObj = (typeof classNameOrObj === 'object');
            if (isObj && classNameOrObj.specId) return classNameOrObj.specId;

            var name = isObj ? classNameOrObj.name : classNameOrObj;
            if (typeof name !== 'string' || name.length === 0) return null;

            // Already a spec-format classroom id.
            if (/^C\d{2}$/.test(name)) return name;

            // (2) Synced truth: the class record's stamped specId.
            var classes = this._readClasses();
            var cls = null;
            for (var i = 0; i < classes.length; i++) {
                if (classes[i] && classes[i].name === name) {
                    cls = classes[i];
                    break;
                }
            }
            if (cls && cls.specId) return cls.specId;

            // (3) Default Class sandbox → fixed reserved id.
            var P = (typeof PseudonymisedIds !== 'undefined') ? PseudonymisedIds : null;
            var defaultName = (P && P.DEFAULT_CLASSROOM_NAME) || 'Default Class';
            var defaultId = (P && P.DEFAULT_CLASSROOM_ID) || 'C00';
            if (name === defaultName || (cls && cls.isDefault === true)) {
                return defaultId;
            }

            // (4) Legacy migration: device-local pseudonym map. Write the
            // resolved id back into the class record so it syncs and the legacy
            // branch never runs again for the class.
            var legacy = null;
            if (P && typeof P.lookupClassroomPseudoId === 'function') {
                try {
                    legacy = P.lookupClassroomPseudoId(name);
                } catch (e) {
                    legacy = null;
                }
            }
            if (legacy) {
                if (cls && typeof saveClasses === 'function') {
                    try {
                        cls.specId = legacy;
                        saveClasses(classes, cls);
                    } catch (e) { /* best effort — resolution still succeeds */ }
                }
                return legacy;
            }

            // (5) Unresolvable. Never the raw name.
            return null;
        },

        /**
         * Resolve the selected class to its pseudonymised spec ID (e.g. "C01")
         * via getClassSpecId (synced cls.specId preferred; local pseudonym map
         * only as a legacy-migration fallback; never the raw class name).
         *
         * @returns {string|null}
         */
        getSelectedClassSpecId: function () {
            return this.getClassSpecId(this.selectedClassName);
        },

        /**
         * Subscribe to selection changes. The callback receives the new
         * selectedClassName (string|null).
         *
         * @param {function(string|null): void} fn
         */
        onClassChange: function (fn) {
            if (typeof fn === 'function') {
                this._listeners.push(fn);
            }
        },

        /**
         * Restore the previously selected class from localStorage, if any.
         * If the stored class name is no longer present in getClasses(), the
         * stored value is cleared and selectedClassName stays null.
         *
         * Safe to call before getClasses() is defined — in that case we only
         * hydrate the in-memory value and defer validation to the next call
         * (subsequent UI init re-runs restoreFromStorage).
         */
        restoreFromStorage: function () {
            var stored = null;
            try {
                stored = localStorage.getItem(STORAGE_KEY);
            } catch (e) {
                stored = null;
            }
            if (!stored) {
                this.selectedClassName = null;
                return;
            }

            // If getClasses isn't defined yet, accept the stored value
            // optimistically; validation will happen on next call.
            if (typeof getClasses !== 'function') {
                this.selectedClassName = stored;
                return;
            }

            // And defer the same way while the class list has not
            // HYDRATED. The hub's getClasses() never returns [] — with
            // 'marsvet-classes' absent it synthesizes a Default Class — so
            // validating against it during the cold-cache window between
            // DOMContentLoaded (mcInit, the sole caller) and the auth
            // callback's Firestore read matched nothing and DELETED the
            // teacher's persisted selection, reporting "not loaded" as
            // "deleted". A stored '[]' is a real, hydrated answer (the last
            // class was deleted) and still validates below.
            var hydrated = false;
            try {
                hydrated = localStorage.getItem('marsvet-classes') !== null;
            } catch (e) {
                hydrated = false;
            }
            if (!hydrated) {
                this.selectedClassName = stored;
                return;
            }

            var classes = [];
            try {
                classes = getClasses() || [];
            } catch (e) {
                classes = [];
            }

            var match = false;
            for (var i = 0; i < classes.length; i++) {
                if (classes[i] && classes[i].name === stored) {
                    match = true;
                    break;
                }
            }

            if (match) {
                this.selectedClassName = stored;
            } else {
                // Stored class has been deleted — silently clear.
                this.selectedClassName = null;
                try {
                    localStorage.removeItem(STORAGE_KEY);
                } catch (e) {
                    // ignore
                }
            }
        }
    };

    window.AppState = AppState;
})();
