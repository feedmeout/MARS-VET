/**
 * report-credit.js — in the research exports, a team report counts as the
 * Recorder's.
 *
 * A team report reaches `events` as one writing_submission, logged when the
 * 30-second undo window closes by the device that wins the commit
 * transaction (app.js _onPendingSubmissionFinalized), under that device's own
 * participant id and session. Every device of the team can win, and the
 * Recorder often cannot: Recorders leave for the AR view inside the window as
 * a matter of course. So the event regularly sits in a teammate's session,
 * and an export that groups events by session would credit the team's text,
 * word count and vocabulary to that teammate, with the teammate's role.
 *
 * The event names the student who submitted the report in
 * data.recorderStudentId (the pending document's recorderStudentId: the
 * Recorder, or the teammate holding the Recorder's seat). The exports move
 * each such event to that student's session for the same teacher and
 * scenario, the latest one that started at or before Send, so the
 * station row, the student's averages and the session tables read it as the
 * Recorder's, with the Recorder's role and condition. The stored events are
 * not changed, and an event whose Recorder has no such session in the read
 * (a session out of the export's dates, or marked for erasure) stays where it
 * was logged. Seam REPORT-CREDIT-RECORDER.
 *
 * Crediting at export time keeps the write as it is: any consenting device
 * of the team may commit and record the report, so a report is recorded
 * whenever one of them is there, which a write on the Recorder's device
 * alone could not promise.
 *
 * A file of its own because both export modules need it and neither can
 * import the other, as for erasure-filter.js and export-seams.js. Every page
 * that loads an export module loads this file first.
 */
