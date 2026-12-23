/**
 * observer-codes.js — the observer-coding scheme for the paper arm, defined once.
 *
 * Paper 3 (Capacity building): "For designs with a non-digital comparison
 * group, the hub produces a printable station kit with per-role evidence
 * slips, and an observer-coding scheme maps each manual observation to its
 * automatic counterpart, preserving construct equivalence with the digital
 * event stream."
 *
 * The AR arms are instrumented by the app; the paper arms never open it, so
 * their process measures were absent (the R16-AR-ONLY-PROCESS gap in
 * analytics/export-seams.js). The scheme below closes it with a person: the
 * teacher, or an observer in the room, tallies what the team does at each
 * station on a printed sheet and types the tallies into the hub afterwards.
 *
 * ONE MODULE, THREE READERS, so the three cannot drift apart:
 *   - the printed coding sheet behind the station kit's teacher sheet (hub.html
 *     generateCaseMats, the `observer` sheet) — labels, hints and the tally
 *     layout, a line for each team at each station;
 *   - the entry form in the hub's Grading pane for PAPER classes
 *     (hub.html mcPpo*) — the fields, their bounds, the document id;
 *   - the research export (analytics/research-analytics-export.js
 *     exportObserverCodes) — which app-side column each code fills.
 * firestore.rules (match /observer_codes) mirrors FIELDS and their bounds;
 * tests/unit/observer-coding.test.mjs pins the two lists to each other.
 *
 * EACH CODE NAMES ITS AUTOMATIC COUNTERPART: the event the app logs for the
 * same act and the stations_export column it fills, so an observer-coded row
 * joins the app-side rows on team x week x station under the same column
 * names, told apart by data_source ('OBSERVER_CODED'). The counterparts are
 * construct-equivalent, not the same instrument — a tally of turns heard and a
 * count of logged turns differ in what they can miss — which is why the
 * export keeps data_source and the seam says so.
 *
 * A code left blank is NOT CODED (absent), never 0: a blank and a zero are
 * different observations.
 */
