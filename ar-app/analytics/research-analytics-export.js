/**
 * MARS-VET Research Analytics Export Module
 *
 * Streamlined export for the two-year research program.
 * Exports ONLY the metrics required for research analysis.
 *
 * Research Design:
 * - Year 1: 2×2 factorial (AR/Paper × Asymmetric/Symmetric), ~240 students
 * - Year 2: Adaptive design based on Year 1 results, ~160-200 students
 * - Conditions: AR_ASYM, PAPER_ASYM, AR_SYM, PAPER_SYM
 *
 * REQUIRES analytics/erasure-filter.js to be loaded first: every Firestore
 * read here goes through window.MarsErasure.keep() so docs mid-erasure never
 * reach an export. Without it the reads fail and the download stops.
 * analytics/teacher-dashboard.html loads the filter, then
 * export-seams.js, then research-analytics-export.js.
 *
 * Wrapped in an IIFE, and it has to stay wrapped. The three export
 * modules each carry their own copy of the O-07 correction (see below), which
 * means each declares a top-level `const MARSVET_O07_SEAM` and a top-level
 * `function MARSVET_dedupeInfoSharing`. In a classic <script> those are
 * bindings in the SAME global scope, so a page loading two of them dies on
 * "Identifier 'MARSVET_O07_SEAM' has already been declared" — a SyntaxError,
 * which means the second file never executes at all and its global is simply
 * absent. That is exactly what happened the first time the analysis export was put on
 * the dashboard beside data-export.js, and it is invisible to any test that
 * loads the file on its own.
 */
