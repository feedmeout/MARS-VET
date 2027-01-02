/**
 * demo-walkthrough.js: the teachers' evaluation session, replayed in the
 * demonstration environment.
 *
 * In the evaluation with teachers, each teacher signed in to a hub prepared
 * for them: a Tourism class in week 4 with a session already running, four
 * teams at work in it (simulated devices), eight sample students waiting to
 * be placed in a class of their own, and one team's finished report to look
 * at. They then did six short tasks. The module sets the same hub up in the
 * demonstration environment, on sample data in the browser, so that session
 * can be shown again: to examiners, to reviewers, to a new colleague.
 *
 * The documents are the ones the evaluation's own scripts wrote, in the same
 * shapes (scripts/px-fixtures.mjs builds them; scripts/px-sim.mjs moves the
 * teams on and raised the alert), with demonstration names and addresses.
 * tests/unit/demo-walkthrough.test.mjs holds the two side by side, and runs
 * the attention rail's real evaluators over the replay: no card while the
 * class works, both of Team C's cards after the alert.
 *
 * Three parts:
 *
 *   seed()     the store a walkthrough starts from. demo.html builds it when
 *              the visitor presses Start, before the hub loads.
 *   the class  one teacher tab at a time moves the teams on once a minute,
 *              as the evaluation's simulator did, while the session runs.
 *              The hub's "Make a team need attention" stalls Team C the way
 *              the moderator's cue did; "Let Team C carry on" undoes it.
 *   the guide  a bar along the bottom of the hub with the session's steps,
 *              in the order the teachers took them.
 *
 * The open demo reuses the class (seedOpen): its teacher entry on demo.html
 * puts the same class at work beside the open demo's sample class, so a
 * visitor without an account reaches the live dashboard with teams to watch.
 * The class moves on there as here; the guide is the walkthrough's alone.
 * There, Team C stalls half a minute in and needs help, and carries on
 * once the teacher's hint reaches it (stallOpen, takeHelp).
 *
 * The guide is English, like the session it replays, and the walkthrough
 * opens the teacher pages in English (demo.html stores it in the
 * walkthrough's namespace when it sets the session up). Nothing here runs outside
 * a demonstration tab: js/demo-mode.js writes the module only when the tab
 * carries the 'marsvet-demo-walkthrough' flag or the open demo's namespace
 * holds the class, and the store it writes is the demo's own
 * (js/demo-storage.js).
 */
