/**
 * The Recorder's seat.
 *
 * Only the Recorder writes the team's report and sends the team's answer at
 * a decision. A team whose Recorder is absent, or whose Recorder's phone
 * has died, is not shown a link ("No Recorder in your team? Submit the
 * answer yourself."): that is one more line to read and one more choice to make in
 * the middle of the work. The app sees for itself that
 * the Recorder is not there and hands the seat on, and nothing on the screen
 * asks the team to do it.
 *
 * HOW THE APP KNOWS. One record per team's scenario in a lesson,
 * teamSeats/{team}__{scenario}__{session}. The Recorder's phone checks in every 40 s
 * while the scenario is on its screen, at any station and on any of its
 * pages (the station page, the AR view, the writing page): a write of the
 * server's own time under `beats.recorder`. Every phone checks in when it
 * opens a station page, the AR view or the writing page, and the scenario's
 * first check-in sets `firstAt`. Only the server's times are compared, so a
 * phone whose own clock is wrong changes nothing.
 *
 * WHAT IT COSTS. A check-in is a write, and a read on every phone that follows
 * the record: every 30 s, with the Recorder's own phone following too, it was
 * a quarter of all that a lesson reads, on a plan with a daily limit. 40 s is
 * the longest pace at which one lost check-in does not pass the seat (80 s).
 * And no seat passes while the Recorder's check-ins arrive, so their phone
 * follows the record only until it has read it and a teammate is there, and
 * again as soon as a check-in is not confirmed (`holds`).
 *
 * THE RULE (decide, pure), at a station:
 *   - The station's seat is in the record: whoever it names holds it.
 *   - The Recorder has checked in within 90 s, wherever they are in the
 *     scenario: the Recorder holds it. A Recorder still finishing the last
 *     station's report, or one who writes slowly, keeps it, and the team
 *     waits for them.
 *   - The Recorder checked in and has been quiet for 90 s since (the phone
 *     died, went dark or left the scenario), or never checked in and the
 *     scenario's first check-in is 90 s old: the seat is due to pass.
 * A due seat passes to a teammate at the station who follows the record (in
 * the AR view or on the writing page): whoever took the last seat the
 * Recorder left, else the Critic, then the Narrator 15 s later, then the
 * Navigator 15 s after that (a team of two already pairs the Recorder with
 * the Critic, TeamComposition). Before it takes a seat the heir's phone has
 * been in the scenario for those 90 s in the running lesson. After a pause
 * the Recorder has the same 90 s to check in again. A phone
 * that slept through the pause learns of it a moment after it wakes, so it
 * takes no seat in its first 5 s back on screen. And after a time without the
 * server the 90 s start again: a router without internet cuts off the whole
 * team, the Recorder's phone too. The heir's own phone writes
 * `seats.<station>` in a transaction. The rules let each station's seat be
 * written once, and only when the record shows the Recorder's silence by the
 * server's clock. From then on every phone reads the same holder for the rest
 * of the station, so a Recorder whose phone comes back cannot make two
 * writers; at the next station the Recorder holds the seat again once their
 * phone checks in.
 *
 * The station page does not follow the record, but a check-in reads it, and a
 * seat, written once, is kept on the device, so a phone knows whom a station's
 * seat names on every page. The station page took the Recorder for the writer
 * whoever held the seat: at the lesson's end a teammate in the seat, back from
 * the AR view, handed nothing in, and the Recorder's phone could hand in an
 * older copy of the report after theirs.
 *
 * WHAT IT NEVER DOES. It decides nothing on a record served from the device's
 * cache or with its own write still pending: an offline device cannot see
 * its teammates, so it hands nothing on. A phone that is not on screen takes
 * no seat, and none passes once the lesson is over, or paused (`over`): every
 * phone is put away then, and nobody writes. The Critic's phone, lit on
 * "Session Complete", took the seat of a Recorder whose phone had gone dark in
 * the lesson's last minute, and the report on it was handed in by neither. It
 * never moves a role's piece of the story: the heir keeps their
 * own card, and the absent Recorder's piece stays unread, as for any absent
 * student (js/team-size.js: capacity for scoring). It never runs in the open
 * demo, whose Recorder is simulated, or without a team.
 *
 * The Recorder's device asks the screen to stay on while in the scenario
 * (Screen Wake Lock, where the browser has it), so a phone that would
 * otherwise sleep does not hand the seat on.
 *
 * NOT IN THE RESEARCH. A student who declined or withdrew (js/guest-mode.js)
 * keeps working with the team, but their device sends nothing that records
 * them: a report from it is refused (SessionLock), so a Recorder's seat on
 * it was a report that reached nobody, while the device said it was sent.
 * Such a device enters with `watchOnly`: it follows the record and reads
 * the holder like any teammate, and writes nothing to it, no check-in, no
 * Recorder's beat, no seat as an heir. To the record its Recorder is a
 * Recorder who never checks in, so the seat passes by the rule above to a
 * teammate in the research, who writes and sends; nothing in the record or
 * on a teammate's screen says why. With no such teammate the seat stays
 * with the Recorder, whose page says that nothing is sent (app.js).
 *
 * Research record: the heir's device logs `recorder_seat_handover`
 * ({scenario_id, location_index, to_role, reason: 'silent' | 'absent',
 * quiet_seconds}); the answers and reports it sends carry its own role as
 * before.
 */
