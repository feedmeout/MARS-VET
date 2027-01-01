/**
 * MARS-VET Data Export Module
 *
 * Exports research data in multiple formats for statistical analysis:
 * - CSV for SPSS/Excel
 * - JSON for R/Python
 * - Parquet for big data tools (Apache Arrow format)
 * - Data anonymization pipeline
 * - Export job queue for large datasets
 *
 * WHAT IS WIRED. The entry points a page actually calls are exportAllTables
 * and the three table exporters behind it (exportLearningAnalytics,
 * exportRashomonSharing, exportSessionLog — hub.html Admin export and the LA
 * dashboard, both over pre-fetched { session, events } records), the
 * instrument converters (questionnairesToCSV, paperMicroSurveysToCSV,
 * paperProgressToCSV, idCrosswalkToCSV, flatten*) and downloadFile.
 *
 * The generic family — exportAll, quickExport, exportEvents, exportSessions,
 * exportForResearchAnalysis / exportForParticipationEquity /
 * exportForWritingQuality, setSessionFlags, and the getEvents / getSessions /
 * getInterventions / getAggregates fetchers with the anonymisation, summary
 * and queue code they feed — has no caller on any page or script. It is kept
 * as a library, not as the shipping export: nothing below that reads
 * total_events, events.csv or sessions.csv describes a file a teacher can
 * download today.
 */

/**
 * The dedupe seam in `cases_info_sharing`.
 *
 * Before O-07, one "Mark shared" press logged the SAME share twice: app.js
 * called CASES.trackInfoSharing directly and then again through
 * RashomonNarrative.markPerspectiveShared. The second call fires only under
 * `ConditionSystem.isAsymmetric() && RashomonNarrative.isActive()` — the
 * AR_ASYMMETRIC arm. The control arm always counted 1x.
 *
 * So the two study conditions were on DIFFERENT SCALES for the same student
 * action. The error is CONDITION-CORRELATED: it biases exactly the
 * between-condition comparison the study exists to make, and halving would be
 * wrong for one arm.
 *
 * data-export.js IS THE EXPORT THAT SHIPS (hub.html loads it), which is why the
 * correction lives here and not only in the two richer-looking modules
 * beside it — research-data-export.js and research-analytics-export.js are
 * loaded by no page.
 *
 * WHAT IS DONE, and what deliberately is not:
 *   • `info_sharing_events` is NEVER altered. It stays the raw count. An
 *     export that quietly changed a published column would be worse than the
 *     bug — a reader comparing two exports could not tell why they differ.
 *   • `info_sharing_events_deduped` ships ALONGSIDE it on every row, so the
 *     size of the effect is visible per row rather than hidden behind a
 *     config flag nobody finds.
 *   • `info_sharing_double_counted` says whether the row ITSELF was affected — a
 *     fact detected in the event stream, not an inference from a date.
 *
 * WHY DETECTION, NOT A CUTOFF DATE. A single timestamp cannot be honest: the
 * fix reaches a device when that device loads the new bundle, and MARS-VET is
 * an installable PWA with a service worker, so the real boundary is
 * per-device and unknown. The duplicate signature — same role, same location,
 * timestamps a breath apart — is exact where a date can only be approximate.
 * COMMIT_UTC is carried for the codebook and used for nothing else.
 *
 * WHY A TIME WINDOW rather than plain (role, locationIndex). O-07's live
 * guard is unwindowed, so it also folds REVISITS — that is a different
 * correction. Windowing confines the deduped column to exactly the O-07 defect. A
 * reader can always collapse further; they cannot un-collapse what an export
 * already did.
 *
 * Three files carry the dedupe helper (see above — none can share a module). They
 * are pinned to identical output by a unit test.
 */
/**
 * `collaboration_score_components`, the denominator of
 * `collaboration_score`.
 *
 * `collaboration_score` is `interdependenceScore`: four 25-point components —
 * information sharing, turn balance, information integration, negotiation.
 *
 * Turn balance is only computed when at least two roles have taken a turn,
 * and `collaborationMetrics.turnTaking` is per-device in-memory state:
 * collaboration-ui.js records only the LOCAL student's contributions, so a
 * teammate typing on their own device never reaches the local instance. One acting
 * role is therefore the NORMAL case, and the component is usually skipped.
 *
 * A later fix stopped that capping the metric at 75 by scoring out of the components
 * that could be measured, which keeps the number meaning "percentage of
 * achievable interdependence". Correct — and invisible. A three-component 80
 * and a four-component 80 are different measurements wearing the same number,
 * and nothing in the exported data said which one a row was.
 *
 * So the denominator ships beside the score, per row:
 *   4 → all components measurable
 *   3 → turn balance could not be computed (the common case today)
 *   '' → recorded before the column existed; the row does not know
 *
 * Blank, never 0. A 0 would claim the score came from no components at all,
 * which no row can mean.
 *
 * WHAT THE DEDUPE DELIBERATELY IS NOT. It does not make turn balance work. Doing
 * that means merging turns team-wide, and the obvious channel is the
 * `teamDrafts` doc — a collection that anonymous clients can currently read
 * (see `tests/audit-production-rules.mjs`). Publishing
 * per-student turn counts into it while App Check enforcement is off would
 * put MORE behavioural data about minors somewhere a stranger can read it, to
 * fix a measurement rather than a harm. It would also change a published
 * metric mid-study for every future session. Both are reasons to wait, not to
 * hurry; stratifying on the denominator column is available to an analyst today.
 */
const MARSVET_O07_SEAM = {
    // When the dedupe was committed. FOR THE CODEBOOK ONLY — never a filter.
    COMMIT_UTC: '2026-07-25T16:04:59Z',
    // The two calls are synchronous inside one click handler. 2s is far wider
    // than that gap and far narrower than any human re-share.
    DEDUPE_WINDOW_MS: 2000
};

// PUBLISHED so the seam module can quote the window data-export.js actually
// dedupes with, rather than a second copy of the number that could drift from
// it. A top-level `const` in a classic script is NOT a property of `window`, so
// without the line below `analytics/export-seams.js` reads `undefined` and the
// codebook ships "timestamps within unknownms".
// The constant stays HERE, not in the seam module: the dedupe below is runtime
// code and must not stop working because a documentation file failed to load.
if (typeof window !== 'undefined') window.MARSVET_O07_SEAM = MARSVET_O07_SEAM;

/**
 * The seams the export publishes now come from
 * `analytics/export-seams.js`, which is the ONE place a seam is written down.
 *
 * `#33b`'s paper-id seam, the O-07 discontinuity and the Do-Not-Track gap
 * are all defined there, not in `research-data-export.js` (a module no page
 * loads, so a seam written there reaches no analyst). One home means a seam cannot be written into a file nobody
 * reads, which is the failure the seam rule exists to prevent.
 *
 * ABSENCE IS ANNOUNCED, NEVER SILENT. If the seam module did not load, the
 * honest answer is not `{}`: an export with no `knownDiscontinuities` key reads
 * as "the dataset has none", which is a confident claim of continuity and
 * worse than saying nothing. It says it could not attach them instead.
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
 * The discontinuity register, downloaded as a file BESIDE a CSV export.
 *
 * Every JSON export carries `knownDiscontinuities` in its metadata, but a CSV
 * has no metadata block: the tables went out bare, and an analyst holding the
 * CSVs inherited the stream without the record of its gaps — the exact failure
 * the seam rule exists to prevent. So every CSV download path in the app calls
 * the ONE helper below, which saves `known_discontinuities_<date>.json` next to the
 * tables (tests/unit/csv-exports-ship-register.test.mjs finds every CSV
 * download site and pins that each one does).
 *
 * The register comes from marsvetExportSeams() above, so a missing seam module
 * is announced in the file (SEAMS-UNAVAILABLE) rather than shipped as an
 * empty, continuity-claiming register. JSON, because a seam block is nested,
 * not tabular.
 *
 * Exposed on window because the CSV paths live in several plain-script
 * modules (hub.html, the analytics dashboard, leaderboard-system.js,
 * research-analytics-export.js) that cannot import data-export.js.
 *
 * @param {object} [opts]
 * @param {string[]} [opts.files]   the CSV files it ships beside (recorded as appliesTo)
 * @param {number}   [opts.delayMs] wait before the download, to stagger it after the
 *                                  CSVs the caller is downloading (browsers drop a
 *                                  burst of simultaneous downloads)
 * @param {object}   [opts.study]   the study the files are cut to
 *                                  (analytics/study-windows.js); none for all dates
 * @returns {string} the register's filename
 */
