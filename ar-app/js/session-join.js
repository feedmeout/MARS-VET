/**
 * Student session join
 * --------------------
 * Owns the student↔teacher linkage record: which live `classSessions` doc
 * the device belongs to, and which teacher owns it.
 *
 * Live flow:
 *   1. app.js's live-session snapshot handler (_onLiveSessionSnapshot)
 *      admits the student to the class's ACTIVE classSessions doc.
 *   2. It calls SessionJoin.linkFromLiveSession(doc) on every admission,
 *      which writes the linkage to localStorage (only when it changed)
 *      and stamps the owning teacher onto students/{uid}.
 *   3. Readers of `marsvet-active-class-session` — the teacherUid stamps in
 *      la-module.js / firebase-service.js, session-lock, session-resume,
 *      the custom-scenario overlays — pick it up from there.
 *
 * Retired path, kept callable: join(code) and its ensureAuth() implement
 * the typed MARS-XXXX code entry the module was built around. That
 * code-entry box was removed from student-login.html, so join() has NO
 * caller in the app (see linkFromLiveSession's note). It remains exported
 * because its expiry gate — a session past its own end is refused — is
 * still exercised as a unit; app.js's admission path applies its own
 * on-clock check.
 *
 * Stored shape (localStorage `marsvet-active-class-session`):
 *   { sessionId, classCode, scenarioId, className, teacherUid, joinedAt, readyOnly? }
 *
 * `teacherUid` is the owning teacher's auth uid copied from the
 * classSessions doc. The analytics layer (la-module.js /
 * firebase-service.js) stamps it onto every session/event written to
 * Firestore — firestore.rules then scopes teacher reads to their own
 * stamp, which is what gives the app server-side per-teacher isolation.
 *
 * join() errors are returned as `{ ok: false, code: <string>, message: <i18n key> }`
 * so a caller can localize the message.
 */