(function (root) {
    'use strict';

    var ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
    var ROLE_LABELS = {
        navigator: { en: 'Navigator', el: 'Πλοηγός' },
        narrator: { en: 'Narrator', el: 'Αφηγητής' },
        recorder: { en: 'Recorder', el: 'Καταγραφέας' },
        critic: { en: 'Critic', el: 'Κριτικός' },
    };

    // kind: 'tally-role' (an integer per role), 'check-role' (yes/no per
    // role), 'tally' (one integer), 'yesno' (one yes/no), 'count' (one
    // integer counted after the lesson).
    var CODES = [
        {
            id: 'turns', kind: 'tally-role', prefix: 'turns_', max: 99,
            label: { en: 'Turns taken', el: 'Σειρές λόγου' },
            hint: {
                en: 'One stroke each time a role speaks to the team about the task.',
                el: 'Μία γραμμή κάθε φορά που ένας ρόλος μιλά στην ομάδα για την εργασία.',
            },
            counterpart: {
                column: 'turn_balance',
                // The turn stream the export scores: js/contribution-types.js
                // (MARSVET_ContributionTypes.list()), the one list of it.
                events: ['cases_collaborative_contribution', 'cases_info_sharing', 'decision_vote',
                    'cases_turn_taking', 'collaborative_action', 'writing_submission', 'writing_event'],
                note: '1 − Gini over the four role tallies, the formula the export applies to role-tagged contribution events',
            },
        },
        {
            id: 'shared', kind: 'check-role', prefix: 'shared_',
            label: { en: 'Evidence shared', el: 'Στοιχεία που μοιράστηκαν' },
            hint: {
                en: 'Tick a role once it reads or shows its evidence to the team.',
                el: 'Σημειώστε έναν ρόλο μόλις διαβάσει ή δείξει στην ομάδα τα στοιχεία του.',
            },
            counterpart: {
                column: 'info_sharing_events',
                events: ['cases_info_sharing'],
                note: 'roles that shared at the station; the app logs one share per role per station',
            },
        },
        {
            id: 'voted', kind: 'check-role', prefix: 'voted_',
            label: { en: 'Voted on the decision', el: 'Ψήφισε στην απόφαση' },
            hint: {
                en: 'Tick a role once it states its choice on the report’s decision.',
                el: 'Σημειώστε έναν ρόλο μόλις δηλώσει την επιλογή του στην απόφαση της αναφοράς.',
            },
            counterpart: {
                column: 'decision_votes',
                events: ['decision_vote'],
                note: 'roles that voted at the station',
            },
        },
        {
            id: 'hints_asked', kind: 'tally', field: 'hints_asked', max: 99,
            label: { en: 'Hints asked of the teacher', el: 'Υποδείξεις που ζητήθηκαν από τον/την εκπαιδευτικό' },
            hint: {
                en: 'One stroke each time the team asks for help with the task.',
                el: 'Μία γραμμή κάθε φορά που η ομάδα ζητά βοήθεια για την εργασία.',
            },
            counterpart: {
                column: 'hints_used',
                events: ['hint_usage'],
                note: 'hints opened in the app; the app-side column also counts vocabulary-panel taps, which paper has no equivalent for',
            },
        },
        {
            id: 'consensus', kind: 'yesno', field: 'consensus',
            label: { en: 'Agreement reached on the decision', el: 'Συμφωνία στην απόφαση' },
            hint: {
                en: 'Yes if the whole team agreed on one option; no if the team split.',
                el: 'Ναι αν όλη η ομάδα συμφώνησε σε μία επιλογή· όχι αν η ομάδα διχάστηκε.',
            },
            counterpart: {
                column: 'consensus_reached',
                events: ['decision_made'],
                note: 'decision_made.consensusReached',
            },
        },
        {
            id: 'report_words', kind: 'count', field: 'report_words', max: 5000,
            label: { en: 'Words in the team report', el: 'Λέξεις στην αναφορά της ομάδας' },
            hint: {
                en: 'Counted from the report sheet after the lesson.',
                el: 'Μετριούνται από το φύλλο αναφοράς μετά το μάθημα.',
            },
            counterpart: {
                column: 'word_count',
                events: ['writing_submission'],
                note: 'writing_submission.wordCount',
            },
        },
    ];

    // Who coded the station.
    var CODERS = ['teacher', 'observer'];

    // The document's key set, in the order firestore.rules lists it.
    var KEY_FIELDS = ['teacherUid', 'classId', 'teamId', 'scenarioId', 'week', 'station',
        'condition', 'coder', 'updatedAt'];
    function codeFields() {
        var out = [];
        CODES.forEach(function (c) {
            if (c.prefix) ROLES.forEach(function (r) { out.push(c.prefix + r); });
            else out.push(c.field);
        });
        return out;
    }
    var FIELDS = KEY_FIELDS.concat(codeFields());

    var ID_TOKEN = /^[A-Za-z0-9_-]{1,64}$/;

    /**
     * The document id: owner first, so the rules can check ownership from the
     * id alone (as paperProgress does), then class, team, week and station —
     * one document per team x station x week, re-saved in place.
     */
    function docId(k) {
        if (!k) return null;
        var parts = [k.teacherUid, k.classId, k.teamId];
        if (!parts.every(function (p) { return typeof p === 'string' && ID_TOKEN.test(p); })) return null;
        var week = Number(k.week), station = Number(k.station);
        if (!Number.isInteger(week) || week < 0 || week > 12) return null;
        if (!Number.isInteger(station) || station < 1 || station > 6) return null;
        return parts.join('__') + '__W' + week + '__S' + station;
    }

    function intIn(v, max) {
        if (v === '' || v === null || v === undefined) return undefined;
        var n = Number(v);
        if (!Number.isInteger(n) || n < 0 || n > max) return undefined;
        return n;
    }

    /**
     * The document a save writes: the allowed keys only, each within its
     * bounds; a blank or invalid code is left out (not coded), never 0.
     * Returns null when a key field is missing or malformed.
     */
    function sanitize(raw) {
        if (!raw || typeof raw !== 'object') return null;
        if (!docId(raw)) return null;
        var out = {
            teacherUid: raw.teacherUid,
            classId: raw.classId,
            teamId: raw.teamId,
            week: Number(raw.week),
            station: Number(raw.station),
            coder: CODERS.indexOf(raw.coder) !== -1 ? raw.coder : 'teacher',
            updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt.slice(0, 40) : new Date().toISOString(),
        };
        if (typeof raw.scenarioId === 'string' && /^[A-Za-z0-9_.-]{1,120}$/.test(raw.scenarioId)) {
            out.scenarioId = raw.scenarioId;
        }
        if (typeof raw.condition === 'string' && /^[A-Z_]{1,40}$/.test(raw.condition)) {
            out.condition = raw.condition;
        }
        CODES.forEach(function (c) {
            if (c.kind === 'tally-role') {
                ROLES.forEach(function (r) {
                    var v = intIn(raw[c.prefix + r], c.max);
                    if (v !== undefined) out[c.prefix + r] = v;
                });
            } else if (c.kind === 'check-role') {
                ROLES.forEach(function (r) {
                    if (typeof raw[c.prefix + r] === 'boolean') out[c.prefix + r] = raw[c.prefix + r];
                });
            } else if (c.kind === 'yesno') {
                if (typeof raw[c.field] === 'boolean') out[c.field] = raw[c.field];
            } else {
                var v = intIn(raw[c.field], c.max);
                if (v !== undefined) out[c.field] = v;
            }
        });
        return out;
    }

    /**
     * The app-side columns an observer-coded document fills, under the
     * stations_export names. `turnBalance` is the export's own formula
     * (ResearchAnalyticsExport.calculateTurnBalance), passed in so the
     * observed turns are scored exactly as logged ones are: it receives one
     * pseudo-event per tallied turn, carrying the role.
     * A code not coded yields null.
     */
    function metricRow(doc, turnBalance) {
        var d = doc || {};
        var out = {};
        CODES.forEach(function (c) {
            var v = null;
            if (c.kind === 'tally-role') {
                var coded = ROLES.filter(function (r) { return Number.isInteger(d[c.prefix + r]); });
                if (coded.length && typeof turnBalance === 'function') {
                    var events = [];
                    ROLES.forEach(function (r) {
                        for (var i = 0; i < (d[c.prefix + r] || 0); i++) events.push({ data: { role: r } });
                    });
                    v = turnBalance(events);
                }
            } else if (c.kind === 'check-role') {
                var seen = ROLES.filter(function (r) { return typeof d[c.prefix + r] === 'boolean'; });
                v = seen.length ? ROLES.filter(function (r) { return d[c.prefix + r] === true; }).length : null;
            } else if (c.kind === 'yesno') {
                v = typeof d[c.field] === 'boolean' ? d[c.field] : null;
            } else {
                v = Number.isInteger(d[c.field]) ? d[c.field] : null;
            }
            out[c.counterpart.column] = v;
        });
        return out;
    }

    root.MARSVET_ObserverCodes = {
        ROLES: ROLES.slice(),
        ROLE_LABELS: ROLE_LABELS,
        CODES: CODES,
        CODERS: CODERS.slice(),
        FIELDS: FIELDS.slice(),
        KEY_FIELDS: KEY_FIELDS.slice(),
        DATA_SOURCE: 'OBSERVER_CODED',
        COLLECTION: 'observer_codes',
        docId: docId,
        sanitize: sanitize,
        metricRow: metricRow,
    };
})(typeof window !== 'undefined' ? window : globalThis);