(function (global) {
    'use strict';

    var ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
    var HEIRS = ['critic', 'narrator', 'navigator'];
    var COLLECTION = 'teamSeats';
    var ENTRY_KEY = 'marsvet-seat-entry';
    var SEATS_KEY = 'marsvet-seats';
    var BEAT_MS = 40 * 1000;          // the Recorder's check-ins
    var CUT_MS = 20 * 1000;           // a time without the server after which the 90 s start again (takeIn)
    var HEIR_STEP_MS = 15 * 1000;     // the Narrator waits this long after the Critic, the Navigator twice
    var CHECKIN_GAP_MS = 20 * 1000;   // a page that repaints the station does not check in again sooner
    var RETRY_MS = 10 * 1000;         // a takeover the server refused: try again
    var RETRIES = 6;
    var WAKE_MS = 5 * 1000;           // a phone back on screen hears what the class did meanwhile
    var ASK_AGAIN_MS = 1000;          // the record did not come, and someone waits for it (whenRead)
    var MARGIN_MS = 250;

    /** The grace window: DecisionSystem's, the one both gates read. */
    function quietMs() {
        var DS = global.DecisionSystem;
        var v = DS && DS.RECORDER_QUIET_MS;
        return (typeof v === 'number' && v > 0) ? v : 90 * 1000;
    }

    /** A Firestore Timestamp, a Date or a number of ms, as ms (else null). */
    function ms(t) {
        if (t == null) return null;
        if (typeof t === 'number') return isFinite(t) ? t : null;
        if (typeof t.toMillis === 'function') { try { return t.toMillis(); } catch (e) { return null; } }
        if (t instanceof Date) return t.getTime();
        if (typeof t.seconds === 'number') return t.seconds * 1000 + Math.floor((t.nanoseconds || 0) / 1e6);
        return null;
    }

    /** A station index as the record keys it: 0 to 99. */
    function stationOf(loc) {
        var n = Number(loc);
        return (isFinite(n) && n >= 0 && n < 100) ? Math.floor(n) : 0;
    }

    /**
     * Who holds the seat at a station, from the scenario's record alone.
     * @param {object|null} data  { firstAt, beats: { role: time }, seats: { '<n>': { role, reason, at } } }
     * @param {number} loc        the station
     * @param {number|null} now   the server's time now, in ms, as far as the device knows it
     * @param {number} [quiet]    the grace window in ms
     * @param {number} [from]     when the device that asks entered the scenario
     *                            in the running lesson, in the server's time:
     *                            the window starts there at the earliest
     * @returns {{holder: string, reason: string, why?: string, since?: number, dueAt?: number}}
     *   holder an heir with reason 'seated' (the record names them); else holder
     *   'recorder' with reason 'present' (checked in within the window),
     *   'grace' (never checked in, or not in the running lesson, which is
     *   young), 'due' (a takeover is
     *   due; `why` 'silent' or 'absent') or 'unknown' (no record, no clock).
     */
    function decide(data, loc, now, quiet, from) {
        var q = (typeof quiet === 'number' && quiet > 0) ? quiet : quietMs();
        if (!data || typeof data !== 'object') return { holder: 'recorder', reason: 'unknown' };
        var seats = (data.seats && typeof data.seats === 'object') ? data.seats : {};
        var seat = seats[String(stationOf(loc))];
        if (seat && typeof seat === 'object' && HEIRS.indexOf(seat.role) !== -1) {
            return { holder: seat.role, reason: 'seated' };
        }
        var rec = ms(data.beats && typeof data.beats === 'object' ? data.beats.recorder : null);
        var since = rec !== null ? rec : ms(data.firstAt);
        var n = (typeof now === 'number' && isFinite(now)) ? now : null;
        if (since === null || n === null) return { holder: 'recorder', reason: 'unknown' };
        var entry = typeof from === 'number' && from > since;
        if (entry) since = from;
        var dueAt = since + q;
        if (n < dueAt) return { holder: 'recorder', reason: rec !== null && !entry ? 'present' : 'grace', dueAt: dueAt };
        return { holder: 'recorder', reason: 'due', why: rec !== null ? 'silent' : 'absent', since: since, dueAt: dueAt };
    }

    /** The heir role a device would take the seat as: none while it holds the Recorder's. */
    function heirOf(roles) {
        if (!roles || roles.indexOf('recorder') !== -1) return null;
        for (var i = 0; i < HEIRS.length; i++) if (roles.indexOf(HEIRS[i]) !== -1) return HEIRS[i];
        return null;
    }

    /**
     * How long after a seat falls due this heir waits: none for whoever took
     * the last seat, so one teammate stands in for the rest of the scenario;
     * else the Critic, the Narrator and the Navigator, 15 s apart.
     */
    function heirDelay(heir, data) {
        var last = null;
        try {
            var key = data && data.newSeat;
            var s = key != null && data.seats ? data.seats[String(key)] : null;
            if (s && HEIRS.indexOf(s.role) !== -1) last = s.role;
        } catch (e) { /* no seat yet */ }
        if (last === heir) return 0;
        return (HEIRS.indexOf(heir) + (last ? 1 : 0)) * HEIR_STEP_MS;
    }

    /** The newest server time in the record, in ms. */
    function newest(data) {
        if (!data || typeof data !== 'object') return null;
        var best = ms(data.firstAt);
        var take = function (t) { var v = ms(t); if (v !== null && (best === null || v > best)) best = v; };
        var beats = (data.beats && typeof data.beats === 'object') ? data.beats : {};
        Object.keys(beats).forEach(function (r) { take(beats[r]); });
        var seats = (data.seats && typeof data.seats === 'object') ? data.seats : {};
        Object.keys(seats).forEach(function (k) { if (seats[k]) take(seats[k].at); });
        return best;
    }

    /** A new lesson opens a fresh record. A pause keeps it. */
    function docId(team, scenarioId, sessionId) {
        return String(team) + '__' + String(scenarioId || 'noscen') + (sessionId ? '__' + sessionId : '');
    }

    function lessonId() {
        try {
            var link = JSON.parse(global.localStorage.getItem('marsvet-active-class-session') || 'null');
            return link && typeof link.sessionId === 'string' && !link.sessionId.includes('/') ? link.sessionId : '';
        } catch (e) { return ''; }
    }

    // ── The scenario a device is in ───────────────────────────────────────
    var cur = null;

    function clock() {
        var p = global.performance;
        return (p && typeof p.now === 'function') ? p.now() : Date.now();
    }

    /**
     * When this device entered the scenario in the running lesson, or came
     * back to it after the teacher's last pause, by its own clock. The station
     * page and the AR view are two documents of one tab, so it is kept in the
     * tab's storage; null where nothing can be kept. The app counts the pauses
     * in its lesson cache, the AR page for itself (js/ar-session-guard.js).
     * With `anew` it counts from now: the phone is back from a time without
     * the server (takeIn).
     */
    function entryAt(key, anew) {
        try {
            var live = JSON.parse(global.localStorage.getItem('marsvet-live-cache') || 'null');
            var pauses = Math.max(Number(live && live.pausedCount) || 0, Number(global.MARSVET_LESSON_PAUSES) || 0);
            var was = JSON.parse(global.sessionStorage.getItem(ENTRY_KEY) || 'null');
            if (!anew && was && was.key === key && was.pauses === pauses && typeof was.at === 'number') return was.at;
            var at = Date.now();
            global.sessionStorage.setItem(ENTRY_KEY, JSON.stringify({ key: key, pauses: pauses, at: at }));
            return at;
        } catch (e) { return null; }
    }

    /** The seats this device has read in a scenario's record. Each is written once and stays, so they hold on every page. */
    function keptSeats(key) {
        try {
            var kept = JSON.parse(global.localStorage.getItem(SEATS_KEY) || 'null');
            return (kept && kept.key === key && kept.seats) ? { seats: kept.seats } : null;
        } catch (e) { return null; }
    }
    function keepSeats(key, data) {
        try {
            var seats = {};
            Object.keys((data && data.seats) || {}).forEach(function (n) { seats[n] = { role: data.seats[n].role }; });
            global.localStorage.setItem(SEATS_KEY, JSON.stringify({ key: key, seats: seats }));
        } catch (e) { /* no storage: the next page reads the record again */ }
    }

    /** decide() for this device: the record as given, its own station's seat, its own entry. */
    function judge(data, loc) {
        var now = estNow();
        var from = (cur && typeof cur.entered === 'number' && now !== null) ? now - Math.max(0, Date.now() - cur.entered) : null;
        return decide(data, loc, now, null, from);
    }

    /** The page's Firestore, set up as decision-system.js _getDb sets it up. */
    function db() {
        try {
            var fb = global.firebase;
            if (!fb || typeof fb.firestore !== 'function') return null;
            var h = global.MV.fb.ensure({ appCheck: false, onMissingConfig: 'null' });
            return h ? h.db : null;
        } catch (e) { return null; }
    }
    function serverTime() {
        try { return global.firebase.firestore.FieldValue.serverTimestamp(); } catch (e) { return null; }
    }
    function onScreen() {
        var d = global.document;
        return !d || !d.visibilityState || d.visibilityState === 'visible';
    }
    function beatsFor(roles, ts) {
        var beats = {};
        roles.forEach(function (r) { if (ROLES.indexOf(r) !== -1) beats[r] = ts; });
        return beats;
    }

    /**
     * Has the Recorder's phone been out of touch for the whole window, off
     * screen or offline, by its own clock? The seat may have passed.
     * Date.now(), as the page's own clock can stop while a phone sleeps.
     */
    function dark(c) {
        return c.roles.indexOf('recorder') !== -1 && c.seenAt !== null && Date.now() - c.seenAt >= quietMs();
    }

    /**
     * The server has the check-in that this device sent at `sent`: only then
     * was it in touch. A phone that was dark no longer goes by the record it
     * had read, and asks. Counted from the sending, as the answer can be slow.
     */
    function inTouch(c, sent) {
        var was = dark(c);
        c.seenAt = sent;
        if (!was) return;
        c.read = false;
        if (!c.unsub) look();
    }

    /**
     * Do this phone's own check-ins hold the Recorder's seat? They arrive, the
     * last one included, so no seat can have passed since it read the record.
     */
    function holds(c) {
        return c.roles.indexOf('recorder') !== -1 && c.known && c.read && c.seenAt !== null
            && Date.now() - c.seenAt < 1.5 * BEAT_MS;
    }

    /**
     * Follow the record where the page asks for it. The Recorder's phone needs
     * it only while its own check-ins do not hold the seat, or until a
     * teammate is there (company).
     */
    function keepUp() {
        var c = cur;
        if (!c) return;
        if (c.listen && !(holds(c) && company())) follow(); else unfollow();
    }

    /** Is the lesson over, or paused? The AR page says so itself (js/ar-session-guard.js), the app is asked. */
    function lessonOver(c) {
        if (global.MARSVET_SESSION_OVER === true) return true;
        try { return !!(c.over && c.over()); } catch (e) { return false; }
    }

    // The day's free quota is used up: what the student writes waits on the
    // device (js/offline-manager.js says so). A queued write is told nothing,
    // so the writer's phone hears of it here.
    function tellLimit(err) {
        if (err && err.code === 'resource-exhausted' && global.OfflineManager) global.OfflineManager.limitReached();
    }

    /**
     * Check in: the scenario's record gets this device's roles at the
     * server's time, and is made, with `firstAt`, when it is not there yet.
     */
    function checkIn() {
        var c = cur;
        var store = db();
        if (!c || !store || !onScreen()) return;
        if (!c.roles.length) return;             // watchOnly: nothing to record
        var ts = serverTime();
        if (!ts) return;
        c.lastCheckIn = clock();
        c.checking = true;
        var sent = Date.now();
        var seen = null;
        try {
            store.runTransaction(function (tx) {
                return tx.get(c.ref).then(function (snap) {
                    seen = snap;
                    if (snap && snap.exists) {
                        tx.set(c.ref, { beats: beatsFor(c.roles, ts) }, { merge: true });
                    } else {
                        tx.set(c.ref, { teamId: c.team, scenarioId: c.scenarioId, firstAt: ts, beats: beatsFor(c.roles, ts) });
                    }
                });
            }).then(function () {
                c.checking = false;
                if (cur !== c) return;
                c.known = true;
                inTouch(c, sent);
                // Read as the check-in was made: on a page that does not
                // follow the record, all the device knows of the seat.
                if (!c.unsub) takeIn(seen);
            }).catch(function (err) {
                // Offline or refused: the next check-in tries again.
                c.checking = false;
                tellLimit(err);
                if (cur !== c) return;
                keepUp();
                if (!c.unsub) look();
            });
        } catch (e) { c.checking = false; /* no transactions: nothing to share */ }
    }

    /** The Recorder's check-in on the clock: a plain merge once the record is known. */
    function beat() {
        var c = cur;
        if (!c || c.roles.indexOf('recorder') === -1 || !onScreen()) return;
        if (!c.known) { checkIn(); return; }
        var ts = serverTime();
        if (!ts) return;
        var sent = Date.now();
        try {
            c.ref.set({ beats: beatsFor(c.roles, ts) }, { merge: true })
                .then(function () { if (cur === c) inTouch(c, sent); })
                .catch(function () { if (cur === c) { c.known = false; keepUp(); } });
        } catch (e) { c.known = false; }
    }

    function scheduleBeat() {
        var c = cur;
        if (!c) return;
        if (c.beatTimer) clearTimeout(c.beatTimer);
        c.beatTimer = null;
        if (c.roles.indexOf('recorder') === -1) return;
        c.beatTimer = setTimeout(function () {
            if (cur !== c) return;
            keepUp();                            // the last one not confirmed: follow again, before the seat can pass
            beat();
            scheduleBeat();
        }, BEAT_MS);
    }

    function clearTake(c) {
        if (c && c.takeTimer) { clearTimeout(c.takeTimer); c.takeTimer = null; }
    }

    function follow() {
        var c = cur;
        if (!c || c.unsub) return;
        try {
            c.unsub = c.ref.onSnapshot({ includeMetadataChanges: true }, function (snap) {
                if (cur === c) onSnap(snap);
            }, function () { /* listener error: the seat stays as it was */ });
        } catch (e) { c.unsub = null; }
    }

    function unfollow() {
        var c = cur;
        if (!c) return;
        if (typeof c.unsub === 'function') { try { c.unsub(); } catch (e) {} }
        c.unsub = null;
        clearTake(c);
    }

    /** The server's time now, as far as this device knows it: the record's newest time, plus the time since it arrived. */
    function estNow() {
        var c = cur;
        if (!c || !c.anchor) return null;
        return c.anchor.server + (clock() - c.anchor.local);
    }

    function onSnap(snap) {
        var c = cur;
        if (!c || !snap) return;
        // Never on a cached record or one with this device's write pending:
        // only what the server has confirmed may hand the seat on.
        if (snap.metadata && snap.metadata.fromCache && c.cutAt === null) c.cutAt = clock();
        if (snap.metadata && (snap.metadata.fromCache || snap.metadata.hasPendingWrites)) return;
        takeIn(snap);
    }

    /** The record as the server has it: keep it, and read the seat from it. */
    function takeIn(snap) {
        var c = cur;
        c.data = (snap && snap.exists) ? (snap.data() || null) : null;
        // Back in touch after more than a short loss: the Recorder may have
        // been cut off with the rest of the team, so their check-ins get the
        // 90 s to arrive.
        if (c.cutAt !== null) {
            if (clock() - c.cutAt >= CUT_MS) c.entered = entryAt(c.key, true);
            c.cutAt = null;
        }
        keepSeats(c.key, c.data);
        var t = newest(c.data);
        if (t !== null && (!c.anchor || t > c.anchor.server)) c.anchor = { server: t, local: clock() };
        c.tries = 0;
        c.read = true;
        evaluate();
        keepUp();
        goOn(c);
    }

    /** Whoever waits for the record goes on (whenRead). */
    function goOn(c) {
        c.waiting.splice(0).forEach(function (done) { done(); });
    }

    /**
     * Read the record once, from the server. Offline the device goes on by
     * what it last read; while someone waits for it, the record is asked for
     * again: a phone just woken has its network a moment later.
     */
    function look() {
        var c = cur;
        if (!c) return;
        var failed = function () {
            if (cur === c && c.waiting.length) setTimeout(function () { if (cur === c && c.waiting.length) look(); }, ASK_AGAIN_MS);
        };
        try {
            c.ref.get({ source: 'server' }).then(function (snap) {
                if (cur !== c) return;
                // Back from a time offline, the first answer may be this
                // phone's own kept check-in and nothing else: every record
                // has `firstAt`, so the record itself is still to come.
                var data = (snap && snap.exists) ? snap.data() : null;
                if (data && !('firstAt' in data)) setTimeout(function () { if (cur === c) look(); }, ASK_AGAIN_MS);
                else takeIn(snap);
            }).catch(failed);
        } catch (e) { failed(); }
    }

    /**
     * Is the record this device goes by out of date? Its page has only just
     * opened and has not read it, or the Recorder's phone was dark or
     * offline. Not where none is coming: no team, the open demo, a watching
     * phone on a page that does not follow.
     */
    function outOfDate() {
        var c = cur;
        return !!c && (!!c.roles.length || !!c.unsub) && (!c.read || dark(c));
    }

    /**
     * May a station's seat, the one the device is at by default, have passed
     * without this device knowing? Not once the record names its holder, as a
     * seat is written once.
     */
    function unsure(loc) {
        return outOfDate() && judge(cur.data, loc === undefined ? cur.loc : stationOf(loc)).reason !== 'seated';
    }

    /**
     * Resolves once this device has the record as it is now, or after `wait`
     * ms without it (offline).
     */
    function whenRead(wait) {
        var c = cur;
        if (!outOfDate()) return Promise.resolve();
        c.read = false;
        return new Promise(function (done) {
            c.waiting.push(done);
            setTimeout(function () {
                c.waiting = c.waiting.filter(function (w) { return w !== done; });
                done();
            }, wait);
            if (!c.checking) look();             // a check-in under way reads it
        });
    }

    function publish(state) {
        var c = cur;
        if (!c) return;
        var prev = c.state;
        c.state = state;
        if (prev && prev.holder === state.holder && prev.reason === state.reason) return;
        try {
            if (typeof global.CustomEvent === 'function' && global.document && typeof global.document.dispatchEvent === 'function') {
                global.document.dispatchEvent(new global.CustomEvent('recorder-seat-changed', { detail: { holder: state.holder, reason: state.reason } }));
            }
        } catch (e) { /* listeners re-read state() on their next paint */ }
    }

    /**
     * Read the seat at the device's station and, on an heir's phone that
     * follows the record and has it, set the time to take it. Until the record names
     * an heir, the Recorder holds the seat on every device: a takeover is
     * only real once it is written.
     */
    function evaluate() {
        var c = cur;
        if (!c) return;
        var d = judge(c.data, c.loc);
        // The Recorder's own check-ins are newer than the record it last read.
        if (d.reason === 'due' && holds(c)) d.reason = 'present';
        publish(d.reason === 'seated' ? { holder: d.holder, reason: 'seated' } : { holder: 'recorder', reason: d.reason });
        clearTake(c);
        if (!c.heir || !c.unsub || !c.read || typeof d.dueAt !== 'number') return;
        var wait = d.dueAt + heirDelay(c.heir, c.data) - estNow();
        c.takeTimer = setTimeout(function () {
            if (cur !== c) return;
            c.takeTimer = null;
            attempt();
        }, Math.max(0, wait) + MARGIN_MS);
    }

    /** The heir's own device writes the station's seat, once, in a transaction. */
    function attempt() {
        var c = cur;
        var store = db();
        if (!c || !store || !c.heir || !c.unsub || c.taking) return;
        if (!onScreen()) return;                 // a phone in a pocket takes no seat; back on screen, evaluate() again
        if (c.cutAt !== null) return;            // nor one without the server; back in touch, evaluate() again
        if (c.litAt !== null && clock() - c.litAt < WAKE_MS) {
            clearTake(c);
            c.takeTimer = setTimeout(function () {
                if (cur !== c) return;
                c.takeTimer = null;
                attempt();
            }, WAKE_MS - (clock() - c.litAt));
            return;
        }
        if (lessonOver(c)) return;               // the lesson that goes on enters the station again
        c.entered = entryAt(c.key);              // a pause this phone slept through: the 90 s again
        var d = judge(c.data, c.loc);
        if (d.reason !== 'due' || estNow() < d.dueAt + heirDelay(c.heir, c.data)) { evaluate(); return; }
        var ts = serverTime();
        if (!ts) return;
        var loc = c.loc;
        var key = String(loc);
        var heir = c.heir;
        var asked = clock();
        c.taking = true;
        store.runTransaction(function (tx) {
            return tx.get(c.ref).then(function (snap) {
                // Asked on a connection that hung: the answer comes as the
                // network is back, before the Recorder's own check-ins.
                if (clock() - asked >= WAKE_MS) throw Object.assign(new Error('late'), { code: 'unavailable' });
                var data = (snap && snap.exists) ? snap.data() : null;
                var now = judge(data, loc);
                if (!data || now.reason !== 'due') return null;
                var update = { newSeat: key };
                update['seats.' + key] = { role: heir, reason: now.why, at: ts };
                tx.update(c.ref, update);
                return now;
            });
        }).then(function (took) {
            if (cur !== c) return;
            c.taking = false;
            if (!took) { evaluate(); return; }    // the record moved on: follow it
            try {
                var LA = global.LA;
                if (LA && typeof LA.logEvent === 'function') {
                    var n = estNow();
                    LA.logEvent('recorder_seat_handover', {
                        scenario_id: String(c.scenarioId || ''),
                        location_index: loc,
                        to_role: heir,
                        reason: took.why,
                        quiet_seconds: (typeof n === 'number' && typeof took.since === 'number') ? Math.round((n - took.since) / 1000) : null
                    });
                }
            } catch (e) { /* the research log never blocks the seat */ }
        }).catch(function (err) {
            // Refused (the server's clock says not yet, or a teammate took
            // the seat first) or offline: try again shortly; the next record
            // that arrives starts the count again. At the database's daily
            // limit no check-in gets through either: wait for that record.
            if (cur !== c) return;
            c.taking = false;
            tellLimit(err);
            var code = err && err.code;
            if (['unavailable', 'deadline-exceeded', 'resource-exhausted'].indexOf(code) !== -1) c.cutAt = -Infinity;
            if (code === 'resource-exhausted' || c.tries >= RETRIES) return;
            c.tries++;
            clearTake(c);
            c.takeTimer = setTimeout(function () {
                if (cur !== c) return;
                c.takeTimer = null;
                if (c.cutAt !== null) look(); else attempt();
            }, RETRY_MS);
        });
    }

    function wakeLock(on) {
        var c = cur;
        if (!c) return;
        var nav = global.navigator;
        if (!on) {
            if (c.wake && typeof c.wake.release === 'function') { try { c.wake.release(); } catch (e) {} }
            c.wake = null;
            return;
        }
        if (c.wake || !nav || !nav.wakeLock || typeof nav.wakeLock.request !== 'function' || !onScreen()) return;
        try {
            nav.wakeLock.request('screen').then(function (lock) {
                if (cur !== c) { try { lock.release(); } catch (e) {} return; }
                c.wake = lock;
                if (lock && typeof lock.addEventListener === 'function') {
                    lock.addEventListener('release', function () { if (cur === c && c.wake === lock) c.wake = null; });
                }
            }).catch(function () { /* refused (battery saver, policy): the check-ins still run */ });
        } catch (e) { /* no wake lock: the check-ins still run */ }
    }

    function onVisibility() {
        var c = cur;
        if (!c || !onScreen()) return;
        c.litAt = clock();
        if (c.roles.indexOf('recorder') !== -1) {
            beat();
            scheduleBeat();
            wakeLock(true);
            // Dark long enough, and the seat has passed.
            look();
        } else if (c.lastCheckIn === null || clock() - c.lastCheckIn >= CHECKIN_GAP_MS) {
            // Back on screen: a fresh check-in also gives this device a fresh
            // reading of the server's time.
            checkIn();
        }
        evaluate();
    }

    /**
     * Enter a station: check in, and with `listen` follow the record and
     * keep state() current for this lesson and scenario.
     *   opts: { team, scenarioId, locationIndex, roles: [...], listen, watchOnly, over }
     * `watchOnly` (a student not in the research): follow and read only; the
     * device checks in under no role, never beats and never takes a seat.
     * `over`: a function that says whether the lesson is over, or paused.
     */
    function enter(opts) {
        if (!opts || !opts.team || opts.team === 'noteam' || !Array.isArray(opts.roles) || !opts.roles.length) { leave(); return null; }
        if (global.MARSVET_DEMO_SIMULATED_TEAM === true) { leave(); return null; }
        var store = db();
        if (!store) { leave(); return null; }
        var roles = opts.roles.map(function (r) { return String(r || '').toLowerCase(); }).filter(function (r) { return ROLES.indexOf(r) !== -1; });
        if (!roles.length) { leave(); return null; }
        // The roles the device writes under and takes a seat as: none, watching.
        if (opts.watchOnly === true) roles = [];
        var key = docId(opts.team, opts.scenarioId, lessonId());
        var loc = stationOf(opts.locationIndex);
        var fresh = !cur || cur.key !== key;
        if (fresh) {
            leave();
            cur = {
                key: key,
                ref: store.collection(COLLECTION).doc(key),
                team: String(opts.team),
                scenarioId: String(opts.scenarioId || ''),
                loc: loc,
                roles: roles,
                heir: heirOf(roles),
                unsub: null, data: keptSeats(key), anchor: null,
                beatTimer: null, takeTimer: null, tries: 0, taking: false, cutAt: null,
                known: false, checking: false, lastCheckIn: null, seenAt: null, entered: null, litAt: null, wake: null,
                read: false, waiting: [], over: null, listen: false,
                state: { holder: 'recorder', reason: 'unknown' }
            };
        }
        var c = cur;
        c.listen = !!opts.listen;
        c.over = typeof opts.over === 'function' ? opts.over : null;
        c.entered = entryAt(key);
        var moved = !fresh && (c.loc !== loc || c.roles.join() !== roles.join());
        if (moved) {
            c.loc = loc;
            c.roles = roles;
            c.heir = heirOf(roles);
            c.tries = 0;
        }
        // Another station, or a page that begins to follow: read again. Not
        // the Recorder's page, repainted while its check-ins hold the seat.
        if (moved ? !(c.unsub && opts.listen) : (opts.listen && !c.unsub && !(holds(c) && company()))) c.read = false;
        if (fresh || moved || c.lastCheckIn === null || clock() - c.lastCheckIn >= CHECKIN_GAP_MS) checkIn();
        if (fresh || moved) scheduleBeat();
        wakeLock(c.roles.indexOf('recorder') !== -1);
        // The Recorder's page waits for its check-in, which reads the record.
        if (!(c.checking && c.roles.indexOf('recorder') !== -1)) keepUp();
        evaluate();
        return c;
    }

    function leave() {
        var c = cur;
        if (!c) return;
        if (c.beatTimer) clearTimeout(c.beatTimer);
        clearTake(c);
        if (typeof c.unsub === 'function') { try { c.unsub(); } catch (e) {} }
        wakeLock(false);
        cur = null;
        goOn(c);
    }

    /**
     * Who holds the seat at the station this device is at, or at another
     * station of the scenario, as far as it knows.
     */
    function state(loc) {
        if (!cur) return null;
        var at = loc === undefined ? cur.loc : stationOf(loc);
        var s = cur.state;
        if (at !== cur.loc) {
            s = judge(cur.data, at);
            if (s.reason !== 'seated') s = { holder: 'recorder', reason: s.reason };
        }
        return { holder: s.holder, reason: s.reason, key: cur.key + '__loc' + at };
    }

    /** Has a role this device does not hold checked in to the scenario in the running lesson, as far as it knows? */
    function company() {
        var beats = cur && cur.data && cur.data.beats;
        return !!beats && Object.keys(beats).some(function (r) { return cur.roles.indexOf(r) === -1; });
    }

    if (global.document && typeof global.document.addEventListener === 'function') {
        global.document.addEventListener('visibilitychange', onVisibility);
    }

    global.MARSVET_RecorderSeat = {
        ROLES: ROLES.slice(),
        HEIRS: HEIRS.slice(),
        COLLECTION: COLLECTION,
        BEAT_MS: BEAT_MS,
        CUT_MS: CUT_MS,
        HEIR_STEP_MS: HEIR_STEP_MS,
        decide: decide,
        heirOf: heirOf,
        heirDelay: heirDelay,
        docId: docId,
        lessonId: lessonId,
        enter: enter,
        leave: leave,
        state: state,
        company: company,
        unsure: unsure,
        whenRead: whenRead
    };
}(typeof window !== 'undefined' ? window : globalThis));