(function () {
    'use strict';

    const STORAGE_KEY = 'marsvet-active-class-session';
    const CODE_PATTERN = /^MARS-[A-Z0-9]{4}$/;

    // How far past its own end a session may be and still be joinable.
    // See the check in join() for why the grace is hours rather than minutes: the
    // comparison crosses two devices' clocks, and refusing a student their own
    // live lesson is worse than admitting a stale code for one afternoon.
    const STALE_SESSION_GRACE_MS = 2 * 60 * 60 * 1000;

    /**
     * Normalises raw user input. Accepts:
     *   "mars-abcd", "MARSABCD", "ABCD", "MARS-ABCD"
     * Returns canonical "MARS-ABCD" or null if can't normalise.
     */
    function normalizeCode(input) {
        if (!input) return null;
        let s = String(input).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
        if (CODE_PATTERN.test(s)) return s;
        // Accept missing prefix: "ABCD" -> "MARS-ABCD"
        if (/^[A-Z0-9]{4}$/.test(s)) return 'MARS-' + s;
        // Accept missing dash: "MARSABCD" -> "MARS-ABCD"
        const nodash = s.replace(/-/g, '');
        if (/^MARS[A-Z0-9]{4}$/.test(nodash)) {
            return 'MARS-' + nodash.slice(4);
        }
        return null;
    }

    // Resolves once the persisted auth state has been restored (first
    // onAuthStateChanged tick). Created lazily on the first ensureAuth call.
    let _authReady = null;

    async function ensureAuth() {
        if (!window.firebase || !window.firebase.auth) {
            throw new Error('Firebase Auth not available');
        }
        const auth = window.firebase.auth();
        // Wait for the persisted session to REHYDRATE before deciding
        // (mirrors analytics/firebase-service.js ensureAuth):
        // checking auth.currentUser synchronously races Firebase's
        // async auth restore, so an early caller could see null for a
        // student who is actually signed in with email/password and the
        // anonymous sign-in below would REPLACE their real session. Raced
        // against a timeout because a wedged auth IndexedDB can stall the
        // first onAuthStateChanged tick indefinitely and the join flow only
        // needs best-effort auth.
        if (!_authReady) {
            _authReady = new Promise(resolve => {
                const unsub = auth.onAuthStateChanged(() => { unsub(); resolve(); });
            });
        }
        await Promise.race([
            _authReady,
            new Promise(resolve => setTimeout(resolve, 6000))
        ]);
        // Never downgrade an existing session (real email user or anonymous).
        if (auth.currentUser) return auth.currentUser;
        // Anonymous sign-in lets students who chose "Continue as Guest"
        // (or who haven't signed in at all) still read classSessions, which
        // requires auth per firestore.rules.
        const cred = await auth.signInAnonymously();
        return cred.user;
    }

    /**
     * Joins a session by code. Returns one of:
     *   { ok: true, session: { sessionId, classCode, scenarioId, className, joinedAt } }
     *   { ok: false, code: 'invalid-format' | 'not-found' | 'inactive' | 'firebase' | 'auth', message: <key> }
     */
    async function join(rawCode) {
        const code = normalizeCode(rawCode);
        if (!code) {
            return { ok: false, code: 'invalid-format', message: 'sessionJoinErrInvalidFormat' };
        }

        if (!window.firebase || !window.firebase.firestore) {
            return { ok: false, code: 'firebase', message: 'sessionJoinErrFirebase' };
        }

        try {
            await ensureAuth();
        } catch (err) {
            console.error('[SessionJoin] auth failed:', err);
            return { ok: false, code: 'auth', message: 'sessionJoinErrAuth' };
        }

        try {
            const db = window.firebase.firestore();
            const snap = await db.collection('classSessions')
                .where('classCode', '==', code)
                .limit(1)
                .get();

            if (snap.empty) {
                return { ok: false, code: 'not-found', message: 'sessionJoinErrNotFound' };
            }

            const doc = snap.docs[0];
            const data = doc.data();

            // Validate the session is active. Tolerate missing `state`
            // field to maintain backwards compat with older docs.
            const state = data.state || 'active';
            if (state !== 'active' && state !== 'ACTIVE') {
                return { ok: false, code: 'inactive', message: 'sessionJoinErrInactive' };
            }

            // `active` is not the same as live. A session started from
            // the orchestration dashboard armed no auto-lock, so its doc stays
            // state:'active' with endTime:null indefinitely and the gate kept
            // admitting the code long after the class had gone home. The
            // dashboard now arms that timer, but only while a tab is open;
            // here is the check that holds when no teacher tab is running at
            // all. The shared clock the whole session runs on is right here on
            // the doc.
            //
            // The grace is deliberately wide. The check compares the TEACHER's
            // epoch against the joining device's clock, and those are known
            // to disagree on cheap phones — a tight bound
            // would turn a minutes-scale skew into "you cannot join your own
            // lesson", which is a worse failure than a stale code. A school
            // period is 45 minutes, so a session hours past its end is over
            // by any clock, while a device would have to be wrong by more
            // than the grace to be refused wrongly.
            const startedAt = Number(data.liveStartTimeMs);
            const duration = Number(data.durationMs);
            if (isFinite(startedAt) && startedAt > 0 && isFinite(duration) && duration > 0 &&
                (Date.now() - startedAt) >= (duration + STALE_SESSION_GRACE_MS)) {
                return { ok: false, code: 'inactive', message: 'sessionJoinErrInactive' };
            }

            const session = {
                sessionId: data.sessionId || doc.id,
                classCode: data.classCode,
                scenarioId: data.scenarioId || null,
                className: data.className || '',
                // Ownership link for per-teacher data isolation. Hub stamps
                // classSessions docs with teacherId; 'unknown' is its legacy
                // fallback value and must not masquerade as a real uid.
                teacherUid: (data.teacherId && data.teacherId !== 'unknown')
                    ? data.teacherId : null,
                ...(data.readyOnly === true ? { readyOnly: true } : {}),
                joinedAt: new Date().toISOString(),
            };
            localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
            // Stamp the owning teacher onto the student's own doc.
            //
            // The stamp is the FIELD that the students-list scoping was blocked on,
            // and the reason the row read "not fixable in rules" for so long.
            // It is not: an emulator probe shows a list rule keyed on an owning
            // field works exactly as needed. What was missing was anything on
            // the student doc saying WHICH teacher owns them — the class link
            // lived only in the module's localStorage, which no security rule
            // can read.
            //
            // An ARRAY, not a single classId: a student is in different classes
            // across the six weeks, and a scalar would silently overwrite the
            // previous teacher's claim every time they joined a new class.
            //
            // Written by the STUDENT's own device, which already owns the doc
            // (`allow write: if request.auth.uid == studentId`), so it needs no
            // new permission and no privileged writer.
            //
            // Fire-and-forget: a student who cannot reach Firestore must still
            // join the lesson. The stamp catches up the next time they join.
            _stampOwningTeacher(session.teacherUid);
            return { ok: true, session };
        } catch (err) {
            console.error('[SessionJoin] query failed:', err);
            return { ok: false, code: 'firebase', message: 'sessionJoinErrFirebase' };
        }
    }

    /**
     * Record the owning teacher on students/{own uid}, without disturbing
     * anything else on the doc.
     *
     * arrayUnion, not a read-modify-write: two devices joining at once would
     * otherwise clobber each other, and a student on a shared tablet joins the
     * same class from several devices across six weeks.
     */
    function _stampOwningTeacher(teacherUid) {
        try {
            if (!teacherUid) return;                       // no owner to record
            if (!window.firebase || !firebase.apps || !firebase.apps.length) return;
            const user = firebase.auth().currentUser;
            // Anonymous sessions have no students doc to stamp — the doc is
            // created by a real sign-in. Guests are deliberately excluded from
            // data collection entirely.
            if (!user || user.isAnonymous) return;
            firebase.firestore().collection('students').doc(user.uid).set({
                teacherUids: firebase.firestore.FieldValue.arrayUnion(teacherUid),
            }, { merge: true }).catch((e) => {
                console.warn('[SessionJoin] could not record owning teacher:', e && e.message);
            });
        } catch (e) {
            console.warn('[SessionJoin] could not record owning teacher:', e && e.message);
        }
    }

    function getActive() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    }

    function leave() {
        localStorage.removeItem(STORAGE_KEY);
    }

    /**
     * Write the linkage from a live classSessions doc instead of a typed
     * code. The code-entry box the module was built around was removed from
     * student-login.html, which left join() with no caller and the linkage
     * record with NO WRITER: every reader — the teacherUid stamps in
     * la-module.js / firebase-service.js, session-lock, the resume banner,
     * the custom-scenario overlays — saw null, so all research data was
     * written unattributed (admin-only under firestore.rules, invisible to
     * the owning teacher). The live-session admission path in app.js is the
     * one that remains, and its snapshot doc carries everything join() would
     * have stored, so the linkage is written from there on every admission.
     *
     * Idempotent: called on every snapshot; the record is rewritten only
     * when the linkage actually changed, so joinedAt keeps the original
     * admission time and localStorage isn't churned in the hot path.
     */
    function linkFromLiveSession(data) {
        try {
            if (!data || !(data.sessionId || data.classCode)) return;
            const session = {
                sessionId: data.sessionId || null,
                classCode: data.classCode || null,
                scenarioId: data.scenarioId || null,
                className: data.className || '',
                // Same ownership rule as join(): 'unknown' is the hub's
                // legacy fallback value and must not masquerade as a uid.
                teacherUid: (data.teacherId && data.teacherId !== 'unknown')
                    ? data.teacherId : null,
                ...(data.readyOnly === true ? { readyOnly: true } : {}),
                joinedAt: new Date().toISOString(),
            };
            const prev = getActive();
            if (prev &&
                prev.sessionId === session.sessionId &&
                prev.classCode === session.classCode &&
                prev.scenarioId === session.scenarioId &&
                prev.readyOnly === session.readyOnly &&
                prev.teacherUid === session.teacherUid) {
                return;
            }
            localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
            // Same owning-teacher stamp the typed-code join performs.
            _stampOwningTeacher(session.teacherUid);
        } catch (e) {
            console.warn('[SessionJoin] could not record class-session link:',
                e && e.message);
        }
    }

    window.SessionJoin = { join, getActive, leave, normalizeCode, linkFromLiveSession };
})();