function marsvetDownloadDiscontinuityRegister(opts = {}) {
    const dateStr = new Date().toISOString().split('T')[0];
    const filename = `known_discontinuities_${dateStr}.json`;
    const files = Array.isArray(opts.files) ? opts.files.filter(Boolean).map(String) : [];
    // Object.assign rather than a spread: the spread form marks the export
    // METADATA blocks, which export-seams-reachable.test.mjs counts.
    const body = JSON.stringify(Object.assign({
        register: 'MARS-VET known dataset discontinuities',
        exportedAt: new Date().toISOString(),
        // The CSV files downloaded with it. Empty means "the CSV export it was
        // downloaded with": a caller that does not know its file names still
        // ships the register.
        appliesTo: files
    }, opts.study ? {
        // The study the files are cut to (analytics/study-windows.js). Absent
        // when they hold every date.
        study: {
            id: opts.study.id, label: opts.study.label, from: opts.study.from, to: opts.study.to,
            cut: 'Only the records dated on the study\'s days, read as calendar days in ' +
                'Europe/Athens: sessions (startTime), events (timestamp), the questionnaires and ' +
                'the paper micro-surveys (timestamp), and every table built from them. The tables with no ' +
                'date of their own (schools, teachers, classes, teams, paper_progress, observer_codes, ' +
                'id_crosswalk) hold every date.'
        }
    } : {}, marsvetExportSeams()), null, 2);
    const save = () => {
        try {
            const blob = new Blob([body], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (e) {
            console.error('[DataExport] the discontinuity register could not be saved:', e);
        }
    };
    const delay = Number(opts.delayMs);
    if (Number.isFinite(delay) && delay > 0) setTimeout(save, delay);
    else save();
    return filename;
}
if (typeof window !== 'undefined') {
    window.MARSVET_downloadDiscontinuityRegister = marsvetDownloadDiscontinuityRegister;
}


/**
 * Collapse the O-07 double-count signature in a set of cases_info_sharing
 * events.
 *
 * Keyed on (role, locationIndex) and NOT infoId — the two pre-fix calls pass
 * DIFFERENT infoIds by design (`exclusive_<role>` and `narrative_perspective`),
 * so an infoId-keyed match would find nothing and the deduped column would silently
 * equal the raw one. That is the same trap O-07's own fix had to avoid.
 *
 * @param {Array} infoEvents cases_info_sharing events for one scope
 * @param {number} [windowMs] override the seam window (tests)
 * @returns {{raw: number, deduped: number, collapsed: number}}
 */
function MARSVET_dedupeInfoSharing(infoEvents, windowMs) {
    const list = Array.isArray(infoEvents) ? infoEvents : [];
    const raw = list.length;
    if (raw < 2) return { raw, deduped: raw, collapsed: 0 };

    const win = Number.isFinite(windowMs) ? windowMs : MARSVET_O07_SEAM.DEDUPE_WINDOW_MS;

    // Rows whose key or time cannot be read are NEVER collapsed. An unreadable
    // event is a reason to keep it, not to drop it.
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

    // Chronological, so "within the window of the one before it" is
    // well-defined however the caller ordered them.
    const ordered = list.slice().sort((a, b) => {
        const ta = stamp(a), tb = stamp(b);
        if (ta === null || tb === null) return 0;
        return ta - tb;
    });

    const seen = new Map();   // key -> last kept timestamp
    let deduped = 0;
    for (const e of ordered) {
        const k = key(e), t = stamp(e);
        if (k === null || t === null) { deduped++; continue; }
        const prev = seen.get(k);
        if (prev !== undefined && Math.abs(t - prev) <= win) continue;   // the duplicate
        seen.set(k, t);
        deduped++;
    }

    return { raw, deduped, collapsed: raw - deduped };
}

/**
 * The ONE consensus rule, shared by every exporter.
 *
 * `location_consensus` is NOT an agreement measure: its producer
 * (la-module trackLocationConsensus) writes `consensus_reached: !!submitted`
 * and every one of its four call sites passes the literal `true`, straight
 * after a writing submission. So the column it fed was deterministically
 * identical to "a submission exists" — zero independent variance — while a
 * researcher read it as the team-agreement DV. A 2-2 split vote, which the
 * app already measures as consensusReached:false, still exported as
 * consensus reached.
 *
 * The real signal is in the decision stream (decision-system computes
 * unanimity/majority and forwards it to LA.trackDecisionWithConsensus).
 * research-data-export._aggregateConsensus already used it; the helper lifts that
 * same rule so all the tables agree.
 *
 * @param {Array} locEvents events already filtered to ONE location
 * @param {boolean} hasWritingSubmission whether a submission exists there
 * @returns {{reached: boolean, source: 'decision_events'|'submission_fallback'|'none'}}
 *   `source` is exported alongside the value so an analyst can restrict to
 *   MEASURED rows instead of silently inheriting the imputed fallback.
 */
function MARSVET_consensusForLocation(locEvents, hasWritingSubmission) {
    const list = Array.isArray(locEvents) ? locEvents : [];
    const decisionEvents = list.filter((e) => e && (
        e.eventType === 'cases_negotiation' ||
        e.eventType === 'decision_made' ||
        e.eventType === 'consensus_reached'
    ));
    if (decisionEvents.length > 0) {
        return {
            reached: decisionEvents.every((e) => e && e.data && e.data.consensusReached === true),
            source: 'decision_events'
        };
    }
    if (hasWritingSubmission) {
        // Joint written output as TACIT consensus — kept for continuity with
        // the sibling exporter, but flagged so it is never mistaken for a
        // measured value.
        return { reached: true, source: 'submission_fallback' };
    }
    return { reached: false, source: 'none' };
}

/**
 * `scenario_kind`: whether a row is a run of the six-week sequence or of a
 * library extension scenario.
 *
 * The library holds scenarios outside the sequence (scenarios-shared.js
 * isExtensionScenario: `extension: true` and no week — `hvac-refrigeration-x1`
 * and `tourism-x1`). A teacher runs one by naming it for a session, and
 * la-module stamps the session with the class's current week, so the run
 * lands under that week in every table, with nothing telling it apart from
 * the week's own scenario. The week column stays exactly as it is — it is
 * the week the class was on, and the scaffolding level the writing ran at
 * follows it — and `scenario_kind` is appended to every table that carries
 * a week:
 *   'extension' — the row's scenario id names a library extension scenario;
 *   'sequence'  — anything else: weeks 0-6 with the training scenario, a
 *                 teacher-made scenario (`custom-…`), and a row with no
 *                 scenario id (the paper instruments are keyed by week).
 *
 * Decided from the ID, not from the catalogue: the analytics dashboard loads
 * no scenario data, and an answer that depended on the exporting page would
 * give one session two kinds. A library extension id is `<track>-x<n>`;
 * tests/unit/export-scenario-kind.test.mjs holds every catalogue scenario to
 * the rule, so the id rule and isExtensionScenario cannot drift. A teacher's
 * edited copy of a built-in keeps the built-in id, and with it the kind.
 * Nothing is written: the kind is derived at export time from the stored
 * scenarioId, so rows recorded before the column existed get it too.
 *
 * research-analytics-export.js carries the same rule (scenarioKind; the two
 * modules cannot share one), pinned to identical output by the same test.
 *
 * @param {string} scenarioId
 * @returns {'sequence'|'extension'}
 */
function MARSVET_scenarioKind(scenarioId) {
    const id = (typeof scenarioId === 'string') ? scenarioId.trim() : '';
    return (/-x\d+$/.test(id) && !/^custom-/.test(id)) ? 'extension' : 'sequence';
}

/**
 * Is the arm one of the AR arms whose roles each see their own information?
 * AR_ASYMMETRIC, and the two of the "Same tool" study, which use the same
 * story and cards with and without the writing scaffolding.
 */
function MARSVET_isAsymmetricAr(condition) {
    return /^AR_ASYMMETRIC(_(UN)?SCAFFOLDED)?$/.test(String(condition || ''));
}

/**
 * The arm that decided a session's scaffolding: that of a "Same tool" class,
 * and none for the training scenario, which is the same in every arm.
 * research-analytics-export.js _helpArm is the same rule.
 */
function MARSVET_helpArm(sessionData) {
    const sd = sessionData || {};
    return /^AR_ASYMMETRIC_(UN)?SCAFFOLDED$/.test(String(sd.condition || ''))
        && !/^week0-/.test(String(sd.scenarioId || '')) ? sd.condition : null;
}

// safeParseStored, the guarded read of a JSON value in localStorage, is
// MV.json.parseStored in js/shared/mv-core.js.

class DataExportManager {
    constructor() {
        this.db = null;
        this.exportQueue = [];
        this.isProcessing = false;

        // Anonymization settings.
        //
        // `hashSalt` is gone with the hash fallback it fed. Pseudonymisation
        // is PseudonymisedIds or nothing now — see pseudonymiseId, which
        // returns null rather than a reversible digest for anything the
        // firewall cannot map.
        this.anonymizationConfig = {
            enabled: true,
            fieldsToAnonymize: ['userEmail', 'userName', 'email', 'name'],
            fieldsToRemove: ['ipAddress', 'deviceId', 'userAgent']
        };

        // CEFR vocabulary for text analysis (used in exports)
        this.cefrVocabulary = {
            A1: ['hot', 'cold', 'air', 'fan', 'on', 'off', 'button', 'check', 'look', 'see'],
            A2: ['temperature', 'control', 'filter', 'clean', 'power', 'switch', 'problem', 'broken', 'work', 'system'],
            B1: ['refrigerant', 'compressor', 'condenser', 'evaporator', 'thermostat', 'pressure', 'inspect', 'diagnose', 'maintenance', 'efficiency'],
            B2: ['subcooling', 'superheat', 'capacitor', 'contactor', 'refrigeration', 'coefficient', 'performance', 'malfunction', 'troubleshoot', 'specification']
        };

        // Initialize Firebase if available. Guard the `firebase` global with
        // typeof: if the SDK script hasn't loaded (slow/blocked CDN) the
        // constructor must still complete so window.DataExport exists and the
        // export buttons work over injected/Firestore data.
        if (window.IS_FIREBASE_CONFIGURED &&
            typeof firebase !== 'undefined' && firebase.apps.length) {
            this.db = firebase.firestore();
        }
    }

    // ==========================================
    // MAIN EXPORT FUNCTIONS
    // ==========================================

    /**
     * Export all research data in specified format
     * @param {string} format - 'csv', 'json', or 'parquet'
     * @param {Object} options - Export options
     * @returns {Promise<Blob|Object>} Exported data
     */
    async exportAll(format = 'json', options = {}) {
        const {
            anonymize = true,
            includeEvents = true,
            includeSessions = true,
            includeInterventions = true,
            dateRange = null,
            groupIds = null
        } = options;


        // Gather all data
        const data = {
            exportMetadata: {
                exportedAt: new Date().toISOString(),
                format,
                framework: 'MARS-VET',
                version: '1.0.0',
                anonymized: anonymize,
                ...marsvetExportSeams()
            },
            events: includeEvents ? await this.getEvents(dateRange, groupIds) : [],
            sessions: includeSessions ? await this.getSessions(dateRange, groupIds) : [],
            interventions: includeInterventions ? await this.getInterventions(dateRange, groupIds) : [],
            aggregates: await this.getAggregates(groupIds),
            summary: {}
        };

        // Anonymize if requested
        if (anonymize) {
            data.events = this.anonymizeDataset(data.events);
            data.sessions = this.anonymizeDataset(data.sessions);
            data.interventions = this.anonymizeDataset(data.interventions);
        }

        // Calculate summary statistics
        data.summary = this.calculateSummaryStatistics(data);

        // Export in requested format
        switch (format.toLowerCase()) {
            case 'csv':
                return this.exportToCSV(data);
            case 'parquet':
                return this.exportToParquet(data);
            case 'json':
            default:
                return this.exportToJSON(data);
        }
    }

    /**
     * Export events only
     */
    async exportEvents(format = 'csv', options = {}) {
        const events = await this.getEvents(options.dateRange, options.groupIds);
        const processed = options.anonymize !== false ? this.anonymizeDataset(events) : events;

        switch (format) {
            case 'csv':
                return this.eventsToCSV(processed);
            case 'json':
            default:
                return JSON.stringify(processed, null, 2);
        }
    }

    /**
     * Export sessions only
     */
    async exportSessions(format = 'csv', options = {}) {
        const sessions = await this.getSessions(options.dateRange, options.groupIds);
        const processed = options.anonymize !== false ? this.anonymizeDataset(sessions) : sessions;

        switch (format) {
            case 'csv': {
                // The outcome columns are aggregated from the events,
                // so the CSV path has to fetch them. One extra query for the
                // sessions-only export, against five columns that were
                // otherwise blank on every row.
                const events = await this.getEvents(options.dateRange, options.groupIds);
                return this.sessionsToCSV(processed, events);
            }
            case 'json':
            default:
                return JSON.stringify(processed, null, 2);
        }
    }

    // ==========================================
    // DATA RETRIEVAL
    // ==========================================

    /**
     * Scope a sessions/events query to the signed-in teacher's own
     * teacherUid stamp unless they're an admin. firestore.rules denies
     * broader research-data queries to non-admins (rules are not filters).
     * window.currentTeacher is set by hub.html — the page the internal
     * queries run on (the LA dashboard's export buttons pass pre-fetched
     * data instead).
     */
    _scopeToTeacher(query) {
        const t = window.currentTeacher;
        if (t && t.uid && !t.isAdmin) {
            return query.where('teacherUid', '==', t.uid);
        }
        return query;
    }

    /**
     * Get events from Firebase
     */
    async getEvents(dateRange = null, groupIds = null) {
        if (!this.db) return [];

        try {
            let query = this._scopeToTeacher(this.db.collection('events'));

            if (dateRange) {
                if (dateRange.start) {
                    query = query.where('timestamp', '>=', new Date(dateRange.start));
                }
                if (dateRange.end) {
                    query = query.where('timestamp', '<=', new Date(dateRange.end));
                }
            }

            const snapshot = await query.orderBy('timestamp', 'desc').get();
            // Drop docs mid-erasure before they reach the export.
            let events = window.MarsErasure.keep(snapshot.docs)
                .map(doc => ({ id: doc.id, ...doc.data() }))
                .filter(e => !e.teamRecord);

            // Filter by group if specified
            if (groupIds && groupIds.length > 0) {
                events = events.filter(e => groupIds.includes(e.teamName || e.groupId));
            }

            return this._dedupeByEventId(events);
        } catch (error) {
            console.error('Error getting events:', error);
            return [];
        }
    }

    /**
     * Collapse events that are the same event.
     *
     * MEASURED, not defensive. A real three-student lesson driven end to
     * end left 47 event documents carrying 42 distinct eventIds. All five
     * duplicated ids were events logged in the instant before a page
     * navigation (ar_view_opened x3, session_end x2), and each pair carries
     * the event's own identical timestamp — one event written twice, not one
     * action logged twice.
     *
     * The general case was removed: logEvent stamps _synced on the event
     * object once FirebaseService confirms the live write, and the
     * localStorage replay skips anything so stamped. What it cannot cover is
     * the unload race — the confirmation is a Promise, the navigation unloads the
     * page first, so the stamp never reaches storage and the next page's
     * replay sends the event again. Since January 2027 that is the same
     * document (FirebaseService._eventRef); before, and on a phone that
     * still runs an older version, a second one under a random id.
     * Event delivery is at-least-once by construction; eventId is the
     * idempotency key, and every consumer has to honour it.
     *
     * research-analytics-export.js already has, and the teacher dashboard
     * does too. data-export.js did not, and it ships: hub.html and the teacher
     * dashboard both load it, and it counts events for the per-construct
     * measures (info sharing, contributions, consensus, hints, writing
     * submissions, scaffolding). Because the duplicates concentrate on the
     * events fired just before a navigation, the inflation was systematic
     * rather than noise.
     *
     * WHERE IT IS APPLIED. The dedupe was attached to getEvents(), but the tables the
     * hub and the dashboard actually download never go through getEvents:
     * both callers pass pre-fetched { session, events } records into
     * exportAllTables, and those reach the metrics through
     * _resolveSessionRecords. The hub's buildMergedSessionsForExport pushes
     * every event document as-is, so the 47-for-42 inflation — and a false
     * info_sharing_double_counted on the duplicated share, which mislabels a
     * storage replay as the O-07 defect — survived the earlier dedupe on the
     * shipping path. _resolveSessionRecords now dedupes both its branches;
     * getEvents keeps its own call for the exportAll family.
     *
     * First occurrence wins: both copies are written from the same event
     * object, so every field an export column reads is identical. A record
     * with no eventId passes through untouched rather than being collapsed
     * with its neighbours — those come from builds before the field existed,
     * and merging them on some other guess would lose real rows.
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

    /**
     * Get sessions from Firebase
     */
    async getSessions(dateRange = null, groupIds = null) {
        if (!this.db) return [];

        try {
            let query = this._scopeToTeacher(this.db.collection('sessions'));

            const snapshot = await query.get();
            let sessions = window.MarsErasure.keep(snapshot.docs)
                .map(doc => ({ id: doc.id, ...doc.data() }))
                .filter(s => !s.teamRecord);

            // Filter by date range
            if (dateRange) {
                sessions = sessions.filter(s => {
                    const start = s.startTime?.toDate?.() || new Date(s.startTime);
                    if (dateRange.start && start < new Date(dateRange.start)) return false;
                    if (dateRange.end && start > new Date(dateRange.end)) return false;
                    return true;
                });
            }

            // Filter by group
            if (groupIds && groupIds.length > 0) {
                sessions = sessions.filter(s => groupIds.includes(s.teamName));
            }

            return sessions;
        } catch (error) {
            console.error('Error getting sessions:', error);
            return [];
        }
    }

    /**
     * Get interventions from Firebase
     */
    async getInterventions(dateRange = null, groupIds = null) {
        if (!this.db) return [];

        try {
            let query = this.db.collection('interventions');

            const snapshot = await query.get();
            let interventions = window.MarsErasure.keep(snapshot.docs)
                .map(doc => ({ id: doc.id, ...doc.data() }));

            // Filter by group
            if (groupIds && groupIds.length > 0) {
                interventions = interventions.filter(i => groupIds.includes(i.groupId));
            }

            return interventions;
        } catch (error) {
            console.error('Error getting interventions:', error);
            return [];
        }
    }

    /**
     * Get aggregates from Firebase
     */
    async getAggregates(groupIds = null) {
        if (!this.db) return {};

        try {
            const doc = await this.db.collection('aggregates').doc('realtime').get();

            if (!doc.exists) return {};

            const data = doc.data();

            if (groupIds && groupIds.length > 0 && data.groups) {
                const filteredGroups = {};
                groupIds.forEach(id => {
                    if (data.groups[id]) {
                        filteredGroups[id] = data.groups[id];
                    }
                });
                data.groups = filteredGroups;
            }

            return data;
        } catch (error) {
            console.error('Error getting aggregates:', error);
            return {};
        }
    }

    // ── Research instruments the analytics stream doesn't carry ──────────
    // The instruments live in their own collections (written by the questionnaire and
    // paper-survey pages), keyed by the research pseudonym. They were never
    // part of the download, so the psychometrics and paper measures were
    // missing from the research files. The hub fetches the raw docs (it owns
    // the Firestore handle + scoping) and hands them to the pure converters below.

    // Column order for the questionnaire export — the analysis datasets'
    // variable codes, in wave order (a wave leaves the columns it doesn't use
    // blank: T1 has demographics, no CL/checks; T3 has no CL/demographics).
    _questionnaireColumns() {
        const cols = ['response_id', 'student_id', 'timepoint', 'class_id', 'condition', 'timestamp'];
        for (let i = 1; i <= 8; i++) cols.push(`sflcas_${i}`);
        for (let i = 1; i <= 5; i++) cols.push(`wtc_meaning_${i}`);
        for (let i = 1; i <= 5; i++) cols.push(`wtc_form_${i}`);
        cols.push('icl_1', 'icl_2', 'ecl_1', 'ecl_2', 'ecl_3', 'gcl_1', 'gcl_2',
                  'manip_asymmetry', 'manip_sharing', 'manip_role_clarity',
                  'age', 'gender', 'l1', 'years_english',
                  'prior_ar_experience', 'prior_vr_experience',
                  // APPENDED, so existing column positions hold. The
                  // PAPER arm's join key to paper_micro_surveys: a paper
                  // student who signed in is keyed S### in student_id here
                  // and P_hex8 there. Blank for AR rows, for rows written
                  // before the column shipped, and where the student left the name
                  // box empty.
                  'paper_student_id',
                  // APPENDED for the same reason. How many responses
                  // exist for this teacher, student and timepoint, and which
                  // one the row is in submission order. See _markWaveDuplicates.
                  'duplicate_wave_count', 'duplicate_wave_rank');
        return cols;
    }

    /**
     * (teacher, student_id, timepoint) is supposed to be unique, and nothing
     * enforces it.
     *
     * research-questionnaire.html locks a wave once it has been answered, but
     * the lock is device-local localStorage AND deliberately off at the
     * kiosk, where many students share one browser. So a second submission
     * lands whenever a student uses a different device, has storage cleared,
     * or answers at the kiosk twice — and the doc id carries Date.now(), so
     * it files as a genuine create rather than overwriting. That page's own
     * source says it twice: "nothing in the export dedupes them."
     *
     * Two contradictory anxiety rows for one participant at one timepoint is
     * not a cosmetic problem. Loaded into SPSS it double-weights that student
     * in the between-groups tests, and a paired T1→T2 merge on student_id
     * fans out into a many-to-many join that silently multiplies their rows.
     *
     * The questionnaire CSV is the RAW instrument table, so no row is dropped here — deleting
     * collected responses from the archive would hide the evidence an analyst
     * needs to decide what happened. Instead every row is labelled: filter
     * `duplicate_wave_rank == 1` for a clean one-per-wave analysis set, or
     * `duplicate_wave_count > 1` to inspect the conflicts. The analysis-ready
     * tables in research-analytics-export.js do collapse them.
     *
     * Rank is by submission time, then doc id, so it does not depend on the
     * order Firestore happened to return. Rows with no student id or no
     * timepoint cannot be attributed to a participant and are never grouped —
     * collapsing two unattributable kiosk rows into "one duplicate" would
     * destroy data rather than describe it.
     *
     * @returns {Map<object, {count: number, rank: number}>} keyed by row identity
     */
    _markWaveDuplicates(rows) {
        const groups = new Map();
        const owners = new Map();   // student and wave -> the teachers the answers name
        const keyed = [];
        (rows || []).forEach((r) => {
            if (!r) return;
            const sid = String(r.studentId || '').trim();
            const wave = String(r.timepoint || '').trim();
            if (!sid || !wave) return;
            // '\u0000' as the escape, not a literal NUL byte in the source.
            // The runtime string is identical; a raw NUL made grep and
            // ripgrep classify the whole 119KB file as BINARY, so every
            // content search over the repo skipped it silently unless
            // someone thought to pass -a.
            const key = sid + '\u0000' + wave;
            keyed.push([r, sid, key]);
            if (!r.teacherUid) return;
            if (!owners.has(key)) owners.set(key, new Set());
            owners.get(key).add(r.teacherUid);
        });
        keyed.forEach(([r, sid, key]) => {
            // An answer given outside a lesson names no teacher. An S### is one
            // student, so it counts with the same student's answers that name
            // one, as in the analysis tables (_withOwner). A kiosk's P_ code can
            // repeat across teachers and stays apart. Seam ANSWER-OUTSIDE-LESSON.
            const by = !r.teacherUid && /^S\d{3,}$/.test(sid) ? owners.get(key) : null;
            const scoped = `${r.teacherUid || (by && by.size === 1 ? [...by][0] : '')}|${key}`;
            if (!groups.has(scoped)) groups.set(scoped, []);
            groups.get(scoped).push(r);
        });
        const info = new Map();
        groups.forEach((group) => {
            group.slice()
                .sort((a, b) =>
                    String(a.timestamp || '').localeCompare(String(b.timestamp || '')) ||
                    String(a.id || '').localeCompare(String(b.id || '')))
                .forEach((r, i) => info.set(r, { count: group.length, rank: i + 1 }));
        });
        return info;
    }

    questionnairesToCSV(rows) {
        if (!rows || rows.length === 0) return 'No questionnaire data';
        const cols = this._questionnaireColumns();
        const header = cols.join(',');
        const lines = this.flattenQuestionnaires(rows).map(r => cols.map(c => this.escapeCSV(r[c])).join(','));
        return [header, ...lines].join('\n');
    }

    // Both formats use the same columns. Only CSV applies cell escaping.
    flattenQuestionnaires(rows) {
        const cols = this._questionnaireColumns();
        const dupes = this._markWaveDuplicates(rows);
        const dupeRows = Array.from(dupes.values()).filter((d) => d.count > 1).length;
        if (dupeRows > 0) {
            console.warn(`questionnaires export: ${dupeRows} row(s) share a ` +
                '(teacher, student_id, timepoint) with another response — see duplicate_wave_count');
        }
        const value = (r, c) => {
            if (c === 'duplicate_wave_count') return (dupes.get(r) || {}).count || 1;
            if (c === 'duplicate_wave_rank') return (dupes.get(r) || {}).rank || 1;
            if (c === 'response_id') return window.PseudonymisedIds?.responseIdForExport?.(r.id) || null;
            if (c === 'student_id') return r.studentId || null;
            if (c === 'paper_student_id') return r.paperStudentId || null;
            // The class here is FREE TEXT (the questionnaire's own
            // "π.χ. Β2" box, shown to the whole paper arm and required at the
            // kiosk), and it sits on a row that also carries age, gender, l1
            // and years_english. Two harms: it hands whoever holds the file a
            // raw class label beside a quasi-identifier set for one named
            // cohort in one school, and it cannot be joined to analysis_main,
            // whose class_id is a C## pseudonym — a merge on it silently
            // yields zero matches. pseudonymiseId maps a known class to its
            // C##, passes an already-spec id through, and fails closed to null
            // for anything it cannot resolve; a visible gap an analyst can ask
            // about beats a reversible token they cannot see.
            if (c === 'class_id') return this._typedClassId(r.classId);
            return r[c] ?? null;
        };
        return rows.map(r => Object.fromEntries(cols.map(c => [c, value(r, c)])));
    }

    /**
     * The C## of a class typed at a paper page, whose text may differ from the
     * hub's in a space or a capital. "p 7" reaches the export as "p_7", which
     * has the form of a student's id and must not be given a student's code.
     */
    _typedClassId(text) {
        const exact = /^(p|student|team)_/.test(String(text || '')) ? null : this.pseudonymiseId(text);
        return exact || window.PseudonymisedIds?.classroomIdForTyped?.(text) || null;
    }

    flattenPaperMicroSurveys(rows) {
        return rows.map(r => {
            const p = /^paper_(.+)_W(\d+)_S(\d+)$/.exec(String(r.stationId || ''));
            const cls = p && this._typedClassId(p[1]);
            return {
                id: r.id || null,
                station_id: p ? `paper_${cls ? cls + '_' : ''}W${Number(p[2])}_S${Number(p[3])}` : null,
                student_id: r.studentId || null,
                timestamp: r.timestamp || null,
                self_shared_info: r.selfSharedInfo === undefined ? null : !!r.selfSharedInfo,
                speaking_amount: r.speakingAmount ?? null,
                team_discussed: r.teamDiscussed === undefined ? null : !!r.teamDiscussed
            };
        });
    }

    paperMicroSurveysToCSV(rows) {
        if (!rows || rows.length === 0) return 'No paper micro-survey data';
        const flat = this.flattenPaperMicroSurveys(rows);
        const cols = Object.keys(flat[0]);
        const lines = flat.map(r => cols.map(c =>
            c === 'speaking_amount' ? this.csvNumber(r[c]) : this.escapeCSV(r[c])).join(','));
        return [cols.join(','), ...lines].join('\n');
    }

    // Takes RAW paperProgress docs
    // ({classId, students:[ids], weeks{week:{id:{att,s1,s2,grade,note}}}}) and
    // flattens to one row per student × recorded week. The map is keyed by the
    // student's S### account code, so student_id joins the questionnaires
    // export directly; pseudonymiseId leaves a spec-format id unchanged and
    // hashes any legacy name key. The free-text note is dropped so nothing
    // identifying leaves in the export; the teacher's writing grade is kept.
    // Every teacher has a C01: `teacherCodes` (account id -> TCH#) tells the
    // classes of an administrator's export apart. Seam PAPER-LOG-EVERY-TEACHER.
    paperProgressToCSV(docs, teacherCodes) {
        const cols = ['class_id', 'week', 'student_id', 'attended', 'station1_done', 'station2_done', 'writing_grade', 'teacher_id'];
        const lines = [];
        (docs || []).forEach(d => {
            const weeks = (d && d.weeks) || {};
            Object.keys(weeks).sort().forEach(wk => {
                const entries = weeks[wk] || {};
                Object.keys(entries).forEach(key => {
                    const r = entries[key] || {};
                    lines.push([
                        this.escapeCSV((d && d.classId) || ''),
                        this.escapeCSV(wk),
                        this.escapeCSV(this.pseudonymiseId(key) || ''),
                        r.att ? 'true' : 'false',
                        r.s1 ? 'true' : 'false',
                        r.s2 ? 'true' : 'false',
                        this.escapeCSV(r.grade || ''),
                        this.escapeCSV(teacherCodes?.get(d.teacherUid) || '')
                    ].join(','));
                });
            });
        });
        if (lines.length === 0) return 'No paper progress data';
        return [cols.join(','), ...lines].join('\n');
    }

    /**
     * The provisional→final id crosswalk, which no export emitted.
     *
     * A device that is offline (or racing the reservation) mints a
     * PROVISIONAL id, "S001-k3f9x2q", and writes real rows under it. When the
     * central reservation lands the student becomes "S005", and every row
     * written before that moment stays keyed on the provisional. The link
     * between the two lives only in the `pseudonymised_ids` collection, which
     * nothing exported — so from the CSVs alone those rows belong to a
     * student who appears nowhere else, and the analyst has no way to know
     * they are the same person.
     *
     * ONLY provisional rows are emitted. Older clients wrote typed NAMES
     * into `internalId` (that is what scripts/repair-pseudonym-ids.mjs exists
     * to clean up, and it is a one-off that may never have run here), so
     * emitting internalId unfiltered would put a student's name in a research
     * export — precisely the leak the pseudonym-map hardening closed. Anything that is not a
     * provisional id is skipped rather than hashed: a hash of a name is not a
     * join key for anything, so it would be noise with a privacy risk
     * attached.
     */
    idCrosswalkToCSV(docs) {
        const cols = ['pseudo_id', 'provisional_id', 'assigned_at'];
        const lines = [];
        const P = (typeof window !== 'undefined') ? window.PseudonymisedIds : null;
        (docs || []).forEach(d => {
            if (!d) return;
            const internal = d.internalId;
            const pseudo = d.pseudoId || d.pseudonymId;
            if (!internal || !pseudo || internal === pseudo) return;
            // Fail CLOSED when the module is missing: without it we cannot
            // tell a provisional id from a typed name, and guessing wrong
            // leaks the name.
            if (!P || typeof P.isProvisionalStudentId !== 'function') return;
            if (!P.isProvisionalStudentId(internal)) return;
            lines.push([
                this.escapeCSV(pseudo),
                this.escapeCSV(internal),
                this.escapeCSV(d.assignedAt || d.updatedAt || '')
            ].join(','));
        });
        if (lines.length === 0) return 'No id crosswalk data';
        return [cols.join(','), ...lines].join('\n');
    }

    /**
     * The learners seen in two studies' windows (analytics/study-windows.js,
     * built by the hub's Admin export), for an analyst to leave out: no
     * learner takes part in two studies. One row per teacher and pseudonym.
     */
    studyOverlapToCSV(rows) {
        const cols = ['teacher_id', 'student_id', 'studies', 'first_day', 'last_day'];
        if (!Array.isArray(rows) || rows.length === 0) return 'No study overlap data';
        return [cols.join(','), ...rows.map((r) =>
            cols.map((c) => this.escapeCSV(r[c] === null || r[c] === undefined ? '' : r[c])).join(','))].join('\n');
    }

    /** The same rows for the JSON bundle. */
    flattenIdCrosswalk(docs) {
        const csv = this.idCrosswalkToCSV(docs);
        if (csv.indexOf('No id crosswalk') === 0) return [];
        const [, ...rows] = csv.split('\n');
        return rows.map((line) => {
            const [pseudo_id, provisional_id, assigned_at] = line.split(',');
            return { pseudo_id, provisional_id, assigned_at: assigned_at || null };
        });
    }

    // Flatten raw paperProgress docs to anonymised rows for the JSON bundle
    // (same shape as the CSV, minus notes).
    flattenPaperProgress(docs, teacherCodes) {
        const rows = [];
        (docs || []).forEach(d => {
            const weeks = (d && d.weeks) || {};
            Object.keys(weeks).sort().forEach(wk => {
                const entries = weeks[wk] || {};
                Object.keys(entries).forEach(key => {
                    const r = entries[key] || {};
                    rows.push({
                        class_id: (d && d.classId) || null,
                        week: wk,
                        student_id: this.pseudonymiseId(key) || null,
                        attended: !!r.att, station1_done: !!r.s1, station2_done: !!r.s2,
                        writing_grade: r.grade || null,
                        teacher_id: teacherCodes?.get(d.teacherUid) || null
                    });
                });
            });
        });
        return rows;
    }

    // ==========================================
    // CSV EXPORT
    // ==========================================

    /**
     * Export full dataset to CSV (multiple files as ZIP)
     */
    exportToCSV(data) {
        const csvFiles = {
            'events.csv': this.eventsToCSV(data.events),
            // Pass the events so the per-session outcome columns
            // can be aggregated instead of read from fields nobody writes.
            'sessions.csv': this.sessionsToCSV(data.sessions, data.events),
            'interventions.csv': this.interventionsToCSV(data.interventions),
            'summary.csv': this.summaryToCSV(data.summary),
            'group_aggregates.csv': this.aggregatesToCSV(data.aggregates)
        };

        return csvFiles;
    }

    /**
     * Convert events array to CSV string
     */
    eventsToCSV(events) {
        if (events.length === 0) {
            return 'No events data';
        }

        // Define columns for events (expanded for new analytics + professional vocabulary)
        const columns = [
            'event_id',
            'timestamp',
            'event_type',
            'participant_id',
            'group_id',
            'role',
            'location_index',
            'word_count',
            'char_count',
            'action',
            'sharing_method',
            'score',
            'duration_ms',
            'hint_type',
            'vocab_term',
            'content_type',
            'scaffolding_level',
            'time_to_first_input_ms',
            'reading_time_sec',
            'writing_time_sec',
            'possible_paste',
            // Professional vocabulary metrics (real-time NLP)
            'professional_vocab_count',
            'professional_vocab_ratio',
            'type_token_ratio',
            'avg_word_length',
            'unique_words',
            'professional_terms_used',
            'response_text'
        ];

        const rows = events.map(event => {
            const data = event.data || {};
            return [
                this.escapeCSV(event.id || ''),
                this.formatTimestamp(event.timestamp),
                this.escapeCSV(event.eventType || ''),
                this.escapeCSV(this.pseudonymiseId(event.participantId || data.userEmail) || ''),
                // The id comes first. The event envelope carries teamId, an
                // exportable T### pseudonym; teamName is the student-chosen
                // display name, which pseudonymiseTeamId correctly refuses to
                // map, so asking for it first emptied the column.
                this.escapeCSV(this.pseudonymiseTeamId(
                    event.teamId || event.teamName || data.teamName || data.groupId) || ''),
                this.escapeCSV(data.role || ''),
                // The numeric columns as numbers or blanks (csvNumber).
                this.csvNumber(data.locationIndex),
                this.csvNumber(data.wordCount),
                this.csvNumber(data.characterCount ?? data.responseLength),
                this.escapeCSV(data.action || ''),
                this.escapeCSV(data.method || data.sharingMethod || ''),
                this.csvNumber(data.score),
                this.csvNumber(data.duration ?? data.durationSeconds),
                this.escapeCSV(data.hintType || ''),
                this.escapeCSV(data.term || ''),
                this.escapeCSV(data.contentType || ''),
                this.escapeCSV(data.level || ''),
                this.csvNumber(data.timeToFirstInputMs),
                this.csvNumber(data.phase === 'reading' ? data.durationSeconds : null),
                this.csvNumber(data.phase === 'writing' ? data.durationSeconds : null),
                data.possiblePaste ? 'true' : '',
                // Professional vocabulary metrics
                this.csvNumber(data.professionalVocabCount),
                this.csvNumber(data.professionalVocabRatio),
                this.csvNumber(data.typeTokenRatio),
                this.csvNumber(data.avgWordLength),
                this.csvNumber(data.uniqueWords),
                this.escapeCSV((data.professionalTermsUsed || []).join(';')), // Semicolon-separated
                this.escapeCSV((data.responseText || '').substring(0, 500)) // Truncate for CSV
            ].join(',');
        });

        return [columns.join(','), ...rows].join('\n');
    }

    /**
     * Five session_log columns were blank on 100% of rows because they
     * read fields that no writer produces:
     *
     *     session.currentLocationIndex ?? ''
     *     session.progressPercentage ?? ''
     *     session.totalWordsWritten ?? ''
     *     session.collaborationMetrics?.infoSharingEvents ?? ''
     *     session.collaborationMetrics?.interdependenceScore ?? ''
     *
     * la-module's sessionData carries none of them and nothing mutates them
     * onto the doc afterwards, so the export "succeeded" with an alert of N
     * sessions while every per-session outcome column was empty. The signal
     * lives in the `events` collection, which the session_log table never joined.
     *
     * Computing at export time rather than stamping at write time is
     * deliberate: a writer-side fix only helps data collected AFTER it ships,
     * and sessions have already been run. Aggregating from events populates
     * the whole dataset, old rows included.
     *
     * A stamped value still wins where one exists, so the aggregation composes with the
     * heartbeat stamp added for the dashboard rather than fighting
     * it.
     *
     * @param {Array} events - the session's events, or all events; rows with
     *   no matching sessionId simply aggregate to null.
     */
    _sessionAggregates(session, events) {
        const sessionId = session.sessionId || session.id;
        const mine = (events || []).filter(e =>
            e.sessionId === sessionId ||
            (e.data && e.data.sessionId === sessionId));

        const locationOf = (e) => {
            // Only events that genuinely carry an index. Defaulting a
            // location-less event to 0 would report every session as having
            // reached station 1 — the no-station shape.
            const v = e.data?.locationIndex ?? e.locationIndex;
            return (typeof v === 'number' && isFinite(v) && v >= 0) ? v : null;
        };

        let finalLocation = null;
        for (const e of mine) {
            const loc = locationOf(e);
            if (loc !== null && (finalLocation === null || loc > finalLocation)) {
                finalLocation = loc;
            }
        }

        // Words: the LAST submission at each location, summed. Summing every
        // submission would double-count a student who revised, and
        // research-data-export already treats the latest submission at a
        // location as the finished artifact.
        const lastWordsByLocation = new Map();
        for (const e of mine) {
            if (e.eventType !== 'writing_submission') continue;
            const words = e.data?.wordCount ?? e.wordCount;
            if (typeof words !== 'number' || !isFinite(words)) continue;
            lastWordsByLocation.set(locationOf(e), words);   // later events overwrite
        }
        const totalWords = lastWordsByLocation.size > 0
            ? [...lastWordsByLocation.values()].reduce((a, b) => a + b, 0)
            : null;

        const infoSharingRaw = mine.filter(e => e.eventType === 'cases_info_sharing');
        const infoSharing = infoSharingRaw.length;
        // The dedupe seam, alongside the raw count, never replacing it.
        const infoSharingSeam = MARSVET_dedupeInfoSharing(infoSharingRaw);

        // Denominator: the configured stations-per-session, but never fewer
        // than the highest station actually reached — a scenario with more
        // locations than the constant must not export progress above 100%,
        // and one with fewer must not be capped below what was observed.
        // (Reading the constant rather than hardcoding it is what keeps the
        // old hardcoded-3 defect from being reintroduced here.)
        const configured = window.ResearchConfig?.STATIONS_PER_SESSION || 2;
        const stations = finalLocation === null
            ? configured
            : Math.max(configured, finalLocation + 1);
        const progress = finalLocation === null
            ? null
            : Math.min(100, Math.round(((finalLocation + 1) / stations) * 100));

        return {
            finalLocation,
            progress,
            totalWords,
            // 0 is a real observation — a team that shared nothing — so `??`
            // rather than `||`, and null only when there are no events at all
            // to have counted.
            infoSharing: mine.length > 0 ? infoSharing : null,
            // Same null rule as the raw count, so the two columns are comparable
            // row for row rather than one being 0 where the other is blank.
            infoSharingDeduped: mine.length > 0 ? infoSharingSeam.deduped : null,
            infoSharingDoubleCounted: mine.length > 0 ? infoSharingSeam.collapsed > 0 : null,
        };
    }

    /**
     * Convert sessions array to CSV string
     *
     * @param {Array} events - optional; when supplied, the per-session
     *   outcome columns are aggregated from it (see _sessionAggregates).
     *   Omitted, the columns fall back to the session doc's own fields,
     *   which leaves them blank for a row with no events.
     */
    sessionsToCSV(sessions, events = null) {
        if (sessions.length === 0) {
            return 'No sessions data';
        }

        const columns = [
            'session_id',
            'participant_id',
            'group_id',
            'role',
            'scenario_id',
            'start_time',
            'end_time',
            'duration_minutes',
            'final_location',
            'progress_percentage',
            'total_words_written',
            'info_sharing_events',
            'collaboration_score',
            'cefr_level',
            // APPENDED, never inserted. Putting the seam columns beside
            // info_sharing_events would read better and would shift every
            // column after it, silently breaking any positional import
            // already written against the CSV.
            'info_sharing_events_deduped',
            'info_sharing_double_counted',
            // APPENDED, for the same reason the two seam columns
            // were: putting it beside collaboration_score would read better
            // and would shift every column after it.
            //
            // How many of collaboration_score's four 25-point components were
            // actually measurable. The score is rescaled over them, so a
            // three-component 80 and a four-component 80 are different
            // measurements wearing the same number, so this column says which one
            // a row was.
            'collaboration_score_components',
            // Appended: sequence or library extension, from scenario_id
            // (see MARSVET_scenarioKind).
            'scenario_kind'
        ];

        const rows = sessions.map(session => {
            const startTime = session.startTime?.toDate?.() || new Date(session.startTime);
            const endTime = session.endTime?.toDate?.() || (session.endTime ? new Date(session.endTime) : null);
            const durationMs = endTime ? (endTime - startTime) : 0;
            const agg = events ? this._sessionAggregates(session, events) : null;
            // The counts, scores and durations as numbers or blanks
            // (csvNumber), whatever the session document stored.
            const pick = (stamped, computed) => this.csvNumber(stamped ?? computed ?? '');

            return [
                this.escapeCSV(session.id || ''),
                this.escapeCSV(this.pseudonymiseId(session.participantId || session.userEmail) || ''),
                // The id comes first; sessionData.teamId is built from the team
                // blob (la-module) and is the exportable pseudonym.
                this.escapeCSV(this.pseudonymiseTeamId(session.teamId || session.teamName) || ''),
                this.escapeCSV(session.role || ''),
                this.escapeCSV(session.scenarioId || ''),
                this.formatTimestamp(startTime),
                endTime ? this.formatTimestamp(endTime) : '',
                this.csvNumber(Math.round(durationMs / 60000)),
                pick(session.currentLocationIndex, agg?.finalLocation),
                pick(session.progressPercentage, agg?.progress),
                pick(session.totalWordsWritten, agg?.totalWords),
                pick(session.collaborationMetrics?.infoSharingEvents, agg?.infoSharing),
                // collaboration_score is NOT computed here. It is
                // interdependenceScore, a 0-100 composite of four sub-metrics
                // held in cases-framework's live memory. Two are derivable
                // from events, one (negotiation) has no emitter at all, and
                // one is infoIntegrationScore — whose value across
                // unvalidated locations is an open decision.
                // Reconstructing three quarters of a composite
                // and guessing the rest would replace a blank column with a
                // wrong number. Its writer arrives with the live-progress fields.
                this.csvNumber(session.collaborationMetrics?.interdependenceScore ?? ''),
                // The field la-module actually writes (the class's CEFR level,
                // stamped at session start). session.cefrLevel had no writer,
                // so the column was blank on every row.
                this.escapeCSV(session.cefrLevelPerSession || ''),
                // No `pick()` fallback to a stamped field: no
                // writer produces a deduped count, so falling back would put
                // the RAW number in the corrected column — the one mistake
                // that would make the correction actively misleading.
                agg?.infoSharingDeduped ?? '',
                agg?.infoSharingDoubleCounted === null || agg?.infoSharingDoubleCounted === undefined
                    ? '' : (agg.infoSharingDoubleCounted ? 'true' : 'false'),
                // Blank, never 0, when the writer did not stamp it: sessions
                // recorded before the field existed genuinely do not know
                // their denominator, and a 0 would claim the score came from
                // no components at all. Same rule as the deduped column above.
                this.csvNumber(session.collaborationMetrics?.interdependenceComponents ?? ''),
                MARSVET_scenarioKind(session.scenarioId)
            ].join(',');
        });

        return [columns.join(','), ...rows].join('\n');
    }

    /**
     * Convert interventions array to CSV string
     */
    interventionsToCSV(interventions) {
        if (interventions.length === 0) {
            return 'No interventions data';
        }

        const columns = [
            'intervention_id',
            'timestamp',
            'group_id',
            'type',
            'trigger',
            'action',
            'teacher_id',
            'resolved',
            'notes'
        ];

        const rows = interventions.map(int => {
            return [
                this.escapeCSV(int.id || ''),
                this.formatTimestamp(int.timestamp),
                this.escapeCSV(int.groupId || ''),
                this.escapeCSV(int.type || ''),
                this.escapeCSV(int.trigger || ''),
                this.escapeCSV(int.action || ''),
                this.escapeCSV(int.teacherId || ''),
                int.resolved ? 'true' : 'false',
                this.escapeCSV(int.notes || '')
            ].join(',');
        });

        return [columns.join(','), ...rows].join('\n');
    }

    /**
     * Convert summary statistics to CSV
     */
    summaryToCSV(summary) {
        const rows = [
            'metric,value',
            `total_events,${summary.totalEvents || 0}`,
            `total_sessions,${summary.totalSessions || 0}`,
            `total_groups,${summary.totalGroups || 0}`,
            `total_participants,${summary.totalParticipants || 0}`,
            // Appended, never inserted — column order is a contract.
            `unpseudonymised_participants,${summary.unpseudonymisedParticipants || 0}`,
            `avg_session_duration_min,${summary.avgSessionDuration || 0}`,
            `avg_words_per_session,${summary.avgWordsPerSession || 0}`,
            `avg_collaboration_score,${summary.avgCollaborationScore || 0}`,
            `total_info_sharing_events,${summary.totalInfoSharingEvents || 0}`,
            `total_negotiation_events,${summary.totalNegotiationEvents || 0}`,
            `avg_turn_balance,${summary.avgTurnBalance || 0}`,
            `total_hint_usage,${summary.totalHintUsage || 0}`,
            `total_vocab_interactions,${summary.totalVocabInteractions || 0}`,
            `total_content_panel_interactions,${summary.totalContentInteractions || 0}`,
            `scaffolding_high_count,${summary.scaffoldingBreakdown?.high || 0}`,
            `scaffolding_medium_count,${summary.scaffoldingBreakdown?.medium || 0}`,
            `scaffolding_low_count,${summary.scaffoldingBreakdown?.low || 0}`,
            `avg_time_to_first_input_ms,${summary.avgTimeToFirstInput || 0}`,
            `total_reading_time_sec,${summary.totalReadingTime || 0}`,
            `total_writing_time_sec,${summary.totalWritingTime || 0}`,
            `total_text_revisions,${summary.totalTextRevisions || 0}`,
            `possible_paste_events,${summary.possiblePasteEvents || 0}`,
            // Professional vocabulary metrics (real-time NLP)
            `total_professional_vocab_count,${summary.totalProfessionalVocabCount || 0}`,
            `avg_professional_vocab_ratio,${summary.avgProfessionalVocabRatio || 0}`,
            `avg_type_token_ratio,${summary.avgTypeTokenRatio || 0}`,
            `unique_professional_terms_count,${summary.uniqueProfessionalTermsCount || 0}`
        ];

        // Counts and averages summed from stored values: each value a number
        // or a blank (csvNumber), so a stored string cannot ride along.
        return rows.map((line, i) => {
            if (i === 0) return line;
            const at = line.indexOf(',');
            return line.slice(0, at + 1) + this.csvNumber(line.slice(at + 1));
        }).join('\n');
    }

    /**
     * Convert aggregates to CSV
     */
    aggregatesToCSV(aggregates) {
        if (!aggregates.groups) {
            return 'No aggregate data';
        }

        const columns = [
            'group_id',
            'event_count',
            'member_count',
            'avg_progress',
            'turn_balance',
            'info_sharing_events',
            'negotiation_events',
            'total_words',
            'activity_rate'
        ];

        // Counts and rates built from stored values: numbers or blanks.
        const num = (v) => this.csvNumber(v || 0);
        const rows = Object.entries(aggregates.groups).map(([groupId, data]) => {
            return [
                this.escapeCSV(groupId),
                num(data.eventCount),
                num(data.memberCount),
                num(data.averageProgress),
                num(data.turnBalance),
                num(data.infoSharingEvents),
                num(data.negotiationEvents),
                num(data.totalWords),
                num(data.activityRate)
            ].join(',');
        });

        return [columns.join(','), ...rows].join('\n');
    }

    // ==========================================
    // JSON EXPORT
    // ==========================================

    /**
     * Export full dataset to JSON
     */
    exportToJSON(data) {
        return JSON.stringify(data, null, 2);
    }

    // ==========================================
    // PARQUET EXPORT (Apache Arrow format simulation)
    // ==========================================

    /**
     * Export to Parquet-like format (JSON with schema for Arrow conversion)
     * Note: True Parquet requires server-side processing. exportToParquet() creates
     * an Arrow-compatible JSON that can be converted.
     */
    exportToParquet(data) {
        // Define schema for each table
        const parquetData = {
            schema: {
                events: {
                    fields: [
                        { name: 'event_id', type: 'string', nullable: false },
                        { name: 'timestamp', type: 'timestamp', nullable: false },
                        { name: 'event_type', type: 'string', nullable: false },
                        { name: 'participant_id', type: 'string', nullable: true },
                        { name: 'group_id', type: 'string', nullable: true },
                        { name: 'role', type: 'string', nullable: true },
                        { name: 'location_index', type: 'int32', nullable: true },
                        { name: 'word_count', type: 'int32', nullable: true },
                        { name: 'score', type: 'float64', nullable: true }
                    ]
                },
                sessions: {
                    fields: [
                        { name: 'session_id', type: 'string', nullable: false },
                        { name: 'participant_id', type: 'string', nullable: false },
                        { name: 'group_id', type: 'string', nullable: true },
                        { name: 'role', type: 'string', nullable: true },
                        { name: 'start_time', type: 'timestamp', nullable: false },
                        { name: 'end_time', type: 'timestamp', nullable: true },
                        { name: 'duration_ms', type: 'int64', nullable: true },
                        { name: 'progress_percentage', type: 'int32', nullable: true },
                        { name: 'collaboration_score', type: 'int32', nullable: true }
                    ]
                }
            },
            data: {
                events: this.normalizeEventsForParquet(data.events),
                sessions: this.normalizeSessionsForParquet(data.sessions, data.events)
            },
            metadata: data.exportMetadata
        };

        return JSON.stringify(parquetData, null, 2);
    }

    /**
     * Normalize events for Parquet schema
     */
    normalizeEventsForParquet(events) {
        return events.map(event => ({
            event_id: event.id || '',
            timestamp: this.toISOTimestamp(event.timestamp),
            event_type: event.eventType || '',
            participant_id: this.pseudonymiseId(event.participantId || event.userEmail) || null,
            // The id comes first; see the CSV writer above.
            group_id: this.pseudonymiseTeamId(
                event.teamId || event.teamName || event.groupId) || null,
            role: event.role || null,
            location_index: event.locationIndex ?? null,
            word_count: event.wordCount ?? null,
            score: event.score ?? null
        }));
    }

    /**
     * Normalize sessions for Parquet schema
     */
    // The JSON/parquet variant read the same absent field, so
    // progress_percentage was null on every row here too. Same aggregation,
    // same precedence: a stamped value wins, otherwise it is computed.
    normalizeSessionsForParquet(sessions, events = null) {
        return sessions.map(session => {
            const startTime = session.startTime?.toDate?.() || new Date(session.startTime);
            const endTime = session.endTime?.toDate?.() || (session.endTime ? new Date(session.endTime) : null);
            const agg = events ? this._sessionAggregates(session, events) : null;

            return {
                session_id: session.id || '',
                participant_id: this.pseudonymiseId(session.participantId || session.userEmail) || '',
                // The id comes first; see the CSV writer above.
                group_id: this.pseudonymiseTeamId(session.teamId || session.teamName) || null,
                role: session.role || null,
                start_time: startTime.toISOString(),
                end_time: endTime ? endTime.toISOString() : null,
                duration_ms: endTime ? (endTime - startTime) : null,
                progress_percentage: session.progressPercentage ?? agg?.progress ?? null,
                // See sessionsToCSV: deliberately not reconstructed.
                collaboration_score: session.collaborationMetrics?.interdependenceScore ?? null
            };
        });
    }

    // ==========================================
    // DATA ANONYMIZATION
    // ==========================================

    /**
     * Anonymize a dataset
     * @param {Array} dataset - Array of records to anonymize
     * @returns {Array} Anonymized dataset
     */
    anonymizeDataset(dataset) {
        if (!Array.isArray(dataset)) return dataset;

        return dataset.map(record => this.anonymizeRecord(record));
    }

    /**
     * Anonymize a single record
     */
    anonymizeRecord(record) {
        // Arrays of primitives (professionalTermsUsed, dissenterRoles,
        // tapSequence, ...) reach here item by item via anonymizeDataset;
        // spreading a string would turn it into a char-indexed object.
        if (record === null || typeof record !== 'object') return record;
        const anonymized = { ...record };

        // Hash fields that should be anonymized
        this.anonymizationConfig.fieldsToAnonymize.forEach(field => {
            if (anonymized[field]) {
                anonymized.participantId = this.pseudonymiseId(anonymized[field]);
                delete anonymized[field];
            }
        });

        // Translate participantId to pseudonymised format if present
        if (anonymized.participantId) {
            anonymized.participantId = this.pseudonymiseId(anonymized.participantId);
        }

        // Translate teamName/groupId to pseudonymised format if present
        if (anonymized.teamName) {
            anonymized.teamName = this.pseudonymiseTeamId(anonymized.teamName);
        }
        if (anonymized.groupId) {
            anonymized.groupId = this.pseudonymiseTeamId(anonymized.groupId);
        }

        // Remove sensitive fields entirely
        this.anonymizationConfig.fieldsToRemove.forEach(field => {
            delete anonymized[field];
        });

        // Recursively anonymize nested objects
        Object.keys(anonymized).forEach(key => {
            if (typeof anonymized[key] === 'object' && anonymized[key] !== null) {
                if (Array.isArray(anonymized[key])) {
                    anonymized[key] = this.anonymizeDataset(anonymized[key]);
                } else {
                    anonymized[key] = this.anonymizeRecord(anonymized[key]);
                }
            }
        });

        return anonymized;
    }

    /**
     * Pseudonymise an ID using the PseudonymisedIds module.
     * Falls back to hash-based anonymization if the module is not available.
     * @param {string} value - The ID to pseudonymise
     * @returns {string} Pseudonymised ID (S001 format) or hashed fallback
     */
    pseudonymiseId(value) {
        if (!value) return null;

        // translate() first, hash as the floor.
        //
        // The right place for this is loading pseudonymised-ids.js on the dashboard
        // page at all (see teacher-dashboard.html): without it every id fell
        // to hashValue(), whose salt was regenerated on EVERY page load, so
        // the same student exported under a different id every time and no
        // longitudinal join across weeks 1-6 could hold.
        //
        // But loading the module alone would have been a fix worse than the
        // bug. translate() ends in `return internalId` for anything it has no
        // mapping for, and the mappings live in the
        // STUDENT's localStorage — a teacher's browser has none. Callers here
        // pass `participantId || userEmail`, so the fallback path would have
        // exported RAW STUDENT EMAILS where it previously exported a hash:
        // an analysis problem traded for a privacy breach.
        //
        // So a pass-through is treated as "not pseudonymised" unless it is
        // already in spec format, and hashed instead. participantId is
        // spec-format S### and passes through untouched, which is the case
        // that matters and the one the fix is about.
        if (window.PseudonymisedIds) {
            const translated = window.PseudonymisedIds.translate(value);
            // `_isSpecFormatId` was a PRIVATE copy of the
            // spec-format test that matched only `^S\d{3}$`, so a device
            // PROVISIONAL id ("S001-k3f9x2q") — which translate() returns
            // unchanged because it IS the pseudonym until the reservation
            // lands — failed both guards and fell through to null. That blanked
            // `participant_id` for every offline-minted row, in the one export
            // module the hub actually loads. One shared predicate now.
            if (translated && translated !== value) return translated;
            if (this._isExportable(translated)) return translated;
        }

        // FAILS CLOSED. Returning hashValue(value) would be a 32-bit
        // non-cryptographic digest, salted per device.
        //
        // Against a class roster that is not pseudonymisation, it is an
        // obfuscation anyone holding the export and a list of names can undo:
        // the input space is thirty people, so a school insider recovers the
        // mapping by hashing the roster and comparing. A 32-bit output makes
        // collisions likely on top of that, so the column was neither private
        // nor reliable.
        //
        // The pseudonymisation firewall's principle is settled: an
        // identifier it cannot map must not be handed back. Failing closed is that
        // principle one layer out. A null column is a visible gap an analyst
        // can ask about; a reversible token is an invisible one.
        //
        // The path that matters is unaffected: participantId is spec-format
        // S### and passes through above untouched. Reaching here means the
        // module is absent or the value was never pseudonymised at all.
        return null;
    }

    /**
     * The id formats PseudonymisedIds mints. Anything else coming back
     * unchanged from translate() is the raw input, not a pseudonym.
     */
    _isExportable(value) {
        // DELEGATES to the module, which owns the definition.
        // _isExportable was `_isSpecFormatId`, a hand-copied regex set that omitted the
        // provisional form and so dropped every offline-minted row.
        if (window.PseudonymisedIds &&
            typeof window.PseudonymisedIds.isExportablePseudonym === 'function') {
            return window.PseudonymisedIds.isExportablePseudonym(value);
        }
        // ⚠ THE MODULE IS THERE BUT OLDER THAN THE EXPORTER. On a service-worker
        // PWA the two are cached independently, so a device can hold a new
        // data-export.js beside a pseudonymised-ids.js without the shared
        // predicate. Failing closed here would blank EVERY id column on that
        // device — turning a stale cache into silent data loss, which is worse
        // than a stale predicate. The literal below is the same predicate,
        // kept only for that window; the module's copy is the one that governs,
        // and a test pins the two to identical answers.
        // The literal includes the paper shape (P_hex8), as the module does.
        return typeof value === 'string' &&
            (/^S\d{3}$/.test(value) || /^T\d{3}$/.test(value) ||
             /^C\d{2}$/.test(value) || /^SCH\d$/.test(value) || /^TCH\d$/.test(value) ||
             /^S\d{3}-[a-z0-9]{4,}$/.test(value) || /^P_[0-9a-f]{8}$/.test(value));
    }

    /**
     * Pseudonymise a team ID using the PseudonymisedIds module.
     * @param {string} value - The team ID or team name to pseudonymise
     * @returns {string} Pseudonymised team ID (T001 format) or hashed fallback
     */
    pseudonymiseTeamId(value) {
        if (!value) return null;

        if (window.PseudonymisedIds) {
            if (typeof value === 'string' && value.startsWith('team_')) {
                return window.PseudonymisedIds.getTeamPseudoId(value);
            }
            // Same pass-through guard as pseudonymiseId: an unmapped
            // team NAME would otherwise be exported verbatim.
            const translated = window.PseudonymisedIds.translate(value);
            if (translated && translated !== value) return translated;
            // Same shared predicate as pseudonymiseId.
            if (this._isExportable(translated)) return translated;
        }

        // Fails closed, same reasoning as pseudonymiseId. A team NAME is
        // chosen by students and is often a small joke about who is in it,
        // so a reversible digest of it is no better here than it is there.
        return null;
    }

    // hashValue() and generateSalt() lived here and are GONE.
    //
    // They were the pseudonymisation fallback: a 32-bit non-cryptographic
    // digest with a device-local salt, plus the machinery to persist that
    // salt. Both callers now fail closed instead (see pseudonymiseId), so the
    // hash had no reachable use — and leaving an unreachable one available
    // invites the next author to reach for it.
    //
    // The persisted salt key `marsvet_export_hash_salt` is deliberately NOT
    // cleaned up here: it is device-local, contains no identifier, and the
    // shared-device logout sweep in app.js already clears every `marsvet*`
    // key. Writing a migration to delete a random string would be more code
    // than the thing it deletes.

    // ==========================================
    // SUMMARY STATISTICS
    // ==========================================

    /**
     * Calculate summary statistics for export
     */
    calculateSummaryStatistics(data) {
        const summary = {
            totalEvents: data.events.length,
            totalSessions: data.sessions.length,
            totalInterventions: data.interventions.length,
            totalGroups: 0,
            totalParticipants: 0,
            // Sessions whose learner could NOT be pseudonymised, and so are
            // absent from totalParticipants. Reported rather than folded in:
            // failing closed is only an improvement if the resulting gap is
            // visible — a silent one just looks like a smaller cohort.
            unpseudonymisedParticipants: 0,
            avgSessionDuration: 0,
            avgWordsPerSession: 0,
            avgCollaborationScore: 0,
            avgTurnBalance: 0,
            totalInfoSharingEvents: 0,
            totalNegotiationEvents: 0,
            eventTypeDistribution: {},
            roleDistribution: { navigator: 0, narrator: 0, recorder: 0, critic: 0 }
        };

        // Count unique groups and participants
        const groups = new Set();
        const participants = new Set();

        data.sessions.forEach(session => {
            if (session.teamName) groups.add(session.teamName);
            if (session.participantId || session.userEmail) {
                // pseudonymiseId now fails closed, so an unmappable id comes
                // back null. Adding it would count "the participants we could
                // not identify" as ONE participant, in a summary a reader
                // takes as a headcount.
                const pid = this.pseudonymiseId(session.participantId || session.userEmail);
                if (pid) participants.add(pid);
                else summary.unpseudonymisedParticipants++;
            }
        });

        summary.totalGroups = groups.size;
        summary.totalParticipants = participants.size;

        // Calculate session averages
        let totalDuration = 0;
        let totalWords = 0;
        let totalCollab = 0;
        let collabCount = 0;

        data.sessions.forEach(session => {
            if (session.startTime && session.endTime) {
                const start = session.startTime?.toDate?.() || new Date(session.startTime);
                const end = session.endTime?.toDate?.() || new Date(session.endTime);
                totalDuration += (end - start) / 60000; // minutes
            }

            if (session.totalWordsWritten) {
                totalWords += session.totalWordsWritten;
            }

            if (session.collaborationMetrics?.interdependenceScore) {
                totalCollab += session.collaborationMetrics.interdependenceScore;
                collabCount++;
            }
        });

        if (data.sessions.length > 0) {
            summary.avgSessionDuration = Math.round(totalDuration / data.sessions.length);
            summary.avgWordsPerSession = Math.round(totalWords / data.sessions.length);
        }

        if (collabCount > 0) {
            summary.avgCollaborationScore = Math.round(totalCollab / collabCount);
        }

        // Initialize new metrics
        summary.totalHintUsage = 0;
        summary.totalVocabInteractions = 0;
        summary.totalContentInteractions = 0;
        summary.scaffoldingBreakdown = { high: 0, medium: 0, low: 0 };
        summary.totalReadingTime = 0;
        summary.totalWritingTime = 0;
        summary.totalTextRevisions = 0;
        summary.possiblePasteEvents = 0;
        let timeToFirstInputSum = 0;
        let timeToFirstInputCount = 0;

        // Professional vocabulary metrics
        summary.totalProfessionalVocabCount = 0;
        let professionalVocabRatioSum = 0;
        let professionalVocabRatioCount = 0;
        let typeTokenRatioSum = 0;
        let typeTokenRatioCount = 0;
        const allProfessionalTerms = new Set();

        // Count event types
        data.events.forEach(event => {
            const type = event.eventType || 'unknown';
            const eventData = event.data || {};
            summary.eventTypeDistribution[type] = (summary.eventTypeDistribution[type] || 0) + 1;

            if (eventData.role) {
                summary.roleDistribution[eventData.role] = (summary.roleDistribution[eventData.role] || 0) + 1;
            }

            if (type.includes('info_sharing')) {
                summary.totalInfoSharingEvents++;
            }

            if (type.includes('negotiation')) {
                summary.totalNegotiationEvents++;
            }

            // New metrics
            if (type === 'hint_usage') {
                summary.totalHintUsage++;
            }

            if (type === 'vocabulary_interaction') {
                summary.totalVocabInteractions++;
            }

            if (type === 'content_interaction') {
                summary.totalContentInteractions++;
            }

            if (type === 'scaffolding_selection' && eventData.level) {
                summary.scaffoldingBreakdown[eventData.level] = (summary.scaffoldingBreakdown[eventData.level] || 0) + 1;
            }

            if (type === 'task_phase_time') {
                if (eventData.phase === 'reading') {
                    summary.totalReadingTime += eventData.durationSeconds || 0;
                } else if (eventData.phase === 'writing') {
                    summary.totalWritingTime += eventData.durationSeconds || 0;
                }
            }

            if (type === 'text_change') {
                summary.totalTextRevisions++;
                if (eventData.possiblePaste) {
                    summary.possiblePasteEvents++;
                }
            }

            if (type === 'time_to_first_input' && eventData.timeToFirstInputMs) {
                timeToFirstInputSum += eventData.timeToFirstInputMs;
                timeToFirstInputCount++;
            }

            // Professional vocabulary metrics (from writing_submission and professional_vocabulary events)
            if (type === 'writing_submission' || type === 'professional_vocabulary') {
                if (eventData.professionalVocabCount) {
                    summary.totalProfessionalVocabCount += eventData.professionalVocabCount;
                }
                if (eventData.professionalVocabRatio !== undefined && eventData.professionalVocabRatio !== null) {
                    professionalVocabRatioSum += eventData.professionalVocabRatio;
                    professionalVocabRatioCount++;
                }
                if (eventData.typeTokenRatio !== undefined && eventData.typeTokenRatio !== null) {
                    typeTokenRatioSum += eventData.typeTokenRatio;
                    typeTokenRatioCount++;
                }
                // Collect unique professional terms used
                (eventData.professionalTermsUsed || []).forEach(term => allProfessionalTerms.add(term));
            }
        });

        summary.avgTimeToFirstInput = timeToFirstInputCount > 0
            ? Math.round(timeToFirstInputSum / timeToFirstInputCount)
            : 0;

        // Calculate professional vocabulary averages
        summary.avgProfessionalVocabRatio = professionalVocabRatioCount > 0
            ? Math.round((professionalVocabRatioSum / professionalVocabRatioCount) * 10000) / 10000
            : 0;
        summary.avgTypeTokenRatio = typeTokenRatioCount > 0
            ? Math.round((typeTokenRatioSum / typeTokenRatioCount) * 10000) / 10000
            : 0;
        summary.uniqueProfessionalTermsCount = allProfessionalTerms.size;

        // Calculate turn balance from aggregates
        if (data.aggregates?.groups) {
            let totalBalance = 0;
            let groupCount = 0;

            Object.values(data.aggregates.groups).forEach(group => {
                if (group.turnBalance) {
                    totalBalance += group.turnBalance;
                    groupCount++;
                }
            });

            if (groupCount > 0) {
                summary.avgTurnBalance = Math.round(totalBalance / groupCount);
            }
        }

        return summary;
    }

    // ==========================================
    // EXPORT JOB QUEUE
    // ==========================================

    /**
     * Queue an export job for processing
     */
    queueExport(options) {
        const jobId = `export_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

        const job = {
            id: jobId,
            status: 'queued',
            options,
            createdAt: new Date().toISOString(),
            progress: 0,
            result: null,
            error: null
        };

        this.exportQueue.push(job);
        this.processQueue();

        return jobId;
    }

    /**
     * Get job status
     */
    getJobStatus(jobId) {
        return this.exportQueue.find(j => j.id === jobId) || null;
    }

    /**
     * Process export queue
     */
    async processQueue() {
        if (this.isProcessing || this.exportQueue.length === 0) return;

        this.isProcessing = true;

        while (this.exportQueue.length > 0) {
            const job = this.exportQueue.find(j => j.status === 'queued');
            if (!job) break;

            job.status = 'processing';

            try {
                job.result = await this.exportAll(
                    job.options.format || 'json',
                    job.options
                );
                job.status = 'completed';
                job.progress = 100;
            } catch (error) {
                job.status = 'failed';
                job.error = error.message;
            }
        }

        this.isProcessing = false;
    }

    // ==========================================
    // HELPER FUNCTIONS
    // ==========================================

    /**
     * Escape value for CSV (MV.csv.cell, js/shared/mv-core.js): blank for a
     * missing value, a real number written as one (NaN and the infinities
     * blank), and text that Excel/Sheets would run as a formula (a leading
     * = + - @, tab or CR) prefixed with a quote, so attacker-supplied text
     * (team names, free-text answers) stays inert.
     */
    escapeCSV(value) {
        return MV.csv.cell(value);
    }

    /**
     * A numeric column's cell: the number, or blank when what was stored is
     * not one. Scores, durations and indices come from the pupils' devices,
     * so a value stored as text must not reach the file as text, where it
     * could carry a formula, or a comma that moves every later column.
     */
    csvNumber(value) {
        return MV.csv.cell(value, { numericOnly: true });
    }

    /**
     * Format timestamp for CSV
     */
    formatTimestamp(timestamp) {
        if (!timestamp) return '';

        try {
            const date = timestamp?.toDate?.() || new Date(timestamp);
            return date.toISOString();
        } catch {
            return '';
        }
    }

    /**
     * Convert to ISO timestamp
     */
    toISOTimestamp(timestamp) {
        if (!timestamp) return null;

        try {
            const date = timestamp?.toDate?.() || new Date(timestamp);
            return date.toISOString();
        } catch {
            return null;
        }
    }

    // ==========================================
    // RESEARCH ANALYSIS SCRIPT EXPORTS
    // ==========================================

    /**
     * Export interaction logs in format expected by participation_equity.py
     * Required columns: session_id, group_id, learner_id, role, event_type, timestamp
     */
    async exportForParticipationEquity(options = {}) {
        const events = await this.getEvents(options.dateRange, options.groupIds);
        const processed = options.anonymize !== false ? this.anonymizeDataset(events) : events;

        // CSV header matching participation_equity.py requirements
        const columns = [
            'session_id',
            'group_id',
            'learner_id',
            'role',
            'event_type',
            'timestamp'
        ];

        const rows = processed.map(event => {
            const data = event.data || {};
            return [
                this.escapeCSV(event.sessionId || ''),
                this.escapeCSV(event.teamName || data.teamName || data.groupId || ''),
                this.escapeCSV(event.participantId || data.userEmail || ''),
                this.escapeCSV(data.role || ''),
                this.escapeCSV(event.eventType || ''),
                this.formatTimestamp(event.timestamp)
            ].join(',');
        });

        return [columns.join(','), ...rows].join('\n');
    }

    /**
     * Export writing artifacts in format expected by writing_quality.py
     * JSON structure: { documents: [{ document_id, group_id, location_id, task_type, final_content, scaffolding_used, contributions }] }
     */
    async exportForWritingQuality(options = {}) {
        const events = await this.getEvents(options.dateRange, options.groupIds);

        // Filter to writing_submission events
        const writingEvents = events.filter(e => e.eventType === 'writing_submission');

        // Group by location and team to create documents
        const documentsMap = new Map();

        writingEvents.forEach(event => {
            const data = event.data || {};
            const key = `${event.teamName || data.groupId}_${data.locationIndex}`;

            if (!documentsMap.has(key)) {
                documentsMap.set(key, {
                    document_id: `doc_${key}`,
                    group_id: event.teamName || data.groupId || '',
                    location_id: data.locationIndex,
                    task_type: data.taskType || 'writing_task',
                    final_content: '',
                    scaffolding_level: data.scaffoldingLevel || 'unknown',
                    scaffolding_used: {
                        template_completion: 0,
                        hints_viewed: [],
                        vocabulary_accessed: []
                    },
                    contributions: [],
                    // Include real-time professional vocabulary metrics
                    professional_vocab_metrics: {
                        professional_vocab_count: data.professionalVocabCount || 0,
                        professional_vocab_ratio: data.professionalVocabRatio || 0,
                        type_token_ratio: data.typeTokenRatio || 0,
                        professional_terms_used: data.professionalTermsUsed || []
                    }
                });
            }

            const doc = documentsMap.get(key);

            // Update final content (use latest submission)
            doc.final_content = data.responseText || doc.final_content;

            // Add contribution record
            doc.contributions.push({
                learner_id: options.anonymize !== false
                    ? this.pseudonymiseId(event.participantId || data.userEmail)
                    : (event.participantId || data.userEmail || ''),
                role: data.role || '',
                action: 'submission',
                timestamp: event.timestamp,
                word_count: data.wordCount || 0
            });

            // Update professional vocabulary metrics with latest
            if (data.professionalVocabCount !== undefined) {
                doc.professional_vocab_metrics = {
                    professional_vocab_count: data.professionalVocabCount,
                    professional_vocab_ratio: data.professionalVocabRatio,
                    type_token_ratio: data.typeTokenRatio,
                    professional_terms_used: data.professionalTermsUsed || []
                };
            }
        });

        // Also gather scaffolding/hint usage events to enrich documents
        const scaffoldingEvents = events.filter(e =>
            e.eventType === 'scaffolding_selection' ||
            e.eventType === 'hint_usage' ||
            e.eventType === 'vocabulary_interaction'
        );

        scaffoldingEvents.forEach(event => {
            const data = event.data || {};
            const groupId = event.teamName || data.groupId;
            const locationIndex = data.locationIndex;

            // Find matching document
            for (const [key, doc] of documentsMap) {
                if (key.startsWith(groupId) && doc.location_id === locationIndex) {
                    if (event.eventType === 'hint_usage' && data.hintType) {
                        doc.scaffolding_used.hints_viewed.push(data.hintType);
                    }
                    if (event.eventType === 'vocabulary_interaction' && data.term) {
                        doc.scaffolding_used.vocabulary_accessed.push(data.term);
                    }
                    if (event.eventType === 'scaffolding_selection') {
                        doc.scaffolding_level = data.level || doc.scaffolding_level;
                    }
                }
            }
        });

        const exportData = {
            export_metadata: {
                exported_at: new Date().toISOString(),
                format: 'writing_artifacts',
                framework: 'MARS-VET',
                version: '1.0.0',
                anonymized: options.anonymize !== false,
                includes_realtime_vocabulary_analysis: true,
                ...marsvetExportSeams()
            },
            documents: [...documentsMap.values()]
        };

        return JSON.stringify(exportData, null, 2);
    }

    /**
     * Export all research analysis files
     * Downloads both interaction_logs.csv and writing_artifacts.json
     */
    async exportForResearchAnalysis(options = {}) {
        const interactionLogs = await this.exportForParticipationEquity(options);
        const writingArtifacts = await this.exportForWritingQuality(options);

        // Download files
        this.downloadFile(interactionLogs, 'interaction_logs.csv', 'text/csv');
        setTimeout(() => {
            this.downloadFile(writingArtifacts, 'writing_artifacts.json', 'application/json');
        }, 500);
        // writing_artifacts.json carries the seams in its metadata; the CSV
        // cannot, so the register goes beside it.
        const register = marsvetDownloadDiscontinuityRegister({
            files: ['interaction_logs.csv'], delayMs: 1000
        });

        return {
            success: true,
            files: ['interaction_logs.csv', 'writing_artifacts.json', register]
        };
    }

    /**
     * Download exported data as file
     */
    downloadFile(content, filename, mimeType = 'text/plain') {
        // CSV needs a UTF-8 BOM or Excel renders Greek text as mojibake;
        // JSON and plain text must stay BOM-free.
        const body = (mimeType === 'text/csv' && typeof content === 'string' && !content.startsWith('﻿'))
            ? '﻿' + content : content;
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

    /**
     * Download multiple files as separate downloads
     */
    downloadMultipleFiles(files) {
        const names = Object.keys(files);
        Object.entries(files).forEach(([filename, content], index) => {
            // Stagger downloads to prevent browser blocking
            setTimeout(() => {
                this.downloadFile(content, filename, 'text/csv');
            }, index * 500);
        });
        // And the register after the last CSV.
        marsvetDownloadDiscontinuityRegister({ files: names, delayMs: names.length * 500 });
    }

    /**
     * Quick export for teacher dashboard
     */
    // ==========================================
    // RASHOMON SHARING DATA EXPORT
    // ==========================================

    /**
     * Export Rashomon sharing data in the required flat table schema.
     * Each row represents one share event with all 8 required fields:
     * team_id, session_number, location_index, role_shared,
     * sharing_timestamp (ISO 8601), sharing_order, sharing_method, story_completeness
     *
     * @param {string} format - 'csv' or 'json'
     * @returns {string} Formatted sharing data
     */
    /**
     * Resolve the set of stored session records to export from.
     *
     * @param {Array|null} injectedSessions - optional array of { session, events }
     *        (e.g. the teacher dashboard's Firestore-sourced data). When provided,
     *        the array is used as the authoritative source instead of localStorage, so
     *        the exporters work teacher-side where the student's localStorage and
     *        live LA/Rashomon instances are not present.
     * @returns {Array<{session: Object, events: Array, _sessionId: string|null}>}
     */
    _resolveSessionRecords(injectedSessions) {
        // Every table built from the resolved records counts events, so the eventId
        // dedupe (see _dedupeByEventId) is applied here — the path the
        // hub and dashboard exports take — and not only inside getEvents.
        if (Array.isArray(injectedSessions)) {
            // A report whose student's data was erased waits in a session of the
            // team's own (`teamRecord`, scripts/team-record.mjs). Credited to
            // the teammate who wrote it, it is theirs; the rest of that
            // session is no student's row.
            return this._creditTeamReportRecords(injectedSessions.map(rec => ({
                session: (rec && rec.session) || {},
                eventsComplete: rec && rec.eventsComplete,
                // Firestore document order says nothing about first input or last submission.
                events: this._dedupeByEventId((rec && rec.events) || []).sort((a, b) =>
                    String(a.timestamp || '').localeCompare(String(b.timestamp || '')) ||
                    String(a.eventId || '').localeCompare(String(b.eventId || ''))),
                _sessionId: (rec && rec.session &&
                    (rec.session.sessionId || rec.session.id)) || null
            }))).filter(rec => !rec.session.teamRecord);
        }
        const ids = safeParseStored('la_sessions', []);
        const out = [];
        ids.forEach(sessionId => {
            const raw = localStorage.getItem(`la_session_${sessionId}`);
            if (!raw) return;
            try {
                const parsed = JSON.parse(raw);
                out.push({
                    session: parsed.session || {},
                    events: this._dedupeByEventId(parsed.events || []),
                    // Legacy embedded sharing table (older records may carry one)
                    _legacyRashomon: parsed.rashomonExport || parsed.rashomonSharingTable || null,
                    _sessionId: sessionId
                });
            } catch (e) {
                console.warn('[DataExport] Error parsing stored session:', sessionId, e);
            }
        });
        return out;
    }

    /**
     * Each team report moved to the record of the student who submitted it
     * (analytics/report-credit.js, seam REPORT-CREDIT-RECORDER): the device
     * that commits a report logs it in its own session, often a teammate's,
     * and every table here groups by record, so without the move the
     * teammate's row would carry the Recorder's text and word count. Only the
     * teacher-side records: a student's own localStorage holds no teammate's
     * session to move to.
     * @private
     */
    _creditTeamReportRecords(records) {
        if (!records.some(r => r.events.some(e => e && e.eventType === 'writing_submission'))) return records;
        const RC = window.MARSVET_ReportCredit;
        if (!RC || typeof RC.creditTeamReportRecords !== 'function') {
            console.error('[DataExport] analytics/report-credit.js is not loaded — ' +
                'each team report stays in the session of the device that committed it');
            return records;
        }
        return RC.creditTeamReportRecords(records);
    }

    exportRashomonSharing(format = 'json', injectedSessions = null) {
        let records = [];
        const useInjected = Array.isArray(injectedSessions);

        // Collect from live RashomonNarrative instance (only when not exporting
        // an injected teacher-side dataset — the dashboard has no live instance).
        if (!useInjected && window.RashomonNarrative) {
            const data = window.RashomonNarrative.exportData();
            // The live rows' scenario is the live session's.
            const liveScenarioId = (window.LA && window.LA.sessionData &&
                window.LA.sessionData.scenarioId) || null;
            records.push(...(data.rashomonSharingTable || []).map(r =>
                ({ ...r, _fromStored: false, _scenarioId: liveScenarioId })));
        }

        const pushIfNew = (entry, sessionData) => {
            const team = entry.team_id || sessionData.teamId || null;
            const isDuplicate = records.some(r =>
                r.team_id === team &&
                r.sharing_timestamp === entry.sharing_timestamp &&
                r.role_shared === entry.role_shared &&
                r.location_index === entry.location_index
            );
            if (isDuplicate) return;
            // Push the raw team_id; the tail normalisation below applies
            // pseudonymiseTeamId() uniformly to every record (live + stored),
            // so hashing here would double-pseudonymise stored records.
            records.push({
                team_id: team,
                // != null, not ||: week 0 (the training scenario) is a real week.
                // A share logged without its week (every early one, and one in
                // week 0) takes the session's, as the two other tables do.
                session_number: entry.session_number != null ? entry.session_number : this._weekFromSession(sessionData),
                location_index: entry.location_index != null ? entry.location_index : null,
                role_shared: entry.role_shared || entry.role || null,
                sharing_timestamp: entry.sharing_timestamp || null,
                sharing_order: entry.sharing_order || null,
                sharing_method: entry.sharing_method || entry.method || null,
                story_completeness: entry.story_completeness != null ? entry.story_completeness : null,
                _fromStored: true,
                _scenarioId: sessionData.scenarioId || null
            });
        };

        // Collect from stored / injected sessions
        this._resolveSessionRecords(injectedSessions).forEach(rec => {
            const sessionData = rec.session || {};
            // Only include sharing data of the AR arms with role-divided information
            if (sessionData.condition && !MARSVET_isAsymmetricAr(sessionData.condition)) return;

            // Preferred source: persisted `rashomon_sharing` events (full schema,
            // including sharing_order + story_completeness) logged at share time.
            (rec.events || []).forEach(e => {
                if (e.eventType !== 'rashomon_sharing') return;
                const d = e.data || {};
                pushIfNew({
                    team_id: d.team_id,
                    session_number: d.session_number,
                    location_index: d.location_index,
                    role_shared: d.role_shared,
                    sharing_timestamp: d.sharing_timestamp || e.timestamp,
                    sharing_order: d.sharing_order,
                    sharing_method: d.sharing_method,
                    story_completeness: d.story_completeness
                }, sessionData);
            });

            // Legacy fallback: an embedded sharing table on older stored records.
            if (Array.isArray(rec._legacyRashomon)) {
                rec._legacyRashomon.forEach(entry => pushIfNew(entry, sessionData));
            }
        });

        // Filter: only include AR_ASYMMETRIC condition data
        // For live data, check current condition.
        //
        // ⚠ THE FALLBACK WAS `getCurrentCondition()`, A METHOD CONDITIONSYSTEM
        // HAS NEVER HAD — the accessor is `getCondition()` (js/condition-system.js).
        // The `?.()` swallowed it silently, so the fallback always produced
        // null, the filter below never ran, and on any device with no live LA
        // session (a teacher-side export, or a reload before the scenario
        // starts) the live sharing rows were emitted whatever arm the team was
        // actually in. rashomon_sharing is an AR_ASYMMETRIC-only table, so
        // those rows are rows from the wrong arm sitting in an
        // asymmetric-only file.
        const currentCondition = window.LA?.sessionData?.condition ||
            window.ConditionSystem?.getCondition?.() || null;
        if (currentCondition && !MARSVET_isAsymmetricAr(currentCondition)) {
            // If current session is not asymmetric, remove live records
            // (stored session records are already filtered above)
            records = records.filter(r => {
                // Keep only records that came from stored asymmetric sessions
                return r._fromStored === true;
            });
        }

        // Ensure all records have the 8 required fields with correct types
        // Apply pseudonymised team IDs
        records = records.map(r => ({
            team_id: this.pseudonymiseTeamId(r.team_id) || null,
            session_number: typeof r.session_number === 'number' ? r.session_number : null,
            location_index: typeof r.location_index === 'number' ? r.location_index : null,
            role_shared: r.role_shared || null,
            sharing_timestamp: r.sharing_timestamp || null,
            sharing_order: typeof r.sharing_order === 'number' ? r.sharing_order : null,
            sharing_method: r.sharing_method || null,
            story_completeness: typeof r.story_completeness === 'number'
                ? parseFloat(r.story_completeness.toFixed(2))
                : null,
            // Appended after the eight: sequence or library extension
            // (see MARSVET_scenarioKind).
            scenario_kind: MARSVET_scenarioKind(r._scenarioId)
        }));

        if (format === 'csv') {
            return this.rashomonSharingToCSV(records);
        }
        return JSON.stringify(records, null, 2);
    }

    /**
     * Convert rashomon sharing records to CSV
     * @param {Array} records - Array of sharing table records
     * @returns {string} CSV string
     */
    rashomonSharingToCSV(records) {
        if (!records || records.length === 0) {
            return 'team_id,session_number,location_index,role_shared,sharing_timestamp,sharing_order,sharing_method,story_completeness,scenario_kind';
        }

        const columns = [
            'team_id',
            'session_number',
            'location_index',
            'role_shared',
            'sharing_timestamp',
            'sharing_order',
            'sharing_method',
            'story_completeness',
            // Appended (see MARSVET_scenarioKind).
            'scenario_kind'
        ];

        // Numbers or blanks in the numeric columns; text through the
        // formula guard (escapeCSV).
        const numeric = ['session_number', 'location_index', 'sharing_order', 'story_completeness'];
        const rows = records.map(record =>
            columns.map(col => {
                const val = record[col];
                if (numeric.includes(col)) return this.csvNumber(val);
                if (val === null || val === undefined) return '';
                return this.escapeCSV(val);
            }).join(',')
        );

        return [columns.join(','), ...rows].join('\n');
    }

    // ==========================================
    // LEARNING ANALYTICS TABLE EXPORT
    // ==========================================

    /**
     * Export learning analytics in the required flat table schema.
     * One row per student × session × location with all 6 core LA metrics.
     *
     * Schema: student_id, session_number, location_index, condition,
     *         word_count, time_to_first_input, turn_balance,
     *         info_sharing_events, consensus_reached, hints_used
     *
     * @param {string} format - 'csv' or 'json'
     * @returns {string} Formatted learning analytics data
     */
    exportLearningAnalytics(format = 'json', injectedSessions = null) {
        const records = [];
        const useInjected = Array.isArray(injectedSessions);

        // Get metrics from the live LA instance first — but only when not
        // exporting an injected (teacher-side) dataset, which is authoritative.
        if (!useInjected && window.LA && window.LA.isActive) {
            const pseudoStudentId = window.LA.getPseudonymisedId
                ? window.LA.getPseudonymisedId()
                : this.pseudonymiseId(window.LA.participantId);
            // Fail closed here too: rows keyed by a null learner cannot be
            // joined to anything, and emitting them invites an analyst to
            // treat "unknown" as a participant. Normally unreachable —
            // LA.participantId is spec-format and passes straight through.
            if (!pseudoStudentId) {
                console.warn('[Export] live metrics skipped: no pseudonymised learner id');
            } else {
            const liveMetrics = window.LA.assembleAllLocationMetrics(
                pseudoStudentId,
                // The study week, as on the stored branch (_weekFromSession).
                this._weekFromSession(window.LA.sessionData)
            );
            liveMetrics.forEach(m => {
                records.push({
                    ...m,
                    // la-module's assembleLocationMetrics reads the week as
                    // `sessionNumber || ... || null`, which turns week 0 (the
                    // training mission) into null. The exporter owns the
                    // column on both branches, so restate it after the spread.
                    session_number: this._weekFromSession(window.LA.sessionData),
                    condition: window.LA.sessionData?.condition || 'not_assigned',
                    // Same team join key as the stored branch.
                    // The id comes first, matching the stored branch.
                    team_id: this.pseudonymiseTeamId(
                        window.LA.sessionData?.teamId || window.LA.sessionData?.teamName) || null,
                    // Sequence or library extension, as on the stored branch.
                    scenario_kind: MARSVET_scenarioKind(window.LA.sessionData?.scenarioId)
                });
            });
            }
        }

        // Gather from stored (localStorage) or injected (Firestore) sessions
        const resolved = this._resolveSessionRecords(injectedSessions);
        const teamStation = window.MARSVET_ReportCredit?.teamStations?.(
            resolved.map(r => r.session), resolved.flatMap(r => r.events));
        resolved.forEach(rec => {
            const sessionData = rec.session || {};
            const events = rec.events || [];

            // Determine visited locations from events
            const locationIndices = new Set();
            events.forEach(e => {
                if (e.data?.locationIndex != null) {
                    locationIndices.add(e.data.locationIndex);
                }
            });

            [...locationIndices].sort((a, b) => a - b).forEach(locIdx => {
                records.push(this._assembleLocationMetricsFromEvents(
                    events, sessionData, locIdx, teamStation
                ));
            });
        });

        if (format === 'csv') {
            return this._learningAnalyticsToCSV(records);
        }
        return JSON.stringify(records, null, 2);
    }

    /**
     * Assemble 6 core metrics from a raw events array for a specific location.
     * Used for stored sessions where LearningAnalytics instance is not live.
     */
    _assembleLocationMetricsFromEvents(events, sessionData, locationIndex, teamStation) {
        // word_count: last writing_submission at the location
        const submissions = events.filter(e =>
            e.eventType === 'writing_submission' && e.data?.locationIndex === locationIndex
        );
        const wordCount = submissions.length > 0
            ? (submissions[submissions.length - 1].data.wordCount || 0)
            : 0;

        // time_to_first_input: in seconds
        const ttfiEvent = events.find(e =>
            e.eventType === 'time_to_first_input' && e.data?.locationIndex === locationIndex
        );
        const timeToFirstInput = ttfiEvent
            ? (ttfiEvent.data.timeToFirstInputSec ?? (
                ttfiEvent.data.timeToFirstInputMs != null
                    ? Math.round(ttfiEvent.data.timeToFirstInputMs / 1000 * 10) / 10
                    : null
            ))
            : null;

        // turn_balance: Gini-based equity calculation.
        //
        // The fourth copy. An earlier fix unified three implementations of the
        // list onto js/contribution-types.js (la-module, the analysis
        // exporter, the leaderboard) because the old six-type literal omits
        // cases_collaborative_contribution — the only role-tagged turn stream
        // that exists in BOTH arms. data-export.js kept its own copy and was never
        // migrated, and it is the one hub.html and the teacher dashboard load
        // to build learning_analytics.csv. Of the six it named, two have no
        // producer, two carry no role, and cases_info_sharing comes from the
        // share button, which exists only in the ASYMMETRIC briefing — so in a
        // SYMMETRIC team only decision_vote could ever contribute.
        //
        // Measured on the same station, three role-tagged typing turns:
        // data-export.js returned 0 while research-analytics-export returned 0.75.
        // Two files the same teacher downloads, disagreeing on the headline
        // collaboration-equity variable, in the direction that flatters
        // AR_ASYMMETRIC — which is the bias the canonical list exists to remove.
        //
        // The agreement test covered the other three copies, not the copy here.
        const CT = (typeof window !== 'undefined') && window.MARSVET_ContributionTypes;
        const CONTRIBUTION_TYPES = CT ? CT.list() : [
            'cases_collaborative_contribution', 'cases_info_sharing', 'decision_vote',
            'cases_turn_taking', 'collaborative_action', 'writing_submission', 'writing_event'
        ];
        const local = events.filter(e => e.data?.locationIndex === locationIndex);
        const teamEvents = teamStation ? teamStation(local) : local;
        const contributionEvents = teamEvents.filter(e => CONTRIBUTION_TYPES.indexOf(e.eventType) !== -1);
        // null, not 0, when nothing role-tagged happened: an empty CSV cell
        // reads as missing to the analysis, where a 0 reads as maximal
        // inequality that was never observed. Same rule as
        // research-analytics-export.calculateTurnBalance, so the two columns
        // mean the same thing.
        let turnBalance = null;
        if (contributionEvents.length > 0) {
            const roleCounts = { navigator: 0, narrator: 0, recorder: 0, critic: 0 };
            contributionEvents.forEach(e => {
                const role = e.data?.role;
                if (role && roleCounts.hasOwnProperty(role)) {
                    roleCounts[role]++;
                }
            });
            const counts = Object.values(roleCounts);
            const n = counts.length;
            const total = counts.reduce((a, b) => a + b, 0);
            if (total > 0 && n > 0) {
                const sorted = [...counts].sort((a, b) => a - b);
                let giniNum = 0;
                for (let i = 0; i < n; i++) {
                    giniNum += (2 * (i + 1) - n - 1) * sorted[i];
                }
                const gini = giniNum / (n * total);
                turnBalance = Math.round(Math.max(0, Math.min(1, 1 - gini)) * 100) / 100;
            }
        }

        // info_sharing_events — RAW, never altered.
        const infoSharingRaw = events.filter(e =>
            e.eventType === 'cases_info_sharing' && e.data?.locationIndex === locationIndex
        );
        const infoSharingEvents = infoSharingRaw.length;
        const infoSharingSeam = MARSVET_dedupeInfoSharing(infoSharingRaw);

        // consensus_reached — from the DECISION stream, not the
        // submission-shaped `location_consensus` marker.
        const consensus = MARSVET_consensusForLocation(teamEvents, submissions.length > 0);
        const consensusReached = consensus.reached;

        // hints_used: hint_usage + vocabulary_interaction taps
        const hintEvents = events.filter(e =>
            e.data?.locationIndex === locationIndex && (
                e.eventType === 'hint_usage' ||
                // Match data.action — the field vocabulary_interaction
                // events actually carry (interactionType was never written
                // by any producer, so vocab taps counted zero).
                (e.eventType === 'vocabulary_interaction' &&
                    ['tap', 'view', 'audio_play', 'definition_expand'].includes(e.data?.action))
            )
        );
        const hintsUsed = hintEvents.length;

        return {
            student_id: this.pseudonymiseId(sessionData.participantId || sessionData.userEmail) || '',
            // The study week, the same key rashomon_sharing carries (see
            // _weekFromSession). sessionNumber alone was null on every row.
            session_number: this._weekFromSession(sessionData),
            location_index: locationIndex,
            condition: sessionData.condition || 'not_assigned',
            word_count: wordCount,
            time_to_first_input: timeToFirstInput,
            turn_balance: turnBalance,
            info_sharing_events: infoSharingEvents,
            consensus_reached: consensusReached,
            // Provenance for the column above: 'decision_events' is a
            // MEASURED agreement value; 'submission_fallback' means it was
            // imputed from a joint submission because the team logged no
            // decision at the station; 'none' means neither.
            consensus_source: consensus.source,
            hints_used: hintsUsed,
            // The dedupe seam, per row. See MARSVET_O07_SEAM.
            info_sharing_events_deduped: infoSharingSeam.deduped,
            info_sharing_double_counted: infoSharingSeam.collapsed > 0,
            // The student-to-TEAM join key. Every learning-analytics
            // row was student-level with no team column, and the team-level
            // tables carry no member list, so team-level and member-level
            // rows could not be joined AT ALL — in a study whose unit of
            // collaboration is the team. Pseudonymised, like every other id
            // in the table. Appended, never inserted (see the O-07 note).
            //
            // The operands were the wrong way round, so the team column was
            // empty on 100% of rows and the join it was added for did not
            // exist. la-module defaults teamName to 'Unknown Team', so it is
            // always truthy and the teamId branch was unreachable;
            // pseudonymiseTeamId then correctly fails closed on a
            // student-chosen display name. Meanwhile teamId is ALREADY the
            // exportable pseudonym — team-manager mints it through
            // PseudonymisedIds.mintTeamId as T### — and passes straight
            // through. Ask for the id first, exactly as
            // research-analytics-export's teamIdOf does.
            team_id: this.pseudonymiseTeamId(sessionData.teamId || sessionData.teamName) || null,
            // A run of the six-week sequence or of a library extension
            // scenario. session_number above stays the class's week either
            // way. Appended (see MARSVET_scenarioKind).
            scenario_kind: MARSVET_scenarioKind(sessionData.scenarioId)
        };
    }

    /**
     * Convert learning analytics records to CSV.
     */
    _learningAnalyticsToCSV(records) {
        const columns = [
            'student_id',
            'session_number',
            'location_index',
            'condition',
            'word_count',
            'time_to_first_input',
            'turn_balance',
            'info_sharing_events',
            'consensus_reached',
            'hints_used',
            // Appended, never inserted (see MARSVET_O07_SEAM).
            'info_sharing_events_deduped',
            'info_sharing_double_counted',
            // Provenance of consensus_reached, and the team join key.
            'consensus_source',
            'team_id',
            // Sequence or library extension (see MARSVET_scenarioKind).
            'scenario_kind'
        ];

        if (!records || records.length === 0) {
            return columns.join(',');
        }

        // The ids and labels are text, through the formula guard
        // (escapeCSV); every other column is a yes/no, or a count, an index
        // or a time written as a number or a blank (csvNumber).
        const text = ['student_id', 'condition', 'consensus_source', 'team_id', 'scenario_kind'];
        const rows = records.map(record =>
            columns.map(col => {
                const val = record[col];
                if (val === null || val === undefined) return '';
                if (typeof val === 'boolean') return val ? 'true' : 'false';
                return text.includes(col) ? this.escapeCSV(val) : this.csvNumber(val);
            }).join(',')
        );

        return [columns.join(','), ...rows].join('\n');
    }

    // ==========================================
    // SESSION LOG TABLE EXPORT (TABLE 3)
    // ==========================================

    /**
     * Export session log in the required flat table schema.
     * One row per student × session with attendance and technical issue flags.
     *
     * Schema: student_id, session_number, date, attended,
     *         ar_technical_issue, used_backup_paper, scaffolding_level
     *
     * @param {string} format - 'csv' or 'json'
     * @returns {string} Formatted session log data
     */
    exportSessionLog(format = 'json', injectedSessions = null) {
        const records = [];
        const useInjected = Array.isArray(injectedSessions);

        const day = (t) => window.MARSVET_StudyWindows
            ? window.MARSVET_StudyWindows.dayOf(t) || null
            : new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Athens' });

        // Collect from live session (skip for injected teacher-side datasets)
        if (!useInjected && window.LA && window.LA.isActive && window.LA.sessionData) {
            const sd = window.LA.sessionData;
            const sessionFlags = this._getSessionFlags(sd.sessionId || window.LA.sessionId);
            const weekNumber = this._weekFromSession(sd);

            records.push({
                student_id: this.pseudonymiseId(window.LA.participantId) || '',
                session_number: weekNumber,
                date: day(sd.startTime || Date.now()),
                attended: true,
                ar_technical_issue: sessionFlags.ar_technical_issue,
                used_backup_paper: sessionFlags.used_backup_paper,
                scaffolding_level: this._getScaffoldingLevel(weekNumber, MARSVET_helpArm(sd)),
                scenario_kind: MARSVET_scenarioKind(sd.scenarioId)
            });
        }

        // Collect from stored (localStorage) or injected (Firestore) sessions
        this._resolveSessionRecords(injectedSessions).forEach(rec => {
            const sd = rec.session || {};
            const events = rec.events || [];
            const sessionId = rec._sessionId || sd.sessionId || sd.id;

            // Skip duplicate of the live session (only relevant when reading
            // localStorage alongside an active in-page session).
            if (!useInjected && window.LA && window.LA.sessionId === sessionId) return;

            const hasEvents = events.length > 0;
            const sessionFlags = this._getSessionFlags(sessionId);
            const weekNumber = this._weekFromSession(sd);

            // Determine date from session start or first event
            let sessionDate = null;
            if (sd.startTime) {
                sessionDate = day(sd.startTime);
            } else if (events.length > 0) {
                sessionDate = day(events[0].timestamp);
            }

            records.push({
                student_id: this.pseudonymiseId(sd.participantId || sd.userEmail) || '',
                // The study week — the same value scaffolding_level is
                // derived from, and the key rashomon_sharing rows carry.
                session_number: weekNumber,
                date: sessionDate,
                attended: !hasEvents && rec.eventsComplete === false ? null : hasEvents,
                ar_technical_issue: sessionFlags.ar_technical_issue,
                used_backup_paper: sessionFlags.used_backup_paper,
                scaffolding_level: this._getScaffoldingLevel(weekNumber, MARSVET_helpArm(sd)),
                // Sequence or library extension: an extension run keeps the
                // class's week above (see MARSVET_scenarioKind).
                scenario_kind: MARSVET_scenarioKind(sd.scenarioId)
            });
        });

        if (format === 'csv') {
            return this._sessionLogToCSV(records);
        }
        return JSON.stringify(records, null, 2);
    }

    /**
     * Get session flags (ar_technical_issue, used_backup_paper) from localStorage.
     * The flags can be set by teacher/admin during or after a session.
     *
     * Unrecorded is null, not false.
     *
     * setSessionFlags below is the only writer, and `grep -rn setSessionFlags`
     * over the whole tree returns exactly one line: its own definition. No
     * button, no dashboard control, no test, and nothing else writes the
     * marsvet_session_flags_* key — so _getSessionFlags always fell through to its default
     * and both columns were a constant false in every session_log ever
     * exported.
     *
     * The two flags are PROTOCOL-FIDELITY variables. A lesson where the AR failed and
     * the class worked from printed materials is an AR-arm session that
     * actually delivered the PAPER treatment, and the export asserted,
     * positively and on every row, that such a fallback never happened — so an analyst
     * had no way to exclude contaminated sessions and read perfect fidelity
     * out of a column nobody had populated. Null makes the CSV cell empty,
     * which reads as "not recorded", the same convention
     * research-analytics-export uses for an unmeasured turn_balance.
     *
     * The capture side is a product decision, not a code one: there is no
     * teacher control to raise either flag, and building one is a product
     * decision. Returning null stops the export claiming an observation nobody made;
     * it does not pretend to make it.
     *
     * @param {string} sessionId - The session identifier
     * @returns {Object} { ar_technical_issue: boolean|null, used_backup_paper: boolean|null }
     */
    _getSessionFlags(sessionId) {
        try {
            const flagsKey = `marsvet_session_flags_${sessionId}`;
            const stored = localStorage.getItem(flagsKey);
            if (stored) {
                const parsed = JSON.parse(stored);
                return {
                    ar_technical_issue: !!parsed.ar_technical_issue,
                    used_backup_paper: !!parsed.used_backup_paper
                };
            }
        } catch (e) {
            // Ignore parse errors
        }
        return {
            ar_technical_issue: null,
            used_backup_paper: null
        };
    }

    /**
     * Set session flags for a specific session.
     * Called by teacher dashboard or admin UI.
     *
     * @param {string} sessionId - The session identifier
     * @param {Object} flags - { ar_technical_issue?: boolean, used_backup_paper?: boolean }
     */
    setSessionFlags(sessionId, flags) {
        if (!sessionId) return;
        const flagsKey = `marsvet_session_flags_${sessionId}`;
        const existing = this._getSessionFlags(sessionId);
        const updated = {
            ar_technical_issue: flags.ar_technical_issue != null
                ? !!flags.ar_technical_issue
                : existing.ar_technical_issue,
            used_backup_paper: flags.used_backup_paper != null
                ? !!flags.used_backup_paper
                : existing.used_backup_paper,
            updatedAt: new Date().toISOString()
        };
        localStorage.setItem(flagsKey, JSON.stringify(updated));

        // Also sync to Firebase if available
        if (this.db) {
            try {
                this.db.collection('session_flags').doc(sessionId).set(updated, { merge: true });
            } catch (e) {
                console.warn('[DataExport] Could not sync session flags to Firebase:', e);
            }
        }
    }

    /**
     * Get scaffolding level for a week/session number.
     * Uses ResearchConfig if available, otherwise defaults to HIGH.
     *
     * @param {number} weekNumber - The week number
     * @param {string|null} [arm] - from MARSVET_helpArm: an arm of the "Same
     *   tool" study decides the level, in every week
     * @returns {string} 'HIGH', 'LOW' or 'NONE'
     */
    _getScaffoldingLevel(weekNumber, arm = null) {
        if (arm) return arm === 'AR_ASYMMETRIC_SCAFFOLDED' ? 'HIGH' : 'NONE';
        // An UNKNOWN week is null, not 'HIGH'. At one time nothing
        // stamped weekNumber onto a session doc, so _getScaffoldingLevel used to stamp every
        // row of the study 'HIGH' — a fabricated value for the scaffolding
        // factor itself. See _weekFromSession for where the week now comes
        // from. (ResearchConfig keeps its HIGH default for the live UI, where
        // a safe fallback is the right call.)
        if (typeof weekNumber !== 'number' || !isFinite(weekNumber)) return null;
        // And an out-of-range NUMBER is unknown too. The guard above
        // catches a missing or non-numeric week, but a numeric 7 (or -1, from a
        // malformed scenario id) fell through to ResearchConfig, whose
        // documented live-UI behaviour is to warn and default to 'HIGH'. That
        // put a fabricated factor level on rows whose week is not actually
        // known — the same defect as above, one input class further out. Kept
        // in step with research-analytics-export.js#getScaffoldingLevel.
        if (weekNumber < 0 || weekNumber > 6) return null;
        if (window.ResearchConfig && typeof window.ResearchConfig.getScaffoldingLevel === 'function') {
            return window.ResearchConfig.getScaffoldingLevel(weekNumber);
        }
        // Fallback: weeks 2-3 = HIGH, weeks 4-5 = LOW
        return weekNumber <= 3 ? 'HIGH' : 'LOW';
    }

    /**
     * The study WEEK for a session — the dataset's only time key, and the
     * value the session_number column carries in learning_analytics,
     * session_log and (via RashomonNarrative, from getCurrentWeek)
     * rashomon_sharing, so the three tables join on it.
     *
     * Sources, in order: `weekNumber`, which la-module startSession stamps
     * from the class's current week; `sessionNumber`, which nothing
     * in the app writes onto a session but is honoured if present; then the
     * scenario id, which encodes the week (week0-ministry-01,
     * hvac-refrigeration-03) — the only source for sessions written before
     * the stamp existed, so parsing it repairs data already sitting in Firestore, which
     * stamping alone could not.
     *
     * The derivation was introduced because, before the stamp, no writer existed
     * and every exported row carried session_number = null: weeks 0-6
     * collapsed into one pile and scaffolding_level was fabricated from the
     * missing value. Until the derivation was also used for session_number itself,
     * that column stayed null while scaffolding_level beside it was derived
     * from the very same week.
     */
    _weekFromSession(sd) {
        if (!sd) return null;
        if (/^week0-/.test(sd.scenarioId)) return 0;
        if (typeof sd.weekNumber === 'number' && isFinite(sd.weekNumber)) return sd.weekNumber;
        if (typeof sd.sessionNumber === 'number' && isFinite(sd.sessionNumber)) return sd.sessionNumber;
        const id = sd.scenarioId;
        if (!id) return null;
        const m = String(id).match(/week[_-]?(\d+)/i) || String(id).match(/-0?(\d+)$/);
        // The digits that end a teacher's own story (custom-<time>) are no week.
        const week = m ? parseInt(m[1], 10) : 0;
        return week >= 1 && week <= 52 ? week : null;
    }

    /**
     * Convert session log records to CSV.
     */
    _sessionLogToCSV(records) {
        const columns = [
            'student_id',
            'session_number',
            'date',
            'attended',
            'ar_technical_issue',
            'used_backup_paper',
            'scaffolding_level',
            // Appended (see MARSVET_scenarioKind).
            'scenario_kind'
        ];

        if (!records || records.length === 0) {
            return columns.join(',');
        }

        const rows = records.map(record =>
            columns.map(col => {
                const val = record[col];
                if (col === 'session_number') return this.csvNumber(val);
                if (val === null || val === undefined) return '';
                if (typeof val === 'boolean') return val ? 'true' : 'false';
                return this.escapeCSV(val);
            }).join(',')
        );

        return [columns.join(','), ...rows].join('\n');
    }

    // ==========================================
    // EXPORT ALL 3 REQUIRED TABLES
    // ==========================================

    /**
     * Export all 3 required research database tables as a single bundle.
     * Returns JSON or triggers file downloads for CSV.
     *
     * Tables:
     *   1. learning_analytics — one row per student × session × location
     *   2. rashomon_sharing   — one row per share event (the AR conditions with role-divided information)
     *   3. session_log        — one row per student × session
     *
     * @param {string} format - 'json' or 'csv'
     * @param {Array} [injectedSessions] pre-fetched { session, events } records
     * @param {Object} [options] options.register: false when the caller ships
     *   the discontinuity register itself, because it downloads further CSVs in
     *   the same export (hub.html's Admin export adds four)
     * @returns {Object|void} JSON bundle if format=json, triggers downloads if format=csv
     *   (the three tables plus known_discontinuities_<date>.json)
     */
    exportAllTables(format = 'json', injectedSessions = null, options = {}) {
        const learningAnalytics = JSON.parse(this.exportLearningAnalytics('json', injectedSessions));
        const rashomonSharing = JSON.parse(this.exportRashomonSharing('json', injectedSessions));
        const sessionLog = JSON.parse(this.exportSessionLog('json', injectedSessions));

        if (format === 'csv') {
            const dateStr = new Date().toISOString().split('T')[0];
            this.downloadFile(
                this.exportLearningAnalytics('csv', injectedSessions),
                `learning_analytics_${dateStr}.csv`,
                'text/csv'
            );
            setTimeout(() => {
                this.downloadFile(
                    this.exportRashomonSharing('csv', injectedSessions),
                    `rashomon_sharing_${dateStr}.csv`,
                    'text/csv'
                );
            }, 500);
            setTimeout(() => {
                this.downloadFile(
                    this.exportSessionLog('csv', injectedSessions),
                    `session_log_${dateStr}.csv`,
                    'text/csv'
                );
            }, 1000);
            // The CSVs carry no metadata block, so the register goes beside
            // them — unless the caller downloads more CSVs in the same export
            // and ships one register for all of them itself (hub.html).
            if (options.register !== false) {
                marsvetDownloadDiscontinuityRegister({
                    files: [`learning_analytics_${dateStr}.csv`, `rashomon_sharing_${dateStr}.csv`,
                            `session_log_${dateStr}.csv`],
                    delayMs: 1500,
                    study: options.study
                });
            }
            return;
        }

        const bundle = {
            exportMetadata: {
                exportedAt: new Date().toISOString(),
                exportVersion: '2.0.0',
                framework: 'MARS-VET',
                tables: ['learning_analytics', 'rashomon_sharing', 'session_log'],
                recordCounts: {
                    learning_analytics: learningAnalytics.length,
                    rashomon_sharing: rashomonSharing.length,
                    session_log: sessionLog.length
                },
                ...marsvetExportSeams()
            },
            learning_analytics: learningAnalytics,
            rashomon_sharing: rashomonSharing,
            session_log: sessionLog
        };

        return JSON.stringify(bundle, null, 2);
    }

    async quickExport(groupId = null) {
        const options = {
            anonymize: true,
            groupIds: groupId ? [groupId] : null
        };

        const csvFiles = await this.exportAll('csv', options);

        // Download all files
        this.downloadMultipleFiles(csvFiles);

        return { success: true, files: Object.keys(csvFiles) };
    }
}

// Create global instance
window.DataExport = new DataExportManager();

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = DataExportManager;
}