(function (root) {
    'use strict';

    // ---- The prepared hub ----------------------------------------------

    // demo-mode.js's FAKE_USER: the account every demonstration tab signs in as.
    var TEACHER_UID = 'fake-teacher-uid';
    var TEACHER_NAME = 'Demo Teacher';
    var TEACHER_EMAIL = 'demo@classroom.local';

    var CLASS_NAME = 'Demo class (Tourism)';
    // The open demo shows the same class as "Demo · Tourism & Hospitality",
    // one pattern with its other sample class ("Demo · HVAC & Refrigeration",
    // js/demo-mode.js). The walkthrough keeps CLASS_NAME, the name the
    // teachers' evaluation used, which scripts/px-fixtures.mjs pins. The hub
    // finds a class's running session by its name, so in the open demo every
    // document carries the open name: seedOpen renames the copies it takes
    // from seed(), and heartbeatDoc writes it for a state marked open.
    var OPEN_CLASS_NAME = 'Demo · Tourism & Hospitality';
    var SPEC_ID = 'C90';
    var TRACK = 'tourism';
    var WEEK = 4;
    // "A little help": weeks 4 to 6 (app.js, the week's level).
    var WEEK_HELP = 'low';
    var SCENARIO_ID = 'tourism-04';
    var SESSION_MINUTES = 90;
    // How long the session has been running when the walkthrough starts. The
    // alert needs a session older than the stall it shows (12 minutes).
    var SESSION_AGE_MIN = 15;
    var STUDENTS = 8;
    var LETTERS = ['A', 'B', 'C', 'D'];
    var ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
    var TEAM_SIZE = 4;
    var CUE_TEAM = 'C';
    var HOTSPOT_CONDITION = 'AR_ASYM';
    var CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

    // ---- Timing (scripts/px-sim-schedule.mjs) ---------------------------
    //
    // The rail (teacher-dashboard/attention-queue.js) flags a team as stuck
    // when nothing has come from it for 5 minutes (an event, a draft change),
    // and a Recorder as idle when the open draft has not changed for 5. A
    // team at work taps at least every 3 minutes, writes at least every 2 and
    // moves on every 8, so every margin is two minutes or more.
    var TICK_MS = 60 * 1000;
    var STUCK_ADVANCE_MIN = 10;
    var HOTSPOT_QUIET_MIN = 5;
    var IDLE_WRITER_MIN = 5;
    // Where the alert puts Team C: one minute past each threshold.
    var CUE_ADVANCE_AGO_MIN = STUCK_ADVANCE_MIN + 1;
    var CUE_HOTSPOT_AGO_MIN = HOTSPOT_QUIET_MIN + 1;
    var CUE_DRAFT_AGO_MIN = IDLE_WRITER_MIN + 1;
    var HOTSPOT_EVERY = 3;
    var DRAFT_EVERY = 2;
    var MOVE_EVERY = 8;
    var SHARE_EVERY = 6;
    var LOCATION_EVENTS = ['location_visit', 'location_duration'];
    var HOTSPOT_EVENTS = ['hotspot_tap', 'hotspot_observation_set', 'hotspot_submission_snapshot'];
    // Events older than EVENT_KEEP_MS leave the store (the rail reads the last hour).
    var EVENT_KEEP_MS = 2 * 60 * 60 * 1000;

    // ---- The open demo's team that needs help ----
    //
    // In the open demo all four teams kept making progress, so the live
    // dashboard's "Needs attention" never showed a team, and the feature a
    // teacher most wants to see was never demonstrated. There, one team
    // has stopped: it explored its station and shared two pieces, never
    // started its report, and has done nothing for seven minutes. The rail's
    // own evaluator names it from the first check; its devices stay on (the
    // heartbeats), and with no draft there is no writing card beside the
    // stuck one. Help addressed to the team after it stopped (a hint, a
    // nudge or more support, from the live dashboard or the rail) reaches
    // it, and it carries on half a minute later: the card clears. The
    // walkthrough keeps its own alert button (cue, uncue).
    //
    // The class is seeded OPEN_HISTORY_MIN minutes back and run minute by
    // minute to the visit, so every screen tells one story. In the open
    // demo the teams stay at their stations (no team moves on without a
    // report), each team's shares go round its four roles, and a heartbeat
    // carries the team's progress as reports sent out of the stations.
    var OPEN_STUCK_TEAM = 'C';
    var OPEN_HISTORY_MIN = 12;
    var OPEN_STUCK_AFTER_MIN = 5;
    var OPEN_HELP_TAKES_MS = 30 * 1000;
    var HELP_COLLECTIONS = ['hints', 'nudges', 'interventions'];

    // ---- The finished report (px-fixtures.mjs, "The orientation station") --
    var ORIENTATION_TEAM = 'A';
    var ORIENTATION_LOCATION = 0;
    var ORIENTATION_MEMBER = ROLES.indexOf('recorder');
    var ORIENTATION_TIME_SPENT_SEC = 540;
    var ORIENTATION_AGO_MS = 2 * 60000;
    var PENDING_WINDOW_MS = 30000;
    // What a finished report is made of: the report, the team's agreement, the
    // app's own check of it, which the Grading tab turns into a suggested
    // grade (the open demo's sample report, js/demo-mode.js), and the help it
    // was written with, which Analytics names beside it.
    var REPORT_EVENT_TYPES = ['writing_submission', 'location_consensus', 'cases_info_integration_validation', 'scaffolding_selection'];
    var ORIENTATION_TEXT = [
        'Handover notes for Front Desk and Reservations.',
        'Status: the summer reservation system at reception is still active, but bookings have dropped every week since September.',
        'Most guest records are complete.',
        'Open issues: a wedding party of 45 guests arrives on 18 October and needs a room block and help from Food and Beverage.',
        'A corporate retreat for 30 people is booked for 15 to 17 November and needs meeting rooms and AV equipment.',
        'One supplier invoice, €4,700, is still disputed.',
        'Priorities: train the winter staff on the reservation system before the summer team leaves, so check-in stays smooth, and give the VIP and loyalty programme records to the winter crew.',
        'Warning: if nobody confirms the wedding rooms soon, the guests may arrive with no rooms ready.',
    ].join(' ');

    // What the simulated Recorders type, a line per draft update.
    var DRAFT_LINES = [
        'The summer booking system is still running.',
        'Volume is dropping each week.',
        'The winter crew needs training before the summer staff leave.',
        'There is a wedding for 45 guests on 18 October.',
        'We need a room block and help from food and beverage.',
        'A corporate retreat for 30 people is booked for November.',
        'They need meeting rooms and AV equipment.',
        'Loyalty records must be handed over too.',
    ];

    // localStorage (the demo's own namespace): the walkthrough's state, and
    // which tab moves the class on.
    var STATE_KEY = 'marsvet-walkthrough';
    var SIM_LOCK_KEY = 'marsvet-walkthrough-sim';
    var SIM_LOCK_STALE_MS = 15000;

    function pad2(n) { return String(n).padStart(2, '0'); }
    function iso(ms) { return new Date(ms).toISOString(); }

    // ---- Documents ------------------------------------------------------

    function teamId(letter) { return 'demo-team-' + letter; }
    function teamCode(letter) { return 'MARS-' + letter + 'DM9'; }
    // Research-style ids above the student counter's 500 cap, as in the
    // evaluation, so the allocator can never hand one out.
    function participantId(letterIndex, memberIndex) { return 'S9' + pad2(letterIndex * TEAM_SIZE + memberIndex + 1); }
    // Never 'demo_': the LA views and exports leave those sessions out.
    function laSessionId(letter, memberIndex) { return 'sess_walk_' + letter + (memberIndex + 1); }

    function members(letter, joinedIso) {
        var li = LETTERS.indexOf(letter);
        var out = [];
        for (var i = 0; i < TEAM_SIZE; i++) {
            out.push({
                id: participantId(li, i),
                name: 'Sim ' + letter + (i + 1),
                email: 'sim.' + letter.toLowerCase() + (i + 1) + '@example.org',
                joinedAt: joinedIso,
                role: null,
            });
        }
        return out;
    }

    function teamDoc(letter, createdIso) {
        var m = members(letter, createdIso);
        return {
            id: teamId(letter),
            name: 'Team ' + letter,
            code: teamCode(letter),
            classId: SPEC_ID,
            condition: null,
            createdAt: createdIso,
            createdBy: TEACHER_UID,
            maxSize: TEAM_SIZE,
            isConfigured: true,
            roster: m.map(function (x) { return x.email; }),
            members: m,
            captainId: m[0].id,
            isFull: true,
            isActive: true,
            updatedAt: createdIso,
        };
    }

    function classEntry() {
        return { name: CLASS_NAME, week: WEEK, track: TRACK, specId: SPEC_ID, ownerUid: TEACHER_UID };
    }

    function sessionDoc(startMs, classCode) {
        return {
            sessionId: 'session_' + startMs,
            classCode: classCode,
            className: CLASS_NAME,
            classId: SPEC_ID,
            scenarioId: SCENARIO_ID,
            teacherId: TEACHER_UID,
            startTime: iso(startMs),
            liveStartTimeMs: startMs,
            durationMs: SESSION_MINUTES * 60 * 1000,
            endTime: null,
            autoLockAfterMinutes: SESSION_MINUTES,
            state: 'active',
            submissions: [],
        };
    }

    function sessionCode(random) {
        var code = 'MARS-';
        for (var i = 0; i < 4; i++) code += CODE_CHARS.charAt(Math.floor(random() * CODE_CHARS.length));
        return code;
    }

    /** The scenario the class runs, reduced to what the teams write about. */
    function reduceScenario(sector) {
        var sc = sector && (sector.scenarios || []).filter(function (x) { return x.id === SCENARIO_ID; })[0];
        if (!sc) throw new Error('scenario ' + SCENARIO_ID + ' not found');
        return {
            id: sc.id,
            locations: (sc.locations || []).map(function (l) {
                var content = l.content || {};
                return {
                    id: l.id,
                    name: (l.name && (l.name.en || l.name)) || l.id,
                    hotspots: (content.hotspots || []).map(function (h) {
                        return {
                            id: h.id,
                            required: h.required !== false,
                            expectedDiagnosis: (h.expectedDiagnosis && (h.expectedDiagnosis.en || h.expectedDiagnosis)) || null,
                        };
                    }),
                    vocabulary: (content.vocabulary || l.vocabulary || [])
                        .map(function (v) { return v && v.term; }).filter(Boolean),
                };
            }),
        };
    }

    function locationKey(scenario, loc) { return scenario.id + '::' + scenario.locations[loc].id; }

    function locationVisitData(scenario, loc, atMs) {
        return { locationIndex: loc, locationName: scenario.locations[loc].name, scenarioId: scenario.id, timestamp: iso(atMs) };
    }
    function locationDurationData(loc, seconds) { return { locationIndex: loc, durationSeconds: seconds }; }
    function hotspotLocationStartData(scenario, loc, role) {
        return { locationKey: locationKey(scenario, loc), hotspotCount: scenario.locations[loc].hotspots.length, role: role, condition: HOTSPOT_CONDITION };
    }
    function hotspotTapData(scenario, loc, hotspotIndex, order, role) {
        var h = scenario.locations[loc].hotspots[hotspotIndex] || { id: 'hotspot', expectedDiagnosis: null };
        return {
            locationKey: locationKey(scenario, loc),
            hotspotId: h.id,
            marked: true,
            order: order,
            role: role,
            condition: HOTSPOT_CONDITION,
            expectedDiagnosis: h.expectedDiagnosis || null,
            source: 'ar_tap',
        };
    }
    function hotspotObservationSetData(scenario, loc, totalTapped, durationMs, role) {
        return { locationKey: locationKey(scenario, loc), totalTapped: totalTapped, durationMs: durationMs, role: role, condition: HOTSPOT_CONDITION };
    }
    function infoSharingData(role, loc, atMs) {
        return { role: role, method: 'described_it', infoId: 'exclusive_' + role, locationIndex: loc, timestamp: atMs };
    }

    function draftId(team, scenarioId, loc) { return team + '__' + scenarioId + '__loc' + loc; }
    function wordCount(text) { return String(text || '').trim().split(/\s+/).filter(Boolean).length; }
    function liveDraftDoc(team, scenarioId, loc, text, updatedAtMs) {
        return { teamId: team, scenarioId: scenarioId, locationIndex: loc, text: text, role: 'recorder', updatedAt: updatedAtMs };
    }
    function submittedDraftDoc(team, scenarioId, loc, text, atMs) {
        return {
            teamId: team,
            scenarioId: scenarioId,
            locationIndex: loc,
            text: text,
            role: 'recorder',
            updatedAt: atMs,
            submitted: true,
            wordCount: wordCount(text),
            integrationScore: null,
            submittedByRole: 'recorder',
            submittedAt: atMs,
        };
    }
    function draftText(lines) {
        var out = [];
        for (var i = 0; i < lines; i++) out.push(DRAFT_LINES[i % DRAFT_LINES.length]);
        return out.join(' ');
    }

    // The id app.js _teamShareDocRef builds: `__` between the parts.
    function teamShareId(team, scenarioId, loc) { return team + '__' + scenarioId + '__loc' + loc; }

    function heartbeatDoc(state, letter, memberIndex, nowMs, loc) {
        var li = LETTERS.indexOf(letter);
        var doc = {
            sessionId: laSessionId(letter, memberIndex),
            participantId: participantId(li, memberIndex),
            startTime: iso(state.sessionStartMs),
            endTime: null,
            teamName: 'Team ' + letter,
            role: ROLES[memberIndex],
            scenarioId: state.scenario.id,
            specialization: TRACK,
            classCode: state.classCode,
            className: state.open ? OPEN_CLASS_NAME : CLASS_NAME,
            teamId: teamId(letter),
            classId: SPEC_ID,
            teacherUid: TEACHER_UID,
            condition: 'not_assigned',
            weekNumber: WEEK,
            currentLocationIndex: loc,
            lastActivityAt: iso(nowMs),
            userId: null,
            savedAt: iso(nowMs),
        };
        // The open demo: progress is the reports sent out of the stations
        // (Team A's one report), not the station the team stands at, which
        // read 100% for Team A at its second station.
        if (state.open) {
            var count = (state.scenario && state.scenario.locations && state.scenario.locations.length) || 1;
            doc.progressPercentage = Math.round(100 * (letter === ORIENTATION_TEAM ? 1 : 0) / count);
        }
        return doc;
    }

    function bucket(store, collection) {
        if (!store[collection]) store[collection] = {};
        return store[collection];
    }

    /** events/<id>: la-module.js logEvent's envelope, as FirebaseService stores it. */
    function addEvent(store, state, letter, memberIndex, eventType, data, atMs) {
        state.seq = (state.seq || 0) + 1;
        var id = 'evt_' + atMs + '_' + state.seq.toString(36);
        bucket(store, 'events')[id] = {
            eventId: id,
            sessionId: laSessionId(letter, memberIndex),
            participantId: participantId(LETTERS.indexOf(letter), memberIndex),
            teacherUid: TEACHER_UID,
            classSessionId: state.sessionId,
            teamId: teamId(letter),
            eventType: eventType,
            timestamp: iso(atMs),
            data: data,
            userId: null,
            savedAt: iso(atMs),
        };
        return id;
    }

    // ---- The finished report ---------------------------------------------

    function vocabUsedIn(terms, text) {
        return (terms || []).filter(function (term) {
            return new RegExp('\\b' + String(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(text);
        });
    }

    /** la-module.js analyzeVocabulary for the Tourism wordlist in js/vocab-spec.json. */
    function vocabularyMetrics(spec, text) {
        var words = String(text || '').toLowerCase().match(/\b[a-z]+\b/g) || [];
        if (!words.length) {
            return { wordCount: 0, uniqueWords: 0, typeTokenRatio: 0, avgWordLength: 0,
                professionalVocabCount: 0, professionalVocabRatio: 0, professionalTermsUsed: [] };
        }
        var slugs = {};
        var targets = (spec && spec['location-targets']) || {};
        Object.keys(targets).forEach(function (key) {
            if (key.indexOf('tourism-') === 0) (targets[key] || []).forEach(function (x) { slugs[x] = true; });
        });
        var single = {};
        var phrases = [];
        Object.keys(slugs).forEach(function (slug) {
            var entry = spec.dict && spec.dict[slug];
            var surface = (entry && entry.en ? entry.en : slug).toLowerCase().trim();
            if (!surface) return;
            var normalised = surface.replace(/-/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
            if (normalised.indexOf(' ') >= 0) { if (phrases.indexOf(normalised) === -1) phrases.push(normalised); } else single[normalised] = true;
        });
        var unique = {};
        words.forEach(function (w) { unique[w] = true; });
        var used = [];
        var count = 0;
        // Phrases first, longest first; a match uses up its words (as la-module).
        var tokens = String(text).toLowerCase().replace(/-/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
        var taken = tokens.map(function () { return false; });
        var phraseHits = {};
        phrases.map(function (p) { return p.split(' '); }).sort(function (x, y) { return y.length - x.length; }).forEach(function (parts) {
            var hits = 0;
            for (var i = 0; i + parts.length <= tokens.length; i++) {
                if (parts.every(function (part, k) { return !taken[i + k] && tokens[i + k] === part; })) {
                    hits++;
                    for (var k = 0; k < parts.length; k++) taken[i + k] = true;
                    i += parts.length - 1;
                }
            }
            phraseHits[parts.join(' ')] = hits;
        });
        var takenCount = {};
        tokens.forEach(function (t, i) { if (taken[i]) takenCount[t] = (takenCount[t] || 0) + 1; });
        Object.keys(single).forEach(function (term) {
            var hits = Math.max(0, words.filter(function (w) { return w === term; }).length - (takenCount[term] || 0));
            if (hits > 0) { count += hits; used.push(term); }
        });
        phrases.forEach(function (phrase) {
            var hits = phraseHits[phrase] || 0;
            if (hits > 0) { count += hits; used.push(phrase); }
        });
        var uniqueCount = Object.keys(unique).length;
        return {
            wordCount: words.length,
            uniqueWords: uniqueCount,
            typeTokenRatio: Math.round((uniqueCount / words.length) * 10000) / 10000,
            avgWordLength: Math.round((words.reduce(function (n, w) { return n + w.length; }, 0) / words.length) * 100) / 100,
            professionalVocabCount: count,
            professionalVocabRatio: Math.round((count / words.length) * 10000) / 10000,
            professionalTermsUsed: used,
        };
    }

    /**
     * Team A's report for station 1, with the documents a real final
     * submission leaves behind: the finalised pendingSubmissions doc, the
     * submitted draft and the commit's two events, which the Grading tab lists.
     */
    function writeFinishedReport(store, state, vocabSpec, atMs) {
        var letter = ORIENTATION_TEAM;
        var team = teamId(letter);
        var loc = ORIENTATION_LOCATION;
        var scenario = state.scenario;
        var recorder = participantId(LETTERS.indexOf(letter), ORIENTATION_MEMBER);
        var submittedAtMs = atMs - PENDING_WINDOW_MS;
        var pendingId = draftId(team, scenario.id, loc);
        var pending = {
            teamId: team,
            recorderStudentId: recorder,
            submittedByRole: 'recorder',
            scenarioId: scenario.id,
            locationIndex: loc,
            responseText: ORIENTATION_TEXT,
            userText: ORIENTATION_TEXT,
            wordCount: wordCount(ORIENTATION_TEXT),
            timeSpentSec: ORIENTATION_TIME_SPENT_SEC,
            vocabUsed: vocabUsedIn(scenario.locations[loc].vocabulary, ORIENTATION_TEXT),
            recordedAt: iso(submittedAtMs),
            pendingUntilMs: submittedAtMs + PENDING_WINDOW_MS,
            status: 'final',
            version: 1,
            finalizedAt: iso(atMs),
            finalizedBy: recorder,
        };
        bucket(store, 'pendingSubmissions')[pendingId] = pending;
        bucket(store, 'teamDrafts')[draftId(team, scenario.id, loc)] =
            submittedDraftDoc(team, scenario.id, loc, ORIENTATION_TEXT, submittedAtMs);
        var metrics = vocabularyMetrics(vocabSpec, ORIENTATION_TEXT);
        addEvent(store, state, letter, ORIENTATION_MEMBER, 'writing_submission', {
            locationIndex: loc,
            responseText: pending.responseText,
            responseLength: pending.responseText.length,
            wordCount: pending.wordCount,
            timeSpentSeconds: pending.timeSpentSec,
            professionalVocabCount: metrics.professionalVocabCount,
            professionalVocabRatio: metrics.professionalVocabRatio,
            professionalTermsUsed: metrics.professionalTermsUsed,
            typeTokenRatio: metrics.typeTokenRatio,
            avgWordLength: metrics.avgWordLength,
            uniqueWords: metrics.uniqueWords,
            pendingSubmissionId: pendingId,
            finalizedVia: 'pending-window',
            recorderStudentId: pending.recorderStudentId,
            teamId: pending.teamId,
            userText: pending.userText,
        }, atMs);
        addEvent(store, state, letter, ORIENTATION_MEMBER, 'location_consensus',
            { locationIndex: loc, consensus_reached: true, timestamp: iso(atMs) }, atMs);
    }

    // ---- The class at work (scripts/px-sim.mjs teamTick) ------------------

    function planTick(tick, teamIndex, warm) {
        var t = tick + teamIndex;
        var fresh = !!warm || tick === 0;
        return {
            arrive: fresh,
            hotspot: fresh || t % HOTSPOT_EVERY === 0,
            draft: fresh || t % DRAFT_EVERY === 0,
            move: !fresh && t % MOVE_EVERY === 0,
            share: fresh || t % SHARE_EVERY === 0,
            heartbeat: true,
        };
    }

    function nextLocation(current, count) { return count > 0 ? (current + 1) % count : 0; }

    // Teams revisit stations in turn; Team A never returns to the station it
    // handed its report in for.
    function stationAfter(letter, current, count) {
        var next = nextLocation(current, count);
        if (letter === ORIENTATION_TEAM && next === ORIENTATION_LOCATION && count > 1) next = nextLocation(next, count);
        return next;
    }

    function initialTeamState(nowMs, index) {
        return { loc: 0, order: 0, line: 0, observed: false, arrivedAtMs: nowMs - (index + 1) * 20000 };
    }

    function teamTick(store, state, letter, index, nowMs, warm) {
        var ts = state.teams[letter];
        var p = planTick(state.tick, index, warm);
        var team = teamId(letter);
        var scenario = state.scenario;
        var locCount = scenario.locations.length;
        function ev(m, type, data) { addEvent(store, state, letter, m, type, data, nowMs); }
        var m;
        // The open demo's teams stay at their stations (see OPEN_HISTORY_MIN).
        if (state.open) p.move = false;

        if (letter === ORIENTATION_TEAM && ts.loc === ORIENTATION_LOCATION && locCount > 1) {
            ts.loc = stationAfter(letter, ts.loc, locCount);
            ts.order = 0;
            ts.line = 0;
            ts.observed = false;
            ts.arrivedAtMs = nowMs;
            p.arrive = true;
        }
        if (p.move) {
            var seconds = Math.max(3, Math.round((nowMs - ts.arrivedAtMs) / 1000));
            for (m = 0; m < TEAM_SIZE; m++) ev(m, 'location_duration', locationDurationData(ts.loc, seconds));
            bucket(store, 'teamDrafts')[draftId(team, scenario.id, ts.loc)] =
                submittedDraftDoc(team, scenario.id, ts.loc, draftText(ts.line) || DRAFT_LINES[0], nowMs - 1000);
            ts.loc = stationAfter(letter, ts.loc, locCount);
            ts.order = 0;
            ts.line = 0;
            ts.observed = false;
            ts.arrivedAtMs = nowMs;
        }
        if (p.arrive || p.move) {
            for (m = 0; m < TEAM_SIZE; m++) {
                ev(m, 'location_visit', locationVisitData(scenario, ts.loc, nowMs));
                ev(m, 'hotspot_location_start', hotspotLocationStartData(scenario, ts.loc, ROLES[m]));
            }
        }
        if (p.hotspot) {
            var hotspots = scenario.locations[ts.loc].hotspots;
            var member = ts.order % TEAM_SIZE;
            var h = ts.order % Math.max(1, hotspots.length);
            ts.order += 1;
            ev(member, 'hotspot_tap', hotspotTapData(scenario, ts.loc, h, ts.order, ROLES[member]));
            var required = hotspots.filter(function (x) { return x.required; }).length;
            if (!ts.observed && ts.order >= hotspots.length && required > 0) {
                ts.observed = true;
                ev(member, 'hotspot_observation_set',
                    hotspotObservationSetData(scenario, ts.loc, hotspots.length, nowMs - ts.arrivedAtMs, ROLES[member]));
            }
        }
        if (p.draft) {
            // The open demo: the form opens with week 4's help, as the app
            // logs it (la-module.js trackScaffoldingSelection).
            if (state.open && ts.help !== ts.loc) {
                ts.help = ts.loc;
                ev(ORIENTATION_MEMBER, 'scaffolding_selection', { level: WEEK_HELP, locationIndex: ts.loc });
            }
            ts.line += 1;
            bucket(store, 'teamDrafts')[draftId(team, scenario.id, ts.loc)] =
                liveDraftDoc(team, scenario.id, ts.loc, draftText(ts.line), nowMs);
        }
        if (p.share) {
            var sm = (state.tick + index) % TEAM_SIZE;
            // The open demo: each share is the next role's, so the card's
            // role shares fill in (the walkthrough's rhythm gives two roles).
            if (state.open) {
                ts.shared = (ts.shared || 0) + 1;
                sm = (index + ts.shared) % TEAM_SIZE;
            }
            var role = ROLES[sm];
            ev(sm, 'cases_info_sharing', infoSharingData(role, ts.loc, nowMs));
            var shares = bucket(store, 'teamShares');
            var shareId = teamShareId(team, scenario.id, ts.loc);
            var doc = shares[shareId] || { teamId: team, scenarioId: scenario.id, locationIndex: ts.loc, shares: {} };
            doc.updatedAt = iso(nowMs);
            doc.shares = doc.shares || {};
            doc.shares[role] = { method: 'described_it', at: iso(nowMs), by: participantId(LETTERS.indexOf(letter), sm) };
            shares[shareId] = doc;
        }
        if (p.heartbeat) {
            for (m = 0; m < TEAM_SIZE; m++) {
                bucket(store, 'sessions')[laSessionId(letter, m)] = heartbeatDoc(state, letter, m, nowMs, ts.loc);
            }
        }
        return p;
    }

    /** The Demo session as the store holds it now, or null. */
    function demoSession(store, state) {
        var doc = (store.classSessions || {})[state.sessionId];
        return doc || null;
    }

    function sessionRunning(store, state, nowMs) {
        var s = demoSession(store, state);
        if (!s || s.state !== 'active') return false;
        // The hub auto-locks a session once its timer has run out.
        return nowMs < state.lockAtMs;
    }

    /**
     * One minute of the class: every team not stalled moves on. Teams wait
     * while the session is not running (a teacher who starts their own
     * class's session ends the demo session, as in the evaluation). The first tick
     * after a wait, or after any gap longer than a minute and a half, is a
     * warm start: every signal fresh at once, so no team reads as stalled.
     * The gap is short on purpose: a browser that throttles a hidden tab's
     * timers (the hub sits behind the learner station tab, or behind slides)
     * lets ticks fall two minutes apart, and at that pace a team at work
     * crosses the rail's thresholds.
     */
    function tick(store, state, nowMs) {
        if (!sessionRunning(store, state, nowMs)) {
            state.waiting = true;
            return false;
        }
        var warm = !!state.waiting || (state.lastTickAt && nowMs - state.lastTickAt > 1.5 * TICK_MS);
        state.waiting = false;
        LETTERS.forEach(function (letter, index) {
            var stall = state.stalled && state.stalled[letter];
            if (stall) {
                if (stall.open) stuckTick(store, state, letter, index, nowMs, warm);
                return;
            }
            teamTick(store, state, letter, index, nowMs, warm);
        });
        state.tick += 1;
        state.lastTickAt = nowMs;
        return true;
    }

    /** Old events leave; a finished report's own stay for the Grading tab. */
    function prune(store, nowMs) {
        var events = store.events || {};
        var cut = nowMs - EVENT_KEEP_MS;
        Object.keys(events).forEach(function (id) {
            var e = events[id];
            if (REPORT_EVENT_TYPES.indexOf(e.eventType) !== -1) return;
            var t = Date.parse(e.timestamp);
            if (Number.isFinite(t) && t < cut) delete events[id];
        });
    }

    // ---- The alert (scripts/px-sim-schedule.mjs and px-sim.mjs cue) --------

    function backdateEvents(events, nowMs) {
        var advanceCut = nowMs - CUE_ADVANCE_AGO_MIN * 60000;
        var hotspotCut = nowMs - CUE_HOTSPOT_AGO_MIN * 60000;
        var out = [];
        events.forEach(function (e) {
            var ts = Date.parse(e.timestamp);
            if (!Number.isFinite(ts)) return;
            // Any other event moves too: the rail's stuck rule reads any
            // activity (scripts/px-sim-schedule.mjs backdateEvents).
            var cut = LOCATION_EVENTS.indexOf(e.eventType) !== -1 ? advanceCut : hotspotCut;
            if (ts <= cut) return;
            out.push({ id: e.id, timestamp: iso(cut), dataTimestamp: e.eventType === 'location_visit' });
        });
        return out;
    }

    function backdateDraft(nowMs, sessionStartMs) {
        var wanted = nowMs - CUE_DRAFT_AGO_MIN * 60000;
        return Number.isFinite(sessionStartMs) ? Math.max(wanted, sessionStartMs + 1000) : wanted;
    }

    function cueSessionStart(nowMs, sessionStartMs) {
        var needed = nowMs - (CUE_ADVANCE_AGO_MIN + 1) * 60000;
        return Number.isFinite(sessionStartMs) && sessionStartMs > needed ? needed : null;
    }

    /**
     * Team C stops: no arrival for 11 minutes, nothing else for 6, the
     * Recorder's draft idle for 6. Its newer events move back to those
     * instants, as the moderator's cue moved them, so the rail raises
     * "may be stuck" and "no writing activity" for Team C.
     * Safe to run twice: the second pass moves only what landed since.
     */
    function cue(store, state, nowMs) {
        var letter = CUE_TEAM;
        var team = teamId(letter);
        state.stalled = state.stalled || {};
        if (!state.stalled[letter]) state.stalled[letter] = { at: nowMs };
        var cutNow = state.stalled[letter].at;

        var session = demoSession(store, state);
        var movedStart = session && session.state === 'active' ? cueSessionStart(cutNow, state.sessionStartMs) : null;
        if (movedStart !== null) {
            session.startTime = iso(movedStart);
            session.liveStartTimeMs = movedStart;
            state.sessionStartMs = movedStart;
        }

        var events = store.events || {};
        var mine = Object.keys(events).filter(function (id) { return events[id].teamId === team; })
            .map(function (id) { return { id: id, eventType: events[id].eventType, timestamp: events[id].timestamp }; });
        backdateEvents(mine, cutNow).forEach(function (r) {
            events[r.id].timestamp = r.timestamp;
            if (r.dataTimestamp && events[r.id].data) events[r.id].data.timestamp = r.timestamp;
        });
        var ts = state.teams[letter];
        var has = function (types) { return mine.some(function (e) { return types.indexOf(e.eventType) !== -1; }); };
        if (!has(LOCATION_EVENTS)) {
            var at = cutNow - CUE_ADVANCE_AGO_MIN * 60000;
            addEvent(store, state, letter, 0, 'location_visit', locationVisitData(state.scenario, ts.loc, at), at);
        }
        if (!has(HOTSPOT_EVENTS)) {
            var at2 = cutNow - CUE_HOTSPOT_AGO_MIN * 60000;
            addEvent(store, state, letter, 0, 'hotspot_tap', hotspotTapData(state.scenario, ts.loc, 0, 1, ROLES[0]), at2);
        }
        var updatedAt = backdateDraft(cutNow, state.sessionStartMs);
        var drafts = bucket(store, 'teamDrafts');
        Object.keys(drafts).forEach(function (id) {
            var d = drafts[id];
            if (d.teamId === team && !d.submitted && Number(d.updatedAt) > updatedAt) d.updatedAt = updatedAt;
        });
        var openId = draftId(team, state.scenario.id, ts.loc);
        if (!drafts[openId] || drafts[openId].submitted) {
            drafts[openId] = liveDraftDoc(team, state.scenario.id, ts.loc, draftText(Math.max(1, ts.line)), updatedAt);
        }
    }

    /** Team C carries on: a warm tick (an arrival, a hotspot, a draft, all now). */
    function uncue(store, state, nowMs) {
        if (state.stalled) delete state.stalled[CUE_TEAM];
        if (!sessionRunning(store, state, nowMs)) return;
        teamTick(store, state, CUE_TEAM, LETTERS.indexOf(CUE_TEAM), nowMs, true);
    }

    // ---- The open demo's stuck team (OPEN_STUCK_TEAM, above) --------------

    /**
     * The team stops at `nowMs`: from then on the class's ticks leave it
     * where it is (stuckTick) until help reaches it (takeHelp). It had not
     * started its report: its open draft goes, so the rail's card for it is
     * the stuck one alone and its card reads "Not started".
     */
    function stallOpen(store, state, nowMs) {
        var letter = OPEN_STUCK_TEAM;
        var team = teamId(letter);
        state.stalled = state.stalled || {};
        state.stalled[letter] = { at: nowMs, open: true };
        var drafts = store.teamDrafts || {};
        Object.keys(drafts).forEach(function (id) {
            if (drafts[id] && drafts[id].teamId === team && !drafts[id].submitted) delete drafts[id];
        });
        state.teams[letter].line = 0;
        // Nor the help that comes with the form.
        delete state.teams[letter].help;
        var events = store.events || {};
        Object.keys(events).forEach(function (id) {
            if (events[id].teamId === team && events[id].eventType === 'scaffolding_selection') delete events[id];
        });
    }

    /**
     * A minute of the stuck team: its devices stay on (the heartbeats);
     * nobody arrives, opens the scene, shares, writes or moves on.
     */
    function stuckTick(store, state, letter, index, nowMs, warm) {
        var ts = state.teams[letter];
        for (var m = 0; m < TEAM_SIZE; m++) {
            bucket(store, 'sessions')[laSessionId(letter, m)] = heartbeatDoc(state, letter, m, nowMs, ts.loc);
        }
    }

    /** When help first reached `team` at or after `sinceMs` (ms), or null. */
    function helpArrivedAt(store, team, sinceMs) {
        var first = null;
        HELP_COLLECTIONS.forEach(function (collection) {
            var docs = (store && store[collection]) || {};
            Object.keys(docs).forEach(function (id) {
                var d = docs[id];
                if (!d || d.teamId !== team) return;
                var at = Date.parse(d.createdAt);
                if (!Number.isFinite(at) || at < sinceMs) return;
                if (first === null || at < first) first = at;
            });
        });
        return first;
    }

    /**
     * The stuck team takes the teacher's help. The first pass after help
     * arrives notes when it came ('noted', the state only); once
     * OPEN_HELP_TAKES_MS have passed the team carries on with a warm tick, as
     * "Let Team C carry on" does ('carried', the store and the state).
     * Otherwise nothing changes ('').
     */
    function takeHelp(store, state, nowMs) {
        var letter = OPEN_STUCK_TEAM;
        var stall = state.stalled && state.stalled[letter];
        if (!stall || !stall.open) return '';
        if (!stall.helpedAt) {
            var at = helpArrivedAt(store, teamId(letter), stall.at);
            if (at === null) return '';
            stall.helpedAt = Math.min(at, nowMs);
            return 'noted';
        }
        if (nowMs - stall.helpedAt < OPEN_HELP_TAKES_MS) return '';
        delete state.stalled[letter];
        if (sessionRunning(store, state, nowMs)) teamTick(store, state, letter, LETTERS.indexOf(letter), nowMs, true);
        return 'carried';
    }

    /**
     * Student records for the class's sixteen simulated members, under the
     * demonstration account: the Teams tab's student list counts a team's
     * members only when they have one, so it read "0 in the class" beside
     * "16 joined".
     */
    function openStudents(store, nowIso) {
        var students = bucket(store, 'students');
        LETTERS.forEach(function (letter) {
            members(letter, nowIso).forEach(function (m, i) {
                var uid = 'demo-sim-' + letter.toLowerCase() + (i + 1);
                if (students[uid]) return;
                students[uid] = {
                    uid: uid, name: m.name, email: m.email, role: 'student',
                    teacherUids: [TEACHER_UID], createdAt: nowIso, lastSeen: nowIso,
                };
            });
        });
    }

    // ---- The starting store ----------------------------------------------

    /**
     * Everything a walkthrough starts from: the demo store ('__fakefs'), the
     * hub's class cache ('marsvet-classes') and the walkthrough's own state.
     * `sector` is SCENARIOS_DATA.tourism (scenarios-tourism.js) and
     * `vocabSpec` js/vocab-spec.json; `random` stands in for Math.random.
     */
    function seed(opts) {
        var nowMs = opts.nowMs;
        var random = opts.random || Math.random;
        var nowIso = iso(nowMs);
        var startMs = nowMs - SESSION_AGE_MIN * 60000;
        var classCode = sessionCode(random);
        var session = sessionDoc(startMs, classCode);
        var scenario = reduceScenario(opts.sector);
        var store = {
            teachers: {},
            teacherConditions: {},
            teacherClasses: {},
            students: {},
            teams: {},
            classSessions: {},
        };
        store.teachers[TEACHER_UID] = {
            uid: TEACHER_UID, name: TEACHER_NAME, email: TEACHER_EMAIL, role: 'teacher',
            activated: true, activatedAt: nowIso, createdAt: nowIso, isAdmin: false,
        };
        // An existing (empty) pin map: the hub then never imports the legacy
        // global one for the demo teacher's account.
        store.teacherConditions[TEACHER_UID] = { assignments: {}, ownerUid: TEACHER_UID, updatedAt: nowIso };
        store.teacherClasses[TEACHER_UID] = { classes: [classEntry()], ownerUid: TEACHER_UID, updatedAt: nowIso };
        for (var i = 1; i <= STUDENTS; i++) {
            var sid = 'walk-student-a' + i;
            store.students[sid] = {
                uid: sid, name: 'Student A' + i, email: 'student.a' + i + '@example.org', role: 'student',
                teacherUids: [TEACHER_UID], createdAt: nowIso, lastSeen: nowIso,
            };
        }
        LETTERS.forEach(function (letter) { store.teams[teamId(letter)] = teamDoc(letter, iso(startMs)); });
        store.classSessions[session.sessionId] = session;

        var state = {
            id: 'teacher-evaluation',
            version: 1,
            startedAt: nowMs,
            sessionId: session.sessionId,
            sessionStartMs: startMs,
            lockAtMs: startMs + SESSION_MINUTES * 60000,
            classCode: classCode,
            scenario: scenario,
            tick: 0,
            lastTickAt: 0,
            waiting: false,
            seq: 0,
            stalled: {},
            step: 0,
            teams: {},
        };
        LETTERS.forEach(function (letter, index) { state.teams[letter] = initialTeamState(nowMs, index); });
        writeFinishedReport(store, state, opts.vocabSpec, nowMs - ORIENTATION_AGO_MS);
        tick(store, state, nowMs);
        return { store: store, state: state, classes: [classEntry()] };
    }

    // The teacher's own records: js/demo-mode.js and the hub keep them in the
    // open demo, where they also carry the open demo's sample class.
    var OWN_RECORDS = ['teachers', 'teacherClasses', 'teacherConditions'];

    /**
     * The open demo's teacher side (demo.html, "Enter as a teacher"): the
     * walkthrough's class at work beside the open demo's own sample class,
     * so a visitor reaches the live dashboard with teams to watch, without
     * an account. `store` and `classes` are what the open demo holds already
     * ('__fakefs' and the hub's class cache, or nothing), `state` the class's
     * state from an earlier visit. The class's documents are written into
     * the store over their own earlier copies and nothing else in it changes;
     * the teacher's own records stay as they are; the class joins the list
     * once. A class whose session is still running is kept as it is; one
     * whose session is over (ended, or past its 90 minutes) starts again, so
     * the visitor finds the teams at work. No guide: the open demo has none.
     * A class that starts here also has a team that needs help half a minute
     * in (stallOpen), and its members have student records (openStudents).
     */
    function seedOpen(opts) {
        var store = opts.store && typeof opts.store === 'object' ? opts.store : {};
        var classes = Array.isArray(opts.classes) ? opts.classes.slice() : [];
        var state = opts.state && opts.state.id === 'teacher-evaluation' && opts.state.scenario ? opts.state : null;
        if (!state || !sessionRunning(store, state, opts.nowMs)) {
            // The earlier session ends, as the hub ends one, so the class
            // has one running session: the new one.
            var earlier = state && demoSession(store, state);
            if (earlier && earlier.state !== 'ended') {
                earlier.state = 'ended';
                earlier.endTime = iso(opts.nowMs);
            }
            // The class as it was OPEN_HISTORY_MIN minutes ago, run on to now.
            var past = {};
            Object.keys(opts).forEach(function (k) { past[k] = opts[k]; });
            past.nowMs = opts.nowMs - OPEN_HISTORY_MIN * TICK_MS;
            var built = seed(past);
            Object.keys(built.store).forEach(function (collection) {
                if (OWN_RECORDS.indexOf(collection) !== -1) return;
                var docs = built.store[collection];
                var into = bucket(store, collection);
                Object.keys(docs).forEach(function (id) {
                    var d = docs[id];
                    // The walkthrough's eight unplaced students are there for
                    // its Task 1 (placing them). The open demo's sample
                    // students all arrive in teams (js/demo-mode.js), so these
                    // stay out of it.
                    if (collection === 'students' && /^walk-student-/.test(id)) return;
                    if (d && d.className === CLASS_NAME) d.className = OPEN_CLASS_NAME;
                    into[id] = d;
                });
            });
            state = built.state;
            state.open = true;
            // The help Team A's finished report was written with.
            addEvent(store, state, ORIENTATION_TEAM, ORIENTATION_MEMBER, 'scaffolding_selection',
                { level: WEEK_HELP, locationIndex: ORIENTATION_LOCATION },
                past.nowMs - ORIENTATION_AGO_MS - PENDING_WINDOW_MS - ORIENTATION_TIME_SPENT_SEC * 1000);
            // The class's last minutes, a minute at a time; one team stops
            // OPEN_STUCK_AFTER_MIN minutes in. The members are students.
            for (var k = 1; k <= OPEN_HISTORY_MIN; k++) {
                var at = past.nowMs + k * TICK_MS;
                if (k === OPEN_STUCK_AFTER_MIN) stallOpen(store, state, at);
                tick(store, state, at);
            }
            openStudents(store, iso(opts.nowMs));
        }
        if (!classes.some(function (c) { return c && (c.specId === SPEC_ID || c.name === OPEN_CLASS_NAME); })) {
            var entry = classEntry();
            entry.name = OPEN_CLASS_NAME;
            classes.push(entry);
        }
        return { store: store, classes: classes, state: state };
    }

    var W = {
        TEACHER_UID: TEACHER_UID,
        CLASS_NAME: CLASS_NAME,
        OPEN_CLASS_NAME: OPEN_CLASS_NAME,
        SPEC_ID: SPEC_ID,
        SCENARIO_ID: SCENARIO_ID,
        LETTERS: LETTERS,
        CUE_TEAM: CUE_TEAM,
        TICK_MS: TICK_MS,
        STATE_KEY: STATE_KEY,
        SIM_LOCK_KEY: SIM_LOCK_KEY,
        ORIENTATION_TEXT: ORIENTATION_TEXT,
        teamId: teamId,
        seed: seed,
        seedOpen: seedOpen,
        sessionRunning: sessionRunning,
        tick: tick,
        prune: prune,
        cue: cue,
        uncue: uncue,
        OPEN_STUCK_TEAM: OPEN_STUCK_TEAM,
        OPEN_HISTORY_MIN: OPEN_HISTORY_MIN,
        OPEN_STUCK_AFTER_MIN: OPEN_STUCK_AFTER_MIN,
        OPEN_HELP_TAKES_MS: OPEN_HELP_TAKES_MS,
        takeHelp: takeHelp,
        planTick: planTick,
        backdateEvents: backdateEvents,
        vocabularyMetrics: vocabularyMetrics,
        reduceScenario: reduceScenario,
    };
    root.MarsvetWalkthrough = W;

    // ---- In a demonstration tab --------------------------------------------

    var doc = root.document;
    var db = root.MARSVET_DEMO_DB;
    if (!doc || !db) return;   // demo.html (it only seeds) and the unit tests

    function readJson(key) {
        try { return JSON.parse(root.localStorage.getItem(key) || 'null'); } catch (e) { return null; }
    }
    function writeJson(key, value) {
        try { root.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full */ }
    }
    function loadState() {
        var s = readJson(STATE_KEY);
        return s && s.id === 'teacher-evaluation' && s.scenario ? s : null;
    }
    if (!loadState()) return;   // a walkthrough flag with nothing seeded

    var path = String(root.location && root.location.pathname || '');
    var onHub = /(^|\/)hub\.html$/.test(path);
    var onDashboard = /teacher-dashboard\//.test(path);

    // ---- Moving the class on: one teacher tab at a time ----
    //
    // The hub tab does it when there is one: then a tick and the hub's own
    // writes run in one tab, one after the other, and cannot overwrite each
    // other's copy of the store. Another teacher tab (a dashboard opened on
    // its own) takes over only from a tab that has gone quiet.
    var tabId = 'tab-' + Math.random().toString(36).slice(2, 10);

    function mayRun(nowMs) {
        var lock = readJson(SIM_LOCK_KEY);
        var mine = lock && lock.tab === tabId;
        var stale = !lock || nowMs - lock.at > SIM_LOCK_STALE_MS;
        if (!mine && !stale && !(onHub && !lock.hub)) return false;
        writeJson(SIM_LOCK_KEY, { tab: tabId, at: nowMs, hub: onHub });
        return true;
    }

    function pump() {
        var nowMs = Date.now();
        if (!mayRun(nowMs)) return;
        var state = loadState();
        if (!state) return;
        // The open demo's stuck team takes the teacher's help at every check,
        // not once a minute, so its card clears soon after (takeHelp). The
        // store is rewritten only when the team carries on.
        var stall = state.stalled && state.stalled[OPEN_STUCK_TEAM];
        if (stall && stall.open) {
            var due = !!stall.helpedAt && nowMs - stall.helpedAt >= OPEN_HELP_TAKES_MS;
            var step = '';
            if (due) db.mutate(function (store) { step = takeHelp(store, state, nowMs); });
            else step = takeHelp(db.read(), state, nowMs);
            if (step) writeJson(STATE_KEY, state);
        }
        // Five seconds' grace: a throttled timer that wakes a moment before
        // the full minute still ticks.
        if (nowMs - (state.lastTickAt || 0) < TICK_MS - 5000) return;
        // While the session is not running the teams wait, and nothing needs
        // writing; the store is not rewritten every five seconds for nothing.
        if (!sessionRunning(db.read(), state, nowMs)) {
            if (!state.waiting) {
                state.waiting = true;
                writeJson(STATE_KEY, state);
            }
            return;
        }
        db.mutate(function (store) {
            if (tick(store, state, nowMs)) prune(store, nowMs);
        });
        writeJson(STATE_KEY, state);
    }

    function changeAlert(stall) {
        var state = loadState();
        if (!state) return;
        var nowMs = Date.now();
        db.mutate(function (store) {
            if (stall) cue(store, state, nowMs);
            else uncue(store, state, nowMs);
        });
        writeJson(STATE_KEY, state);
        // A tick another tab had under way can land just after: a second pass
        // moves what it wrote for Team C back as well.
        if (stall) {
            setTimeout(function () {
                var again = loadState();
                if (!again || !again.stalled || !again.stalled[CUE_TEAM]) return;
                db.mutate(function (store) { cue(store, again, Date.now()); });
                writeJson(STATE_KEY, again);
            }, 2500);
        }
    }

    if (onHub || onDashboard) {
        setInterval(pump, 5000);
        pump();
        // Back in front: catch up at once rather than at the next timer.
        doc.addEventListener('visibilitychange', function () { if (doc.visibilityState === 'visible') pump(); });
        root.addEventListener('pagehide', function () {
            var lock = readJson(SIM_LOCK_KEY);
            if (lock && lock.tab === tabId) {
                try { root.localStorage.removeItem(SIM_LOCK_KEY); } catch (e) { /* storage unavailable */ }
            }
        });
    }

    // The guide is the walkthrough's: the open demo runs the class (seedOpen)
    // and leaves the hub to the visitor.
    var guided = false;
    try { guided = !!root.sessionStorage.getItem('marsvet-demo-walkthrough'); } catch (e) { guided = false; }
    if (!onHub || !guided) return;

    // ---- The guide ----

    var STEPS = [
        {
            label: 'The session',
            text: 'The hub opens as each teacher found it in the evaluation: a Tourism class in week 4 with a session running, four teams at work, and eight sample students to place. The teachers then did six short tasks. Everything runs on sample data, kept in the browser.',
        },
        {
            label: 'Before the tasks',
            text: 'The teachers first saw a station as a learner sees it, in Greek.',
            action: 'station',
        },
        {
            label: 'Before the tasks',
            text: 'Then a team’s finished report for a station, on the class’s Grading tab.',
            action: 'report',
        },
        {
            label: 'Task 1',
            task: 'Create a new class for the Tourism specialisation and form two teams of four from the demo students.',
            where: '+ New class, Subject: Tourism & Hospitality, Create class. Then on its Teams tab: 2 teams, Create Teams, and four students in each.',
        },
        {
            label: 'Task 2',
            task: 'Move the class to week 4 and switch it to shared information, so that every student sees the whole scenario.',
            where: 'The class’s Settings tab: Curriculum week, Week 4; Information, Shared information.',
        },
        {
            label: 'Task 4',
            task: 'Open the demo session that is already running. When the dashboard shows that a team needs attention, say which team it is and send that team a hint.',
            where: 'Demo class (Tourism) in the sidebar; Needs attention is on the right. In the evaluation the moderator raised the alert; here the button does.',
            action: 'alert',
        },
        {
            label: 'Task 3',
            task: 'Start a session for this class.',
            where: 'The new class’s Session tab, Start Session. The hub asks before it ends the Demo class’s session: End it and start.',
        },
        {
            label: 'Task 5',
            task: 'Shorten the waiting time before a group decision from 30 to 20 seconds for your class.',
            where: 'The class’s Settings tab: Discussion time before a team decision, 20 seconds.',
        },
        {
            label: 'Task 6',
            task: 'Some students have no phone. Produce the printable station kit for the Tourism scenario.',
            where: 'Content Library, Print Materials, Physical Cards (Control Condition), the Tourism week 4 scenario, Print the team sheets.',
        },
        {
            label: 'The end',
            text: 'That is the whole session. Start again replays it from the beginning, with the class as the teachers found it.',
            action: 'restart',
        },
    ];

    var COLLAPSED_KEY = 'marsvet-walkthrough-guide-collapsed';

    function el(tag, attrs, children) {
        var node = doc.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) {
            if (k === 'text') node.textContent = attrs[k];
            else if (k === 'onclick') node.addEventListener('click', attrs[k]);
            else node.setAttribute(k, attrs[k]);
        });
        (children || []).forEach(function (c) { if (c) node.appendChild(c); });
        return node;
    }

    function openStation() {
        // A tab of its own, sharing the hub tab's session storage, so it is a
        // demonstration tab too (the walkthrough flag comes with it).
        root.open('scene-viewer.html?scenario=' + SCENARIO_ID + '&location=0&role=navigator&lang=el', '_blank');
    }

    function showReport() {
        if (typeof root.gotoTab === 'function') root.gotoTab('my-classes');
        if (root.AppState && typeof root.AppState.setSelectedClass === 'function') root.AppState.setSelectedClass(CLASS_NAME);
        if (typeof root.mcRenderClassList === 'function') root.mcRenderClassList();
        if (typeof root.mcV2ShowTab === 'function') root.mcV2ShowTab('grading');
        // The report sits below the class's tabs: bring them to the top.
        var tabs = doc.getElementById('mc-class-tabs');
        if (tabs && typeof tabs.scrollIntoView === 'function') tabs.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }

    function restart() {
        root.location.href = 'demo.html?walkthrough=teacher-evaluation&start=1';
    }

    var guide = null;

    function setStep(n) {
        var state = loadState();
        if (!state) return;
        state.step = Math.max(0, Math.min(STEPS.length - 1, n));
        writeJson(STATE_KEY, state);
        render();
    }

    function collapsed() {
        try { return root.sessionStorage.getItem(COLLAPSED_KEY) === '1'; } catch (e) { return false; }
    }
    function setCollapsed(v) {
        try { root.sessionStorage.setItem(COLLAPSED_KEY, v ? '1' : '0'); } catch (e) { /* storage unavailable */ }
        render();
    }

    function actionButton(step, state) {
        if (step.action === 'station') return el('button', { type: 'button', class: 'mw-act', text: 'Open the learner station', onclick: openStation });
        if (step.action === 'report') return el('button', { type: 'button', class: 'mw-act', text: 'Show the report', onclick: showReport });
        if (step.action === 'restart') return el('button', { type: 'button', class: 'mw-act', text: 'Start again', onclick: restart });
        if (step.action === 'alert') {
            var stalled = !!(state.stalled && state.stalled[CUE_TEAM]);
            return el('button', {
                type: 'button',
                class: 'mw-act',
                id: 'mw-alert',
                text: stalled ? 'Let Team C carry on' : 'Make a team need attention',
                onclick: function () { changeAlert(!stalled); render(); },
            });
        }
        return null;
    }

    function render() {
        var state = loadState();
        if (!state || !guide) return;
        var n = Math.max(0, Math.min(STEPS.length - 1, state.step || 0));
        var step = STEPS[n];
        guide.textContent = '';
        guide.className = collapsed() ? 'mw-guide mw-collapsed' : 'mw-guide';

        var head = el('div', { class: 'mw-head' }, [
            el('span', { class: 'mw-title', text: 'The teachers’ evaluation session' }),
            el('span', { class: 'mw-count', text: step.label + ' · step ' + (n + 1) + ' of ' + STEPS.length }),
        ]);
        var nav = el('div', { class: 'mw-nav' }, [
            collapsed() ? null : actionButton(step, state),
            el('button', { type: 'button', class: 'mw-btn', 'aria-label': 'Previous step', text: '‹', onclick: function () { setStep(n - 1); } }),
            el('button', { type: 'button', class: 'mw-btn', 'aria-label': 'Next step', text: '›', onclick: function () { setStep(n + 1); } }),
            el('button', {
                type: 'button',
                class: 'mw-btn mw-toggle',
                'aria-expanded': collapsed() ? 'false' : 'true',
                text: collapsed() ? 'Show guide' : 'Hide',
                onclick: function () { setCollapsed(!collapsed()); },
            }),
        ]);
        nav.querySelectorAll('.mw-btn')[0].disabled = n === 0;
        nav.querySelectorAll('.mw-btn')[1].disabled = n === STEPS.length - 1;

        var body = el('div', { class: 'mw-body' });
        if (step.task) {
            body.appendChild(el('p', { class: 'mw-ask', text: 'The teacher was asked: “' + step.task + '”' }));
            body.appendChild(el('p', { class: 'mw-where', text: 'Where: ' + step.where }));
        } else {
            body.appendChild(el('p', { class: 'mw-ask', text: step.text }));
        }

        guide.appendChild(el('div', { class: 'mw-row' }, [head, nav]));
        if (!collapsed()) guide.appendChild(body);
        doc.body.style.paddingBottom = (guide.offsetHeight + 16) + 'px';
    }

    function mountGuide() {
        if (doc.getElementById('mw-guide')) return;
        var style = el('style', { id: 'mw-guide-style' });
        style.textContent = [
            '.mw-guide{position:fixed;left:0;right:0;bottom:0;z-index:9000;background:#121A24;color:#F4F6F9;',
            'font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;padding:10px 16px 12px 220px;',
            'box-shadow:0 -4px 16px rgba(0,0,0,.18);}',
            '.mw-row{display:flex;align-items:center;justify-content:space-between;gap:12px;}',
            '.mw-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;}',
            '.mw-title{font-weight:700;}',
            '.mw-count{color:#AFC3D2;font-size:13px;}',
            '.mw-nav{display:flex;align-items:center;gap:6px;flex:0 0 auto;}',
            '.mw-btn{background:transparent;color:#F4F6F9;border:1px solid #4A5A6B;border-radius:8px;padding:4px 10px;',
            'font:inherit;cursor:pointer;min-width:36px;}',
            '.mw-btn:disabled{opacity:.4;cursor:default;}',
            '.mw-body{margin-top:4px;max-width:980px;}',
            '.mw-ask{margin:0;}',
            '.mw-where{margin:2px 0 0;color:#AFC3D2;font-size:13px;}',
            '.mw-act{background:#1D8AA8;color:#fff;border:0;border-radius:8px;padding:5px 14px;font:inherit;',
            'font-weight:600;cursor:pointer;margin-right:6px;}',
            '.mw-guide button:focus-visible{outline:2px solid #FFE3C8;outline-offset:2px;}',
            '@media (max-width:760px){.mw-guide{padding-left:16px;padding-bottom:44px;}.mw-row{flex-wrap:wrap;}}',
        ].join('');
        doc.head.appendChild(style);
        guide = el('div', { id: 'mw-guide', role: 'complementary', 'aria-label': 'Walkthrough guide' });
        doc.body.appendChild(guide);
        render();
        root.addEventListener('resize', function () {
            if (guide) doc.body.style.paddingBottom = (guide.offsetHeight + 16) + 'px';
        });
        // The step and the alert are kept in the walkthrough's state, so a
        // second hub tab follows the first.
        root.addEventListener('storage', function (e) { if (e.key === STATE_KEY) render(); });
    }

    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', mountGuide);
    else mountGuide();
})(typeof window !== 'undefined' ? window : globalThis);