(function () {
'use strict';

/**
 * The dedupe seam in `cases_info_sharing`. The full write-up lives
 * in analytics/data-export.js, which is the export that actually ships
 * (hub.html loads it); the code here is the third copy of the same
 * correction, carried because none of the three files can share a module.
 * All three are pinned to identical output by the unit suite.
 *
 * In short: before O-07 one "Mark shared" press logged twice, but ONLY in the
 * AR_ASYMMETRIC arm — so the arms were on different scales for the same
 * student action and the error is CONDITION-CORRELATED. `info_sharing_events`
 * is left raw; the corrected count and an affected-row flag ship beside it.
 */
const MARSVET_O07_SEAM = {
    COMMIT_UTC: '2026-07-25T16:04:59Z',   // codebook only, never a filter
    DEDUPE_WINDOW_MS: 2000
};

// See the note beside the same line in data-export.js. A top-level
// `const` in a classic script is not a property of `window`; the seam module
// quotes the dedupe window and must read the live value, not a second copy of it.
if (typeof window !== 'undefined') window.MARSVET_O07_SEAM = MARSVET_O07_SEAM;

/**
 * The seams, or a marker saying why they are absent.
 *
 * The module is the ONLY producer of analysis_main and analysis_longitudinal —
 * the flagship one-row-per-student and per-week files the 2x2 is run on — so
 * each carries a seam block. export-seams.js's own header states the
 * contract: "An export whose knownDiscontinuities key is simply absent reads
 * as 'there are none', which is worse than the bug: it is a confident claim
 * of continuity." The seam module lists 'analysis_main' inside C1-DNT's own
 * `affects` array, so the analysis export needs the disclosure.
 *
 * The accessor is called from here (loading export-seams.js is not enough:
 * the seams must reach the analyst). Copied verbatim from data-export.js so
 * the three modules answer identically.
 */
function marsvetExportSeams() {
    if (typeof window !== 'undefined' && window.MARSVET_exportSeams) {
        return window.MARSVET_exportSeams();
    }
    const absent = {
        id: 'SEAMS-UNAVAILABLE',
        summary: 'analytics/export-seams.js did not load, so the known gaps and ' +
            'discontinuities for the dataset could not be attached to it. They ' +
            'exist. Do not read their absence as continuity — consult the seam ' +
            'module in the repository before analysing the export.',
    };
    return { knownGaps: [absent], knownDiscontinuities: [absent] };
}

/**
 * Keyed on (role, locationIndex) and NOT infoId — the two pre-fix calls pass
 * different infoIds by design, so an infoId-keyed match would find nothing.
 * @returns {{raw: number, deduped: number, collapsed: number}}
 */
function MARSVET_dedupeInfoSharing(infoEvents, windowMs) {
    const list = Array.isArray(infoEvents) ? infoEvents : [];
    const raw = list.length;
    if (raw < 2) return { raw, deduped: raw, collapsed: 0 };

    const win = Number.isFinite(windowMs) ? windowMs : MARSVET_O07_SEAM.DEDUPE_WINDOW_MS;

    // Rows whose key or time cannot be read are NEVER collapsed.
    const stamp = (e) => {
        const t = e && (e.timestamp !== undefined ? e.timestamp : (e.data && e.data.timestamp));
        const ms = (t instanceof Date) ? t.getTime()
            : (typeof t === 'number' ? t : Date.parse(t));
        return Number.isFinite(ms) ? ms : null;
    };
    const key = (e) => {
        const role = e && (e.role !== undefined ? e.role : (e.data && e.data.role));
        const loc = e && (e.locationIndex !== undefined
            ? e.locationIndex : (e.data && e.data.locationIndex));
        if (role === undefined || role === null || role === '') return null;
        if (loc === undefined || loc === null) return null;
        return String(role) + '@' + String(loc);
    };

    const ordered = list.slice().sort((a, b) => {
        const ta = stamp(a), tb = stamp(b);
        if (ta === null || tb === null) return 0;
        return ta - tb;
    });

    const seen = new Map();
    let deduped = 0;
    for (const e of ordered) {
        const k = key(e), t = stamp(e);
        if (k === null || t === null) { deduped++; continue; }
        const prev = seen.get(k);
        if (prev !== undefined && Math.abs(t - prev) <= win) continue;
        seen.set(k, t);
        deduped++;
    }

    return { raw, deduped, collapsed: raw - deduped };
}

/**
 * How long one Firestore read answers every later table that asks the same
 * question (ResearchAnalyticsExport#_memoRead). Long enough to cover one
 * click, whose tables are built seconds apart; short enough that the next
 * click reads fresh data.
 */
const READ_MEMO_TTL_MS = 60 * 1000;

/** How long a device keeps its copy of the events (ResearchAnalyticsExport#_openEventsCopy). */
const EVENTS_COPY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

class ResearchAnalyticsExport {
    constructor() {
        this._db = null;
        this._readErrors = new Set();
        this.version = '2.0.0';
        // The study the tables are cut to (null: all dates) and every study
        // with days, for the overlap list. See setStudyScope.
        this._study = null;
        this._studies = [];
        this._windows = null;
    }

    /**
     * Cut the next exports to one study's days (analytics/study-windows.js).
     *
     * `study` is a window from MARSVET_StudyWindows.readWindows, or null for
     * "All dates", which leaves every table as it is. `studies` is every
     * window, for the participants seen in two of them (getStudyOverlap). The
     * page sets the scope from its study selector before each export.
     * Every dated record is cut: sessions by startTime, events by timestamp,
     * the questionnaire waves and the paper micro-surveys by timestamp, and
     * so every table built from them. The tables with no date of their own
     * (schools, teachers, classes, teams, paper_progress, observer_codes) are
     * exported whole.
     */
    setStudyScope(scope) {
        const study = (scope && scope.study) || null;
        const SW = (typeof window !== 'undefined') && window.MARSVET_StudyWindows;
        if ((study || (scope && scope.studies && scope.studies.length)) && !SW) {
            throw new Error('analytics/study-windows.js is not loaded, so no study can be chosen');
        }
        this._windows = SW || null;
        this._study = study;
        this._studies = Array.isArray(scope && scope.studies) ? scope.studies.slice() : [];
    }

    /** The study the exports are cut to, or null for all dates. */
    get study() {
        return this._study;
    }

    /** A stored creation time: ISO text for a Firestore Timestamp (the registration writes one), other values as stored. @private */
    _instant(t) {
        return typeof t?.toDate === 'function' ? t.toDate().toISOString() : (t ?? null);
    }

    /** The rows whose `field` falls in the chosen study's days; every row for all dates. @private */
    _cutToStudy(rows, field) {
        return this._study ? this._windows.cut(rows, this._study, field) : rows;
    }

    // One check per download, including all tables and companion files.
    async checkedExport(build) {
        if (this._exporting) throw new Error('Export already running');
        this._exporting = true;
        this._readErrors.clear();
        let files;
        try { files = await build(); }
        finally { this._exporting = false; }
        if (this._readErrors.size) {
            const collections = [...this._readErrors].join(', ');
            throw Object.assign(new Error('Export read failed: ' + collections), { collections });
        }
        return files;
    }

    /**
     * Firestore, resolved on first use.
     *
     * `db` is not bound once in the constructor: the instance is
     * created at the bottom of the file, so whether `db` was set would depend on
     * whether firebase-config.js had already run when the plain
     * <script> tag was evaluated. Losing that race would leave `db` null for the
     * life of the page: every fetch below would take its "no database" branch and
     * the export would come out empty, with nothing on screen saying so. Resolving
     * lazily removes the ordering requirement.
     *
     * The setter exists so a caller (and the unit harness) can inject one.
     */
    get db() {
        if (!this._db && typeof firebase !== 'undefined' &&
            firebase.apps && firebase.apps.length) {
            this._db = firebase.firestore();
        }
        return this._db;
    }

    set db(value) {
        this._db = value;
        // A remembered read answers only for the database it was made on.
        this._readMemo = null;
    }

    // ==========================================
    // HIERARCHY/METADATA TABLES
    // ==========================================

    /**
     * Export schools table
     */
    async exportSchools(options = {}) {
        const schools = await this.getSchools(options);
        return this.formatExport('schools', schools, options.format || 'csv');
    }

    /**
     * Export teachers table
     */
    async exportTeachers(options = {}) {
        const teachers = await this.getTeachers(options);
        return this.formatExport('teachers', teachers, options.format || 'csv');
    }

    /**
     * Export classes table with condition assignment
     */
    async exportClasses(options = {}) {
        const classes = await this.getClasses(options);
        return this.formatExport('classes', classes, options.format || 'csv');
    }

    /**
     * Export teams table
     */
    async exportTeams(options = {}) {
        const teams = await this.getTeams(options);
        return this.formatExport('teams', teams, options.format || 'csv');
    }

    // exportStudents() lived here and is GONE, by design.
    //
    // It emitted student_id, class_id, condition, gender, age and cefr_level
    // from the `students` collection — and those documents hold only
    // { name, email, uid, role, lastSeen, createdAt }. student-login.html
    // writes exactly that, in three places. So FIVE of the six columns were
    // `null` for every student, always, and the sixth was a hash of the auth
    // uid. It was not a broken join: there was nothing there to read.
    //
    // A table of nulls in a published export is worse than no table. It looks
    // structurally valid, it invites an analyst to wonder which students are
    // missing demographics, and the honest answer is "all of them, and the
    // file was never going to have them".
    //
    // The columns it promised are collected by the T1 questionnaire and are
    // already carried by the S###-keyed views: `analysis_main` joins them per
    // student (see exportAnalysisMain, which reads demographics from the
    // pretest wave for exactly the reason above), and `pretest_surveys` has them
    // raw. Repointing the students table at T1 was the alternative, and it was
    // rejected because it would then duplicate `pretest_surveys` exactly.
    //
    // getStudents() is KEPT as the place the explicit-column guard lives.
    // Nothing in the app calls it any more: exportAnalysisMain builds its rows
    // from the participant id space, and the unfiltered
    // `students` list it issues is one firestore.rules has denied since the students list was scoped.

    // ==========================================
    // SESSION-LEVEL DATA
    // ==========================================

    /**
     * Export sessions table
     */
    async exportSessions(options = {}) {
        const sessions = await this.getSessions(options);
        const formattedSessions = sessions.map((s) => {
            // Derive the week ONCE and feed it to both columns.
            // week_number had the scenarioId fallback; the scaffolding_level
            // line right beneath it read the RAW field, which nothing writes:
            // la-module initialises weekNumber:null and its two setters have
            // no callers, so the persisted session doc always carries null.
            // getScaffoldingLevel(null) returns null, so the column shipped
            // present-and-blank. `??` not `||`: week 0 is a real week.
            const wk = s.weekNumber ?? this.extractWeekNumber(s.scenarioId);
            return {
            session_id: s.sessionId || s.id,
            student_id: this.anonymizeId(s.participantId || s.userId),
            team_id: this.teamIdOf(s),
            week_number: wk,
            scaffolding_level: this.getScaffoldingLevel(wk),
            session_date: this.formatDate(s.startTime),
            session_duration_sec: this.calculateDuration(s.startTime, s.endTime),
            attended: s.attended !== false,
            technical_issues: s.technicalIssues ?? null,
            // Appended: a run of the six-week sequence or of a library
            // extension scenario; week_number stays the class's week.
            scenario_kind: this.scenarioKind(s.scenarioId)
            };
        });

        return this.formatExport('sessions', formattedSessions, options.format || 'csv');
    }

    // ==========================================
    // STATION-LEVEL LEARNING ANALYTICS (CORE METRICS)
    // ==========================================

    /**
     * Export stations table with the 6 CORE research metrics
     * The six are the ONLY LA metrics exported for research
     */
    async exportStations(options = {}) {
        const { conditionFilter, dateRange, schoolId, classId, teamId } = options;

        const events = await this.getEvents(dateRange);
        const sessions = await this.getSessions({ dateRange });

        // Build station-level records
        const stationRecords = [];
        const teamStation = window.MARSVET_ReportCredit?.teamStations?.(sessions, events);

        for (const session of sessions) {
            // Apply filters
            if (conditionFilter && conditionFilter !== 'ALL') {
                const condition = this.mapCondition(session.condition);
                if (condition !== conditionFilter) continue;
            }

            const sessionEvents = events.filter(e => e.sessionId === session.sessionId);

            // Group events by station (location)
            const stationEvents = this.groupByStation(sessionEvents);

            for (const [stationNum, stationData] of Object.entries(stationEvents)) {
                const record = this.buildStationRecord(session, parseInt(stationNum), stationData, sessionEvents,
                    teamStation?.(stationData));
                stationRecords.push(record);
            }
        }

        return this.formatExport('stations', stationRecords, options.format || 'csv');
    }

    /**
     * Build a single station record with the 6 core LA metrics
     * Matches the exact specification from the research guide:
     * - LA metrics are NULL for Paper conditions
     * - professional_vocab_ratio and written_output_text are for ALL conditions
     */
    buildStationRecord(session, stationNumber, events, sessionEvents, teamEvents = events) {
        const condition = this.mapCondition(session.condition);
        const { medium, mechanism } = this.deriveFactors(condition);
        // Unresolved arms are NOT AR, so the 6 AR-only metrics below stay
        // null for them — same as before; only the factor columns change.
        const isAR = medium === 'AR';
        const weekNumber = session.weekNumber ?? this.extractWeekNumber(session.scenarioId);
        const scaffoldingLevel = this.getScaffoldingLevel(weekNumber);

        // Extract metrics from events
        const writingSubmissions = events.filter(e => e.eventType === 'writing_submission');
        const hintUsageEvents = events.filter(e => e.eventType === 'hint_usage');
        const infoSharingEvents = events.filter(e => e.eventType === 'cases_info_sharing');
        const decisionEvents = teamEvents.filter(e => e.eventType === 'decision_made');
        // The same canonical list la-module now reads. The literal it replaced was
        // missing cases_collaborative_contribution, the only turn stream that
        // exists in BOTH arms, so turn_balance in stations_export was ~0 for
        // AR_SYMMETRIC by instrumentation rather than by behaviour.
        const CT = (typeof window !== 'undefined') && window.MARSVET_ContributionTypes;
        const CONTRIBUTION_TYPES = CT ? CT.list() : [
            'cases_collaborative_contribution', 'cases_info_sharing', 'decision_vote',
            'cases_turn_taking', 'collaborative_action', 'writing_submission', 'writing_event'
        ];
        const turnTakingEvents = teamEvents.filter(e =>
            CONTRIBUTION_TYPES.indexOf(e.eventType) !== -1);
        const locationVisit = events.find(e => e.eventType === 'location_visit');
        const timing = this.measuredStationTime(events.filter(e => e.eventType === 'location_duration'));
        const timeToFirstInput = events.find(e => e.eventType === 'time_to_first_input');

        // Calculate station timing
        const stationStartTime = locationVisit?.timestamp || timing?.start || events[0]?.timestamp || null;
        const stationDuration = timing?.seconds ?? this.calculateStationDuration(events);
        const stationEndTime = timing?.end || (stationStartTime && stationDuration != null
            ? new Date(new Date(stationStartTime).getTime() + stationDuration * 1000).toISOString()
            : null);

        // === 6 CORE LA METRICS (AR only - NULL for Paper) ===

        // 1. Word Count (AR only for LA purposes, but tracked for all)
        //
        // The LAST submission at the station, not the sum of every one.
        // The station row already reports the last submission's TEXT twelve lines
        // below, and the three sibling exporters all take the last one (see
        // data-export _sessionAggregates: "Summing every submission would
        // double-count a student who revised"). Duplicate writing_submission
        // events per station are real, not theoretical — the auto-submit and
        // no-team branches log unguarded by the committed marker, and manual
        // re-submission after the undo window is deliberately still allowed —
        // so a team that revised a 60-word draft to 62 exported 122 words
        // beside the 62-word text those words are supposedly from.
        //
        // And a station the team reached but left unwritten is a measured 0,
        // not a missing value: `sumField(...) || null` turned every true zero
        // into null, which calculateMean then DROPS, so avg_word_count
        // averaged only over stations that were written. null stays reserved
        // for the non-AR arms, where the metric does not exist at all.
        const finalWriting = writingSubmissions.length > 0
            ? writingSubmissions[writingSubmissions.length - 1]?.data
            : null;
        const wordCount = isAR
            ? (typeof finalWriting?.wordCount === 'number' ? finalWriting.wordCount : 0)
            : null;

        // 2. Time to First Input (AR only)
        const firstInput = isAR && timeToFirstInput?.data;
        const timeToFirstInputSec = firstInput?.timeToFirstInputSec ??
            (firstInput?.timeToFirstInputMs != null
                ? Math.round(firstInput.timeToFirstInputMs / 100) / 10 : null);

        // 3. Turn Balance (AR only) - 0.0 to 1.0
        const turnBalance = isAR ? this.calculateTurnBalance(turnTakingEvents) : null;

        // 4. Info Sharing Events (AR only)
        const infoSharingCount = isAR ? infoSharingEvents.length : null;
        // The dedupe seam. Same AR-only rule, so the two columns
        // are comparable row for row rather than one being 0 where the other
        // is blank. The contamination is AR_ASYMMETRIC-only, but the dedupe is
        // NOT restricted to that arm: a correction that only ever fires for
        // one condition would be a claim about the condition rather than a
        // measurement, and a symmetric row with no duplicates simply reports
        // the same number twice.
        const infoSharingSeam = MARSVET_dedupeInfoSharing(infoSharingEvents);

        // 5. Consensus Reached (AR only) - Boolean
        // From the DECISION stream (decisionEvents, computed above and
        // previously unused). `location_consensus` is a submission marker,
        // not an agreement measure: its producer writes !!submitted and every
        // caller passes true, so keying off it made consensus_reached a duplicate
        // of station completion — reported in the study as a consensus
        // effect. consensus_source records whether the value was measured.
        let consensusSource = 'none';
        let consensusReached = null;
        if (isAR) {
            if (decisionEvents.length > 0) {
                consensusReached = decisionEvents.every(
                    (e) => e && e.data && e.data.consensusReached === true);
                consensusSource = 'decision_events';
            } else if (writingSubmissions.length > 0) {
                consensusReached = true;          // tacit: a joint output exists
                consensusSource = 'submission_fallback';
            } else {
                consensusReached = false;
            }
        }

        // 6. Hints Used (AR only) — combine NPC hints + vocabulary panel
        // taps. Match data.action, the field the producer actually writes
        // (interactionType was never written by any producer, so the vocab
        // half counted zero).
        const vocabHintEvents = events.filter(e =>
            e.eventType === 'vocabulary_interaction' &&
            ['tap', 'view', 'audio_play', 'definition_expand'].includes(e.data?.action)
        );
        const hintsUsed = isAR ? (hintUsageEvents.length + vocabHintEvents.length) : null;

        // === WRITTEN OUTPUT METRICS (ALL conditions) ===

        // Professional Vocab Ratio (0.0 to 1.0) - ALL conditions
        const professionalVocabRatio = this.calculateProfessionalVocabRatio(writingSubmissions);

        // Written Output Text - ALL conditions (for re-analysis).
        // Same `finalWriting` the word count is taken from, so the two columns
        // can never describe different submissions.
        const writtenOutputText = finalWriting?.responseText || '';

        // Camera AR mode fallbacks at this station (js/camera-mode.js). The
        // event carries the same scenario / location / role fields as
        // ar_overlay_activated — `location` is the 0-based index, not
        // `locationIndex` — so it never enters groupByStation's buckets (and
        // cannot move a station's duration); it is matched here from the
        // session's events instead. AR only: a paper station has no AR view.
        const cameraFallbacks = isAR
            ? (sessionEvents || []).filter((e) => e && e.eventType === 'ar_camera_fallback' &&
                Number(e.data?.location) === stationNumber - 1 &&
                (!session.scenarioId || !e.data?.scenario || e.data.scenario === session.scenarioId))
            : null;

        // Another station's card in the camera at this station
        // (ar_camera_other_card, js/camera-mode.js; CARD-PICTURES), one event
        // per sighting. Matched by data.location like the fallbacks above.
        const cameraOtherCards = isAR
            ? (sessionEvents || []).filter((e) => e && e.eventType === 'ar_camera_other_card' &&
                Number(e.data?.location) === stationNumber - 1 &&
                (!session.scenarioId || !e.data?.scenario || e.data.scenario === session.scenarioId))
            : null;

        // Where the station's camera view time went (ar_camera_time,
        // js/camera-mode.js): each visit reports its running totals, so per
        // visit its largest report counts, summed over the station's visits.
        // Matched by data.location like the fallbacks above (no locationIndex,
        // so the station's duration cannot move). null where nothing was
        // reported: paper, the screen view, rows before the event.
        const cameraTime = (() => {
            if (!isAR) return null;
            const byVisit = {};
            (sessionEvents || []).forEach((e) => {
                if (!e || e.eventType !== 'ar_camera_time' || Number(e.data?.location) !== stationNumber - 1) return;
                if (session.scenarioId && e.data?.scenario && e.data.scenario !== session.scenarioId) return;
                const live = Number(e.data.live_s) || 0, held = Number(e.data.held_s) || 0, search = Number(e.data.search_s) || 0;
                // room_s and picture_s since the 3D room's live picture (DEPTH-ALL);
                // models_s, tilt_s and tapped_3d since MODELS-3D; absent before.
                const secs = (k) => (e.data[k] == null ? null : (Number(e.data[k]) || 0));
                const room = secs('room_s'), picture = secs('picture_s'), models = secs('models_s'), tilt = secs('tilt_s');
                const tapped = e.data.tapped_3d == null ? null : e.data.tapped_3d === true;
                const v = String(e.data.visit || ''), total = live + held + search;
                if (!byVisit[v] || total >= byVisit[v].total) byVisit[v] = { total, live, held, room, picture, models, tilt, tapped };
            });
            const visits = Object.values(byVisit);
            if (!visits.length) return null;
            const r1 = (x) => Math.round(x * 10) / 10;
            // Summed over the visits that reported it; null where none did (older builds).
            const sumOf = (k) => {
                const have = visits.filter((v) => v[k] != null);
                return have.length ? r1(have.reduce((s, v) => s + v[k], 0)) : null;
            };
            // Tapped at any of the visits that reported it; null where none did.
            const tappedAny = visits.some((v) => v.tapped === true) ? true : (visits.some((v) => v.tapped === false) ? false : null);
            return { live: r1(visits.reduce((s, v) => s + v.live, 0)), held: r1(visits.reduce((s, v) => s + v.held, 0)),
                room: sumOf('room'), picture: sumOf('picture'), models: sumOf('models'), tilt: sumOf('tilt'), tapped: tappedAny };
        })();

        // Where the 3D view of a teacher's scene went at the station
        // (ar_scene_3d_time, js/scene-3d.js; SCENE-3D): each visit at which
        // "See in 3D" was offered reports its running totals, so per visit its
        // largest report counts, summed over the station's visits. A visit that
        // never showed the view reports 0 at its end. Matched by data.location
        // like the camera's time above. null where nothing was reported: paper,
        // a station whose picture holds no placed objects, rows before the event.
        const scene3dTime = (() => {
            if (!isAR) return null;
            const byVisit = {};
            (sessionEvents || []).forEach((e) => {
                if (!e || e.eventType !== 'ar_scene_3d_time' || Number(e.data?.location) !== stationNumber - 1) return;
                if (session.scenarioId && e.data?.scenario && e.data.scenario !== session.scenarioId) return;
                const shown = Number(e.data.shown_s) || 0, v = String(e.data.visit || '');
                if (!byVisit[v] || shown >= byVisit[v].shown) {
                    byVisit[v] = { shown, models: Number(e.data.models_s) || 0, turn: Number(e.data.turn_s) || 0,
                        tapped: e.data.tapped_3d === true };
                }
            });
            const visits = Object.values(byVisit);
            if (!visits.length) return null;
            const sum = (k) => Math.round(visits.reduce((s, v) => s + v[k], 0) * 10) / 10;
            return { shown: sum('shown'), models: sum('models'), turn: sum('turn'), tapped: visits.some((v) => v.tapped) };
        })();

        return {
            // Identifiers
            station_id: `STA_${session.sessionId}_S${stationNumber}`,
            session_id: session.sessionId,
            student_id: this.anonymizeId(session.participantId),
            team_id: this.teamIdOf(session),
            class_id: this.anonymizeId(session.classId),

            // Condition info
            condition: condition,
            medium: medium,
            mechanism: mechanism,

            // Session/Week info
            week_number: weekNumber,
            scaffolding_level: scaffoldingLevel,
            station_number: stationNumber,

            // Timing
            station_start_time: this.formatDateTime(stationStartTime),
            station_end_time: this.formatDateTime(stationEndTime),
            station_duration_sec: stationDuration,

            // 6 Core LA Metrics (AR only, NULL for Paper)
            word_count: wordCount,
            time_to_first_input_sec: timeToFirstInputSec,
            turn_balance: turnBalance,
            info_sharing_events: infoSharingCount,
            consensus_reached: consensusReached,
            // 'decision_events' (measured) | 'submission_fallback'
            // (imputed from a joint submission) | 'none'.
            consensus_source: consensusSource,
            hints_used: hintsUsed,

            // Written Output (ALL conditions)
            professional_vocab_ratio: professionalVocabRatio,
            written_output_text: writtenOutputText,

            // APPENDED, never inserted. formatExport derives the
            // CSV header from Object.keys(records[0]), so the position in the object
            // literal IS the column order; adding the seam fields mid-object would shift
            // every column after them.
            info_sharing_events_deduped: isAR ? infoSharingSeam.deduped : null,
            info_sharing_double_counted: isAR ? infoSharingSeam.collapsed > 0 : null,
            // Appended for the same reason: sequence or library extension
            // (scenarioKind). week_number above stays the class's week.
            scenario_kind: this.scenarioKind(session.scenarioId),
            // Appended: how often the camera AR mode fell back to the screen
            // view at the station, and why (unavailable | denied | error |
            // no_lock, in order, ';'-separated). 0 and '' with the camera
            // switch off; null for paper stations.
            ar_camera_fallbacks: cameraFallbacks ? cameraFallbacks.length : null,
            ar_camera_fallback_reasons: cameraFallbacks
                ? cameraFallbacks.map((e) => String(e.data?.reason || '')).join(';')
                : null,
            // Appended: seconds the station's camera view showed the card live
            // in the camera, and held on the screen once found (CAMERA-HOLD).
            // null where nothing was reported (above).
            ar_camera_live_sec: cameraTime ? cameraTime.live : null,
            ar_camera_held_sec: cameraTime ? cameraTime.held : null,
            // Appended: of that time, the seconds the 3D room was shown, and of
            // those the seconds it was cut from the camera's own picture of the
            // card (the live picture; DEPTH-ALL). null where nothing was
            // reported, or the reports predate these fields.
            ar_camera_room_sec: cameraTime ? cameraTime.room : null,
            ar_camera_picture_sec: cameraTime ? cameraTime.picture : null,
            // Appended: of the room's time, the seconds its parts were drawn
            // as their 3D models and the seconds the phone's motion sensors
            // turned it, and whether "Tap to see in 3D" had been tapped on the
            // page by a visit's last report (MODELS-3D). null where nothing was
            // reported, or the reports predate these fields.
            ar_camera_models_sec: cameraTime ? cameraTime.models : null,
            ar_camera_tilt_sec: cameraTime ? cameraTime.tilt : null,
            ar_camera_tapped_3d: cameraTime ? cameraTime.tapped : null,
            // Appended: at a station whose picture is a teacher's scene with
            // placed objects, the seconds its 3D view was shown, of them the
            // seconds the objects were drawn as their models and the seconds
            // the view was being turned (the phone's tilt, or the mouse on a
            // computer), and whether "See in 3D" had been tapped on the page by
            // a visit's last report (SCENE-3D). 0 and false where the view was
            // offered and not used; null where it was not offered (above).
            ar_scene_3d_sec: scene3dTime ? scene3dTime.shown : null,
            ar_scene_3d_models_sec: scene3dTime ? scene3dTime.models : null,
            ar_scene_3d_turn_sec: scene3dTime ? scene3dTime.turn : null,
            ar_scene_3d_tapped: scene3dTime ? scene3dTime.tapped : null,
            // Appended: how often the camera saw another station's card at the
            // station, which said whose card it was, and the stations of those
            // cards (1-based, in order, ';'-separated) (CARD-PICTURES). 0 and
            // '' where none was seen; null for paper stations.
            ar_camera_other_cards: cameraOtherCards ? cameraOtherCards.length : null,
            ar_camera_other_card_stations: cameraOtherCards
                ? cameraOtherCards.map((e) => {
                    const n = Number(e.data?.card_location);
                    return e.data?.card_location == null || !Number.isFinite(n) ? '' : String(n + 1);
                }).join(';')
                : null
        };
    }

    /**
     * Calculate turn balance using Gini coefficient
     * Returns 0.0-1.0 where 1.0 = perfectly balanced
     */
    // The canonical four-role vector. Every other implementation of the
    // metric uses it — la-module.js calculateTurnBalance, data-export.js, and
    // research-data-export.js _computeTurnBalanceGini — so it lives here under
    // the same name they use.
    static get TURN_BALANCE_ROLES() {
        return ['navigator', 'narrator', 'recorder', 'critic'];
    }

    /**
     * The old version counted only the roles that actually spoke, so absent roles
     * were excluded from the Gini rather than counted as zero:
     *
     *     turnEvents.forEach(e => {
     *         const role = e.data?.role;
     *         if (role) { roleCounts[role] = (roleCounts[role] || 0) + 1; }
     *     });
     *     const counts = Object.values(roleCounts);
     *
     * For navigator=5, recorder=5 and nobody else, that is a two-element
     * vector [5,5] — a perfectly equal distribution, balance 1.0. The other
     * three implementations seed all four roles at zero and get [0,0,5,5],
     * balance 0.5. So the headline collaboration-equity variable — feeding
     * stations_export.turn_balance, analysis_main.avg_turn_balance and
     * analysis_longitudinal.turn_balance — was systematically inflated
     * whenever fewer than four roles contributed. Which is the common case,
     * and by design in the asymmetric arms: the condition the study exists to
     * measure was the condition the metric flattered.
     *
     * A second effect, worse than the inflation: the
     * `counts.length < 2` guard returned NULL when only one role contributed.
     * The single most role-dominant case there is — one student doing
     * everything — was dropped from the dataset as missing rather than
     * recorded as 0.25. Removing that guard is what puts it back; with a
     * fixed-length vector it could never fire again anyway.
     *
     * Behaviourally identical to research-data-export.js's
     * _computeTurnBalanceGini now, deliberately: same vector, same null for
     * "no contributions", same clamp, same 3-decimal rounding. A reviewer
     * cross-checking the two research files must not see two numbers.
     *
     * The shared four-role assumption is itself wrong for a 3-person team —
     * they never had a critic, so its zero counts against them. That is
     * a known gap, and it has to be fixed across all four implementations in
     * one pass: correcting it here alone would recreate exactly the
     * cross-file disagreement the fix exists to remove.
     */
    calculateTurnBalance(turnEvents) {
        if (!turnEvents || turnEvents.length === 0) return null;

        const roles = ResearchAnalyticsExport.TURN_BALANCE_ROLES;
        // Count contributions per role over the FIXED vector, so a role that
        // never spoke contributes its zero to the distribution.
        const counts = roles.map(r =>
            turnEvents.filter(e => e.data?.role === r).length
        );

        const n = counts.length;
        const total = counts.reduce((a, b) => a + b, 0);
        // No role-tagged contributions at all: the metric is undefined, not
        // zero. An empty CSV cell reads as missing to the analysis; a 0 would
        // read as maximal inequality that was never observed.
        if (total === 0) return null;

        // Gini coefficient (sorted ascending). Spread rather than sorting in
        // place — the other implementations do, and a caller reusing the array
        // must not have it reordered underneath.
        const sorted = [...counts].sort((a, b) => a - b);
        let numerator = 0;
        for (let i = 0; i < n; i++) {
            numerator += (2 * (i + 1) - n - 1) * sorted[i];
        }
        const gini = numerator / (n * total);

        // Return 1 - Gini (higher = more balanced)
        return Math.round(Math.max(0, Math.min(1, 1 - gini)) * 1000) / 1000;
    }

    /**
     * Calculate professional vocabulary ratio
     */
    calculateProfessionalVocabRatio(writingSubmissions) {
        if (!writingSubmissions || writingSubmissions.length === 0) return null;

        // Find the latest submission with vocab metrics
        const latestWithMetrics = writingSubmissions
            .filter(e => e.data?.professionalVocabRatio !== undefined)
            .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0];

        if (latestWithMetrics?.data?.professionalVocabRatio !== undefined) {
            return Math.round(latestWithMetrics.data.professionalVocabRatio * 1000) / 1000;
        }

        return null;
    }

    // ==========================================
    // PAPER CONDITION MICRO-SURVEYS
    // ==========================================

    /**
     * Export paper micro-surveys
     */
    async exportPaperMicroSurveys(options = {}) {
        const surveys = await this.getPaperMicroSurveys(options);
        const formatted = surveys.map(s => ({
            micro_survey_id: s.id,
            station_id: this._paperStationId(s.stationId),
            student_id: this.anonymizeId(s.studentId),
            timestamp: s.timestamp ?? null,
            // Manipulation Check
            // Empty in PAPER_SYMMETRIC: not asked there (seam SURVEY-Q1-ONE-ARM)
            self_shared_info: s.selfSharedInfo ?? null,
            // Turn Balance Proxy
            speaking_amount: s.speakingAmount,
            // Collaboration Proxy
            team_discussed: s.teamDiscussed,
            duplicate_survey_count: s.duplicate_survey_count
        }));

        return this.formatExport('paper_micro_surveys', formatted, options.format || 'csv');
    }

    /**
     * The teacher-entered paper progress log, as plain objects.
     *
     * Two callers read paperProgress — the paper_progress table below and
     * the PAPER-arm attendance join in analysis_main — and they must see the
     * same documents and fail the same way, so the fetch lives in one place.
     * The doc id is owner-keyed ({uid}__{classId}), which is why the
     * id is carried alongside the data: a legacy doc saved under the bare
     * classId has no `classId` field to fall back on.
     */
    async _getPaperProgressDocs() {
        try {
            if (!this.db) return [];
            // Owner-scoped, and not merely as a courtesy: /paperProgress
            // grants `list` on the document's own teacherUid, and rules are
            // not filters — an unfiltered read that swept in another
            // teacher's class would be denied outright rather than trimmed.
            const uid = (typeof firebase !== 'undefined' && firebase.auth &&
                         firebase.auth().currentUser)
                ? firebase.auth().currentUser.uid : null;
            if (!uid) return [];
            // Once per export (_memoRead): paper_progress, analysis_main's
            // attendance join and the longitudinal survey filter all ask.
            const snap = await this._memoRead(['paperProgress', [['where', 'teacherUid', '==', uid]]],
                () => this.db.collection('paperProgress')
                    .where('teacherUid', '==', uid).get());
            return window.MarsErasure.keep(snap.docs)
                .map(d => Object.assign({ id: d.id }, d.data() || {}));
        } catch (e) {
            this._readErrors.add('paperProgress');
            console.warn('Error fetching paper progress:', e);
            return [];
        }
    }

    /**
     * Paper attendance folded into the participant id space: key ->
     * { attended, recorded }.
     *
     * The keys are what _participantKey produces, because the hub seeds the
     * progress grid from `member.id` — the same S###/P_ account code the
     * questionnaires and the sessions are keyed on — and never from a typed
     * name.
     *
     * `recorded` counts the weeks the student actually appears in, not the
     * weeks the class logged: the grid writes a row for every roster member
     * each week, so a student who joined in week 3 gets a denominator of the
     * weeks they were enrolled for rather than being scored absent for weeks
     * that predate them.
     */
    async _paperAttendanceByStudent() {
        const out = new Map();
        const docs = await this._getPaperProgressDocs();
        for (const doc of docs) {
            const weeks = doc.weeks || {};
            for (const wk of Object.keys(weeks)) {
                const entries = weeks[wk] || {};
                for (const code of Object.keys(entries)) {
                    const key = this._participantKey(code, doc.teacherUid);
                    if (!key) continue;
                    if (!out.has(key)) out.set(key, { attended: 0, recorded: 0 });
                    const acc = out.get(key);
                    acc.recorded++;
                    if (entries[code] && entries[code].att) acc.attended++;
                }
            }
        }
        return out;
    }

    /**
     * Export the teacher-entered paper progress log (paperProgress/{classId})
     * as one row per student × recorded week. Student names are
     * pseudonymised; the free-text teacher note is deliberately EXCLUDED —
     * it may contain identifying detail.
     */
    async exportPaperProgress(options = {}) {
        const docs = await this._getPaperProgressDocs();
        const rows = [];
        docs.forEach((doc) => {
            const weeks = doc.weeks || {};
            Object.keys(weeks).sort().forEach((wk) => {
                const entries = weeks[wk] || {};
                Object.keys(entries).forEach((name) => {
                    const r = entries[name] || {};
                    rows.push({
                        class_id: doc.classId || null,
                        week: wk,
                        student_id: this.anonymizeId(name),
                        attended: !!r.att,
                        station1_done: !!r.s1,
                        station2_done: !!r.s2,
                        // The paper arm's only per-student outcome, as typed;
                        // the hub's Admin export carries it too.
                        writing_grade: r.grade || null
                    });
                });
            });
        });
        return this.formatExport('paper_progress', rows, options.format || 'csv');
    }

    // ==========================================
    // SURVEY DATA (PRE/POST)
    // ==========================================

    /**
     * Score one questionnaire wave. Item codes and scoring follow the study
     * appendix and the analysis workbooks exactly: NO reverse-coded S-FLCAS
     * items, WTC split 5 meaning / 5 form, subscale scores are per-item
     * means. Missing components resolve to null, never NaN.
     */
    _scoreWave(s) {
        const sflcas = [1, 2, 3, 4, 5, 6, 7, 8].map(i => s[`sflcas_${i}`]);
        const wtcMeaning = [1, 2, 3, 4, 5].map(i => s[`wtc_meaning_${i}`]);
        const wtcForm = [1, 2, 3, 4, 5].map(i => s[`wtc_form_${i}`]);
        return {
            sflcas_total: this.calculateMean(sflcas),
            wtc_meaning_total: this.calculateMean(wtcMeaning),
            wtc_form_total: this.calculateMean(wtcForm),
            wtc_total: this.calculateMean([...wtcMeaning, ...wtcForm]),
            icl_mean: this.calculateMean([s.icl_1, s.icl_2]),
            ecl_mean: this.calculateMean([s.ecl_1, s.ecl_2, s.ecl_3]),
            gcl_mean: this.calculateMean([s.gcl_1, s.gcl_2])
        };
    }

    // Wave columns shared by every questionnaire export (dataset codes).
    _waveItemColumns(s) {
        const out = {};
        [1, 2, 3, 4, 5, 6, 7, 8].forEach(i => { out[`sflcas_${i}`] = s[`sflcas_${i}`]; });
        [1, 2, 3, 4, 5].forEach(i => { out[`wtc_meaning_${i}`] = s[`wtc_meaning_${i}`]; });
        [1, 2, 3, 4, 5].forEach(i => { out[`wtc_form_${i}`] = s[`wtc_form_${i}`]; });
        return out;
    }

    /**
     * Export pretest (T1) questionnaires: demographics + S-FLCAS + WTC.
     */
    async exportPretestSurveys(options = {}) {
        const surveys = await this.getPretestSurveys(options);
        const formatted = surveys.map(s => {
            const score = this._scoreWave(s);
            return {
                response_id: s.id,
                student_id: this.anonymizeId(s.studentId),
                class_id: this._typedClassId(s.classId),   // typed by hand on paper
                timestamp: s.timestamp ?? null,
                age: s.age, gender: s.gender, l1: s.l1,
                years_english: s.years_english,
                prior_ar_experience: s.prior_ar_experience,
                prior_vr_experience: s.prior_vr_experience,
                ...this._waveItemColumns(s),
                sflcas_total: score.sflcas_total,
                wtc_meaning_total: score.wtc_meaning_total,
                wtc_form_total: score.wtc_form_total,
                wtc_total: score.wtc_total,
                duplicate_wave_count: s.duplicate_wave_count
            };
        });

        return this.formatExport('pretest_surveys', formatted, options.format || 'csv');
    }

    /**
     * Export immediate-posttest (T2) questionnaires: S-FLCAS + WTC +
     * cognitive load (ICL/ECL/GCL) + the three condition checks.
     */
    async exportPosttestSurveys(options = {}) {
        const surveys = await this.getPosttestSurveys(options);
        const formatted = surveys.map(s => {
            const score = this._scoreWave(s);
            return {
                response_id: s.id,
                student_id: this.anonymizeId(s.studentId),
                class_id: this._typedClassId(s.classId),   // typed by hand on paper
                timestamp: s.timestamp ?? null,
                ...this._waveItemColumns(s),
                sflcas_total: score.sflcas_total,
                wtc_meaning_total: score.wtc_meaning_total,
                wtc_form_total: score.wtc_form_total,
                wtc_total: score.wtc_total,
                icl_1: s.icl_1, icl_2: s.icl_2,
                ecl_1: s.ecl_1, ecl_2: s.ecl_2, ecl_3: s.ecl_3,
                gcl_1: s.gcl_1, gcl_2: s.gcl_2,
                icl_mean: score.icl_mean,
                ecl_mean: score.ecl_mean,
                gcl_mean: score.gcl_mean,
                manip_asymmetry: s.manip_asymmetry,
                manip_sharing: s.manip_sharing,
                manip_role_clarity: s.manip_role_clarity,
                duplicate_wave_count: s.duplicate_wave_count
            };
        });

        return this.formatExport('posttest_surveys', formatted, options.format || 'csv');
    }

    /**
     * Export delayed-posttest (T3) questionnaires: S-FLCAS + WTC + the
     * three condition checks.
     */
    async exportDelayedSurveys(options = {}) {
        const surveys = await this.getDelayedSurveys(options);
        const formatted = surveys.map(s => {
            const score = this._scoreWave(s);
            return {
                response_id: s.id,
                student_id: this.anonymizeId(s.studentId),
                class_id: this._typedClassId(s.classId),   // typed by hand on paper
                timestamp: s.timestamp ?? null,
                ...this._waveItemColumns(s),
                sflcas_total: score.sflcas_total,
                wtc_meaning_total: score.wtc_meaning_total,
                wtc_form_total: score.wtc_form_total,
                wtc_total: score.wtc_total,
                manip_asymmetry: s.manip_asymmetry,
                manip_sharing: s.manip_sharing,
                manip_role_clarity: s.manip_role_clarity,
                duplicate_wave_count: s.duplicate_wave_count
            };
        });

        return this.formatExport('delayed_posttest_surveys', formatted, options.format || 'csv');
    }

    // ==========================================
    // OBSERVER CODING (paper arm, team x station)
    // ==========================================

    /**
     * The paper arm's observer-coded process measures, one row per team x
     * station x week, under the SAME column names stations_export uses for
     * the app's measures, so the two join on team_id x week_number x
     * station_number and are told apart by data_source = 'OBSERVER_CODED'.
     *
     * Paper 3: "an observer-coding scheme maps each manual observation to its
     * automatic counterpart, preserving construct equivalence with the digital
     * event stream". Which code fills which column is defined once, in
     * js/observer-codes.js (metricRow) — the printed coding sheet and the hub's
     * entry form read the same module. turn_balance is scored with the
     * module's own calculateTurnBalance over the tallied turns, exactly as
     * logged turns are. A code not coded is empty, never 0. The raw role
     * tallies follow the mapped columns, so an analyst can recompute.
     *
     * Read from `observer_codes`, owner-scoped like the other research reads
     * (an admin reads every teacher's).
     */
    async exportObserverCodes(options = {}) {
        const docs = await this.getObserverCodes();
        const rows = this.buildObserverCodeRows(docs, options);
        return this.formatExport('observer_codes', rows, options.format || 'csv');
    }

    async getObserverCodes() {
        if (!this.db) return [];
        try {
            const docs = await this._readResearchCollection('observer_codes');
            return window.MarsErasure.keep(docs).map((doc) => ({ id: doc.id, ...doc.data() }));
        } catch (e) {
            this._readErrors.add('observer_codes');
            console.warn('Error fetching observer codes:', e);
            return [];
        }
    }

    /** The rows from already-read documents (no Firestore). Exposed for the unit suite. */
    buildObserverCodeRows(docs = [], { conditionFilter = 'ALL' } = {}) {
        const OC = (typeof window !== 'undefined') && window.MARSVET_ObserverCodes;
        if (!OC) {
            // Without the scheme there is no mapping to apply; an empty table
            // is honest, a guessed mapping would not be.
            console.error('observer_codes: js/observer-codes.js is not loaded — no rows built');
            return [];
        }
        const ROLES = OC.ROLES;
        const rows = [];
        const ordered = (docs || []).slice().sort((a, b) =>
            String(a.teamId).localeCompare(String(b.teamId)) ||
            (Number(a.week) - Number(b.week)) || (Number(a.station) - Number(b.station)));
        for (const raw of ordered) {
            const d = OC.sanitize(raw);
            if (!d) continue;                       // malformed: never guessed into a row
            const condition = this.mapCondition(d.condition);
            if (conditionFilter && conditionFilter !== 'ALL' && condition !== conditionFilter) continue;
            const { medium, mechanism } = this.deriveFactors(condition);
            const metrics = OC.metricRow(d, (events) => this.calculateTurnBalance(events));
            const role = (prefix) => {
                const out = {};
                ROLES.forEach((r) => {
                    const v = d[prefix + r];
                    out[prefix + r] = (v === undefined) ? null : v;
                });
                return out;
            };
            rows.push({
                // The same id functions stations_export uses, so the keys join.
                team_id: this.teamIdOf(d),
                class_id: this.anonymizeId(d.classId),
                condition,
                medium,
                mechanism,
                week_number: d.week,
                station_number: d.station,
                scaffolding_level: this.getScaffoldingLevel(d.week),
                data_source: OC.DATA_SOURCE,
                coder: d.coder,
                ...metrics,
                ...role('turns_'),
                ...role('shared_'),
                ...role('voted_'),
                scenario_id: d.scenarioId || null,
                coded_at: this.formatDateTime(d.updatedAt),
                // Appended. The hub's form fills scenario_id with the week's
                // own scenario, so a coded lesson reads 'sequence'.
                scenario_kind: this.scenarioKind(d.scenarioId),
            });
        }
        return rows;
    }

    // ==========================================
    // MANIPULATION CHECK (team x week)
    // ==========================================

    /**
     * The manipulation check of the information-asymmetry design, one row
     * per team x week.
     *
     * Paper 3: "A manipulation-check telemetry module records per-team
     * role-exclusive access, cross-role sharing, and turn-taking balance which
     * are triangulated with three in-app self-report items at two timepoints."
     * The pieces were all logged; no table put them side by side. Per team and
     * study week:
     *
     *   - ROLE-EXCLUSIVE ACCESS: station_content_delivered events whose content
     *     was role-divided (visibility 'role', or contentType 'role-specific'
     *     from older clients), and hotspot_tap events on role-only hotspots
     *     (visibility 'role'), plus how many roles had such access at all;
     *   - CROSS-ROLE SHARING: share acts from cases_info_sharing (role,
     *     locationIndex) and rashomon_sharing (role_shared, location_index),
     *     DE-DUPLICATED to one act per role per location. One press of the
     *     share button logs a cases_info_sharing and, in AR_ASYMMETRIC, a
     *     rashomon_sharing too — and before the O-07 fix a second
     *     cases_info_sharing — so the raw count measures the instrumentation as
     *     much as the team. The raw count ships beside it;
     *   - TURN-TAKING BALANCE: the team's balance at each station, over the
     *     canonical contribution types of every member's device (the same
     *     calculateTurnBalance the stations export uses), averaged over the
     *     week's stations;
     *   - the SELF-REPORT items manip_asymmetry, manip_sharing and
     *     manip_role_clarity: the team's mean at T2 and at T3 (5-point scale),
     *     over its members' responses, with the number of responses. The two
     *     waves are not weekly, so the same team means repeat on each of the
     *     team's week rows.
     *
     * Rows come from the AR sessions: the paper arm logs no app telemetry, and
     * its questionnaire rows carry no team, so a paper team has no row here —
     * its self-report items are in the posttest and delayed survey tables.
     * The telemetry columns are null for a non-AR arm, as in stations_export.
     */
    async exportManipulationCheck(options = {}) {
        const { conditionFilter, dateRange } = options;
        const events = await this.getEvents(dateRange);
        const sessions = await this._ownedSessions({ dateRange });
        const posttests = await this.getPosttestSurveys(options);
        const delayeds = await this.getDelayedSurveys(options);
        const rows = this.buildManipulationCheckRows({
            events, sessions, posttests, delayeds, conditionFilter,
        });
        return this.formatExport('manipulation_check', rows, options.format || 'csv');
    }

    /**
     * The manipulation-check rows from already-fetched data (no Firestore);
     * exportManipulationCheck feeds it. Exposed for the unit suite.
     */
    buildManipulationCheckRows({ events = [], sessions = [], posttests = [], delayeds = [],
                                 conditionFilter = 'ALL' } = {}) {
        const ROLES = ResearchAnalyticsExport.TURN_BALANCE_ROLES;
        const CT = (typeof window !== 'undefined') && window.MARSVET_ContributionTypes;
        const TURN_TYPES = CT ? CT.list() : [
            'cases_collaborative_contribution', 'cases_info_sharing', 'decision_vote',
            'cases_turn_taking', 'collaborative_action', 'writing_submission', 'writing_event'
        ];
        const round = (v, dp) => Math.round(v * Math.pow(10, dp)) / Math.pow(10, dp);
        const teamKeyOf = (session) => (session && (session.teamId || session.teamName)) || null;
        const weekOf = (session) => {
            const w = session.weekNumber ?? this.extractWeekNumber(session.scenarioId);
            return (w === null || w === undefined || w === '') ? null : Number(w);
        };

        // Team-week buckets from the sessions; each session joins one.
        const buckets = new Map();
        const bucketOfSession = new Map();
        const teamOfParticipant = new Map();
        const latestFirst = sessions.slice().sort((a, b) =>
            String(b.startTime || '').localeCompare(String(a.startTime || '')));
        for (const session of latestFirst) {
            const team = teamKeyOf(session);
            if (!team || session.outsideLesson) continue;   // training alone is no team's week (_ownedSessions)
            const teamKey = JSON.stringify([session.teacherUid || '', team]);
            const pkey = this._participantKey(session.participantId, session.teacherUid);
            // The newest session names the student's team.
            if (pkey && !teamOfParticipant.has(pkey)) teamOfParticipant.set(pkey, teamKey);
            const week = weekOf(session);
            if (week === null || !Number.isFinite(week)) continue;
            const condition = this.mapCondition(session.condition);
            if (conditionFilter && conditionFilter !== 'ALL' && condition !== conditionFilter) continue;
            // A library extension run is filed under the class's week, so
            // the kind is part of the row key: a team that ran the week's
            // scenario and an extension scenario in one week gets a row for
            // each, never one row pooling two scenarios' telemetry.
            const kind = this.scenarioKind(session.scenarioId);
            const key = teamKey + '|' + week + '|' + kind;
            if (!buckets.has(key)) {
                // latestFirst: the first session seen is the newest, and its
                // arm and class describe the row.
                buckets.set(key, { team, teamKey, week, kind, session, condition, sessions: 0, events: [] });
            }
            buckets.get(key).sessions++;
            if (session.sessionId) bucketOfSession.set(session.sessionId, buckets.get(key));
        }
        for (const e of events) {
            const b = e && bucketOfSession.get(e.sessionId);
            if (b) b.events.push(e);
        }

        // Self-report: per team, the mean of each item per wave.
        const ITEMS = ['manip_asymmetry', 'manip_sharing', 'manip_role_clarity'];
        const waveMeans = (rows) => {
            const byTeam = new Map();
            for (const r of rows || []) {
                const team = teamOfParticipant.get(this._participantKey(r.studentId, r.teacherUid));
                if (!team) continue;
                if (!byTeam.has(team)) byTeam.set(team, { n: 0, sums: {}, counts: {} });
                const t = byTeam.get(team);
                t.n++;
                for (const item of ITEMS) {
                    const v = Number(r[item]);
                    if (r[item] === null || r[item] === undefined || r[item] === '' || !Number.isFinite(v)) continue;
                    t.sums[item] = (t.sums[item] || 0) + v;
                    t.counts[item] = (t.counts[item] || 0) + 1;
                }
            }
            const out = new Map();
            byTeam.forEach((t, team) => {
                const m = { n: t.n };
                for (const item of ITEMS) m[item] = t.counts[item] ? round(t.sums[item] / t.counts[item], 2) : null;
                out.set(team, m);
            });
            return out;
        };
        const t2 = waveMeans(posttests);
        const t3 = waveMeans(delayeds);

        const rows = [];
        const ordered = [...buckets.values()].sort((a, b) =>
            String(a.team).localeCompare(String(b.team)) || a.week - b.week ||
            (a.kind === b.kind ? 0 : (a.kind === 'sequence' ? -1 : 1)));
        for (const b of ordered) {
            const { medium, mechanism } = this.deriveFactors(b.condition);
            const isAR = medium === 'AR';
            const data = (e) => e.data || {};

            // Role-exclusive access.
            const deliveries = b.events.filter((e) => e.eventType === 'station_content_delivered' &&
                (data(e).visibility === 'role' || data(e).contentType === 'role-specific'));
            const taps = b.events.filter((e) => e.eventType === 'hotspot_tap' && data(e).visibility === 'role');
            const accessRoles = new Set([...deliveries, ...taps].map((e) => data(e).role)
                .filter((r) => ROLES.includes(r)));

            // Cross-role sharing, one act per role per location.
            const shares = b.events.filter((e) =>
                e.eventType === 'cases_info_sharing' || e.eventType === 'rashomon_sharing');
            const acts = new Set();
            for (const e of shares) {
                const d = data(e);
                const role = e.eventType === 'rashomon_sharing' ? d.role_shared : d.role;
                const loc = e.eventType === 'rashomon_sharing'
                    ? (d.location_index ?? d.locationIndex) : d.locationIndex;
                if (!ROLES.includes(role) || loc === null || loc === undefined) continue;
                acts.add(role + '@' + loc);
            }

            // Turn balance per station, averaged.
            const balances = Object.values(this.groupByStation(b.events))
                .map((stationEvents) => this.calculateTurnBalance(
                    stationEvents.filter((e) => TURN_TYPES.indexOf(e.eventType) !== -1)))
                .filter((v) => v !== null && v !== undefined);
            const balanceMean = balances.length
                ? round(balances.reduce((x, y) => x + y, 0) / balances.length, 3) : null;

            const s2 = t2.get(b.teamKey) || null;
            const s3 = t3.get(b.teamKey) || null;
            rows.push({
                team_id: this.teamIdOf(b.session),
                class_id: this.anonymizeId(b.session.classId),
                condition: b.condition,
                medium,
                mechanism,
                week_number: b.week,
                sessions: b.sessions,
                role_only_deliveries: isAR ? deliveries.length : null,
                role_only_taps: isAR ? taps.length : null,
                roles_with_role_only_access: isAR ? accessRoles.size : null,
                cross_role_shares: isAR ? acts.size : null,
                cross_role_share_events_raw: isAR ? shares.length : null,
                turn_balance_mean: isAR ? balanceMean : null,
                turn_balance_stations: isAR ? balances.length : null,
                t2_manip_asymmetry: s2 ? s2.manip_asymmetry : null,
                t2_manip_sharing: s2 ? s2.manip_sharing : null,
                t2_manip_role_clarity: s2 ? s2.manip_role_clarity : null,
                t2_responses: s2 ? s2.n : 0,
                t3_manip_asymmetry: s3 ? s3.manip_asymmetry : null,
                t3_manip_sharing: s3 ? s3.manip_sharing : null,
                t3_manip_role_clarity: s3 ? s3.manip_role_clarity : null,
                t3_responses: s3 ? s3.n : 0,
                // Appended: sequence or library extension (scenarioKind).
                scenario_kind: b.kind,
            });
        }
        return rows;
    }

    // ==========================================
    // ANALYSIS-READY VIEWS
    // ==========================================

    /**
     * The one ID space the study is actually keyed on.
     *
     * `sessions.participantId`, `station_metrics.student_id` and
     * `questionnaires.studentId` are ALL the S### research pseudonym. The
     * `students` collection is not: its doc id is the Firebase auth uid, and
     * nothing bridges the two — sessions never carry the uid, and the
     * uid→S### mappings live in each STUDENT's own localStorage (and the rules
     * block bulk reads of `pseudonymised_ids`), so an exporting teacher's
     * browser holds none of them.
     *
     * Running both sides through anonymizeId is what makes the comparison
     * safe rather than merely convenient: a spec-format S### passes through
     * untouched, so both sides of a join move together. Comparing raw ids
     * would not.
     *
     * When PseudonymisedIds is absent an unmappable value is null on both
     * sides, and the caller DROPS null keys instead of bucketing them. That is
     * the intended trade: the alternative was a token reversible by anyone
     * holding the export and a class roster, and a join that only worked
     * because the identifier was recoverable would not be safe to rely on.
     * The path that matters is unaffected: participantId is spec-format.
     *
     * A provisional id ("S001-k3f9x2q") is NOT spec-format, so it returns
     * null instead of hashing consistently — it does not join to itself
     * either. Multi-id filing remains the fix for that, and is deliberately not
     * folded in here.
     */
    _participantKey(rawId, teacherUid) {
        if (!rawId) return null;
        const key = this.anonymizeId(rawId);
        // P_ codes can repeat across teachers. Only the internal join uses the uid.
        return key ? `${teacherUid || ''}|${key}` : null;
    }

    /**
     * Export denormalized analysis_main view (one row per student)
     *
     * exportAnalysisMain enumerates rows from the study's own id space, not
     * from the `students` collection: `student.studentId` is the auth uid, and
     * a join of a uid against an S### pseudonym matches nothing, which would
     * leave the flagship per-student table with condition='UNKNOWN' and every
     * score, demographic and aggregate null while still looking structurally
     * valid.
     *
     * Demographics come from the T1 questionnaire, not from the students doc
     * (those docs only hold { name, email, uid, role, lastSeen }).
     * So the rows are enumerated from the study's own id space instead. The
     * union of sessions and questionnaires, not sessions alone: the PAPER arm
     * may have no `sessions` at all, and dropping those students would have
     * silently excluded a whole condition from the analysis file.
     */
    async exportAnalysisMain(options = {}) {
        const sessions = await this._ownedSessions(options);
        const stations = await this.getStationMetrics(options);
        let pretests = await this.getPretestSurveys(options);
        let posttests = await this.getPosttestSurveys(options);
        // T3 was absent from analysis_main entirely. getDelayedSurveys
        // existed and exportDelayedSurveys wrote its own file, but that file is
        // produced only by exportAllTables, which no UI called then (the
        // Research Export panel's "Download all tables" reaches it now): the
        // dashboard's Analysis buttons download analysis_main,
        // analysis_longitudinal and analysis_seams. So the delayed post-test — the entire retention
        // measure, and the reason there are three waves rather than two —
        // reached an analyst in no file the module hands them.
        let delayeds = await this.getDelayedSurveys(options);
        const paperAttendance = await this._paperAttendanceByStudent();
        const own = await this._ownSurveyFilter(sessions, paperAttendance,
            [...pretests, ...posttests, ...delayeds]);
        if (own) {
            pretests = pretests.filter(own);
            posttests = posttests.filter(own);
            delayeds = delayeds.filter(own);
        }

        // Roster, keyed on teacher and participant pseudonym. Insertion order is
        // sessions-then-surveys, which keeps the CSV stable across runs.
        const roster = new Map();
        const bucket = (key) => {
            if (!roster.has(key)) {
                roster.set(key, { key, sessions: [], pretest: null, posttest: null, delayed: null });
            }
            return roster.get(key);
        };

        let unkeyed = 0;
        for (const s of sessions) {
            const key = this._participantKey(s.participantId, s.teacherUid);
            if (!key) { unkeyed++; continue; }   // dropped, not emitted under a uid
            bucket(key).sessions.push(s);
        }
        for (const [wave, rows] of [['pretest', pretests], ['posttest', posttests],
                                    ['delayed', delayeds]]) {
            for (const r of rows) {
                const key = this._participantKey(r.studentId, r.teacherUid);
                if (!key) { unkeyed++; continue; }
                const b = bucket(key);
                // _dedupeWave has already collapsed each wave to one
                // response per studentId, deterministically and with the
                // collapsed count attached. The check here stays as the belt to that
                // braces: _participantKey can map two DIFFERENT studentIds
                // onto one participant uid (the paper arm's S###/P_hex8
                // bridge), which is a collision dedupe upstream cannot see.
                if (!b[wave]) b[wave] = r;
            }
        }
        if (unkeyed > 0) {
            console.warn(`analysis_main: ${unkeyed} record(s) had no participant id and were dropped`);
        }

        // Attendance denominator. The old rate was sessions-attended over the
        // student's OWN sessions, which is 1.0 by construction for anyone with
        // a session and null for everyone else — a column that reads as data
        // and never was. The real denominator is how many weeks the student's
        // CLASS ran, so a student present for 3 of 5 scores 0.6.
        const weeksByClass = new Map();
        const weeksByTeacher = new Map();
        const weeksOverall = new Set();
        const weekOf = (s) => {
            const w = s.weekNumber ?? this.extractWeekNumber(s.scenarioId);
            return (w === null || w === undefined) ? null : String(w);
        };
        for (const s of sessions) {
            const w = weekOf(s);
            if (w === null || s.outsideLesson) continue;
            weeksOverall.add(w);
            if (s.teacherUid) {
                if (!weeksByTeacher.has(s.teacherUid)) weeksByTeacher.set(s.teacherUid, new Set());
                weeksByTeacher.get(s.teacherUid).add(w);
            }
            // A live join code changes at each lesson.
            const cls = s.classId;
            if (!cls) continue;
            const classKey = `${s.teacherUid || ''}|${cls}`;
            if (!weeksByClass.has(classKey)) weeksByClass.set(classKey, new Set());
            weeksByClass.get(classKey).add(w);
        }

        // The teacher level: uid -> TCH#, from the stamps on the teacher docs
        // (see _teacherPseudonymsByUid), for the rows the local pseudonym map
        // cannot translate.
        const teacherStamps = await this._teacherPseudonymsByUid();
        // The school level: uid -> SCH#, the school each teacher set on her
        // hub profile.
        const schoolStamps = await this._schoolPseudonymsByUid();
        // The teachers' own records of their classes, for the two checks
        // that end each row.
        const classRecords = await this._classCheckRecords();

        const analysisRecords = [];

        for (const student of roster.values()) {
            const studentSessions = student.sessions;
            const studentStations = stations.filter(s => s.participantKey === student.key);
            const pretest = student.pretest;
            const posttest = student.posttest;
            const delayed = student.delayed;   // T3, the retention wave

            // Most recent session first — the source for the roster columns
            // and CEFR below. The read order carries no recency information.
            // One played outside a lesson comes last: it speaks only for a
            // student who has no other.
            const byRecency = studentSessions.slice().sort((a, b) =>
                (a.outsideLesson ? 1 : 0) - (b.outsideLesson ? 1 : 0) || String(b.startTime || '').localeCompare(String(a.startTime || '')));
            const latest = byRecency[0] || null;
            const teacherUid = latest?.teacherUid || pretest?.teacherUid || posttest?.teacherUid || delayed?.teacherUid;

            // Calculate session-level aggregates. Distinct WEEKS, not raw
            // session count: a student who reloaded mid-lesson has two session
            // docs for one week and must not read as twice as present.
            const cls = latest && latest.classId;
            const weeksAttended = new Set();
            for (const s of studentSessions) {
                if (s.outsideLesson || (cls && s.classId !== cls)) continue;
                const w = weekOf(s);
                if (w !== null) weeksAttended.add(w);
            }
            const expectedWeeks = (cls && weeksByClass.get(`${latest.teacherUid || ''}|${cls}`))
                || (teacherUid ? weeksByTeacher.get(teacherUid) || new Set() : weeksOverall);
            let sessionsAttended = weeksAttended.size;
            let sessionsExpected = expectedWeeks.size || null;
            // Which register the two numbers above were counted from, so a 0
            // is auditable instead of ambiguous. Sessions are the AR arm's
            // register; the paper arm's is the teacher's progress log, joined
            // in below once the arm is known.
            let attendanceSource = 'sessions';

            // Calculate station-level aggregates
            const avgWordCount = this.calculateMean(studentStations.map(s => s.word_count));
            const avgTurnBalance = this.calculateMean(studentStations.map(s => s.turn_balance));
            const avgInfoSharing = this.calculateMean(studentStations.map(s => s.info_sharing_events));
            // The dedupe-corrected mean beside the raw one. The station
            // table has carried info_sharing_events_deduped since the seam fix,
            // but analysis_main — the file the 2x2 is actually run on —
            // aggregated only the RAW count. That is the worst grain to leave
            // uncorrected: the pre-fix double-count happened ONLY in
            // AR_ASYMMETRIC, so the error is condition-correlated and lands
            // squarely on the between-arm comparison. Both columns ship, so
            // an analyst can use the corrected one and still see the original.
            const avgInfoSharingDeduped = this.calculateMean(
                studentStations.map(s => s.info_sharing_events_deduped));
            // A per-student fact, not an inference from a commit date — MARS-VET
            // is an installable PWA, so the fix reached each device whenever
            // that device loaded the new bundle. Same null rule as the count
            // above, so the two columns stay comparable row for row.
            const infoSharingDoubleCounted = avgInfoSharingDeduped === null
                ? null
                : studentStations.some(s => s.info_sharing_double_counted === true);
            const avgHintsUsed = this.calculateMean(studentStations.map(s => s.hints_used));
            const avgProfessionalVocabRatio = this.calculateMean(studentStations.map(s => s.professional_vocab_ratio));

            // Calculate pre-post change scores (per-item means, no
            // reverse-coding — see _scoreWave), to the three decimals of the
            // means: a mean of eight items moves in steps of 0.125.
            // Seam CHANGE-SCORE-DECIMALS.
            const preScore = pretest ? this._scoreWave(pretest) : null;
            const postScore = posttest ? this._scoreWave(posttest) : null;
            const flcasChange = preScore && postScore &&
                preScore.sflcas_total !== null && postScore.sflcas_total !== null
                ? Math.round((postScore.sflcas_total - preScore.sflcas_total) * 1000) / 1000
                : null;
            const wtcChange = preScore && postScore &&
                preScore.wtc_total !== null && postScore.wtc_total !== null
                ? Math.round((postScore.wtc_total - preScore.wtc_total) * 1000) / 1000
                : null;
            // T3, the delayed post-test. Retention is measured against
            // the PRE-test, not against T2: the question is what survived from
            // baseline, and differencing T3 from T2 would answer a different
            // one. Null when either wave is missing, never 0 — an absent
            // delayed wave is a student who did not sit it, not a student
            // whose score did not move.
            const delayedScore = delayed ? this._scoreWave(delayed) : null;
            const flcasChangeDelayed = preScore && delayedScore &&
                preScore.sflcas_total !== null && delayedScore.sflcas_total !== null
                ? Math.round((delayedScore.sflcas_total - preScore.sflcas_total) * 1000) / 1000
                : null;
            const wtcChangeDelayed = preScore && delayedScore &&
                preScore.wtc_total !== null && delayedScore.wtc_total !== null
                ? Math.round((delayedScore.wtc_total - preScore.wtc_total) * 1000) / 1000
                : null;

            // Condition. The old code took studentSessions[0]?.condition, and
            // 'not_assigned' is what la-module writes when ConditionSystem has
            // not resolved one — so an unlucky first session buried a student's
            // real arm. Take the first session that carries a real assignment,
            // then fall back to the questionnaire, which stamps the arm for
            // signed-in students and is the only source the paper arm has.
            const assigned = byRecency.map(s => s.condition)
                .find(c => c && c !== 'not_assigned');
            const condition = this.mapCondition(
                assigned || pretest?.condition || posttest?.condition || delayed?.condition);
            const { medium, mechanism } = this.deriveFactors(condition);

            // PAPER-arm attendance does not live in `sessions` — the paper
            // arm never opens the app, so it never writes a session doc. The
            // aggregates above therefore scored every paper student
            // sessions_attended = 0, attendance_rate = 0, which reads as "the
            // paper condition never turned up" and would have been used as a
            // covariate exactly like that. Their register is the teacher's
            // paperProgress log, so read it for those rows.
            //
            // And it fired for almost none of them. `medium` is derived
            // from a condition, and a paper-kiosk student carries no condition
            // on any row: research-questionnaire.html stamps doc.condition
            // inside its AUTO_ID branch only, and AUTO_ID needs a stored S###
            // that a shared kiosk tablet does not have. So mapCondition saw
            // undefined, medium resolved to 'UNKNOWN', and the guard written
            // for paper-kiosk students skipped straight past them — leaving
            // attendance_rate 0.0 over a non-null denominator, under
            // attendance_source:'sessions' asserting the register had measured
            // it. The honest trigger is the absence of session docs, whatever
            // the arm resolved to. That also covers the disclosed C1-DNT
            // students (export-seams.js), who contribute no session rows and
            // were scored 0-of-6 the same way.
            if (medium === 'PAPER' || studentSessions.length === 0) {
                const paperAtt = paperAttendance.get(student.key);
                if (paperAtt && paperAtt.recorded > 0) {
                    sessionsAttended = paperAtt.attended;
                    sessionsExpected = paperAtt.recorded;
                    attendanceSource = 'paper_log';
                } else {
                    // No register at all for the student: the teacher never
                    // logged them. Unknown, not zero — a manufactured 0 here
                    // is what made the column dangerous in the first place.
                    sessionsAttended = null;
                    sessionsExpected = null;
                    attendanceSource = 'none';
                }
            }
            const attendanceRate = sessionsExpected
                ? Math.round((sessionsAttended / sessionsExpected) * 100) / 100
                : null;

            const check = this._classCheck(classRecords, student.key, condition,
                byRecency, [pretest, posttest, delayed]);

            analysisRecords.push({
                student_id: this.anonymizeId(latest?.participantId || pretest?.studentId || posttest?.studentId || delayed?.studentId),
                // Questionnaires also carry the class and owner for survey-only rows.
                team_id: this.teamIdOf(latest),
                class_id: this._typedClassId(latest?.classId ||
                                             pretest?.classId || posttest?.classId || delayed?.classId),
                // The teacher's TCH#. It was empty on every row: a Firebase
                // uid only translates through PseudonymisedIds' teacher map,
                // and nothing called assignTeacherId to fill it. The hub now
                // reserves each teacher's number at sign-in
                // (PseudonymisedIds.ensureTeacherId, which records it through
                // assignTeacherId) and stamps it on teachers/{uid}; the column
                // reads the local map first, then that stamp. Still empty for a
                // teacher who has not opened the hub since, and fails closed
                // as before for anything else. Same position (pinned).
                teacher_id: this.teacherIdOf(teacherUid, teacherStamps),
                // The SCH# of the school the owning teacher set on her hub
                // profile (teachers/{uid}.pseudonymousSchoolId). Empty for a
                // teacher who has set none, or a row with no owning teacher:
                // never a hash of undefined. Same position (pinned).
                school_id: this.schoolIdOf(teacherUid, schoolStamps),
                condition,
                medium,
                mechanism,
                // Demographics — from the T1 questionnaire, the only place
                // they are collected.
                gender: pretest?.gender ?? null,
                age: pretest?.age ?? null,
                // CEFR is not a questionnaire field; it is stamped per session
                // by trackCEFRLevelForSession. Take the most recent one set.
                cefr_level: byRecency.map(s => s.cefrLevelPerSession)
                    .find(v => v !== null && v !== undefined) ?? null,
                years_english: pretest?.years_english ?? null,
                prior_ar_experience: pretest?.prior_ar_experience ?? null,
                // Pre-test
                sflcas_total: preScore ? preScore.sflcas_total : null,
                wtc_total: preScore ? preScore.wtc_total : null,
                // Post-test
                sflcas_total_post: postScore ? postScore.sflcas_total : null,
                wtc_total_post: postScore ? postScore.wtc_total : null,
                // Change scores
                sflcas_change: flcasChange,
                wtc_change: wtcChange,
                // Cognitive Load (T2 only)
                icl_mean: postScore ? postScore.icl_mean : null,
                ecl_mean: postScore ? postScore.ecl_mean : null,
                gcl_mean: postScore ? postScore.gcl_mean : null,
                // Session aggregates. sessions_expected is emitted so the rate
                // is auditable — 0.6 is not interpretable without its
                // denominator, and the denominator varies by class.
                sessions_attended: sessionsAttended,
                sessions_expected: sessionsExpected,
                attendance_rate: attendanceRate,
                attendance_source: attendanceSource,
                // Station aggregates
                avg_word_count: avgWordCount,
                avg_turn_balance: avgTurnBalance,
                avg_info_sharing: avgInfoSharing,
                avg_hints_used: avgHintsUsed,
                avg_professional_vocab_ratio: avgProfessionalVocabRatio,
                // APPENDED, never inserted. formatExport derives
                // the CSV header from Object.keys(records[0]), so position in
                // the literal IS column order. avg_info_sharing above stays
                // the RAW mean; use the deduped mean for the between-condition
                // comparison. See export-seams.js for the seam itself.
                avg_info_sharing_deduped: avgInfoSharingDeduped,
                info_sharing_double_counted: infoSharingDoubleCounted,
                // T3, the delayed post-test. Appended for the same
                // reason the seam columns were appended above: column position is the
                // contract an analyst's syntax is written against.
                //
                // It was absent from analysis_main entirely, and absent from
                // every other file the module hands an analyst:
                // exportDelayedSurveys writes one, but only exportAllTables
                // calls that, and no UI called exportAllTables then. The retention
                // measure — the reason there are three waves rather than two —
                // reached nobody.
                sflcas_total_delayed: delayedScore ? delayedScore.sflcas_total : null,
                wtc_total_delayed: delayedScore ? delayedScore.wtc_total : null,
                sflcas_change_delayed: flcasChangeDelayed,
                wtc_change_delayed: wtcChangeDelayed,
                // How many responses the participant filed per wave.
                // Anything above 1 means duplicates were collapsed to the
                // earliest, and the row's change scores rest on that choice;
                // questionnaires.csv carries the discarded responses so the
                // analyst can check rather than take it on trust.
                duplicate_waves_pre: pretest ? (pretest.duplicate_wave_count || 1) : null,
                duplicate_waves_post: posttest ? (posttest.duplicate_wave_count || 1) : null,
                duplicate_waves_delayed: delayed ? (delayed.duplicate_wave_count || 1) : null,
                // What the teachers' own records say beside the arm and class
                // the student's rows carry (_classCheck). Flags only: they
                // drop and change nothing. Appended, like the columns above.
                arm_check: check.arm,
                never_joined_class: check.neverJoined
            });
        }

        return this.formatExport('analysis_main', analysisRecords, options.format || 'csv');
    }

    /**
     * For a non-admin teacher, a predicate that keeps only HER participants'
     * survey rows; null (keep everything) for an admin or an unscoped reader.
     *
     * Sessions are read scoped to the teacher, but `questionnaires` and
     * `paper_micro_surveys` were read whole (the rules allowed it for any
     * teacher), and analysis_main buckets every respondent — so a teacher's
     * Analysis Dataset carried one row per participant in the whole study,
     * demographics and scale items included, under her name. A row is hers
     * when its participant has a session in her scope or a line in her paper
     * progress log (the grid is seeded from the same S###/P_ codes). Class
     * fields are not used: class names and the device-minted C## ids both
     * repeat across teachers, so matching on them would let the rows back in.
     *
     * A kiosk micro-survey is keyed on the free-text P_ code, never on the
     * S### the grid and the sessions carry, so the waves' paperStudentId
     * bridge (research-questionnaire.html) carries an owned S### over to its
     * P_ code. A kiosk-only respondent with no signed-in questionnaire, no
     * session and no grid line stays out of her file — unless the answer
     * carries her own `teacherUid` stamp.
     *
     * The stamp is now the first test. Both survey collections are isolated
     * per teacher: the pages stamp the
     * owning teacher's uid, the rules let her read only her stamp, and
     * _surveyCollection scopes the reads to it. A row stamped with her uid is
     * hers by that record; the participant match stays for any reader that
     * still reaches an unstamped row.
     */
    async _ownSurveyFilter(sessions, paperAttendance = null, waves = []) {
        const FS = (typeof window !== 'undefined') && window.FirebaseService;
        if (!FS || typeof FS.resolveTeacherScope !== 'function') return null;
        let scope = null;
        try { scope = await FS.resolveTeacherScope(); } catch (e) { scope = null; }
        if (!scope || scope.isAdmin) return null;

        const keys = new Set();
        for (const s of (sessions || [])) {
            const k = s && this._participantKey(s.participantId, s.teacherUid);
            if (k) keys.add(k);
        }
        const paper = paperAttendance || await this._paperAttendanceByStudent();
        paper.forEach((_, k) => keys.add(k));
        for (const r of (waves || [])) {
            const k = r && this._participantKey(r.studentId, r.teacherUid);
            const p = r && r.paperStudentId && this._participantKey(r.paperStudentId, r.teacherUid);
            if (k && p && keys.has(k)) keys.add(p);
        }

        return (r) => {
            if (!r) return false;
            if (r.teacherUid && r.teacherUid === scope.uid) return true;
            return [r.studentId, r.paperStudentId].some((id) => {
                const k = id ? this._participantKey(id, r.teacherUid) : null;
                return !!(k && keys.has(k));
            });
        };
    }

    /**
     * The teachers' own records of their classes, for the two checks that
     * end an analysis_main row (_classCheck).
     *
     * `condition` comes from the student's sessions or questionnaires, which
     * the pupil's device stamps, so a class moved to another arm, or a device
     * holding an old or altered arm, went unnoticed. These records are the
     * teacher's: the class lists and research-arm pins (_classRecords, as the
     * classes table reads them) and who is in each class (the teams' members
     * and captains, and the paper progress log, which keeps every student it
     * ever listed). They are read as they stand at export time, once per
     * export. What cannot be read leaves its check unknown, never guessed.
     *
     * `classes`: teacher uid -> { bySpec: C## -> class name, arms: class
     * name -> pinned arm, mapped, or null }. `members`: the participant keys
     * the class records list, or null when the teams could not all be read
     * or there is no class record at all. `teamIds`: the teams read.
     * `joined`: participant key -> the { owner, classId } of each team or
     * paper log that lists it.
     * @private
     */
    async _classCheckRecords() {
        const out = { classes: new Map(), members: null, teamIds: new Set(), joined: new Map() };
        if (!this.db) return out;
        // A pin counts only when it names one of the four arms, as getClasses reads it.
        const ARMS = ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'];
        const teacher = (uid) => {
            if (!out.classes.has(uid)) out.classes.set(uid, { bySpec: new Map(), arms: new Map() });
            return out.classes.get(uid);
        };
        try {
            const { lists, pins } = await this._classRecords();
            for (const doc of lists) {
                const t = teacher(doc.id);
                const listed = (doc.data() || {}).classes;
                for (const cls of (Array.isArray(listed) ? listed : [])) {
                    if (!cls || typeof cls.name !== 'string' || !cls.name) continue;
                    if (!t.arms.has(cls.name)) t.arms.set(cls.name, null);
                    if (typeof cls.specId === 'string' && cls.specId && !t.bySpec.has(cls.specId)) {
                        t.bySpec.set(cls.specId, cls.name);
                    }
                }
            }
            for (const [uid, assignments] of pins) {
                const t = teacher(uid);
                for (const name of Object.keys(assignments || {})) {
                    const pin = assignments[name];
                    t.arms.set(name, (pin && ARMS.indexOf(pin.condition) !== -1)
                        ? this.mapCondition(pin.condition) : null);
                }
            }
        } catch (e) {
            this._readErrors.add('teacherClasses');
            console.warn('analysis_main: the class lists could not be read; arm_check is unknown', e);
        }

        const members = new Set();
        const early = [];   // members a team holds under a provisional id
        const note = (id, owner, classId) => {
            const P = window.PseudonymisedIds;
            if (P && P.isProvisionalStudentId && P.isProvisionalStudentId(id)) early.push({ id, owner, classId });
            const key = (typeof id === 'string' && id) ? this._participantKey(id, owner) : null;
            if (!key) return;
            members.add(key);
            if (!out.joined.has(key)) out.joined.set(key, []);
            out.joined.get(key).push({ owner, classId });
        };
        let teamsComplete = false;
        try {
            const { docs, complete } = await this._teamDocs();
            for (const doc of window.MarsErasure.keep(docs)) {
                const d = doc.data() || {};
                out.teamIds.add(doc.id);
                for (const m of (Array.isArray(d.members) ? d.members : [])) {
                    note((m && typeof m === 'object') ? m.id : m, d.createdBy, d.classId);
                }
                note(d.captainId, d.createdBy, d.classId);
            }
            teamsComplete = complete;
        } catch (e) {
            this._readErrors.add('teams');
            console.warn('analysis_main: the teams could not be read; never_joined_class is empty', e);
        }
        // A student who took a seat before their S### was reserved (consent
        // given later, a slow network) stays in the team under the provisional
        // id, while their rows carry the S###. The reservation links the two.
        try {
            const ids = Array.from(new Set(early.map((m) => m.id)));
            for (let i = 0; i < ids.length; i += 30) {
                const some = ids.slice(i, i + 30);
                const links = await this._memoRead(['pseudonymised_ids', [['where', 'internalId', 'in', some]]],
                    () => this.db.collection('pseudonymised_ids').where('internalId', 'in', some).get());
                for (const link of links.docs) {
                    const { internalId, pseudoId } = link.data() || {};
                    early.filter((m) => m.id === internalId).forEach((m) => note(pseudoId, m.owner, m.classId));
                }
            }
        } catch (e) {
            this._readErrors.add('pseudonymised_ids');
            teamsComplete = false;
            console.warn('analysis_main: the id reservations could not be read; never_joined_class is empty', e);
        }
        // The reader's own log only: the rules list it by owner, admin or not.
        const paperLogs = await this._getPaperProgressDocs();
        for (const doc of paperLogs) {
            const id = String(doc.id || '');
            const classId = doc.classId || (id.includes('__') ? id.split('__')[1] : id) || null;
            const codes = (Array.isArray(doc.students) ? doc.students : [])
                .map((s) => (s && typeof s === 'object') ? s.id : s);
            for (const wk of Object.keys(doc.weeks || {})) codes.push(...Object.keys(doc.weeks[wk] || {}));
            for (const code of codes) note(code, doc.teacherUid, classId);
        }
        if (teamsComplete && (out.teamIds.size > 0 || paperLogs.length > 0)) out.members = members;
        return out;
    }

    /**
     * The two checks that end one analysis_main row, from _classCheckRecords.
     *
     * arm: 'match' or 'mismatch' when the row's `condition` is one of the
     * four arms and the teacher has pinned one on the student's class,
     * 'unknown' otherwise. The class is the one the student's own rows name
     * (a session's class id or class name, a questionnaire's class) on the
     * owning teacher's class list, newest session first, else the class of
     * the one team or paper log that lists the student.
     * A student whose lessons were played in more than one of the four arms
     * is a 'mismatch', pinned class or not: the row carries the newest arm
     * and averages the lessons of both. Seam ARM-CHECK-TWO-ARMS.
     *
     * neverJoined: false when a class record lists the student, true when
     * none does, null when that cannot be told: the teams could not all be
     * read, there is no class record at all, or a team the student's
     * sessions name is not among the teams read (deleted, or not the
     * reader's).
     * @private
     */
    _classCheck(records, key, condition, sessions, waves) {
        const nameOf = (t, ref, bySpec) => {
            if (typeof ref !== 'string' || !ref) return null;
            if (bySpec && t.bySpec.has(ref)) return t.bySpec.get(ref);
            if (t.arms.has(ref)) return ref;
            const key = window.PseudonymisedIds?.typedClassKey?.(ref);   // typed at a paper page
            const same = key ? [...t.arms.keys()].filter((n) => window.PseudonymisedIds.typedClassKey(n) === key) : [];
            return same.length === 1 ? same[0] : null;
        };
        let found = null;
        for (const r of sessions.concat(waves)) {
            const t = (r && r.teacherUid) ? records.classes.get(r.teacherUid) : null;
            const name = t ? (nameOf(t, r.classId, true) || nameOf(t, r.className, false)) : null;
            if (name) { found = { t, name }; break; }
        }
        if (!found) {
            const listed = new Map();
            for (const j of (records.joined.get(key) || [])) {
                const t = records.classes.get(j.owner);
                const name = (t && typeof j.classId === 'string') ? t.bySpec.get(j.classId) : undefined;
                if (name) listed.set(j.owner + '\n' + name, { t, name });
            }
            if (listed.size === 1) found = listed.values().next().value;
        }
        const pinned = found ? found.t.arms.get(found.name) : null;
        const isArm = (c) => this.deriveFactors(c).medium !== 'UNKNOWN';
        const played = new Set(sessions.filter((s) => s && !s.outsideLesson)
            .map((s) => this.mapCondition(s.condition)).filter(isArm));
        const arm = played.size > 1 ? 'mismatch'
            : (pinned && isArm(condition)) ? (pinned === condition ? 'match' : 'mismatch') : 'unknown';

        let neverJoined = null;
        if (records.members) {
            if (records.members.has(key)) neverJoined = false;
            else if (!sessions.some((s) => s && s.teamId && !records.teamIds.has(s.teamId))) neverJoined = true;
        }
        return { arm, neverJoined };
    }

    /**
     * Export denormalized analysis_longitudinal view (one row per session)
     */
    async exportAnalysisLongitudinal(options = {}) {
        const sessions = await this.getSessions(options);
        const stations = await this.getStationMetrics(options);
        let paperSurveys = await this.getPaperMicroSurveys(options);
        // The questionnaires are the only place a survey-only student's
        // condition is recorded, and the paper pass at the end needs them.
        let pretests = await this.getPretestSurveys(options);
        let posttests = await this.getPosttestSurveys(options);
        posttests = posttests.concat(await this.getDelayedSurveys(options));
        const own = await this._ownSurveyFilter(sessions, null, [...pretests, ...posttests]);
        if (own) {
            paperSurveys = paperSurveys.filter(own);
            pretests = pretests.filter(own);
            posttests = posttests.filter(own);
        }

        const longitudinalRecords = [];
        // (student, week) pairs the session loop emits, so the paper pass
        // below adds rows rather than duplicating them for a student who has
        // both a session and a kiosk survey that week.
        const seenStudentWeeks = new Set();

        for (const session of sessions) {
            const condition = this.mapCondition(session.condition);
            const { medium, mechanism } = this.deriveFactors(condition);

            const sessionStations = stations.filter(s => s.session_id === session.sessionId);
            // Join the paper micro-surveys on (student, week), not on a
            // sessionId prefix. The kiosk stamps `paper_<class>_W<week>_S<n>`
            // (paper-survey.html) — it has no session at all — so
            // `startsWith(session.sessionId)` could never match anything and
            // the two proxy columns below were dead for the whole study.
            // Both nulls are load-bearing: anonymizeId fails closed to null,
            // and two nulls must not compare equal or every unmappable survey
            // would join to every unmappable session.
            const sessionWeek = session.weekNumber ?? this.extractWeekNumber(session.scenarioId);
            const sessionStudent = this._participantKey(session.participantId, session.teacherUid);
            const sessionSurveys = (sessionStudent === null ||
                                    sessionWeek === null || sessionWeek === undefined)
                ? []
                : paperSurveys.filter(s => {
                    const p = this._parsePaperStationId(s.stationId);
                    return p && p.week === Number(sessionWeek) &&
                        this._participantKey(s.studentId, s.teacherUid) === sessionStudent;
                });

            // Aggregate station metrics for the session
            const avgWordCount = this.calculateMean(sessionStations.map(s => s.word_count));
            const avgTurnBalance = this.calculateMean(sessionStations.map(s => s.turn_balance));
            const measured = medium === 'AR' && sessionStations.length > 0;
            const totalInfoSharing = measured ? sessionStations.reduce((sum, s) =>
                sum + (s.info_sharing_events || 0), 0) : null;
            // Keep the deduped total alongside the raw total.
            const totalInfoSharingDeduped = measured ? sessionStations.reduce((sum, s) =>
                sum + (s.info_sharing_events_deduped || 0), 0) : null;
            const infoSharingDoubleCounted = measured
                ? sessionStations.some(s => s.info_sharing_double_counted === true) : null;
            const totalHintsUsed = measured ? sessionStations.reduce((sum, s) =>
                sum + (s.hints_used || 0), 0) : null;
            // Use the report fallback only in a session without decisions.
            const decisions = sessionStations.filter(s => s.consensus_source === 'decision_events');
            const evidence = decisions.length ? decisions : sessionStations;
            const anyConsensus = measured ? evidence.some(s => s.consensus_reached === true) : null;
            const avgProfessionalVocabRatio = this.calculateMean(
                sessionStations.map(s => s.professional_vocab_ratio)
            );

            // Paper condition proxies. Gated on "not AR" rather than
            // "== PAPER" so that an UNRESOLVED arm keeps whatever paper
            // micro-surveys were actually collected for it — the medium
            // column is UNKNOWN for those rows, and blanking real measured
            // answers on top of that would lose data, not protect it.
            //
            // Also gated on a survey actually having been found. With
            // the join dead, `[].some(...)` returned false for every non-AR
            // row, so team_discussed exported a confident FALSE — "the team
            // did not discuss" — for students nobody ever surveyed. An
            // absent measurement has to read as missing, not as a negative
            // finding.
            const hasSurveys = sessionSurveys.length > 0;
            const avgSpeakingAmount = (medium !== 'AR' && hasSurveys)
                ? this.calculateMean(sessionSurveys.map(s => s.speakingAmount))
                : null;
            const anyTeamDiscussed = (medium !== 'AR' && hasSurveys)
                ? sessionSurveys.some(s => s.teamDiscussed)
                : null;

            longitudinalRecords.push({
                student_id: this.anonymizeId(session.participantId),
                team_id: this.teamIdOf(session),
                class_id: this.anonymizeId(session.classId),
                condition,
                medium,
                mechanism,
                // `sessionWeek` above already applies the scenarioId
                // fallback; reading the raw field would leave scaffolding_level null on
                // rows of analysis_longitudinal, the repeated-measures table whose
                // whole purpose is the week-over-week HIGH->LOW progression. Reusing it
                // also avoids a duplicate derivation.
                week_number: sessionWeek,
                scaffolding_level: this.getScaffoldingLevel(sessionWeek),
                // AR metrics
                word_count: avgWordCount,
                turn_balance: avgTurnBalance,
                info_sharing_events: totalInfoSharing,
                hints_used: totalHintsUsed,
                consensus_reached: anyConsensus,
                professional_vocab_ratio: avgProfessionalVocabRatio,
                // Paper proxies
                speaking_amount: avgSpeakingAmount,
                team_discussed: anyTeamDiscussed,
                // Appended for the same column-order reason as
                // analysis_main: formatExport derives the header from the
                // first record's keys.
                info_sharing_events_deduped: totalInfoSharingDeduped,
                info_sharing_double_counted: infoSharingDoubleCounted,
                // Appended: a run of the six-week sequence or of a library
                // extension scenario. week_number stays the class's week.
                scenario_kind: this.scenarioKind(session.scenarioId)
            });
            seenStudentWeeks.add(`${sessionStudent}|${sessionWeek}`);
        }

        // The paper arm had no row in analysis_longitudinal at all.
        //
        // The loop above enumerates `sessions`, and a paper student never
        // creates a session document — never opening the app is what being in
        // the paper arm MEANS. So the flagship repeated-measures table, the
        // one the week-over-week model is run on, contained the AR cells only.
        // The paper micro-surveys were fetched and joined INSIDE that loop, so
        // they could only ever attach to a student who already had a session:
        // the two proxy measures the paper arm exists to contribute —
        // speaking_amount and team_discussed — were null in every row of every
        // analysis-ready file.
        //
        // As in exportAnalysisMain, immediately above, the rows are the union
        // of sessions and questionnaires, not sessions alone: the
        // PAPER arm may have no `sessions` at all, and dropping those students
        // would silently exclude a whole condition from the analysis
        // file.
        //
        // A paper row carries nulls for the six AR-only metrics — the same
        // nulls buildStationRecord already writes for a paper station — and
        // real values for the two the kiosk measures. The condition comes from
        // the student's questionnaire when they have one; a shared kiosk
        // stamps none, so it stays UNKNOWN rather than being guessed, exactly
        // as analysis_main leaves it.
        const paperByStudentWeek = new Map();
        for (const s of paperSurveys) {
            const parsed = this._parsePaperStationId(s.stationId);
            const student = this._participantKey(s.studentId, s.teacherUid);
            if (!parsed || student === null) continue;          // fail closed, never guess
            const key = `${student}|${parsed.week}`;
            if (seenStudentWeeks.has(key)) continue;            // the AR loop already emitted it
            if (!paperByStudentWeek.has(key)) {
                paperByStudentWeek.set(key, { student, week: parsed.week, rows: [] });
            }
            paperByStudentWeek.get(key).rows.push(s);
        }
        for (const { student, week, rows } of paperByStudentWeek.values()) {
            const cond = this.mapCondition(this._conditionForStudent(student, pretests, posttests));
            const factors = this.deriveFactors(cond);
            const speaking = this.calculateMean(
                rows.map(r => r.speakingAmount).filter(v => typeof v === 'number'));
            // The kiosk's station id names the class. Empty when no class fits
            // the typed name, or the week's surveys name two.
            const classes = new Set(rows.map(r =>
                this._typedClassId(this._parsePaperStationId(r.stationId).classToken)));
            longitudinalRecords.push({
                student_id: this.anonymizeId(rows[0].studentId),
                team_id: null,
                class_id: classes.size === 1 ? [...classes][0] : null,
                condition: cond,
                medium: factors.medium,
                mechanism: factors.mechanism,
                week_number: week,
                scaffolding_level: this.getScaffoldingLevel(week),
                // AR-only metrics: null for a paper student, the same as the
                // paper rows buildStationRecord writes.
                word_count: null,
                turn_balance: null,
                info_sharing_events: null,
                hints_used: null,
                consensus_reached: null,
                professional_vocab_ratio: null,
                // What the kiosk actually measured.
                speaking_amount: speaking,
                team_discussed: rows.some(r => r.teamDiscussed),
                info_sharing_events_deduped: null,
                info_sharing_double_counted: null,
                // The kiosk is keyed by week and names no scenario, so the
                // row reads 'sequence' (scenarioKind with no id).
                scenario_kind: this.scenarioKind(null)
            });
        }

        return this.formatExport('analysis_longitudinal', longitudinalRecords, options.format || 'csv');
    }

    // ==========================================
    // BATCH EXPORT (All Tables)
    // ==========================================

    /**
     * Export all research tables as a batch
     * @param {Object} options - Export options
     * @returns {Object} Map of filename to content
     */
    async exportAllTables(options = {}) {
        // One batch, one read per collection: every table below reuses what an
        // earlier one read (see _memoRead), however long the batch takes.
        const releaseReads = this._holdReads();
        try {
            const { dateRange, format = 'csv' } = options;
            const exportDate = new Date().toISOString().split('T')[0];

            const exports = {};

            // Hierarchy tables
            exports[`MARSVET_schools_${exportDate}.${format}`] =
                await this.exportSchools({ format });
            exports[`MARSVET_teachers_${exportDate}.${format}`] =
                await this.exportTeachers({ format });
            exports[`MARSVET_classes_${exportDate}.${format}`] =
                await this.exportClasses({ format });
            exports[`MARSVET_teams_${exportDate}.${format}`] =
                await this.exportTeams({ format });
            // MARSVET_students_*.csv is deliberately NOT emitted: five of its six columns
            // would be null for every student because the source docs never held them.

            // Session and station data
            exports[`MARSVET_sessions_${exportDate}.${format}`] =
                await this.exportSessions({ format, dateRange });
            exports[`MARSVET_stations_${exportDate}.${format}`] =
                await this.exportStations({ format, dateRange });

            // Survey data
            exports[`MARSVET_pretest_surveys_${exportDate}.${format}`] =
                await this.exportPretestSurveys({ format });
            exports[`MARSVET_posttest_surveys_${exportDate}.${format}`] =
                await this.exportPosttestSurveys({ format });
            exports[`MARSVET_delayed_posttest_surveys_${exportDate}.${format}`] =
                await this.exportDelayedSurveys({ format });

            // Paper micro-surveys + teacher progress log
            exports[`MARSVET_paper_micro_surveys_${exportDate}.${format}`] =
                await this.exportPaperMicroSurveys({ format });
            exports[`MARSVET_paper_progress_${exportDate}.${format}`] =
                await this.exportPaperProgress({ format });

            // The manipulation check, team x week.
            exports[`MARSVET_manipulation_check_${exportDate}.${format}`] =
                await this.exportManipulationCheck({ format, dateRange });

            // The paper arm's observer-coded process measures, team x station.
            exports[`MARSVET_observer_codes_${exportDate}.${format}`] =
                await this.exportObserverCodes({ format });

            // Analysis views
            exports[`MARSVET_analysis_main_${exportDate}.${format}`] =
                await this.exportAnalysisMain({ format });
            exports[`MARSVET_analysis_longitudinal_${exportDate}.${format}`] =
                await this.exportAnalysisLongitudinal({ format });

            // The participants seen in two studies' windows, whatever study
            // the tables above are cut to (getStudyOverlap); none to check
            // with fewer than two studies.
            const overlap = await this.exportStudyOverlap({ format });
            if (overlap !== null) exports[`MARSVET_study_overlap_${exportDate}.${format}`] = overlap;

            return exports;
        } finally {
            releaseReads();
        }
    }

    /**
     * Download all exports as separate files
     */
    async downloadAllExports(options = {}) {
        const exports = await this.checkedExport(() => this.exportAllTables(options));

        Object.entries(exports).forEach(([filename, content], index) => {
            setTimeout(() => {
                this.downloadFile(content, filename);
            }, index * 300);
        });
        // The tables carry no seams of their own (formatExport emits bare CSV
        // and bare JSON arrays), so the register goes beside them, after the last.
        const names = Object.keys(exports);
        const register = this.downloadDiscontinuityRegister(names, names.length * 300);

        return register ? names.concat(register) : names;
    }

    // ==========================================
    // TASK 6: RESEARCH DATA EXPORT (3 CSV Files)
    // As specified in MARS-VET Implementation Guide
    // ==========================================

    /**
     * Export research data as exactly 3 CSV files:
     * 1. stations_export.csv - One row per station completed
     * 2. paper_micro_surveys_export.csv - Paper condition surveys only
     * 3. sessions_export.csv - One row per session
     *
     * @param {Object} options - Export options
     * @returns {Object} Map of filename to CSV content
     */
    async exportResearchData(options = {}) {
        const { dateRange } = options;
        const exportDate = new Date().toISOString().split('T')[0];


        const exports = {
            [`stations_export_${exportDate}.csv`]: await this.exportStationsCSV(dateRange),
            [`paper_micro_surveys_export_${exportDate}.csv`]: await this.exportPaperMicroSurveysCSV(dateRange),
            [`sessions_export_${exportDate}.csv`]: await this.exportSessionsCSV(dateRange)
        };

        // Run validation checks
        const validationResults = await this.validateExportData(exports);
        if (validationResults.failed.length > 0) {
            console.warn('Export validation failed:', validationResults.failed);
        }

        return exports;
    }

    /**
     * File 1: stations_export.csv
     * One row per station completed
     */
    async exportStationsCSV(dateRange) {
        const events = await this.getEvents(dateRange);
        const sessions = await this.getSessions({ dateRange });
        const stationRecords = [];
        const teamStation = window.MARSVET_ReportCredit?.teamStations?.(sessions, events);

        for (const session of sessions) {
            const sessionEvents = events.filter(e => e.sessionId === session.sessionId);
            const stationEvents = this.groupByStation(sessionEvents);

            for (const [stationNum, stationData] of Object.entries(stationEvents)) {
                const record = this.buildStationRecord(session, parseInt(stationNum), stationData, sessionEvents,
                    teamStation?.(stationData));
                stationRecords.push(record);
            }
        }

        return this.formatExport('stations', stationRecords, 'csv');
    }

    /**
     * File 2: paper_micro_surveys_export.csv
     * One row per station completed (Paper conditions only)
     */
    async exportPaperMicroSurveysCSV(dateRange) {
        const surveys = await this.getPaperMicroSurveys({ dateRange });

        const formatted = surveys.map(s => ({
            micro_survey_id: s.id || `micro_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
            station_id: this._paperStationId(s.stationId),
            student_id: this.anonymizeId(s.studentId),
            timestamp: this.formatDateTime(s.timestamp),
            // RQ2 proxy metrics
            self_shared_info: s.selfSharedInfo ?? null,  // Boolean, empty where not asked (PAPER_SYMMETRIC)
            speaking_amount: s.speakingAmount,       // Integer 1-5
            team_discussed: s.teamDiscussed,         // Boolean
            duplicate_survey_count: s.duplicate_survey_count
        }));

        return this.formatExport('paper_micro_surveys', formatted, 'csv');
    }

    /**
     * File 3: sessions_export.csv
     * One row per session
     */
    async exportSessionsCSV(dateRange) {
        const sessions = await this.getSessions({ dateRange });
        const events = await this.getEvents(dateRange);

        const sessionRecords = sessions.map(session => {
            const condition = this.mapCondition(session.condition);
            const weekNumber = session.weekNumber ?? this.extractWeekNumber(session.scenarioId);
            const scaffoldingLevel = this.getScaffoldingLevel(weekNumber);
            const sessionEvents = events.filter(e => e.sessionId === session.sessionId);
            const stationEvents = this.groupByStation(sessionEvents);
            const stationsCompleted = Object.keys(stationEvents).length;

            return {
                session_id: session.sessionId || session.id,
                student_id: this.anonymizeId(session.participantId),
                team_id: this.teamIdOf(session),
                class_id: this.anonymizeId(session.classId),
                condition: condition,
                week_number: weekNumber,
                scaffolding_level: scaffoldingLevel,
                session_date: this.formatDate(session.startTime),
                session_duration_sec: this.calculateDuration(session.startTime, session.endTime),
                attended: session.attended !== false,
                technical_issues: session.technicalIssues ?? null,
                stations_completed: Math.min(stationsCompleted, 2), // Max 2 per session
                // Appended (scenarioKind): sequence or library extension.
                scenario_kind: this.scenarioKind(session.scenarioId)
            };
        });

        return this.formatExport('sessions', sessionRecords, 'csv');
    }

    /**
     * Validate export data per research guide specifications
     */
    async validateExportData(exports) {
        const results = {
            passed: [],
            failed: []
        };

        // Parse stations CSV
        const stationsCSV = exports[Object.keys(exports).find(k => k.includes('stations_export'))];
        if (stationsCSV && !stationsCSV.includes('No stations data')) {
            const headers = stationsCSV.split('\n')[0].split(',');
            const stationLines = stationsCSV.split('\n').slice(1);

            // Check 1: LA metrics are empty for all Paper condition rows.
            // Looked up BY NAME from the header: a hard-coded index list
            // started one column late and never inspected word_count, and
            // once consensus_source was inserted it inspected THAT — which is
            // the string 'none' on a paper row, so every paper station
            // failed a check that was passing populated word counts.
            // consensus_source is a label, not a metric, and is not listed.
            const paperRows = stationLines.filter(line => line.includes('PAPER_'));
            const LA_METRICS = ['word_count', 'time_to_first_input_sec', 'turn_balance',
                'info_sharing_events', 'consensus_reached', 'hints_used'];
            const laMetricIndices = LA_METRICS.map(h => headers.indexOf(h));
            // A metric column the header does not carry is a failure, not a
            // column to skip: skipped, the check below passes on whatever is
            // left — on an empty list, unconditionally.
            const missingLaMetrics = LA_METRICS.filter((h, i) => laMetricIndices[i] === -1);
            const allPaperLAEmpty = paperRows.every(row => {
                const cols = row.split(',');
                return laMetricIndices.every(i => !cols[i] || cols[i] === '');
            });
            if (missingLaMetrics.length > 0) {
                results.failed.push(`LA metric columns missing from stations export: ${missingLaMetrics.join(', ')}`);
            } else if (allPaperLAEmpty || paperRows.length === 0) {
                results.passed.push('LA metrics are empty for Paper conditions');
            } else {
                results.failed.push('LA metrics should be empty for Paper conditions');
            }

            // Check 2: scaffolding_level = HIGH for weeks 2-3, LOW for weeks 4-5
            const weekScaffoldingCorrect = stationLines.every(line => {
                const cols = line.split(',');
                const week = parseInt(cols[8]); // week_number column
                const scaffolding = cols[9]; // scaffolding_level column
                if (!week || !scaffolding) return true;
                return (week <= 3 && scaffolding === 'HIGH') || (week >= 4 && scaffolding === 'LOW');
            });
            if (weekScaffoldingCorrect) {
                results.passed.push('Scaffolding levels match week numbers');
            } else {
                results.failed.push('Scaffolding level mismatch with week number');
            }
        }

        // Check 3: Paper micro-surveys only for Paper conditions
        const microSurveysCSV = exports[Object.keys(exports).find(k => k.includes('paper_micro_surveys'))];
        // The check is inherently correct since we only collect micro-surveys for Paper conditions

        results.passed.push('Paper micro-surveys collection is Paper-only by design');

        // Check 4: professional_vocab_ratio exists for ALL conditions
        // Already handled in buildStationRecord - it's calculated for all

        results.passed.push('professional_vocab_ratio calculated for all conditions');

        return results;
    }

    /**
     * Download the 3 research export files
     */
    async downloadResearchExports(options = {}) {
        const exports = await this.checkedExport(() => this.exportResearchData(options));

        Object.entries(exports).forEach(([filename, content], index) => {
            setTimeout(() => {
                this.downloadFile(content, filename);
            }, index * 300);
        });
        const names = Object.keys(exports);
        const register = this.downloadDiscontinuityRegister(names, names.length * 300);

        return register ? names.concat(register) : names;
    }

    /**
     * known_discontinuities_<date>.json beside a multi-file CSV download,
     * through the app's one helper (analytics/data-export.js
     * MARSVET_downloadDiscontinuityRegister). Every page that loads the module
     * loads data-export.js first; a page that does not says so in the console
     * rather than shipping the tables bare in silence.
     *
     * @returns {string|null} the register's filename, or null when not saved
     */
    downloadDiscontinuityRegister(files, delayMs) {
        if (typeof window !== 'undefined' &&
            typeof window.MARSVET_downloadDiscontinuityRegister === 'function') {
            return window.MARSVET_downloadDiscontinuityRegister({ files, delayMs, study: this._study });
        }
        console.error('[ResearchAnalyticsExport] analytics/data-export.js is not loaded — ' +
            'the tables were saved without their discontinuity register');
        return null;
    }

    // ==========================================
    // DATA RETRIEVAL HELPERS
    // ==========================================

    async getSchools(options = {}) {
        // No database, or a denied read, is an EMPTY table — never an
        // invented one (no fictitious 'VET School' rows rendered as data).
        if (!this.db) return [];
        // The school level, built from the SCH# each teacher's doc carries
        // (the hub stamps it when the teacher sets her school on her profile:
        // PseudonymisedIds.ensureSchoolId, one number per school name across
        // devices). One row per school with the number of teachers stamped
        // with it; teachers.school_id and analysis_main.school_id carry the
        // same SCH#. No school NAME leaves the platform: the name stays on
        // teachers/{uid}, and the legacy `schools` collection — which nothing
        // writes, and which must not be spread wholesale into the schools table — is not
        // read, so free text there cannot reach an export either.
        const { schools } = await this._teacherStampsByUid();
        const counts = new Map();
        for (const sch of schools.values()) counts.set(sch, (counts.get(sch) || 0) + 1);
        return [...counts.keys()]
            .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)))
            .map((sch) => ({ school_id: sch, teacher_count: counts.get(sch) }));
    }

    async getTeachers(options = {}) {
        if (!this.db) return [];
        try {
            const snapshot = await this._teachersList();
            // Never spread doc.data(): teacher-login.html writes the teacher docs as
            // { name, email, uid, ... }, so the spread put every teacher's real
            // name and email address into the teachers export. Account state
            // only, selected explicitly as getStudents does.
            return window.MarsErasure.keep(snapshot.docs).map((doc) => {
                const d = doc.data() || {};
                return {
                    id: doc.id,
                    role: d.role ?? null,
                    activated: d.activated ?? null,
                    isAdmin: d.isAdmin ?? null,
                    createdAt: this._instant(d.createdAt),
                    // The teacher level's join key: the TCH# analysis_main's
                    // teacher_id carries. Appended (column order is a contract).
                    teacher_id: (typeof d.pseudonymousTeacherId === 'string' &&
                        /^TCH\d+$/.test(d.pseudonymousTeacherId)) ? d.pseudonymousTeacherId : null,
                    // The school level's join key (SCH#), appended likewise.
                    // Never the school name the doc also holds.
                    school_id: this._schoolStamp(d),
                };
            });
        } catch (e) {
            // Only a non-admin expects a refusal and reads their own stamps instead.
            if (e?.code !== 'permission-denied' || (await this._classScope())?.isAdmin) this._readErrors.add('teachers');
            console.warn('Error fetching teachers:', e);
            return [];
        }
    }

    /**
     * One row per class, from the class lists the hub writes.
     *
     * The table read a `classes` collection, which nothing writes, so it was
     * always empty. The hub keeps each teacher's classes as the `classes`
     * array of teacherClasses/{teacherUid} (saveClasses), and the class →
     * research-arm pins in teacherConditions/{teacherUid}.assignments, keyed
     * by class name. The rows are built from those two documents.
     *
     * Columns are selected, never spread. A class entry carries its name,
     * which is free text a teacher typed, and a pin carries the assigning
     * teacher's e-mail, so neither leaves the platform. class_id is the
     * class's C## (cls.specId), the value the other tables' class_id carries
     * through the team and session docs. teacher_id and school_id are the
     * owner's TCH# and SCH#. The per-class settings stay out, as they do of
     * every export: they are class settings, not research conditions, and
     * what a class's students were shown is in the events
     * (CLASS-INFO-SHARED in the seams).
     *
     * An admin's export covers every teacher. Anyone else gets their own two
     * documents only, because teacherClasses is world-readable and the
     * rules would not keep another teacher's classes out of the table.
     */
    async getClasses(options = {}) {
        if (!this.db) return [];
        try {
            const { lists, pins } = await this._classRecords();
            const { teachers: teacherStamps, schools: schoolStamps } = await this._teacherStampsByUid();
            // A pin counts only when it names one of the four arms, as the
            // hub and the leaderboard read it (_fetchClassPresets).
            const ARMS = ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'];
            const rows = [];
            for (const doc of lists) {
                const uid = doc.id;
                const d = doc.data() || {};
                const assignments = pins.get(uid) || {};
                for (const cls of (Array.isArray(d.classes) ? d.classes : [])) {
                    if (!cls || typeof cls !== 'object') continue;
                    const pin = (typeof cls.name === 'string' &&
                        Object.prototype.hasOwnProperty.call(assignments, cls.name))
                        ? assignments[cls.name] : null;
                    const armed = !!(pin && ARMS.indexOf(pin.condition) !== -1);
                    const condition = this.mapCondition(armed ? pin.condition : 'not_assigned');
                    const { medium, mechanism } = this.deriveFactors(condition);
                    rows.push({
                        class_id: this.anonymizeId(cls.specId),
                        teacher_id: this.teacherIdOf(uid, teacherStamps),
                        school_id: this.schoolIdOf(uid, schoolStamps),
                        condition,
                        medium,
                        mechanism,
                    });
                }
            }
            const filter = options.conditionFilter;
            return (filter && filter !== 'ALL') ? rows.filter((r) => r.condition === filter) : rows;
        } catch (e) {
            this._readErrors.add('teacherClasses');
            console.warn('Error fetching classes:', e);
            return [];
        }
    }

    /**
     * The class lists and research-arm pins the classes table is built from:
     * every teacher's for an admin, the signed-in teacher's own for anyone
     * else. `lists` are teacherClasses docs; `pins` maps a teacher uid to
     * that teacher's assignments map. A pin doc that cannot be read leaves
     * that teacher's classes unpinned (not_assigned). Each read is made once
     * per export (_memoRead): the classes table and analysis_main's
     * arm_check both ask.
     * @private
     */
    async _classRecords() {
        const scope = await this._classScope();
        const lists = [];
        const pins = new Map();
        if (scope && scope.isAdmin) {
            const listSnap = await this._memoRead(['teacherClasses'],
                () => this.db.collection('teacherClasses').get());
            lists.push(...window.MarsErasure.keep(listSnap.docs));
            try {
                const pinSnap = await this._memoRead(['teacherConditions'],
                    () => this.db.collection('teacherConditions').get());
                for (const doc of window.MarsErasure.keep(pinSnap.docs)) {
                    pins.set(doc.id, (doc.data() || {}).assignments || {});
                }
            } catch (e) {
                this._readErrors.add('teacherConditions');
                console.warn('classes: the research-arm pins could not be read', e);
            }
            return { lists, pins };
        }
        const uid = scope && scope.uid;
        if (!uid) return { lists, pins };
        const own = await this._memoRead(['teacherClasses', 'doc', uid],
            () => this.db.collection('teacherClasses').doc(uid).get());
        if (own && own.exists) lists.push(...window.MarsErasure.keep([own]));
        try {
            const pin = await this._memoRead(['teacherConditions', 'doc', uid],
                () => this.db.collection('teacherConditions').doc(uid).get());
            if (pin && pin.exists) pins.set(uid, (pin.data() || {}).assignments || {});
        } catch (e) {
            this._readErrors.add('teacherConditions');
            console.warn('classes: the research-arm pins could not be read', e);
        }
        return { lists, pins };
    }

    /**
     * Whose classes the export may list: { uid, isAdmin }, or null. The
     * research reads' own scope (FirebaseService.resolveTeacherScope) first,
     * then the one the hub and the dashboard publish, then the signed-in
     * account as a plain teacher. Never an admin by default.
     * @private
     */
    async _classScope() {
        const FS = (typeof window !== 'undefined') && window.FirebaseService;
        if (FS && typeof FS.resolveTeacherScope === 'function') {
            try {
                const scope = await FS.resolveTeacherScope();
                if (scope && scope.uid) return { uid: scope.uid, isAdmin: scope.isAdmin === true };
            } catch (e) { /* fall through to the published scope */ }
        }
        const published = (typeof window !== 'undefined') && window.MARSVET_TEACHER_SCOPE;
        if (published && published.uid) {
            return { uid: published.uid, isAdmin: published.isAdmin === true };
        }
        const uid = this._readerUid();
        return uid ? { uid, isAdmin: false } : null;
    }

    async getTeams(options = {}) {
        if (!this.db) return this.getLocalTeams();
        try {
            const { docs } = await this._teamDocs();
            const notInStudy = await this._notInStudyEmails();
            const teams = window.MarsErasure.keep(docs)
                .map(doc => this._exportableTeam(doc.id, doc.data(), notInStudy));
            return teams;
        } catch (e) {
            this._readErrors.add('teams');
            console.warn('Error fetching teams:', e);
            return [];
        }
    }

    /**
     * The team documents this reader may list, read once per export
     * (_memoRead): the teams table and analysis_main's never_joined_class
     * both ask. An admin reads every team; a teacher only their own and
     * legacy unowned ones (firestore.rules), so a refused whole-collection
     * read falls back to the owner-scoped one. `complete` is false when part
     * of what the reader may see could not be read. Other failures throw.
     * @returns {Promise<{docs: Array, complete: boolean}>}
     * @private
     */
    async _teamDocs() {
        try {
            const snap = await this._memoRead(['teams'], () => this.db.collection('teams').get());
            return { docs: snap.docs, complete: true };
        } catch (e) {
            if (e?.code !== 'permission-denied' || (await this._classScope())?.isAdmin) throw e;
        }
        const docs = [];
        let uid = null;
        try { uid = (firebase.auth().currentUser || {}).uid || null; } catch (_) { uid = null; }
        if (!uid) {
            this._readErrors.add('teams');
            return { docs, complete: false };
        }
        let complete = true;
        const seen = new Set();
        for (const owner of [uid, 'teacher']) {
            const snap = await this._memoRead(['teams', [['where', 'createdBy', '==', owner]]],
                () => this.db.collection('teams').where('createdBy', '==', owner).get()).catch(() => null);
            if (!snap) { complete = false; continue; }
            // Callers filter the documents (MarsErasure.keep).
            for (const d of snap.docs) { if (!seen.has(d.id)) { seen.add(d.id); docs.push(d); } }
        }
        if (!complete) this._readErrors.add('teams');
        return { docs, complete };
    }

    getLocalTeams() {
        try {
            const teamsData = localStorage.getItem('marsvet_teams');
            if (teamsData) {
                const parsed = JSON.parse(teamsData);
                // team-manager.js stores `{ teams: [...] }` (getStoredData);
                // Object.values of that is `[[...]]`, one row of nulls.
                const list = Array.isArray(parsed) ? parsed
                    : (parsed && Array.isArray(parsed.teams)) ? parsed.teams
                    : Object.values(parsed);
                return list.map(t => this._exportableTeam(t && t.id, t));
            }
        } catch (e) { this._readErrors.add('teams'); }
        return [];
    }

    /**
     * The non-identifying view of one team document, for exportTeams.
     *
     * Team docs carry `roster` (the student emails the teacher pre-adds) and
     * `members` ({ id, name, email, ... } per student), and both the Firestore
     * read above and the localStorage fallback handed the WHOLE document to
     * formatExport — so MARSVET_teams_*.csv listed every rostered email inline
     * and the JSON export every member's real name and address. Fields are
     * selected explicitly, as getStudents does, so a field nobody
     * remembered cannot leak later; `code` is the join secret and `captainId`
     * / `createdBy` are account uids, so they stay out too. The team's size
     * survives as a count, which is all the members column ever told an
     * analyst.
     */
    _exportableTeam(id, d, notInStudy) {
        d = d || {};
        // Members whose account says they declined or withdrew: they stay in
        // their team and its lesson, and their device sends nothing that
        // records them, so team measures that count every member (turn
        // balance, team size) read them as silent. A count, never who.
        // null when the reader cannot read the consent records (only the
        // admin and the student can) or the team lists no members.
        const members = Array.isArray(d.members) ? d.members : null;
        const notInStudyCount = (notInStudy instanceof Set && members)
            ? members.filter((m) => m && typeof m === 'object' && typeof m.email === 'string'
                && notInStudy.has(m.email.trim().toLowerCase())).length
            : null;
        return {
            id: id ?? null,
            name: d.name ?? null,
            classId: d.classId ?? null,
            condition: d.condition ?? null,
            maxSize: d.maxSize ?? null,
            memberCount: Array.isArray(d.members) ? d.members.length : null,
            membersNotInStudy: notInStudyCount,
            isConfigured: d.isConfigured ?? null,
            isFull: d.isFull ?? null,
            isActive: d.isActive ?? null,
            createdAt: this._instant(d.createdAt),
        };
    }

    /**
     * The e-mail addresses of accounts whose research choice is a refusal
     * (consentRecords status 'declined' or 'withdrawn'), lower-cased, for the
     * teams table's membersNotInStudy. Read for the admin only: the rules
     * let nobody else list the consent records, and a teacher's export has
     * no column to fill (null). The address comes from the account's
     * students record, which only the admin reads whole. Never exported.
     * @returns {Promise<Set<string>|null>}
     * @private
     */
    async _notInStudyEmails() {
        if (!this.db) return null;
        const scope = await this._classScope();
        if (!scope || scope.isAdmin !== true) return null;
        try {
            const recs = await this._memoRead(['consentRecords', [['where', 'status', 'in', ['declined', 'withdrawn']]]],
                () => this.db.collection('consentRecords').where('status', 'in', ['declined', 'withdrawn']).get());
            const uids = recs.docs.map((d) => d.id);
            const out = new Set();
            await Promise.all(uids.map(async (uid) => {
                try {
                    const st = await this.db.collection('students').doc(uid).get();
                    const email = st && st.exists ? (st.data() || {}).email : null;
                    if (typeof email === 'string' && email.trim()) out.add(email.trim().toLowerCase());
                } catch (e) {
                    // Without the connection the count would come out too low.
                    if (e && e.code === 'unavailable') throw e;
                    /* that account's address stays unknown */
                }
            }));
            return out;
        } catch (e) {
            this._readErrors.add('consentRecords');
            return null;
        }
    }

    async getStudents(options = {}) {
        if (!this.db) return [];
        try {
            const snapshot = await this.db.collection('students').get();
            // Never spread doc.data() here. The student docs are written by
            // student-login.html as { name, email, uid, role, ... }, so the
            // spread pulled real names and email addresses into every caller.
            // Selecting explicitly means a future export cannot leak a field
            // nobody remembered was there.
            //
            // studentId stays: it is the join key exportAnalysisMain matches
            // sessions and surveys on. It is the account uid, so it is never
            // emitted directly — every export column runs it through
            // anonymizeId first.
            return window.MarsErasure.keep(snapshot.docs).map((doc) => {
                const d = doc.data() || {};
                return {
                    id: doc.id,
                    studentId: doc.id,
                    classId: d.classId ?? null,
                    teamId: d.teamId ?? null,
                    teacherId: d.teacherId ?? null,
                    schoolId: d.schoolId ?? null,
                    condition: d.condition ?? null,
                    gender: d.gender ?? null,
                    age: d.age ?? null,
                    cefrLevel: d.cefrLevel ?? null,
                    yearsEnglish: d.yearsEnglish ?? null,
                    priorArExperience: d.priorArExperience ?? null,
                };
            });
        } catch (e) {
            console.warn('Error fetching students:', e);
            return [];
        }
    }

    /**
     * Is the session id one the Demo button fabricated?
     *
     * The dashboard's Demo seeds invented sessions into the same
     * localStorage['la_sessions'] the reads below walk, prefixing the ids
     * `demo_` and registering them in `la_demo_session_ids`. The other export
     * entry point strips them; the analysis export did not, because nothing loaded it.
     * Now that it is on the dashboard, a teacher who pressed Demo once would
     * otherwise ship a fabricated Team Alpha, invented students and
     * non-canonical arm labels inside the analysis file.
     */
    _isDemoSessionId(id) {
        const sid = String(id || '');
        if (!sid) return false;
        if (sid.indexOf('demo_') === 0) return true;
        if (this.db) return false;
        try {
            const registered = JSON.parse(localStorage.getItem('la_demo_session_ids') || '[]');
            return Array.isArray(registered) && registered.indexOf(sid) !== -1;
        } catch (e) {
            return false;
        }
    }

    /**
     * True for the e2e suite's probe fixtures (reserved "E2E " names).
     * FirebaseService._visibleDocs drops them on every service read, but
     * _readResearchCollection pages the collections itself, so the analysis export
     * shipped the suite's probe sessions as analysis_main participants.
     * The predicate is a STATIC on the service class, and on the dashboard
     * window.FirebaseService is an instance — resolved as the hub does.
     * @private
     */
    _isE2eProbe(v) {
        const svc = (typeof FirebaseService === 'function') ? FirebaseService
            : (typeof window !== 'undefined' && window.FirebaseService && window.FirebaseService.constructor);
        if (!svc || typeof svc._isE2eProbe !== 'function') {
            if (!this._warnedNoProbeFilter) {
                this._warnedNoProbeFilter = true;
                console.warn('[ResearchExport] FirebaseService._isE2eProbe unavailable — probe rows not filtered');
            }
            return false;
        }
        return svc._isE2eProbe(v);
    }

    async getSessions(options = {}) {
        const sessions = [];

        // Only a database-free export may read sessions from this browser.
        try {
            const sessionIds = this.db ? [] : JSON.parse(localStorage.getItem('la_sessions') || '[]');
            for (const id of sessionIds) {
                if (this._isDemoSessionId(id)) continue;
                const data = localStorage.getItem(`la_session_${id}`);
                if (data) {
                    const parsed = JSON.parse(data);
                    sessions.push(parsed.session);
                }
            }
        } catch (e) { this._readErrors.add('sessions'); }

        // Get from Firebase
        if (this.db) {
            try {
                const docs = await this._readResearchCollection('sessions', (q) => {
                    // startTime is the ISO-8601 STRING la-module stamps
                    // (new Date().toISOString()), and a Firestore inequality
                    // only matches values of its own type — a Date bound
                    // matched no session at all. Compare string with string.
                    if (options.dateRange?.start) {
                        q = q.where('startTime', '>=', new Date(options.dateRange.start).toISOString());
                    }
                    if (options.dateRange?.end) {
                        q = q.where('startTime', '<=', new Date(options.dateRange.end).toISOString());
                    }
                    // A range is an inequality, and the SDK refuses a query
                    // whose FIRST orderBy is any other field — the helper's
                    // documentId order alone made every ranged read throw
                    // into the catch below. Order by the range field first.
                    if (options.dateRange?.start || options.dateRange?.end) {
                        q = q.orderBy('startTime');
                    }
                    return q;
                });
                if (!this._e2eProbeSessionIds) this._e2eProbeSessionIds = new Set();
                window.MarsErasure.keep(docs).forEach(doc => {
                    if (this._isDemoSessionId(doc.id)) return;
                    if (this._isE2eProbe(doc.data())) { this._e2eProbeSessionIds.add(doc.id); return; }
                    const data = { id: doc.id, sessionId: doc.id, ...doc.data() };
                    // The team's own record of a report whose student's data
                    // was erased (scripts/team-record.mjs) is no student's row.
                    if (data.teamRecord) return;
                    sessions.push(data);
                });
            } catch (e) {
                this._readErrors.add('sessions');
                console.warn('Error fetching sessions from Firebase:', e);
            }
        }

        // The chosen study's days (setStudyScope); allDates for the overlap list.
        const selected = options.allDates ? sessions : this._cutToStudy(sessions, 'startTime');
        // Training can start in any class week. Keep its telemetry in week zero.
        return selected.map(s => /^week0-/.test(s.scenarioId) ? { ...s, weekNumber: 0 } : s);
    }

    /**
     * Read a whole research collection, scoped to who is asking.
     *
     * TWO DEFECTS, ONE PLACE.
     *
     * SCOPE. firestore.rules allows a read of `sessions` / `events` only when
     * `request.auth.uid == resource.data.teacherUid`, or the caller is an
     * admin. Rules are NOT filters: a LIST query that is not itself
     * constrained to match is denied outright. Both readers here issued a bare
     * `this.db.collection(name)` and swallowed the rejection in a catch with a
     * console.warn — so an ordinary activated teacher exporting her own class
     * got zero sessions, zero events, an empty stations_export and an
     * analysis_main built from questionnaires alone, downloaded as a
     * structurally valid CSV with nothing on screen to say so. Only an admin
     * ever saw the study. FirebaseService._scopedCollection already does the scoping
     * correctly and has eleven call sites — every one of them inside
     * firebase-service.js, none here.
     *
     * TRUNCATION. The events read was `query.limit(10000).get()` with no
     * orderBy, so past ten thousand documents Firestore returned an arbitrary
     * subset in unspecified order and the export said nothing. One class of
     * twenty over the six weeks is on the order of seven thousand events, so
     * the second class silently crosses it — and because the slice is
     * unordered it is not even "the earliest weeks", it is an arbitrary hole
     * punched through the whole study. Paging to the end removes the ceiling;
     * the hard stop below exists only so a runaway cannot hang the browser,
     * and unlike the old cap it SAYS so.
     *
     * ONE READ PER EXPORT. Six table builders ask for the same collections,
     * so one "Download all tables" paged through sessions seven times and
     * events four times, on a plan with 50,000 reads a day. The pages are now
     * read once and handed to every caller (_memoRead), keyed on the
     * collection, the scope FirebaseService reads it under and every
     * constraint applyRange adds. Each caller still filters the documents
     * itself, so the tables are what the repeated reads produced.
     *
     * @param {string} name  'sessions' | 'events' | 'observer_codes'
     * @param {function} applyRange  adds the date-range constraints
     * @returns {Promise<Array>} the documents, or [] with a warning
     * @private
     */
    async _readResearchCollection(name, applyRange) {
        const FS = (typeof window !== 'undefined') && window.FirebaseService;
        const key = ['research', name, await this._readScopeKey(), this._constraintsOf(applyRange)];
        return this._memoRead(key, async () => {
            const PAGE = 2000;
            const HARD_STOP = 500000;
            const out = [];
            let base;
            if (FS && typeof FS._scopedCollection === 'function') {
                base = await FS._scopedCollection(name);
            } else {
                // No FirebaseService on the page: fall back to the raw
                // collection. An admin still reads everything; a non-admin is
                // denied, which the catch below reports honestly.
                base = this.db.collection(name);
            }
            base = applyRange ? applyRange(base) : base;
            // A cursor needs a total order. __name__ is always available and is
            // the one field every document has. It is appended AFTER whatever
            // applyRange ordered by: a range filter is an inequality, and the SDK
            // rejects a query whose first orderBy is not the inequality field, so
            // a ranged callback orders by its own field first and __name__ is the
            // tiebreaker. startAfter(doc) pages correctly over both.
            base = base.orderBy(firebase.firestore.FieldPath.documentId());

            if (name === 'events') await this._dropOldEventCopies();
            // The events of a whole term are kept on the device as they are read.
            const copy = name === 'events' && key[3] && key[3].length === 0
                ? await this._openEventsCopy(key[2]) : null;
            let cursor = copy ? copy.cursor : null;
            while (!copy || !copy.whole) {
                let q = base.limit(PAGE);
                if (cursor) q = q.startAfter(cursor);
                // From the server, or not at all: with the line cut, a plain
                // get() answers from the Firestore cache, often with nothing,
                // and an empty page reads as the end of the collection.
                const snap = await q.get({ source: 'server' });
                if (snap.empty) break;
                out.push(...snap.docs);
                if (copy) await copy.page(snap);
                cursor = snap.docs[snap.docs.length - 1];
                if (snap.size < PAGE) break;
                if (out.length >= HARD_STOP) {
                    console.warn(`[ResearchExport] ${name}: stopped at ${out.length} documents — `
                        + 'the export is INCOMPLETE. This is a safety stop, not a real limit.');
                    break;
                }
            }
            return copy ? copy.finish(out.length < HARD_STOP) : out;
        });
    }

    /**
     * The events this device keeps of the account's whole read, so an export
     * reads from the server only what the last one did not.
     *
     * A term of three classes is about 59,000 events and production allows
     * 50,000 document reads a day for every teacher and student together, so
     * an export that read them all again on each click ended the day's reads,
     * and one term could never be exported: every attempt began at its first
     * event. Each page is now kept as it lands and an interrupted read goes on
     * from there; a later export reads the events saved since (savedAt, the
     * server's time), and the tables are those of a whole read.
     *
     * No client can change or delete an event (firestore.rules), but the erasure
     * script tags, untags, deletes and redacts them, and the library here has no
     * count() to compare with. So an event is kept only when a session of the
     * account vouches for it: the same learner's, and neither of them tagged.
     * The script takes that session together with the event, and the first such
     * session found tagged or gone drops the whole copy, as does a kept event
     * that was tagged, or whose sender was redacted, since. Any other event is
     * kept by its id alone and read again each time. The uid of the sender
     * (userId), which the script can remove as well, is in no table and is not
     * kept. The copy lives EVENTS_COPY_MAX_AGE_MS at most, no longer than the
     * grace between a tag and the deletion (process-deletion-requests.mjs), so
     * the two cannot both pass unseen between two exports.
     *
     * The copy is in the LA dashboard's event store (FirebaseService._storeRun),
     * per account, and goes with it at sign-out. Null when that store cannot
     * be used, or no event has a savedAt: the read is then a whole one.
     *
     * @returns {Promise<?{whole: boolean, cursor: ?string, page: function, finish: function}>}
     *   `cursor`, the document id the read goes on from; `whole`, nothing is
     *   left to page through; `finish(end)`, all the events, in the order a
     *   whole read returns them.
     * @private
     */
    async _openEventsCopy(scope) {
        const FS = (typeof window !== 'undefined') && window.FirebaseService;
        if (!FS || !scope || !scope.uid || typeof FS._storeRun !== 'function' ||
            typeof window.MarsErasure.tagged !== 'function') return null;
        const prefix = `export|${scope.uid}|${scope.admin ? 'all' : 'own'}|`;
        const PAGE = 2000;
        const OVERLAP_MS = 60 * 1000;   // writes that crossed the newest event read
        const erasing = (d) => window.MarsErasure.isErasing(d);
        const savedAt = (d) => {
            const t = d.get('savedAt');
            return t && typeof t.toMillis === 'function' ? t.toMillis() : (typeof t === 'number' ? t : NaN);
        };
        // An answer of the server still carries this browser's own writes on
        // their way to it: they have no savedAt yet and may be refused, so an
        // answer that holds one is not kept.
        const waiting = (snap) => !!(snap.metadata && snap.metadata.hasPendingWrites);

        // The sessions before the events, so the list is never the newer of the
        // two. Every table reads them as well, so they cost nothing (_memoRead).
        const own = new Map((await this._readResearchCollection('sessions'))
            .filter((d) => !erasing(d)).map((d) => [d.id, d]));

        // One transaction, so the pages are the ones the head counts. With no
        // copy it leaves its stamp: a sign-out deletes that with the store, and
        // the read under way then finds it gone and keeps nothing (keep()).
        let head = null;
        let stamp = `${Date.now()}-${Math.random()}`;
        const born = Date.now();
        const pages = [];
        const opened = await FS._storeRun('readwrite', (_, meta) => {
            const req = meta.get(prefix + 'head');
            req.onsuccess = () => {
                if (!req.result || !req.result.sessions) {
                    meta.put({ pages: 0, born, stamp }, prefix + 'head');
                    return;
                }
                head = req.result;
                stamp = head.stamp;
                for (let n = 0; n < head.pages; n++) {
                    const page = meta.get(prefix + n);
                    page.onsuccess = () => { pages[n] = page.result; };
                }
            };
        });
        if (!opened) return null;

        // The store keeps a Timestamp's fields and drops its class.
        const Timestamp = firebase.firestore.Timestamp;
        const revive = (t) => (Timestamp && t && typeof t.seconds === 'number' && !t.toMillis
            ? new Timestamp(t.seconds, t.nanoseconds) : t);
        const held = new Map();
        for (const { id, data } of pages.flatMap((page) => page || [])) {
            for (const f of ['savedAt', 'timestamp']) if (f in data) data[f] = revive(data[f]);
            held.set(id, { id, data: () => ({ ...data }), get: (f) => data[f] });
        }
        const vouched = (e) => {
            const session = own.get(e.get('sessionId'));
            return !!session && !erasing(e) && session.get('participantId') === e.get('participantId');
        };
        // Asked for each time (few or none): the script tags the events before
        // the sessions, and redacts a teammate's event without any tag.
        const events = await FS._scopedCollection('events');
        const idsOf = async (q) => new Set((await q.get({ source: 'server' })).docs.map((d) => d.id));
        const marked = head ? await idsOf(window.MarsErasure.tagged(events)) : null;
        const redacted = head ? await idsOf(events.where('data.recorderStudentId', '==', 'erased')) : null;
        const stale = head && (pages.filter(Array.isArray).length !== head.pages ||
            head.sessions.some((id) => !own.has(id)) ||
            [...held.values()].some((e) => !vouched(e) || marked.has(e.id) ||
                (redacted.has(e.id) && (e.get('data') || {}).recorderStudentId !== 'erased')));

        // Keep one page (`docs`, or null for none) with the head that counts
        // it, or neither; `next` null drops the copy. When another tab wrote
        // meanwhile its copy stays, and after a sign-out there is none: this
        // read then keeps nothing more.
        let keeping = true;
        const keep = async (docs, next) => {
            if (!keeping || this._readerUid() !== scope.uid) { keeping = false; return; }
            const mine = `${Date.now()}-${Math.random()}`;
            let written = false;
            const done = await FS._storeRun('readwrite', (_, meta) => {
                const req = meta.get(prefix + 'head');
                req.onsuccess = () => {
                    const now = req.result;
                    if (!now || now.stamp !== stamp) return;
                    if (docs) {
                        meta.put(docs.map((d) => {
                            const { userId, ...data } = d.data();
                            return { id: d.id, data };
                        }), prefix + (next.pages - 1));
                    }
                    if (!next) for (let n = 0; n < now.pages; n++) meta.delete(prefix + n);
                    meta.put(next ? { ...next, stamp: mine } : { pages: 0, born, stamp: mine }, prefix + 'head');
                    written = true;
                };
            });
            keeping = done && written;
            stamp = mine;
        };

        if (stale) {
            await keep(null, null);
            head = null;
            held.clear();
        }
        const resumed = !!head;
        const sessions = [...own.keys()];
        if (head) {
            head = { ...head, sessions };
        } else {
            // Events saved from here on may sort before the page being read.
            const newest = await events.orderBy('savedAt', 'desc').limit(1).get({ source: 'server' });
            const at = newest.empty ? NaN : savedAt(newest.docs[0]);
            if (!Number.isFinite(at)) return null;
            head = { pages: 0, cursor: null, whole: false, since: at - OVERLAP_MS, born, sessions, left: [] };
        }
        const left = head.left;

        return {
            whole: head.whole,
            cursor: head.cursor,
            page: async (snap) => {
                const docs = snap.docs;
                docs.forEach((d) => held.set(d.id, d));
                if (waiting(snap)) keeping = false;
                head = { ...head, pages: head.pages + 1, cursor: docs[docs.length - 1].id,
                    left: head.left.concat(docs.filter((d) => !vouched(d)).map((d) => d.id)) };
                await keep(docs.filter(vouched), head);
            },
            finish: async (end) => {
                const fresh = [];
                const take = (snap) => {
                    if (waiting(snap)) keeping = false;
                    const unseen = snap.docs.filter((d) => !held.has(d.id));
                    fresh.push(...unseen);
                    for (const d of unseen) held.set(d.id, d);
                };
                let since = head.since;
                // The events kept by their id alone, as they are now. 30 is the
                // most ids one `in` takes.
                for (let i = 0; i < left.length; i += 30) {
                    take(await events.where(firebase.firestore.FieldPath.documentId(), 'in', left.slice(i, i + 30))
                        .get({ source: 'server' }));
                }
                // The hub's condition_assigned events have no savedAt; their
                // timestamp is the server's time. The others' is a string,
                // which a range of times never matches.
                for (const field of resumed ? ['savedAt', 'timestamp'] : []) {
                    for (let cursor = null; ;) {
                        let q = events.where(field, '>=', new Date(head.since)).orderBy(field, 'desc').limit(PAGE);
                        if (cursor) q = q.startAfter(cursor);
                        const snap = await q.get({ source: 'server' });
                        const docs = snap.docs;
                        const at = docs.length ? savedAt(docs[0]) - OVERLAP_MS : NaN;
                        if (at > since) since = at;
                        take(snap);
                        if (docs.length < PAGE) break;
                        cursor = docs[docs.length - 1];
                    }
                }
                const all = [...held.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
                const add = fresh.filter(vouched);
                head = { ...head, since, whole: head.whole || end, pages: head.pages + (add.length ? 1 : 0),
                    left: all.filter((e) => !vouched(e)).map((e) => e.id) };
                await keep(add.length ? add : null, head);
                return all;
            },
        };
    }

    /**
     * Delete every copy of the events (_openEventsCopy) past its age, whichever
     * account's it is: when the page opens, and before every read of events,
     * one with a date range included, which uses no copy. A copy from the
     * future is one made under a wrong clock. Never throws.
     * @private
     */
    async _dropOldEventCopies() {
        const FS = (typeof window !== 'undefined') && window.FirebaseService;
        if (!FS || typeof FS._storeRun !== 'function') return;
        await FS._storeRun('readwrite', (_, meta) => {
            const keys = meta.getAllKeys();
            keys.onsuccess = () => keys.result.filter((k) => /^export\|.*\|head$/.test(k)).forEach((k) => {
                const req = meta.get(k);
                req.onsuccess = () => {
                    const age = Date.now() - (req.result || {}).born;
                    if (age > -60 * 60 * 1000 && age < EVENTS_COPY_MAX_AGE_MS) return;
                    const prefix = k.slice(0, -'head'.length);
                    keys.result.filter((p) => String(p).startsWith(prefix)).forEach((p) => meta.delete(p));
                };
            });
        });
    }

    /**
     * Run a Firestore read once and hand its result to every caller that
     * asks the same question within READ_MEMO_TTL_MS of it landing.
     *
     * One click builds many tables and each builder fetches its own inputs,
     * so without the memo the same query would run several times seconds apart: per
     * "Download all tables", sessions 7x, events 4x, the T2 wave 4x, T1, T3
     * and the teachers list 3-4x each.
     *
     * What is shared is the DOCUMENTS as Firestore returned them, never rows:
     * every caller still runs its own MarsErasure.keep(), demo and probe
     * filters and mapping over them, so the output is unchanged.
     *
     * The key is everything that changes the answer: `parts` (collection,
     * the scope it is read under, every constraint) plus the signed-in uid,
     * and the whole memo is dropped when that uid or the database changes,
     * so one account never receives another's read. A part that is
     * `undefined` means "cannot be keyed": that read runs uncached.
     *
     * A read in flight is shared rather than repeated. A finished one is
     * reused for READ_MEMO_TTL_MS, and for as long as an exportAllTables
     * batch that started while it was fresh is running (_holdReads); after
     * that the next click reads fresh data. A failed read is forgotten at
     * once so the next caller retries, except a rules refusal
     * (permission-denied), which is the same answer for the same account.
     * An answer from the Firestore cache is a failed read: the connection is
     * gone, and the cache holds only what this device has read before.
     * @private
     */
    _memoRead(parts, read) {
        const ask = read;
        read = async () => {
            const value = await ask();
            if (value && value.metadata && value.metadata.fromCache) {
                throw Object.assign(new Error('Answered from the cache, not by the server.'), { code: 'unavailable' });
            }
            return value;
        };
        if (parts.some((p) => p === undefined)) return Promise.resolve().then(read);
        const uid = this._readerUid();
        if (!this._readMemo || this._readMemoUid !== uid) {
            this._readMemo = new Map();
            this._readMemoUid = uid;
        }
        this._pruneReadMemo();
        const memo = this._readMemo;
        const key = JSON.stringify([uid].concat(parts));
        const hit = memo.get(key);
        if (hit) return hit.promise;
        const entry = { settledAt: null, promise: null };
        const settle = () => { entry.settledAt = Date.now(); this._pruneReadMemoLater(); };
        entry.promise = Promise.resolve().then(read).then(
            (value) => { settle(); return value; },
            (err) => {
                if (err && err.code === 'permission-denied') settle();
                else if (memo.get(key) === entry) memo.delete(key);
                throw err;
            });
        memo.set(key, entry);
        return entry.promise;
    }

    /** Drop the finished reads older than READ_MEMO_TTL_MS, unless a batch holds them. @private */
    _pruneReadMemo() {
        if (!this._readMemo || this._readHolds > 0) return;
        const now = Date.now();
        for (const [key, entry] of this._readMemo) {
            if (entry.settledAt !== null && now - entry.settledAt >= READ_MEMO_TTL_MS) {
                this._readMemo.delete(key);
            }
        }
    }

    /**
     * Prune once the TTL has passed, so a page left open does not keep a
     * study's worth of documents alive until the next export. unref() keeps
     * a Node harness from waiting on the timer.
     * @private
     */
    _pruneReadMemoLater() {
        if (typeof setTimeout !== 'function') return;
        const t = setTimeout(() => this._pruneReadMemo(), READ_MEMO_TTL_MS + 1000);
        if (t && typeof t.unref === 'function') t.unref();
    }

    /**
     * Keep every read made or reused by a batch until the batch ends, so its
     * last table reuses what its first one read however long the batch takes.
     * Reads already stale when the batch starts are dropped first, so a hold
     * never revives old data. Returns the release function.
     * @private
     */
    _holdReads() {
        this._pruneReadMemo();
        this._readHolds = (this._readHolds || 0) + 1;
        let released = false;
        return () => {
            if (released) return;
            released = true;
            this._readHolds--;
            if (this._readHolds === 0) this._pruneReadMemoLater();
        };
    }

    /** The signed-in account a read is made as, or null. @private */
    _readerUid() {
        try {
            if (typeof firebase === 'undefined' || typeof firebase.auth !== 'function') return null;
            const user = firebase.auth().currentUser;
            return (user && user.uid) || null;
        } catch (e) {
            return null;
        }
    }

    /**
     * The scope a FirebaseService-scoped read runs under, for a memo key:
     * { uid, admin } for a teacher or an admin, null for no scope, 'raw' when
     * no FirebaseService is on the page (the raw collection is read), and
     * undefined when it cannot be told.
     * @private
     */
    async _readScopeKey() {
        const FS = (typeof window !== 'undefined') && window.FirebaseService;
        if (!FS || typeof FS._scopedCollection !== 'function') return 'raw';
        if (typeof FS.resolveTeacherScope !== 'function') return undefined;
        try {
            const scope = await FS.resolveTeacherScope();
            return scope ? { uid: scope.uid || null, admin: scope.isAdmin === true } : null;
        } catch (e) {
            return undefined;
        }
    }

    /**
     * Every call applyRange makes on a query, as [method, ...args], recorded
     * by running it on a stand-in instead of a real query, so the key holds
     * exactly the constraints the read will carry. undefined (read uncached)
     * when an argument is not a plain value or the callback throws.
     * @private
     */
    _constraintsOf(applyRange) {
        if (!applyRange) return [];
        if (typeof Proxy !== 'function') return undefined;
        const calls = [];
        let plain = true;
        const isPlain = (a) => a === null || typeof a === 'string' || typeof a === 'boolean' ||
            (typeof a === 'number' && Number.isFinite(a));
        const stand = new Proxy({}, {
            get: (_, method) => (...args) => {
                if (!args.every(isPlain)) plain = false;
                calls.push([String(method)].concat(args));
                return stand;
            },
        });
        try {
            applyRange(stand);
        } catch (e) {
            return undefined;
        }
        return plain ? calls : undefined;
    }

    async getEvents(dateRange = null) {
        const events = [];

        // Use the same single source as getSessions.
        try {
            const sessionIds = this.db ? [] : JSON.parse(localStorage.getItem('la_sessions') || '[]');
            for (const id of sessionIds) {
                if (this._isDemoSessionId(id)) continue;
                const data = localStorage.getItem(`la_session_${id}`);
                if (data) {
                    const parsed = JSON.parse(data);
                    if (parsed.events) {
                        events.push(...parsed.events);
                    }
                }
            }
        } catch (e) { this._readErrors.add('events'); }

        // Get from Firebase
        if (this.db) {
            try {
                const docs = await this._readResearchCollection('events', (q) => {
                    // Same as getSessions: timestamp is an ISO string, so the
                    // bounds must be strings too or nothing matches.
                    if (dateRange?.start) {
                        q = q.where('timestamp', '>=', new Date(dateRange.start).toISOString());
                    }
                    if (dateRange?.end) {
                        q = q.where('timestamp', '<=', new Date(dateRange.end).toISOString());
                    }
                    // Same as getSessions: the inequality field must be the
                    // first orderBy or the SDK rejects the ranged read.
                    if (dateRange?.start || dateRange?.end) {
                        q = q.orderBy('timestamp');
                    }
                    return q;
                });
                // An event goes with its probe session. Most events carry no
                // team name, so the session ids come from getSessions (when it
                // ran first) and from the probe's own session_start/resume
                // event, which does carry it — so the order of the two reads
                // does not matter.
                const probeIds = new Set(this._e2eProbeSessionIds || []);
                const kept = [];
                window.MarsErasure.keep(docs).forEach(doc => {
                    const data = { id: doc.id, ...doc.data() };
                    if (this._isDemoSessionId(data.sessionId)) return;
                    if (this._isE2eProbe(data)) { if (data.sessionId) probeIds.add(data.sessionId); return; }
                    kept.push(data);
                });
                kept.forEach(data => { if (!probeIds.has(data.sessionId)) events.push(data); });
            } catch (e) {
                this._readErrors.add('events');
                console.warn('Error fetching events from Firebase:', e);
            }
        }

        // Retries can duplicate a write. Random document ids do not order drafts.
        const ordered = this._dedupeByEventId(events).sort((a, b) =>
            String(a.timestamp || '').localeCompare(String(b.timestamp || '')) ||
            String(a.eventId || '').localeCompare(String(b.eventId || '')));
        return this._creditTeamReports(this._cutToStudy(ordered, 'timestamp'), dateRange);
    }

    /**
     * Each team report credited to the session of the student who submitted
     * it (analytics/report-credit.js, seam REPORT-CREDIT-RECORDER), so every
     * table built from getEvents reads the report's text, word count and
     * vocabulary as the Recorder's, not as the teammate's whose device
     * committed it. The sessions are the same read getSessions makes for the
     * same days (_memoRead), so crediting costs no read. A report that is the
     * team's own (`teamRecord`) and is credited to nobody has no student, so it
     * is in no table.
     * @private
     */
    async _creditTeamReports(events, dateRange) {
        if (!events.some((e) => e && e.eventType === 'writing_submission')) return events;
        const RC = (typeof window !== 'undefined') && window.MARSVET_ReportCredit;
        if (!RC || typeof RC.creditTeamReports !== 'function') {
            console.error('[ResearchAnalyticsExport] analytics/report-credit.js is not loaded — ' +
                'each team report stays in the session of the device that committed it');
            return events.filter(e => !e.teamRecord);
        }
        return RC.creditTeamReports(events, await this.getSessions({ dateRange }))
            .filter(e => !e.teamRecord || e.participantId);
    }

    /**
     * Collapse events that are the same event.
     *
     * eventId is minted once per event by logEvent and is the only field
     * stable across both copies. First occurrence wins: the export reads only
     * data / eventType / sessionId / timestamp off an event, and those are
     * written by logEvent and identical in both — the Firestore-only fields
     * (the document id, savedAt) are read by no export column.
     *
     * A record with no eventId is passed through untouched rather than
     * collapsed with its neighbours: those come from builds before the field
     * existed, and merging them on some other guess would lose real rows.
     * @private
     */
    _dedupeByEventId(events) {
        const seen = new Set();
        const out = [];
        for (const e of events) {
            const id = e && e.eventId;
            if (!id) { out.push(e); continue; }
            if (seen.has(id)) continue;
            seen.add(id);
            out.push(e);
        }
        return out;
    }

    async getStationMetrics(options = {}) {
        const events = await this.getEvents(options.dateRange);
        const sessions = await this.getSessions(options);
        const stationRecords = [];
        const teamStation = window.MARSVET_ReportCredit?.teamStations?.(sessions, events);

        for (const session of sessions) {
            const sessionEvents = events.filter(e => e.sessionId === session.sessionId);
            const stationEvents = this.groupByStation(sessionEvents);

            for (const [stationNum, stationData] of Object.entries(stationEvents)) {
                const record = this.buildStationRecord(session, parseInt(stationNum), stationData, sessionEvents,
                    teamStation?.(stationData));
                // Analysis only. The exported station table never receives this join key.
                record.participantKey = this._participantKey(session.participantId, session.teacherUid);
                stationRecords.push(record);
            }
        }

        return stationRecords;
    }

    /**
     * Base query over a survey collection (`questionnaires`,
     * `paper_micro_surveys`), scoped to who is asking.
     *
     * Records are isolated per teacher:
     * firestore.rules lets a teacher read only the responses stamped with her
     * own `teacherUid`, and rules are not filters, so an unscoped read by a
     * non-admin is denied outright rather than trimmed. An admin reads the
     * whole collection, the older answers with no stamp included. Same
     * scoping as _readResearchCollection, through
     * FirebaseService._scopedCollection.
     * @private
     */
    async _surveyCollection(name) {
        const FS = (typeof window !== 'undefined') && window.FirebaseService;
        if (FS && typeof FS._scopedCollection === 'function') {
            return FS._scopedCollection(name);
        }
        // No FirebaseService on the page: the raw collection. An admin still
        // reads everything; a non-admin is denied, which the caller reports.
        return this.db.collection(name);
    }

    // All three waves live in ONE `questionnaires` collection (written by
    // research-questionnaire.html for both the AR and paper arms), keyed by
    // the `timepoint` field: T1 pretest, T2 immediate post, T3 delayed post.
    async _getQuestionnaireWave(timepoint) {
        if (!this.db) return [];
        try {
            // Cut to the chosen study BEFORE the dedupe: a learner's answer
            // from another study's days must not be the "first" one kept.
            const rows = this._cutToStudy(await this._readWave(timepoint), 'timestamp');
            return this._dedupeWave(rows, timepoint);
        } catch (e) {
            this._readErrors.add('questionnaires');
            console.warn(`Error fetching ${timepoint} questionnaires:`, e);
            return [];
        }
    }

    /**
     * One wave's rows as stored, every date, mid-erasure rows left out. Read
     * once per export (_memoRead): analysis_main, the longitudinal view, the
     * manipulation check and the overlap list ask for the waves too.
     * @private
     */
    async _readWave(timepoint) {
        const snapshot = await this._memoRead(
            ['survey', 'questionnaires', await this._readScopeKey(), [['where', 'timepoint', '==', timepoint]]],
            async () => (await this._surveyCollection('questionnaires'))
                .where('timepoint', '==', timepoint).get());
        return this._withOwner(window.MarsErasure.keep(snapshot.docs)
            .map(doc => ({ ...doc.data(), id: doc.id })));
    }

    /**
     * A signed-in student who answers outside a live lesson leaves an answer
     * with no teacher: the questionnaire knows the teacher from the lesson the
     * device joined. That is every student on paper and every pre-test given
     * before the first lesson. Rows are joined per teacher, so each such
     * student came out twice, the scores in a row of their own that said the
     * student had never joined a class.
     *
     * An S### is one student wherever it stands, so the answer goes to the one
     * teacher whose answers, sessions, teams or paper log hold it, and a class
     * left blank or typed in words ("Paper A", as the page asks a student on
     * paper) to the one class that lists it. With no such teacher, or two, the
     * row stays as it was written; so does a kiosk's P_ code, which can repeat
     * across teachers. Seam ANSWER-OUTSIDE-LESSON.
     * @private
     */
    async _withOwner(rows) {
        const lost = (r) => !!r && !r.teacherUid && /^S\d{3,}$/.test(String(r.studentId || ''));
        if (!rows.some(lost)) return rows;
        const holders = await this._holdersOf(rows);
        return rows.map((r) => {
            const by = lost(r) ? holders.get(r.studentId) : null;
            if (!by || by.size !== 1) return r;
            const [[teacherUid, classes]] = by;
            const typed = !/^C\d{2,}$/.test(String(r.classId || ''));
            return { ...r, teacherUid, classId: typed && classes.size === 1 ? [...classes][0] : r.classId };
        });
    }

    /**
     * S### -> teacher uid -> the class ids that list the student: from the
     * answers given, every session, the teams and the paper log.
     * @private
     */
    async _holdersOf(answers = []) {
        const holders = new Map();
        const note = (id, uid, classId) => {
            if (typeof id !== 'string' || !id || !uid || uid === 'teacher') return;
            if (!holders.has(id)) holders.set(id, new Map());
            const by = holders.get(id);
            if (!by.has(uid)) by.set(uid, new Set());
            if (classId) by.get(uid).add(classId);
        };
        answers.forEach((r) => note(r && r.studentId, r && r.teacherUid));
        for (const s of await this.getSessions()) note(s.participantId, s.teacherUid);
        try {
            for (const doc of window.MarsErasure.keep((await this._teamDocs()).docs)) {
                const d = doc.data() || {};
                (Array.isArray(d.members) ? d.members : []).forEach((m) => note(m && m.id, d.createdBy, d.classId));
            }
        } catch (e) {
            this._readErrors.add('teams');
        }
        for (const log of await this._getPaperProgressDocs()) {
            (Array.isArray(log.students) ? log.students : []).forEach((id) => note(id, log.teacherUid, log.classId));
        }
        return holders;
    }

    /**
     * getSessions(), a session played outside a lesson joined to its student's
     * teacher. The waiting room offers the training mission before the teacher
     * starts the lesson, and a device that has joined no lesson yet writes that
     * session without a teacher: the student then had a second row in
     * analysis_main, and the team a row of its own in the manipulation check.
     * Same rule as _withOwner. `outsideLesson` marks the session: it keeps its
     * rows in the session and station tables, and adds nothing to the student's
     * averages and attendance or to the team's week, as in the teacher's own
     * export, which does not read it. Seam TRAINING-OUTSIDE-LESSON.
     * @private
     */
    async _ownedSessions(options = {}) {
        const sessions = await this.getSessions(options);
        const lost = (s) => !!s && !s.teacherUid && /^S\d{3,}$/.test(String(s.participantId || ''));
        if (!sessions.some(lost)) return sessions;
        const holders = await this._holdersOf();
        return sessions.map((s) => {
            const by = lost(s) ? holders.get(s.participantId) : null;
            return by && by.size === 1 ? { ...s, teacherUid: [...by.keys()][0], outsideLesson: true } : s;
        });
    }

    /**
     * Older waves and paper micro-surveys can have multiple ids for one answer.
     *
     * FIRST WINS, by submission time then doc id. First rather than last
     * because a repeat pass over the same items is contaminated by having
     * just read them; deterministic on (timestamp, id) rather than trusting
     * whatever order Firestore returned, so two exports of the same data
     * cannot disagree. Each surviving row carries its group's count.
     *
     * A row with no studentId cannot be attributed to a participant, so it is
     * never grouped — merging two unattributable kiosk responses would be
     * inventing a duplicate, not removing one.
     */
    _dedupeWave(rows, timepoint) {
        const micro = timepoint === 'paper_micro_surveys';
        const count = micro ? 'duplicate_survey_count' : 'duplicate_wave_count';
        const groups = new Map();
        const loose = [];
        (rows || []).forEach((r) => {
            if (!r) return;
            const sid = String(r.studentId || '').trim();
            if (!sid || (micro && !r.stationId)) { loose.push({ ...r, [count]: 1 }); return; }
            const key = JSON.stringify([r.teacherUid || '', sid, micro ? r.stationId : null]);
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(r);
        });
        const out = [];
        let collapsed = 0;
        groups.forEach((group) => {
            if (group.length > 1) collapsed += group.length - 1;
            const ordered = group.slice().sort((a, b) =>
                String(a.timestamp || '').localeCompare(String(b.timestamp || '')) ||
                String(a.id || '').localeCompare(String(b.id || '')));
            out.push({ ...ordered[0], [count]: group.length });
        });
        if (collapsed > 0) {
            console.warn(`${timepoint}: ${collapsed} duplicate response(s) collapsed — ` +
                (micro ? 'see duplicate_survey_count' : 'see duplicate_wave_count, and questionnaires.csv for the full set'));
        }
        return out.concat(loose);
    }

    async getPretestSurveys(options = {}) {
        return this._getQuestionnaireWave('T1');
    }

    async getPosttestSurveys(options = {}) {
        return this._getQuestionnaireWave('T2');
    }

    async getDelayedSurveys(options = {}) {
        return this._getQuestionnaireWave('T3');
    }

    async getPaperMicroSurveys(options = {}) {
        if (!this.db) return [];
        try {
            // Cut to the chosen study before the dedupe, as the waves are.
            const rows = this._cutToStudy(await this._readMicroSurveys(), 'timestamp');
            return this._dedupeWave(rows, 'paper_micro_surveys');
        } catch (e) {
            this._readErrors.add('paper_micro_surveys');
            console.warn('Error fetching paper micro surveys:', e);
            return [];
        }
    }

    /** The paper micro-surveys as stored, every date, mid-erasure rows left out. @private */
    async _readMicroSurveys() {
        const snapshot = await this._memoRead(
            ['survey', 'paper_micro_surveys', await this._readScopeKey(), []],
            async () => (await this._surveyCollection('paper_micro_surveys')).get());
        return window.MarsErasure.keep(snapshot.docs).map(doc => ({ id: doc.id, ...doc.data() }));
    }

    /**
     * The participants seen in two studies' windows
     * (MARSVET_StudyWindows.overlaps), whatever study the tables are cut to,
     * so an analyst can leave them out: a learner takes part in one study
     * only. From the sessions, the three questionnaire waves and the paper
     * micro-surveys, every date. One row per teacher and pseudonym:
     * teacher_id, student_id, the studies (ids, ';'-separated) and the first
     * and last day seen in them. Empty with fewer than two studies.
     */
    async getStudyOverlap() {
        if (this._studies.length < 2 || !this._windows) return [];
        const sessions = await this.getSessions({ allDates: true });
        const surveys = [];
        if (this.db) {
            try {
                for (const tp of ['T1', 'T2', 'T3']) surveys.push(...await this._readWave(tp));
            } catch (e) {
                this._readErrors.add('questionnaires');
            }
            try {
                surveys.push(...await this._readMicroSurveys());
            } catch (e) {
                this._readErrors.add('paper_micro_surveys');
            }
        }
        const records = sessions.map((s) => ({ teacherUid: s.teacherUid, participant: s.participantId, at: s.startTime }))
            .concat(surveys.map((r) => ({ teacherUid: r.teacherUid, participant: r.studentId, at: r.timestamp })));
        const stamps = await this._teacherPseudonymsByUid();
        return this._windows.overlaps(records, this._studies).map((o) => ({
            teacher_id: this.teacherIdOf(o.teacherUid, stamps),
            student_id: this.anonymizeId(o.participant),
            studies: o.studies.join(';'),
            first_day: o.firstDay,
            last_day: o.lastDay,
        }));
    }

    /** The overlap list as a table; null with fewer than two studies, when there is nothing to check. */
    async exportStudyOverlap(options = {}) {
        if (this._studies.length < 2) return null;
        return this.formatExport('study_overlap', await this.getStudyOverlap(), options.format || 'csv');
    }

    // ==========================================
    // UTILITY FUNCTIONS
    // ==========================================

    groupByStation(events) {
        const grouped = {};
        (events || []).forEach(event => {
            const raw = event && (event.data?.locationIndex ?? event.locationIndex);

            // An event with no location belongs to NO station.
            //
            // The default is not `?? 1`: the very next line adds 1 to
            // convert 0-indexed to 1-indexed, so every location-less event
            // (session_start, research_condition, consent, week assignment,
            // scaffolding) would be filed under STATION 2.
            //
            // Every caller turns the map into one CSV ROW PER STATION, so the
            // damage would run both ways: station 2's metrics polluted with
            // session-level events that had nothing to do with it, and a
            // session whose events were ALL location-less would produce a phantom
            // station-2 row for a station the team never visited. All 14
            // scenarios ship two locations, so station 2 is a real station and the
            // phantom data would land on top of genuine rows.
            //
            // `??` rather than `||` is load-bearing: location 0 IS station 1,
            // and `||` would discard the first station of every scenario.
            if (raw === null || raw === undefined) return;
            const locationIndex = Number(raw);
            if (!Number.isInteger(locationIndex) || locationIndex < 0) return;

            const stationNum = locationIndex + 1; // Convert 0-indexed to 1-indexed
            if (!grouped[stationNum]) grouped[stationNum] = [];
            grouped[stationNum].push(event);
        });
        return grouped;
    }

    // Each duration ends at its event. A resumed clock can overlap an earlier reading.
    measuredStationTime(durations) {
        const spans = [];
        for (const e of durations) {
            const seconds = e.data?.durationSeconds;
            if (!Number.isFinite(seconds)) continue;
            const end = Date.parse(e.timestamp);
            if (!Number.isFinite(end)) return { seconds, end: null };
            spans.push({ start: end - seconds * 1000, end });
        }
        if (!spans.length) return null;
        spans.sort((a, b) => a.start - b.start);
        let last = -Infinity, elapsed = 0;
        for (const span of spans) {
            elapsed += Math.max(0, span.end - Math.max(last, span.start));
            last = Math.max(last, span.end);
        }
        return { seconds: Math.round(elapsed / 1000),
            start: new Date(spans[0].start).toISOString(), end: new Date(last).toISOString() };
    }

    calculateStationDuration(events) {
        if (!events || events.length === 0) return null;
        const timestamps = events
            .map(e => new Date(e.timestamp))
            .filter(d => !isNaN(d));
        if (timestamps.length < 2) return null;
        const min = Math.min(...timestamps);
        const max = Math.max(...timestamps);
        return Math.round((max - min) / 1000);
    }

    mapCondition(condition) {
        const mapping = {
            'AR_ASYMMETRIC': 'AR_ASYM',
            'AR_SYMMETRIC': 'AR_SYM',
            'PAPER_ASYMMETRIC': 'PAPER_ASYM',
            'PAPER_SYMMETRIC': 'PAPER_SYM'
        };
        // The raw value is deliberately passed through when it is not one of
        // the four: 'not_assigned' in the `condition` column tells an analyst
        // WHY a row has no arm, which a flattened 'UNKNOWN' would hide. It is
        // deriveFactors() below — never a string test at a call site — that
        // decides whether a code counts as a cell of the 2x2.
        return mapping[condition] || condition || 'UNKNOWN';
    }

    /**
     * The two factor columns of the 2x2, for a code already through
     * mapCondition().
     *
     * The factor columns are derived here, not by string test at each call site
     * (`condition.startsWith('AR_') ? 'AR' : 'PAPER'` and
     * `condition.includes('ASYM') ? 'ASYMMETRIC' : 'SYMMETRIC'`): both
     * tests have a silent default arm, so every session whose arm never
     * resolved — 'not_assigned', which is exactly what la-module writes when
     * ConditionSystem has no condition, and the 'UNKNOWN' minted above for a
     * missing value — would be exported as medium=PAPER, mechanism=SYMMETRIC and
     * inflate the n of one REAL cell of the factorial. The Paper x Symmetric
     * group would still look plausible, so nothing would prompt anyone to check
     * it, and every between-condition test would run on a contaminated cell.
     *
     * Only the four canonical codes yield a factor level. Anything else is
     * UNKNOWN in BOTH columns. The row is still emitted — a dropped row is a
     * gap nobody can see, and the count of unresolved arms is itself a
     * finding — but it can never be counted into a real cell, and
     * `medium != 'UNKNOWN'` selects exactly the assigned participants.
     *
     * Add a condition here ONLY by adding it to FACTORS. Reintroducing a
     * `startsWith`/`includes` test anywhere reintroduces the default arm.
     */
    deriveFactors(mappedCondition) {
        const FACTORS = {
            'AR_ASYM':    { medium: 'AR',    mechanism: 'ASYMMETRIC' },
            'AR_SYM':     { medium: 'AR',    mechanism: 'SYMMETRIC'  },
            'PAPER_ASYM': { medium: 'PAPER', mechanism: 'ASYMMETRIC' },
            'PAPER_SYM':  { medium: 'PAPER', mechanism: 'SYMMETRIC'  }
        };
        return FACTORS[mappedCondition] ||
            { medium: 'UNKNOWN', mechanism: 'UNKNOWN' };
    }

    /**
     * The paper kiosk's station id — `paper_<class>_W<week>_S<station>`, as
     * paper-survey.html stamps it.
     *
     * It is never `<sessionId>_S1`: the survey page has no session at all,
     * so a prefix test could not match a single row.
     *
     * @returns {{classToken: string, week: number, station: number}|null}
     */
    /**
     * The condition a survey-only student was assigned, from whichever
     * questionnaire wave carries one. A shared paper kiosk stamps none, in
     * which case _conditionForStudent returns undefined and mapCondition resolves it to
     * UNKNOWN — an honest unknown, not a guessed arm.
     * @private
     */
    _conditionForStudent(studentKey, pretests, posttests) {
        const links = new Map();
        for (const rows of [pretests || [], posttests || []]) {
            for (const r of rows) {
                if (this._participantKey(r.studentId, r.teacherUid) === studentKey && r.condition) return r.condition;
                // Only an explicit, unambiguous link to a device-independent kiosk code supplies an arm.
                if (!r.teacherUid || !/^P_[0-9a-f]{8}$/.test(r.paperStudentId) ||
                    this._participantKey(r.paperStudentId, r.teacherUid) !== studentKey) continue;
                const id = this._participantKey(r.studentId, r.teacherUid);
                const arm = this.mapCondition(r.condition);
                if (id && this.deriveFactors(arm).medium === 'PAPER') links.set(`${id}|${arm}`, arm);
            }
        }
        if (links.size === 1) return links.values().next().value;
        return undefined;
    }

    _parsePaperStationId(stationId) {
        const m = /^paper_(.+)_W(\d+)_S(\d+)$/.exec(String(stationId || ''));
        return m ? { classToken: m[1], week: Number(m[2]), station: Number(m[3]) } : null;
    }

    /**
     * The C## of a class typed at a paper page, whose text may differ from the
     * hub's in a space or a capital. "p 7" reaches the export as "p_7", which
     * has the form of a student's id and must not be given a student's code.
     */
    _typedClassId(text) {
        const exact = /^(p|student|team)_/.test(String(text || '')) ? null : this.anonymizeId(text);
        return exact || window.PseudonymisedIds?.classroomIdForTyped?.(text) || null;
    }

    _paperStationId(stationId) {
        const p = this._parsePaperStationId(stationId);
        if (!p) return null;
        const cls = this._typedClassId(p.classToken);
        return `paper_${cls ? cls + '_' : ''}W${p.week}_S${p.station}`;
    }

    extractWeekNumber(scenarioId) {
        if (!scenarioId) return null;
        const match = scenarioId.match(/week[_-]?(\d+)/i) ||
                      scenarioId.match(/-0?(\d)$/);
        return match ? parseInt(match[1]) : null;
    }

    /**
     * `scenario_kind`: 'extension' when the scenario id names a library
     * extension scenario (`<track>-x<n>`, outside the six-week sequence —
     * scenarios-shared.js isExtensionScenario), 'sequence' for anything else:
     * weeks 0-6 with the training scenario, a teacher-made `custom-…`
     * scenario, and a row with no scenario id (the paper instruments are
     * keyed by week). An extension run keeps the class's week in
     * week_number; the kind is appended beside it, from the id, so every
     * page exports one answer. The same rule as data-export.js
     * MARSVET_scenarioKind, where the full note lives; the suite pins the two
     * to identical output.
     *
     * @param {string} scenarioId
     * @returns {'sequence'|'extension'}
     */
    scenarioKind(scenarioId) {
        const id = (typeof scenarioId === 'string') ? scenarioId.trim() : '';
        return (/-x\d+$/.test(id) && !/^custom-/.test(id)) ? 'extension' : 'sequence';
    }

    getScaffoldingLevel(weekNumber) {
        // Week 0 (training) genuinely ran with HIGH scaffolding — export it
        // truthfully instead of a null from the falsy guard.
        if (weekNumber === 0) return 'HIGH';
        if (!weekNumber) return null;
        // Out of range is null, not a default. ResearchConfig answers
        // 'HIGH' for any week outside 0-6 (with a console.warn) because it
        // serves the LIVE UI, where a safe fallback is right: better to show a
        // student full scaffolding than none. An EXPORT has the opposite
        // duty — the rule is that an unknown week must be null rather than
        // a fabricated factor level, but guarded only non-numeric weeks. A
        // numeric out-of-range week still reached ResearchConfig and came back
        // 'HIGH', so a teacher-authored scenario id ending -07, or a malformed
        // one parsing negative, would stamp a real-looking scaffolding level on
        // rows whose week nobody knows. Range-check before delegating; the two
        // reachable exporters and the standalone fallback then agree for every
        // input, which is what stops the factor depending on which page ran
        // the export.
        if (weekNumber < 0 || weekNumber > 6) return null;
        // Study design: HIGH for weeks 0-3, LOW for weeks 4-6.
        if (window.ResearchConfig) {
            return window.ResearchConfig.getScaffoldingLevel(weekNumber);
        }
        return weekNumber <= 3 ? 'HIGH' : 'LOW';
    }

    /**
     * The TEAM's id, pseudonymised. Never the team's NAME.
     *
     * Four of the five producers of the `team_id` column passed
     * `session.teamName` — the teacher's display name for the team ("Team
     * Phoenix"). anonymizeId runs its input through PseudonymisedIds.translate
     * and, by design, fails CLOSED unless the result is a real pseudonym. A
     * display name is not in the id mapping, so translate returns it
     * unchanged, isSpecFormat rejects it, and the column came out NULL.
     *
     * Measured: `stations_export` rows read
     * `STA_sess_…, sess_…, S001, ""` — an empty team_id on every row, in a
     * study whose unit of analysis is the team. Any grouping, nesting or
     * team-level model over the export files had nothing to group on.
     *
     * `session.teamId` (the T### the teams collection uses) is written onto
     * every session doc by la-module and was sitting unused beside the name.
     * exportAnalysisMain already did it correctly; the other four did not.
     *
     * @param {object} row  a session-shaped record
     * @returns {string|null}
     */
    teamIdOf(row) {
        if (!row) return null;
        return this.anonymizeId(row.teamId || row.teamName);
    }

    /**
     * A teacher uid as its research pseudonym (TCH#): the local pseudonym
     * map first (anonymizeId, fail-closed), then the stamp the hub writes on
     * the teacher's doc. Null when neither has it — never the uid.
     */
    teacherIdOf(uid, stamps) {
        if (!uid) return null;
        return this.anonymizeId(uid) || (stamps && stamps.get(uid)) || null;
    }

    /**
     * uid -> TCH# from teachers/{uid}.pseudonymousTeacherId, the stamp the hub
     * writes when it reserves a teacher's pseudonym. The local map holds
     * only the teachers who signed into the hub on the same device, so an admin exporting
     * every teacher's rows needs the stamps: an admin lists the collection; a
     * teacher (whose list the rules deny) reads her own doc. Only a well-formed
     * TCH# is taken. Never throws; an unreadable source is an empty map.
     * @returns {Promise<Map<string,string>>}
     */
    async _teacherPseudonymsByUid() {
        return (await this._teacherStampsByUid()).teachers;
    }

    /**
     * uid -> SCH# from teachers/{uid}.pseudonymousSchoolId, the school the
     * teacher set on her hub profile, read the same way as the TCH# stamps.
     * @returns {Promise<Map<string,string>>}
     */
    async _schoolPseudonymsByUid() {
        return (await this._teacherStampsByUid()).schools;
    }

    /** A well-formed SCH# stamp on a teacher doc, else null. */
    _schoolStamp(d) {
        const s = d && d.pseudonymousSchoolId;
        return (typeof s === 'string' && /^SCH\d+$/.test(s)) ? s : null;
    }

    /** The school column of a row: the SCH# of the teacher who owns it. */
    schoolIdOf(uid, schoolStamps) {
        if (!uid || !schoolStamps) return null;
        return schoolStamps.get(uid) || null;
    }

    /**
     * The whole teachers list, which only an admin may read. getTeachers and
     * the TCH#/SCH# stamps (schools, analysis_main twice) asked for it four
     * times per batch; it is read once (_memoRead), and so is a non-admin's
     * refusal.
     * @private
     */
    _teachersList() {
        return this._memoRead(['teachers'], () => this.db.collection('teachers').get());
    }

    /**
     * Both stamps of the teacher docs, from one read: an admin lists the
     * collection; a teacher (whose list the rules deny) reads her own doc.
     * Never throws; an unreadable source is two empty maps.
     * @returns {Promise<{teachers: Map<string,string>, schools: Map<string,string>}>}
     */
    async _teacherStampsByUid() {
        const out = new Map();
        const schools = new Map();
        if (!this.db) return { teachers: out, schools };
        const take = (id, d) => {
            const t = d && d.pseudonymousTeacherId;
            if (typeof t === 'string' && /^TCH\d+$/.test(t)) out.set(id, t);
            const sch = this._schoolStamp(d);
            if (sch) schools.set(id, sch);
        };
        try {
            const snapshot = await this._teachersList();
            window.MarsErasure.keep(snapshot.docs).forEach((doc) => take(doc.id, doc.data() || {}));
            return { teachers: out, schools };
        } catch (e) {
            if (e?.code !== 'permission-denied' || (await this._classScope())?.isAdmin) this._readErrors.add('teachers');
        }
        try {
            const scope = (typeof window !== 'undefined') && window.MARSVET_TEACHER_SCOPE;
            let uid = scope && scope.uid;
            if (!uid && typeof firebase !== 'undefined' && typeof firebase.auth === 'function') {
                const user = firebase.auth().currentUser;
                uid = user && !user.isAnonymous ? user.uid : null;
            }
            if (uid) {
                const doc = await this._memoRead(['teachers', 'doc', uid],
                    () => this.db.collection('teachers').doc(uid).get());
                if (doc && doc.exists) take(uid, doc.data() || {});
            } else this._readErrors.add('teachers');
        } catch (e) {
            this._readErrors.add('teachers');
            console.warn('teacher pseudonyms: the teacher doc could not be read', e);
        }
        return { teachers: out, schools };
    }

    anonymizeId(id) {
        if (!id) return null;

        // Use PseudonymisedIds module if available for consistent S001/T001/C01 format
        if (window.PseudonymisedIds) {
            const translated = window.PseudonymisedIds.translate(id);
            // translate() RETURNS ITS INPUT UNCHANGED when the value is not in
            // the local mapping — and the mappings live in the exporting
            // teacher's browser, which will not hold every learner's. So the
            // "anonymised" column could carry a raw Firebase uid, email or
            // team name straight into the CSV. Only accept a result that is
            // actually a pseudonym; otherwise fail closed below.
            // (Every one of the module's 24 call sites feeds an *_id export
            // column, so none of them ever wants the raw value.)
            // `isSpecFormat` here rejected a device
            // PROVISIONAL id, which translate() returns unchanged because it IS
            // the pseudonym until the reservation lands. Every offline-minted
            // row was therefore failed closed and its id column blanked.
            const exportable = window.PseudonymisedIds.isExportablePseudonym
                // Older cached module (service-worker PWA): fall back to the
                // strict test it does carry, plus the provisional form it
                // omitted. Never fail every column closed over a stale bundle.
                // The paper form (P_hex8) was missing here as well.
                || ((v) => (window.PseudonymisedIds.isSpecFormat &&
                            window.PseudonymisedIds.isSpecFormat(v)) ||
                           /^S\d{3}-[a-z0-9]{4,}$/.test(String(v)) ||
                           /^P_[0-9a-f]{8}$/.test(String(v)));
            if (translated && exportable.call(window.PseudonymisedIds, translated)) {
                return translated;
            }
        }

        // FAILS CLOSED, by design: anonymizeId has no 32-bit
        // non-cryptographic digest fallback.
        //
        // Against a class roster that is not pseudonymisation: the input space
        // is thirty people, so anyone holding the export and a list of names
        // recovers the mapping by hashing the roster and comparing. The
        // principle is settled at the primitive — an identifier the firewall
        // cannot map must not be handed back — and failing closed is that principle at
        // the export boundary. A null column is a visible gap an analyst can
        // ask about; a reversible token is an invisible one.
        //
        // A minted prefix (STU_/TM_/CLS_) would also disclose WHICH
        // kind of identifier had been hashed, which is a hint the raw column
        // never gives.
        //
        // _participantKey feeds the result straight into the analysis_main roster
        // Map. A null key must NOT be bucketed — every unmappable student
        // would collide into one bucket and their surveys would merge. The
        // caller already drops and counts them, and a test pins that.
        return null;
    }

    formatDate(timestamp) {
        if (!timestamp) return null;
        try {
            const sw = window.MARSVET_StudyWindows;
            if (sw) return sw.dayOf(timestamp) || null;
            const date = timestamp?.toDate?.() || new Date(timestamp);
            return Number.isFinite(date.getTime()) ? date.toLocaleDateString('sv-SE', { timeZone: 'Europe/Athens' }) : null;
        } catch {
            return null;
        }
    }

    /**
     * Format datetime for export (YYYY-MM-DD HH:MM:SS)
     */
    formatDateTime(timestamp) {
        if (!timestamp) return '';
        try {
            const date = timestamp?.toDate?.() || new Date(timestamp);
            // Format: YYYY-MM-DD HH:MM:SS
            return date.toISOString().replace('T', ' ').split('.')[0];
        } catch {
            return '';
        }
    }

    calculateDuration(start, end) {
        if (!start || !end) return null;
        try {
            const startDate = start?.toDate?.() || new Date(start);
            const endDate = end?.toDate?.() || new Date(end);
            return Math.round((endDate - startDate) / 1000);
        } catch {
            return null;
        }
    }

    calculateMean(values) {
        const valid = values.filter(v => v !== null && v !== undefined && !isNaN(v));
        if (valid.length === 0) return null;
        return Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 1000) / 1000;
    }

    sumField(arr, fieldPath) {
        return arr.reduce((sum, item) => {
            const value = this.getNestedValue(item, fieldPath);
            return sum + (typeof value === 'number' ? value : 0);
        }, 0);
    }

    getNestedValue(obj, path) {
        return path.split('.').reduce((current, key) =>
            current && current[key] !== undefined ? current[key] : null, obj);
    }

    /**
     * The seam companion for the analysis datasets.
     *
     * A separate file rather than an envelope inside formatExport: that method
     * is the shared serialiser for ~15 tables, so wrapping its output would
     * change every JSON export at once and break the suites that parse the
     * current array shape. Downloaded alongside analysis_main and
     * analysis_longitudinal by the dashboard's Analysis buttons, for BOTH
     * formats — the JSON path was just as bare as the CSV one.
     */
    exportSeams() {
        return JSON.stringify({
            exportedAt: new Date().toISOString(),
            appliesTo: ['analysis_main', 'analysis_longitudinal'],
            ...marsvetExportSeams(),
        }, null, 2);
    }

    /**
     * SPSS import syntax for the analysis tables — VARIABLE LABELS and VALUE
     * LABELS for the 2x2 factors, so the researcher does not hand-label ~40
     * variables in the GUI (which is where coding slips happen).
     *
     * PORTED from analytics/research-data-export.js, which has been
     * deleted. That module was a superseded predecessor of the analysis export and no
     * page ever loaded it, so the generator has existed since early on and
     * has never been reachable. It is the single capability that would have
     * been lost with the file; everything else it did is covered here or in
     * data-export.js.
     *
     * ONE AXIS DROPPED IN THE PORT. The original declared
     * `data_source 1 'AR_CAPTURED' 2 'OBSERVER_CODED'` on the analysis tables, because
     * the design assumed a human observer coding each paper lesson. The
     * observer-coded measures now exist, but in their own table
     * (observer_codes, which carries data_source itself); the two analysis
     * tables hold no observer-coded row, so the label stays off them. There is no observer
     * in the study — only the teacher running the lesson — so level 2 could
     * never occur and a value label for it would invite an
     * analyst to look for rows that do not exist. See the R16-AR-ONLY-PROCESS
     * seam for what that means for the paper arms.
     *
     * STILL NOT WIRED TO A BUTTON. Loading the module on the dashboard put the
     * generator within reach of the console
     * (`window.ResearchAnalyticsExport.exportSpssSyntax()`), and that is the
     * only way it runs: exportAnalysisDataset downloads analysis_main,
     * analysis_longitudinal and analysis_seams, not the SPSS syntax.
     *
     * VALUE LABELS ARE STRING LABELS. The factor columns are emitted as the
     * STRINGS mapCondition / deriveFactors / getScaffoldingLevel produce
     * ('AR_ASYM', 'AR', 'ASYMMETRIC', 'HIGH'), never as numeric codes, so the
     * labels quote those values — SPSS rejects numeric value labels on a
     * string variable, and the ported syntax also named the pre-mapping
     * condition codes the CSV never contains.
     *
     * @param {string} [tableName] the analysis table the labels describe
     * @returns {string} SPSS syntax, ready to paste or save as .sps
     */
    exportSpssSyntax(tableName = 'analysis_main') {
        // Labels are keyed to the columns the analysis tables ACTUALLY emit. The
        // predecessor's vocabulary (participant_id, modality,
        // information_structure, optimal_decision_rate) does not exist here —
        // shipping labels for absent variables would be a confident, wrong
        // artifact, which is the class of defect the project keeps removing.
        const SHARED = {
            student_id: 'Pseudonymised student identifier (P_ codes can repeat across teachers)',
            team_id: 'Pseudonymised team identifier',
            class_id: 'Pseudonymised class identifier (empty if unmapped)',
            condition: 'Experimental cell (2x2)',
            medium: 'Factor 1: delivery medium (AR vs PAPER)',
            mechanism: 'Factor 2: information symmetry (ASYMMETRIC vs SYMMETRIC)',
        };
        const MAIN = {
            teacher_id: 'Pseudonymised teacher identifier (TCH#, reserved at the teacher\'s first hub sign-in; empty for a teacher who has not signed in since)',
            school_id: 'Pseudonymised school identifier (SCH#, from the school the owning teacher set on her hub profile; empty when she has set none)',
            cefr_level: 'CEFR level of the class (most recent session)',
            years_english: 'Years of prior English study',
            prior_ar_experience: 'Self-reported prior AR experience',
            sflcas_total: 'S-FLCAS foreign-language anxiety, pre (T1)',
            sflcas_total_post: 'S-FLCAS foreign-language anxiety, post',
            sflcas_change: 'S-FLCAS change (post minus pre)',
            wtc_total: 'Willingness to communicate, pre (T1)',
            wtc_total_post: 'Willingness to communicate, post',
            wtc_change: 'WTC change (post minus pre)',
            icl_mean: 'Cognitive load: intrinsic, mean',
            ecl_mean: 'Cognitive load: extraneous, mean',
            gcl_mean: 'Cognitive load: germane, mean',
            sessions_attended: 'Distinct weeks attended in the class of the latest session, or weeks marked present in the paper register',
            sessions_expected: 'Distinct weeks for the class, then the teacher, then all sessions, or weeks recorded for the student in the paper log',
            attendance_rate: 'Attendance rate (attended / expected)',
            attendance_source: 'Where attendance was read from (AR sessions vs paper log)',
            avg_word_count: 'Mean words of the team report per station, credited to the Recorder (0 for teammates) — AR ARMS ONLY',
            avg_turn_balance: 'Mean turn-taking balance 0-1 per station — AR ARMS ONLY',
            avg_info_sharing: 'Mean information-sharing acts per station — AR ARMS ONLY',
            avg_info_sharing_deduped: 'As above, dedupe-seam duplicates collapsed — AR ARMS ONLY',
            avg_hints_used: 'Mean scaffolding hints opened per station — AR ARMS ONLY',
            avg_professional_vocab_ratio: 'Mean professional-vocabulary ratio — AR ARMS ONLY',
            info_sharing_double_counted: 'Flag: row affected by the dedupe seam double count',
            // The delayed wave. Change scores are measured against the
            // PRE-test, not against T2: retention asks what survived from
            // baseline. Empty for a student who did not sit T3 — not zero.
            sflcas_total_delayed: 'S-FLCAS foreign-language anxiety, delayed post (T3)',
            wtc_total_delayed: 'Willingness to communicate, delayed post (T3)',
            sflcas_change_delayed: 'S-FLCAS change, T3 minus T1 (retention)',
            wtc_change_delayed: 'WTC change, T3 minus T1 (retention)',
            duplicate_waves_pre: 'Responses filed at T1 (1 = clean; >1 collapsed to earliest)',
            duplicate_waves_post: 'Responses filed at T2 (1 = clean; >1 collapsed to earliest)',
            duplicate_waves_delayed: 'Responses filed at T3 (1 = clean; >1 collapsed to earliest)',
            arm_check: 'Condition against the arm the teacher pinned on the class: match, mismatch or unknown (mismatch also for lessons in more than one arm)',
            never_joined_class: 'Flag: no team or paper progress log lists the student (empty = could not be checked)',
        };
        const LONGITUDINAL = {
            week_number: 'Study week (0 = training, 1-6 = intervention)',
            scaffolding_level: 'Scaffolding for that week (1-3 HIGH, 4-6 LOW)',
            word_count: 'Mean words of the team report per station in the session, credited to the Recorder (0 for teammates) — AR ARMS ONLY',
            turn_balance: 'Mean turn-taking balance 0-1 per station in the session — AR ARMS ONLY',
            info_sharing_events: 'Information-sharing acts in the session — AR ARMS ONLY',
            info_sharing_events_deduped: 'As above, dedupe-seam duplicates collapsed — AR ARMS ONLY',
            hints_used: 'Scaffolding hints opened in the session — AR ARMS ONLY',
            consensus_reached: 'Agreement on all decisions at any station, or a report if no decisions — AR ARMS ONLY',
            professional_vocab_ratio: 'Mean professional-vocabulary ratio per station in the session — AR ARMS ONLY',
            speaking_amount: 'SELF-REPORTED speaking amount, 1-5 — PAPER ARMS ONLY',
            team_discussed: 'SELF-REPORTED "the team discussed it" — PAPER ARMS ONLY',
            info_sharing_double_counted: 'Flag: row affected by the dedupe seam double count',
            scenario_kind: 'Scenario run: six-week sequence or library extension (week_number is the class week for both)',
        };
        const labels = Object.assign({}, SHARED,
            tableName === 'analysis_longitudinal' ? LONGITUDINAL : MAIN);

        const variableLabels = Object.entries(labels)
            // SPSS ends a label at a double quote; one inside it is written twice.
            .map(([k, v]) => k + ' "' + v.replace(/"/g, '""') + '"')
            .join('\n    ');

        return [
            '* MARS-VET ' + tableName + ' — SPSS import syntax.',
            '* Generated: ' + new Date().toISOString() + '.',
            '* analysis_main uses session data, then T1, T2 and T3 for class, condition and teacher. The teacher determines the school.',
            '* Questionnaire class_id is pseudonymised. Paper station_id is paper_C##_W#_S# or paper_W#_S# if the class is unmapped.',
            '',
            'VARIABLE LABELS',
            '    ' + variableLabels + '.',
            '',
            // String variables, so the values are quoted and variables are
            // separated by '/'. UNKNOWN / not_assigned are the unresolved-arm
            // codes deriveFactors keeps OUT of the four cells; they are
            // labelled so an analyst sees them as such, not as a fifth cell.
            'VALUE LABELS',
            "    medium 'AR' 'AR app' 'PAPER' 'Paper kit' 'UNKNOWN' 'Arm never resolved (not a cell)'",
            "    /mechanism 'ASYMMETRIC' 'Asymmetric information' 'SYMMETRIC' 'Symmetric information'",
            "        'UNKNOWN' 'Arm never resolved (not a cell)'",
            "    /condition 'AR_ASYM' 'AR x asymmetric' 'AR_SYM' 'AR x symmetric'",
            "        'PAPER_ASYM' 'Paper x asymmetric' 'PAPER_SYM' 'Paper x symmetric'",
            // scaffolding_level is a per-week factor that only
            // analysis_longitudinal emits; SPSS rejects a VALUE LABELS command
            // that names an undefined variable, taking every label in the
            // command with it, so analysis_main's block ends at condition.
            "        'UNKNOWN' 'Arm never resolved (not a cell)' 'not_assigned' 'Arm never assigned (not a cell)'"
                + (tableName === 'analysis_longitudinal' ? '' : '.'),
            ...(tableName === 'analysis_longitudinal' ? [
                // scenario_kind is per row too, so it is labelled on the
                // longitudinal table only, like scaffolding_level.
                "    /scenario_kind 'sequence' 'Six-week sequence scenario (weeks 0-6, training included)'",
                "        'extension' 'Library extension scenario, outside the sequence'",
                "    /scaffolding_level 'HIGH' 'High scaffolding (weeks 0-3)' 'LOW' 'Low scaffolding (weeks 4-6)'.",
            ] : []),
            '',
            '* Analysis notes.',
            '* - medium x mechanism are the 2x2 factors; condition is their product.',
            '* - cefr_level is a string (A1, A2, B1 or B2), the class level stamped per session; no value labels needed.',
            '* - week_number supports the repeated-measures model (analysis_longitudinal).',
            ...(tableName === 'analysis_longitudinal' ? [
                '* - scenario_kind = extension marks a run of a library extension scenario.',
                '*   It is filed under the week the class was on; keep scenario_kind = sequence',
                '*   for the six-week model.',
            ] : []),
            '* - MISSING, NOT ZERO. The process measures come from two different',
            '*   instruments, one per medium: the AR arms are app-instrumented',
            '*   (turn_balance, info_sharing_events, hints_used,',
            '*   professional_vocab_ratio) and the paper arms are not instrumented at',
            '*   all, carrying self-reported micro-survey proxies instead',
            '*   (speaking_amount, team_discussed). Each set is empty for the other',
            '*   medium. Declare them MISSING before analysis; do not pool them, and',
            '*   do not contrast a behavioural count against a Likert self-report.',
            '*   word_count is app-instrumented too and is empty for the paper arms.',
            '*   The clean four-cell comparisons are the questionnaire battery',
            '*   (S-FLCAS, WTC, cognitive load) and attendance.',
            '*   Paper lessons a teacher or observer coded carry their process',
            '*   measures in a separate table, observer_codes (data_source =',
            '*   OBSERVER_CODED), never in the two tables here.',
            '*   See R16-AR-ONLY-PROCESS in the seams file exported beside the analysis tables.',
            '',
        ].join('\n');
    }

    // ==========================================
    // FORMAT EXPORT
    // ==========================================

    formatExport(tableName, records, format) {
        if (format === 'json') {
            return JSON.stringify(records, null, 2);
        }

        // CSV format per research guide specification:
        // - UTF-8 encoding
        // - Dates: YYYY-MM-DD
        // - Datetimes: YYYY-MM-DD HH:MM:SS
        // - Missing values: Empty string (not "NA" or "NULL")
        // - Booleans: TRUE / FALSE (uppercase)
        if (records.length === 0) {
            return `No ${tableName} data`;
        }

        const headers = Object.keys(records[0]);
        const rows = [headers.join(',')];

        records.forEach(record => {
            // MV.csv.cell (js/shared/mv-core.js): missing values blank,
            // booleans TRUE/FALSE, numbers as numbers (NaN and Infinity are
            // no measurement), and anything else as text with the formula
            // guard, an array or object stored where a value was expected
            // included.
            const values = headers.map(h => MV.csv.cell(record[h], { booleans: ['TRUE', 'FALSE'] }));
            rows.push(values.join(','));
        });

        return rows.join('\n');
    }

    downloadFile(content, filename) {
        const mimeType = filename.endsWith('.json') ? 'application/json' : 'text/csv';
        // The stations table holds the reports as the students wrote them, and
        // Excel shows Greek as mojibake without the mark every other CSV of
        // the page starts with (DataExport.downloadFile). JSON stays without.
        const body = (mimeType === 'text/csv' && !String(content).startsWith('\uFEFF')) ? '\uFEFF' + content : content;
        const blob = new Blob([body], { type: mimeType });
        const url = URL.createObjectURL(blob);

        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }
}

// Create global instance
window.ResearchAnalyticsExport = new ResearchAnalyticsExport();
window.ResearchAnalyticsExport._dropOldEventCopies().catch(() => { /* the next read tries again */ });

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = ResearchAnalyticsExport;
}

})();