(function (root) {
    'use strict';

    /** Milliseconds of an ISO string, a Firestore Timestamp or a number; NaN otherwise. */
    function ms(t) {
        if (t === null || t === undefined || t === '') return NaN;
        if (typeof t === 'number') return t;
        if (typeof t.toMillis === 'function') return t.toMillis();
        if (typeof t.toDate === 'function') return t.toDate().getTime();
        if (t instanceof Date) return t.getTime();
        return Date.parse(t);
    }

    /** The scenario of a pending-submission id, `{teamId}__{scenarioId}__loc{N}`; '' when it is not one. */
    function scenarioOfPendingId(id) {
        const parts = String(id || '').split('__');
        if (parts.length < 3 || !/^loc\d+$/.test(parts[parts.length - 1])) return '';
        return parts[parts.length - 2];
    }

    const sessionIdOf = (s) => (s && (s.sessionId || s.id)) || '';

    /**
     * The session a writing_submission is credited to, or null to leave the
     * event where it was logged.
     */
    function recorderSessionFor(event, sessions, byId) {
        if (!event || event.eventType !== 'writing_submission') return null;
        const d = event.data || {};
        const recorder = typeof d.recorderStudentId === 'string' ? d.recorderStudentId : '';
        if (!recorder || recorder === event.participantId) return null;
        const own = byId.get(event.sessionId) || {};
        const scenario = scenarioOfPendingId(d.pendingSubmissionId) || own.scenarioId || '';
        if (!scenario) return null;
        const teacher = event.teacherUid || own.teacherUid || '';
        const team = d.teamId || event.teamId || own.teamId;
        // Compare times from the same phone. The teammate who logs the event
        // after Undo can be several minutes ahead or behind.
        const at = Number.isFinite(d.recorderSubmittedAtMs) ? d.recorderSubmittedAtMs : ms(event.timestamp);
        if (!Number.isFinite(at)) return null;
        let best = null;
        let bestStart = -Infinity;
        for (const s of sessions) {
            if (!s || s.participantId !== recorder || s.scenarioId !== scenario) continue;
            if ((s.teacherUid || '') !== teacher || !sessionIdOf(s)) continue;
            // The same student may play the story in more than one live lesson.
            if (team && s.teamId && team !== s.teamId) continue;
            if (own.classId && s.classId && own.classId !== s.classId) continue;
            if (own.classCode && s.classCode && own.classCode !== s.classCode) continue;
            const start = ms(s.startTime);
            if (!Number.isFinite(start) || start > at) continue;
            // Ties keep the first in read order, so every export picks the same session.
            if (start > bestStart) { best = s; bestStart = start; }
        }
        return best;
    }

    /**
     * The events with every team report credited to its Recorder's session.
     * Same length and order as `events`; a moved report is a copy with the
     * Recorder's sessionId and participantId, every other event the same
     * object.
     *
     * @param {Array} events
     * @param {Array} sessions  session documents ({ sessionId | id, participantId, teacherUid, scenarioId, startTime })
     * @returns {Array}
     */
    function creditTeamReports(events, sessions) {
        const list = Array.isArray(events) ? events : [];
        const pool = Array.isArray(sessions) ? sessions : [];
        const byId = new Map();
        for (const s of pool) { if (sessionIdOf(s)) byId.set(sessionIdOf(s), s); }
        return list.map((e) => {
            const target = recorderSessionFor(e, pool, byId);
            if (!target || sessionIdOf(target) === e.sessionId) return e;
            return Object.assign({}, e, { sessionId: sessionIdOf(target), participantId: target.participantId });
        });
    }

    /**
     * The same for records of { session, events } (the hub's and the
     * dashboard's export data): a moved report leaves its record and joins
     * the Recorder's, in time order among that record's events. Records the
     * move does not touch are returned as they are.
     *
     * @param {Array<{session: Object, events: Array, _sessionId?: string}>} records
     * @returns {Array} new records where events moved, the same objects elsewhere
     */
    function creditTeamReportRecords(records) {
        const recs = Array.isArray(records) ? records : [];
        const idOf = (r) => (r && (r._sessionId || sessionIdOf(r.session))) || '';
        const indexOf = new Map();
        recs.forEach((r, k) => { if (idOf(r) && !indexOf.has(idOf(r))) indexOf.set(idOf(r), k); });
        const sessions = recs.map((r) => Object.assign({}, (r && r.session) || {}, { sessionId: idOf(r) }));
        const all = [];
        const home = [];
        recs.forEach((r, k) => ((r && r.events) || []).forEach((e) => { all.push(e); home.push(k); }));
        const credited = creditTeamReports(all, sessions);
        const leaving = new Map();    // record index -> the events that leave it
        const arriving = new Map();   // record index -> the copies that join it
        credited.forEach((e, i) => {
            if (e === all[i] || !indexOf.has(e.sessionId)) return;
            const from = home[i];
            const to = indexOf.get(e.sessionId);
            if (!leaving.has(from)) leaving.set(from, new Set());
            leaving.get(from).add(all[i]);
            if (!arriving.has(to)) arriving.set(to, []);
            arriving.get(to).push(e);
        });
        if (!arriving.size) return recs;
        return recs.map((r, k) => {
            if (!leaving.has(k) && !arriving.has(k)) return r;
            const gone = leaving.get(k);
            const events = (r.events || []).filter((x) => !gone || !gone.has(x));
            for (const e of arriving.get(k) || []) {
                const at = ms(e.timestamp);
                const i = events.findIndex((x) => ms(x && x.timestamp) > at);
                if (i === -1) events.push(e); else events.splice(i, 0, e);
            }
            return Object.assign({}, r, { events });
        });
    }

    // A team records one decision across its phones. Only pool an identified live station.
    function teamStations(sessions, events) {
        const byId = new Map(sessions.map(s => [sessionIdOf(s), s]));
        const groups = new Map();
        const station = new Map();
        for (const e of events) {
            const s = e && e.sessionId && byId.get(e.sessionId);
            if (!s || !s.teacherUid || !s.teamId || !s.scenarioId) continue;
            const lesson = e.classSessionId || s.classCode;
            const loc = e.data?.locationIndex ?? e.locationIndex;
            if (!lesson || loc == null) continue;
            const key = JSON.stringify([s.teacherUid, s.classId, lesson, s.teamId, s.scenarioId, loc]);
            if (!groups.has(key)) groups.set(key, []);
            const shared = groups.get(key);
            shared.push(e);
            station.set(e, shared);
        }
        return local => {
            const shared = station.get(local[0]);
            return shared && local.every(e => station.get(e) === shared) ? shared : local;
        };
    }

    root.MARSVET_ReportCredit = { creditTeamReports, creditTeamReportRecords, scenarioOfPendingId, teamStations };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = root.MARSVET_ReportCredit;
    }
})(typeof window !== 'undefined' ? window : globalThis);
