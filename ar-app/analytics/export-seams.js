/**
 * export-seams.js — the one place a research seam is written down.
 *
 * The dedupe seam settled the principle: *a discontinuity recorded only in a repo
 * markdown file is a discontinuity nobody analysing the CSV will ever see.* So
 * every seam ships in the export metadata, beside the data it describes.
 *
 * That principle had been broken by its own implementation,
 * one level out. The blocks were written into `analytics/research-data-export.js`,
 * and **no page loads that file**:
 *
 *     hub.html, analytics/teacher-dashboard.html -> analytics/data-export.js
 *     (nobody)                                   -> analytics/research-data-export.js
 *     (nobody)                                   -> analytics/research-analytics-export.js
 *
 * That last row is out of date twice over. teacher-dashboard.html has
 * loaded research-analytics-export.js for a long time, and it is the ONLY
 * producer of analysis_main / analysis_longitudinal. Loading the seam module on
 * the page is not the same as attaching the seams to the export, though: that
 * module had no marsvetExportSeams() and no metadata block, so its two flagship
 * files shipped bare. It carries the announcing helper now, and the dashboard
 * downloads analysis_seams_<date>.json beside them.
 *
 * That table is derived from the pages' `<script src>` tags, and getting it by
 * eye failed twice: `grep -l research-analytics-export` matched a COMMENT in
 * paper-survey.html, and teacher-dashboard.html loads an export module too and
 * was missed. The test derives the page set rather than trusting the table above.
 *
 * So the O-07 discontinuity and the Do-Not-Track gap reached no
 * analyst at all — recorded in a file nobody reads, which is the exact failure
 * the seam rule exists to prevent, moved up a level.
 *
 * WHY A FILE OF ITS OWN, rather than moving the blocks across. Moving them fixes
 * the instance; a shared home fixes the class. `js/erasure-filter.js` is here
 * for the same reason — two modules need it, neither can import the other, and a
 * test asserts the predicate is written exactly once. The modules are plain
 * `<script>` globals, so a file of its own is the available shape.
 *
 * ⚠ IT IS LOADED, NOT IMPORTED. Every page that loads an export module must load
 * export-seams.js first, and a test derives that page set from the pages themselves rather
 * than from a list — because a stale list is precisely what went wrong here.
 *
 * ⚠ A MISSING SEAM MODULE IS ANNOUNCED, NEVER SILENT. An export whose
 * `knownDiscontinuities` key is simply absent reads as "there are none", which
 * is worse than the bug: it is a confident claim of continuity. That marker
 * cannot live in export-seams.js — the case it covers is the file itself not
 * having loaded — so each export module carries a `marsvetExportSeams()` whose
 * fallback says so explicitly rather than spreading `{}`.
 *
 * ⚠ THE O-07 BLOCK QUOTES A CONSTANT THE SEAM MODULE DOES NOT OWN. `MARSVET_O07_SEAM`
 * is the window the export actually dedupes with, and it belongs beside that
 * runtime code — a documentation file failing to load must not stop the dedupe.
 * So it is read LAZILY, at export time, from `window`. The export modules
 * assign it there explicitly: a top-level `const` in a classic script is not a
 * property of `window`, and without that assignment the seam module published
 * `"timestamps within unknownms"` into a live codebook. It did, until that assignment was added.
 */
(function (root) {
    'use strict';

    const MARSVET_PAPER_ID_SEAM = {
        id: '33b-paper-id-namespace',
        field: 'student_id',
        summary: 'Paper-arm and AR-arm student_ids were minted from the same S### ' +
            'namespace by different mechanisms — the AR arm from a central Firestore ' +
            'reservation, the paper kiosks from a device-local counter starting at 1 ' +
            '(the kiosks are unauthenticated by design and cannot reserve). Two ' +
            'different students in different arms could therefore hold the SAME ' +
            'student_id, and any join on it silently merges them.',
        resolution: 'Paper-arm students assigned from the first seam onward use a ' +
            'separate P namespace, which cannot collide with S###. Codes already ' +
            'assigned are kept, so no historical row is re-keyed. SECOND SEAM ' +
            '(2026-08-15): P### numbers were still minted from a device-local ' +
            'counter, so two kiosk devices in one class could assign the same P### ' +
            'to two different students, and one student using two devices got two ' +
            'codes. Paper-arm students assigned after the second seam get a ' +
            'DETERMINISTIC code (P_ followed by 8 hex digits) derived from the ' +
            'canonicalised class+name hash, identical on every device.',
        // FOR THE CODEBOOK ONLY — never a filter. The boundary is per-device for
        // the same reason the dedupe seam's is: MARS-VET is an installable PWA, so the change
        // reaches a kiosk when that kiosk loads the new bundle.
        changeCommittedUtc: '2026-07-27',
        secondSeamCommittedUtc: '2026-08-15',
        boundaryIsApproximate: true,
        howToTell: 'A student_id of the form P_xxxxxxxx (8 hex digits) is paper-arm, ' +
            'post-second-seam, and device-independent: the same student always ' +
            'carries the same code, so it is unambiguous. A student_id of the form ' +
            'P### is paper-arm from between the two seams and is only unique WITHIN ' +
            'one kiosk device — the same P### from different devices may be ' +
            'different students, and the same student may appear under different ' +
            'P### codes; treat cross-device joins on P### as unreliable. A ' +
            'student_id beginning with S is either an AR-arm student or a pre-seam ' +
            'paper-arm student; those two cannot be told apart from the id alone — ' +
            'use the condition assignment on the row. R12: a paper-arm student ' +
            'who filled the questionnaire while SIGNED IN carries an S### in ' +
            'questionnaires.student_id and a P_ code in ' +
            'paper_micro_surveys.student_id — two identities for one child. ' +
            'questionnaires.paper_student_id is the join key between them. It ' +
            'is blank for AR rows, for rows written before the field shipped, and ' +
            'where the student left the name box empty, so a missing value ' +
            'means "no bridge recorded", never "no station surveys".',
        affects: ['paper_micro_surveys', 'questionnaires', 'analysis_main'],
    };

    function SEAMS(MARSVET_O07_SEAM) {
        return {
        knownGaps: [{
        // The biggest gap in the study, and the one most likely to be
        // mistaken for a result rather than an absence.
        //
        // Every process measure below is instrumented by the AR app. The PAPER
        // arms never open it. The design closed the gap with a person coding
        // each paper lesson; the first module for that
        // (analytics/observer-coding.js) was removed in R16 because nothing fed
        // it. The scheme now exists end to end (Paper 3: "an observer-coding
        // scheme maps each manual observation to its automatic counterpart"):
        // js/observer-codes.js defines the codes once, the station kit prints
        // an observer coding sheet per team and station, the hub's Grading
        // pane takes the tallies (collection `observer_codes`), and the
        // research export ships them as their own table, observer_codes, with
        // data_source = 'OBSERVER_CODED', under the app-side column names and
        // the same team x week x station keys.
        //
        // THE GAP IS NARROWED, NOT CLOSED. The coder is the teacher running
        // the lesson or an observer in the room, so a lesson nobody coded has
        // no paper process row at all; the app-side columns stay NULL for
        // paper rows in every other table; and a tally made by a person and a
        // count logged by the app are construct-equivalent, not one
        // instrument (a person can miss a turn, the app cannot see one taken
        // off-screen). Keep data_source in any model that pools the two.
        //
        // WHY THE GAP IS DANGEROUS RATHER THAN MERELY MISSING: the process columns are
        // numeric, and an absent numeric reads as 0. A paper team that
        // collaborated perfectly well exports turn_balance 0, info_sharing 0,
        // consensus_rate 0 — indistinguishable, in a spreadsheet, from a team
        // that never spoke. Any medium (AR vs PAPER) contrast on the process columns
        // is therefore guaranteed to "find" an enormous AR advantage that is
        // pure instrumentation. Treat the paper teams' cells as MISSING, never as zero,
        // and do not include them in a between-medium comparison at all.
        id: 'R16-AR-ONLY-PROCESS',
        summary: 'The process measures come from DIFFERENT INSTRUMENTS per ' +
            'medium. The AR arms are instrumented by the app (turn_balance, ' +
            'info_sharing_events, hints_used, professional_vocab_ratio); in every ' +
            'app-side table those columns are NULL for the PAPER arms, which carry ' +
            'SELF-REPORTED proxies from the station micro-surveys instead ' +
            '(speaking_amount 1-5, team_discussed boolean). Neither null is a zero, ' +
            'and a behavioural count and a Likert self-report of the same construct ' +
            'cannot be pooled or differenced. Paper lessons that the teacher or an ' +
            'observer coded on the kit\'s observer coding sheet ALSO appear in the ' +
            'observer_codes table, data_source = OBSERVER_CODED: the same column ' +
            'names and team x week x station keys as the app-side rows, mapped by ' +
            'one scheme (js/observer-codes.js), construct-equivalent but a different ' +
            'instrument — keep data_source in any model that pools them. A paper ' +
            'lesson nobody coded has no observer row: missing, not zero.',
        affects: ['avg_turn_balance', 'avg_info_sharing', 'avg_info_sharing_deduped',
                  'avg_hints_used', 'avg_professional_vocab_ratio',
                  'turn_balance', 'info_sharing_events', 'info_sharing_events_deduped',
                  'hints_used', 'consensus_reached', 'professional_vocab_ratio',
                  'speaking_amount', 'team_discussed', 'word_count',
                  'sessions', 'events', 'observer_codes', 'analysis_main', 'analysis_longitudinal'],
        // Measured the same way in all four cells — the measures below carry the
        // between-arm comparison, and none of them depends on the app being open.
        doesNotAffect: ['sflcas_total', 'sflcas_total_post', 'sflcas_change',
                        'wtc_total', 'wtc_total_post', 'wtc_change',
                        'icl_mean', 'ecl_mean', 'gcl_mean',
                        'questionnaires', 'paper_progress', 'gradingDecisions'],
        quantified: false,
        whyNotQuantified: 'There is nothing to count on the app side: the AR ' +
            'measures are not under-sampled in the paper arms, they are absent by ' +
            'construction, because the sensor IS the app and the paper arms never ' +
            'open it. The observer coding narrows the gap where someone coded: the ' +
            'coverage is the observer_codes table itself (one row per coded team x ' +
            'week x station), so the share of paper lessons coded can be read off ' +
            'it against the paper classes\' teams and weeks. What supports a clean ' +
            'four-cell contrast without either instrument is the questionnaire ' +
            'battery (anxiety, WTC, cognitive load at T1/T2/T3), attendance, and ' +
            'the teacher-graded written output.',
    }, {
        id: 'C1-DNT',
        summary: 'Students whose browser sends Do Not Track (or Global Privacy ' +
            'Control) contribute NO session or event rows. Their work — writing ' +
            'submissions, team drafts, decisions — and any questionnaire they chose ' +
            'to answer are unaffected and appear as normal, so a DNT student can ' +
            'show submissions with no telemetry behind them.',
        affects: ['sessions', 'events', 'client_errors', 'analysis_main'],
        doesNotAffect: ['pendingSubmissions', 'teamDrafts', 'teamDecisions',
                        'questionnaires', 'paper_micro_surveys'],
        quantified: false,
        whyNotQuantified: 'Counting suppressed sessions would require the suppressed ' +
            'device to report itself, which is the collection the signal refuses. ' +
            'The gap is disclosed instead of measured.',
    }],
        knownDiscontinuities: [MARSVET_PAPER_ID_SEAM, {
        id: 'O-07',
        metric: 'info_sharing_events',
        affectedConditions: ['AR_ASYMMETRIC'],
        summary: 'Before the O-07 fix one "Mark shared" press logged the same share twice, ' +
            'but only in the AR_ASYMMETRIC arm (the second call was gated on ' +
            'isAsymmetric() && RashomonNarrative.isActive()). The control arm always ' +
            'counted 1x, so the arms were on different scales for the same student ' +
            'action and the error is condition-correlated — it biases exactly the ' +
            'between-condition comparison, and halving would be wrong for one arm.',
        fixCommittedUtc: MARSVET_O07_SEAM.COMMIT_UTC,
        boundaryIsApproximate: true,
        boundaryNote: 'MARS-VET is an installable PWA with a service worker, so the fix ' +
            'reaches a device when that device loads the new bundle. There is no single ' +
            'reliable cutoff timestamp, which is why the affected rows are DETECTED ' +
            '(duplicate signature) rather than inferred from a date.',
        detection: 'same role + same location_index, timestamps within ' +
            MARSVET_O07_SEAM.DEDUPE_WINDOW_MS + 'ms',
        columns: {
            raw: 'info_sharing_events',
            corrected: 'info_sharing_events_deduped',
            flag: 'info_sharing_double_counted'
        },
        notFolded: 'P25 (a revisit to the same location counting again) is a SEPARATE ' +
            'correction. The time window deliberately leaves it in place — a reader ' +
            'can collapse further, but cannot un-collapse what an export already did.'
    }, {
        id: 'R14-PAPER-SYM-KIT',
        metric: 'mechanism (as a manipulation, not as a label)',
        affectedConditions: ['PAPER_SYMMETRIC'],
        summary: 'The printed station kit had ONE generator and it took no condition, so ' +
            'it produced the ASYMMETRIC layout for every paper class: role-gated points ' +
            'shown on the team mat as "Details on the role slip", with the label, prompt ' +
            'and expected finding withheld to a private per-role slip headed "your eyes ' +
            'only". PAPER_SYMMETRIC teams therefore received the asymmetric treatment ' +
            'while every export labelled their rows mechanism=SYMMETRIC. The AR arm did ' +
            'branch correctly (ar-overlay.js ' +
            'visibleToRole), so the discontinuity is specific to the paper medium: within PAPER, the ' +
            'symmetry factor was not manipulated at all before the fix. Any Paper x ' +
            'Symmetry contrast computed over rows from that period is comparing two ' +
            'copies of the same treatment, and the paper arm\'s own manipulation check ' +
            '(selfSharedInfo) reads as a SUCCESSFUL control rather than a broken one.',
        boundaryIsApproximate: true,
        boundaryNote: 'The boundary is when a teacher printed, not when the code shipped: ' +
            'a kit printed before the fix is a physical artifact that keeps being used in ' +
            'later weeks. There is no timestamp on paper. Treat PAPER_SYMMETRIC rows as ' +
            'suspect until the class is known to have been re-printed with Mechanism set ' +
            'to Symmetric.',
        detection: 'NOT detectable from the data. The kit leaves no trace in any ' +
            'collection — the app is not open in the paper arm. It must be established ' +
            'from the teacher\'s printing record.',
        columns: {
            raw: 'mechanism',
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is possible and none is applied. The affected rows are ' +
            'not dropped either: that is the analyst\'s call, and silently removing one ' +
            'cell of a 2x2 would be a larger intervention than disclosing it.'
    }, {
        id: 'PAPER-KIT-LOUPE',
        metric: 'what a paper student is given about each clue and reads before the scene (the printed ' +
            'role slips, the check pages and the station mat)',
        affectedConditions: ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'],
        summary: 'Printed role slips no longer print each clue\'s expected finding. They print the ' +
            'clue\'s observed and expected values, the two-option judgement and the fill-the-gap ' +
            'sentence the AR scene asks, with the answers on a fold-back check strip. Before, paper ' +
            'students read a finding AR students never saw (owner decision of 3 December 2026). ' +
            'The judgement is on a check page of its own, one per role at each station (a whole A4 ' +
            'page, two per A3 sheet), handed out with the role\'s slip, the strip at its foot. ' +
            'The station mat lists each clue\'s number, label and prompt, without the finding. In the ' +
            'asymmetric kit a role\'s check page carries every clue its role sees in the AR arm: the ' +
            'clues all four roles see, and a clue two roles see on both roles\' pages (before, a ' +
            'role-gated clue printed on the first listed role\'s slip only, and a shared clue on the ' +
            'mat only). In a Greek kit the words, the sentence around the gap and the finished sentence ' +
            'print in English, the language of the report, and the question, its options, the word\'s ' +
            'meaning and the feedback in Greek (owner decision of 3 December 2026, 10:30). The slips\' ' +
            'own text comes from the station page\'s model (js/brief-model.js, seam BRIEF-V3): an ' +
            'asymmetric slip carries what the role\'s AR card carries (the time, who and where, the ' +
            'clue as a list, the key detail and, on A4, the job; before, the clue as one paragraph and ' +
            'no time, who or where); a symmetric card carries the AR team brief, every role\'s piece and ' +
            'every role\'s job with the holder\'s marked, a page each (before, the four clues as one ' +
            'paragraph, the key details joined and only the holder\'s tasks). A known older difference ' +
            'stays: in the AR arm the Week 0 training scenario shows every clue to every role in both ' +
            'arms (PRACTICE_SHARED, with the team brief), while the paper asymmetric kit gates Week 0\'s ' +
            'clues by role and prints role slips. The slips, check pages, mat and strip named here are those ' +
            'of the kits printed until 23 December 2026; the later sheets ask the same questions (seam ' +
            'PAPER-FOUR-SIDES).',
        fixCommittedUtc: '2026-12-03',
        boundaryIsApproximate: true,
        boundaryNote: 'The teacher\'s print date, not the merge: a kit printed before the change keeps ' +
            'printing the findings in later weeks. Establish from the printing record that each paper ' +
            'class reprinted its kit.',
        detection: 'Not detectable in the data: the kit leaves no trace in any collection.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Paper attempts are not recorded; finding_attempt stays ' +
            'AR-only, and no observer code changes.'
    }, {
        id: 'CLASS-INFO-SHARED',
        metric: 'content_type (station_content_delivered) and the condition tag on hotspot_* events',
        affectedConditions: ['not_assigned'],
        summary: 'A class with NO research condition can be set to Shared information in the ' +
            'hub (class Settings, "Information"). Its students then see the full briefing and ' +
            'the full hotspot set, as the symmetric arm does, while every research label stays ' +
            'as it was: sessions and station rows say not_assigned, and the hotspot_* events ' +
            'keep the AR_ASYM default in `condition`. Before the setting existed a not_assigned ' +
            'student always got role-divided content, so content_type=shared with ' +
            'condition=not_assigned was impossible and an AR_ASYM hotspot row always meant the ' +
            'role-filtered set; neither holds for rows from such a class. Students with a ' +
            'research arm are unaffected: the arm always decides, and the setting cannot be ' +
            'changed while a class has one.',
        boundaryIsApproximate: true,
        boundaryNote: 'A device applies the setting once it runs the bundle that has it and ' +
            'has read its class record, so there is no single cutoff. Rows logged before the ' +
            'bundle carry no visibility field.',
        detection: 'station_content_delivered: content_type shared with condition not_assigned ' +
            '(its data.visibility is also "shared"). hotspot_location_start, hotspot_tap and ' +
            'hotspot_observation_set: data.visibility is "shared" when every role was shown the ' +
            'full set and "role" when the jigsaw applied. No visibility field means the row ' +
            'predates it, and the condition tag alone decided.',
        columns: {
            raw: 'content_type',
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the affected classes sit outside the 2x2 by construction ' +
            '(they have no arm) and the four arms are untouched. Exclude not_assigned rows, or ' +
            'split them on visibility, as the analysis needs.'
    }, {
        id: 'INTERDEP-SHARE-BUTTON',
        metric: 'collaboration_score (collaborationMetrics.interdependenceScore) and collaboration_score_components',
        affectedConditions: ['not_assigned', 'AR_ASYMMETRIC'],
        summary: 'The interdependence score counts its 25-point information-sharing component only ' +
            'where the student had the "Mark shared with my team" button. It used to decide that from ' +
            'the arm (measurable only in AR_ASYMMETRIC), which was wrong for two groups. (1) not_assigned ' +
            'students in a class on role-divided information, the default, had the button and logged ' +
            'cases_info_sharing, but the component was skipped, so how much they shared did not move ' +
            'their score. (2) AR_ASYMMETRIC students on the Week-0 training scenario read the shared ' +
            'brief, which has no button, but the component was kept and scored 0, which capped a perfect ' +
            'team at 50 (67 with turn data) while the other arms were scored without it. The score now ' +
            'follows the briefing (app.js _sharedInformation). AR_SYMMETRIC, classes on Shared ' +
            'information and every regular AR_ASYMMETRIC station are scored exactly as before.',
        fixCommittedUtc: '2026-11-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The score is computed on the student device and stamped on the session doc, so ' +
            'the change reaches a device when that device loads the new bundle. There is no single ' +
            'cutoff, and the session docs carry no build stamp.',
        detection: 'Which rows can be affected is detectable: not_assigned sessions whose ' +
            'station_content_delivered events show content_type role-specific (visibility "role"), and ' +
            'AR_ASYMMETRIC sessions on the training scenario (scenario_id starting week0-). Which of the ' +
            'two scorings a given row had is not fully detectable. collaboration_score_components moves ' +
            'by one between them, but it also moves with turn data, so it settles some rows only; for the ' +
            'rest, compare the session date with the boundary, which is approximate.',
        columns: {
            raw: 'collaboration_score',
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied and no earlier row is rescored: the score is computed ' +
            'live from in-memory state on the device, which the export cannot rebuild. The training ' +
            'scenario is excluded from scoring by design and not_assigned rows sit outside the 2x2, so ' +
            'the regular stations of the four arms are untouched.'
    }, {
        id: 'CAMERA-AR-ON',
        metric: 'the AR medium itself: every AR row (hotspot_*, ar_overlay_*, finding_attempt, durations, writing)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The camera AR mode was switched on (CAMERA_AR_ENABLED in js/camera-ar-config.js, owner ' +
            'decision of 27 November 2026, for the pilots). Before it, an AR student saw each station as a ' +
            'scene drawn on the screen. After it, a student in an AR class (not a paper class) sees each ' +
            'station that has a printed card through the phone camera, laid on the card, falling back to ' +
            'the screen view when the camera is unavailable, refused or fails, or the card is not found ' +
            'within 10 s (ar_camera_fallback). AR rows before and after the switch were collected in ' +
            'different views, so a pre/post comparison within the AR arm is also a comparison of views.',
        fixCommittedUtc: '2026-11-27',
        boundaryIsApproximate: true,
        boundaryNote: 'The switch reaches a device when that device loads the bundle deployed after the ' +
            'merge, so there is no single cutoff. Detect the view per station instead.',
        detection: 'ar_overlay_activated carries data.view: "camera" when the station opened in the camera, ' +
            '"screen" when it opened in the screen view (or a second activation after a fallback). Rows ' +
            'without data.view predate the field and were all in the screen view. ar_camera_fallback ' +
            '(data.location, data.reason) marks each fallback; the station export counts them in ' +
            'ar_camera_fallbacks and ar_camera_fallback_reasons.',
        columns: {
            raw: 'ar_camera_fallbacks',
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the view is a design change, not an error. Split or ' +
            'control AR rows on the view (data.view, or the date with the boundary above) as the ' +
            'analysis needs; paper rows are untouched.'
    }, {
        id: 'CAMERA-AR-CHOICE',
        metric: 'the AR medium itself, per student: which view each AR station ran in once a student used the camera button',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 7 December 2026 (owner\'s request) the AR view has a camera button wherever the camera can ' +
            'run at a station. A student turns the camera off, and the station shows the drawn scene, or on where ' +
            'it did not start by itself (after a fallback). The choice holds for the rest of the browser tab, so ' +
            'later stations open in the chosen view. Before it, a student in an AR class saw every station that ' +
            'has a printed card through the camera unless it fell back (CAMERA-AR-ON).',
        fixCommittedUtc: '2026-12-07',
        boundaryIsApproximate: true,
        boundaryNote: 'The button reaches a device when that device loads the bundle deployed after the ' +
            'merge, so there is no single cutoff. Detect the view per station instead.',
        detection: 'ar_camera_choice (data.location, data.role, data.on) marks each press. ar_overlay_activated ' +
            'carries data.view ("camera" or "screen") for every activation, the one after a press included, and ' +
            'ar_camera_time the seconds of each camera visit.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the view is the student\'s choice, not an error. Split or ' +
            'control AR rows on the view (data.view) as the analysis needs; paper rows are untouched.'
    }, {
        id: 'AR-VIEW-TIDY',
        metric: 'how an AR student moves between stations and meets the guide character\'s lines (guide_line, ' +
            'guide_line_opened, hotspot_location_start against station_content_delivered)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 7 December 2026 (owner\'s decision) the AR view was tidied. It has no Next or Previous ' +
            'button: a student goes back to the station page to move to another station, so the station page ' +
            'and its role card come before every scene. Before it, Next inside the AR view opened the next ' +
            'station\'s scene and skipped its role card. The guide character\'s lines in the AR view arrive ' +
            'folded to one line and open only on a tap; before, a line arrived open in full whenever no clue ' +
            'card was open. A teammate\'s share shows a notice in the AR view only when it arrives while the ' +
            'student is there; the shares already made, which the station page shows, no longer announce ' +
            'themselves on entry. Nothing else in the research record changed.',
        fixCommittedUtc: '2026-12-07',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after the ' +
            'merge, so there is no single cutoff. A session with a guide_line_opened row is after it.',
        detection: 'guide_line_opened (data.trigger, data.opening, data.seconds_after_shown) marks each tap that ' +
            'opens a line; guide_line still marks each line shown (data.delivery "dock" in the AR view), so after ' +
            'the change it counts lines offered, not lines read. A station change inside the AR view shows as a ' +
            'hotspot_location_start for a new station with no station_content_delivered for that station before ' +
            'it in the session; after the change such rows come only from a direct link to a station\'s scene.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the change is to the interface, not an error. Compare guide-line ' +
            'exposure across the date with guide_line_opened, not guide_line alone; paper rows are untouched.'
    }, {
        id: 'READING-LOAD',
        metric: 'how much an AR student reads at a station, and how the team\'s suggestions and the characters ' +
            'reach them (station_content_delivered, character_line_opened, decision_vote and decision_made timing)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 7 December 2026 (owner\'s decision, after testing a station on a phone) the reading at a ' +
            'station was cut without removing station content. The role card and the shared brief print a ' +
            'role\'s scene once when the role\'s own piece already holds it word for word (before, both were ' +
            'printed). The writing page lost its "collect the missing viewpoint" prompt; in the asymmetric arm a ' +
            'row of four role ticks under the task shows who has told the class. The task shows its first sentence ' +
            'when the form below lists the rest, and the writing supports are each one sideways row of chips ' +
            '(the Full and Minimal supports themselves are unchanged). In the AR view the Characters list shows ' +
            'the station\'s own characters by name and job, and a tap shows one line in the character\'s own words ' +
            '(before, a greeting, a description and the character\'s notes, often 60 words and more); Station ' +
            'Info, Vocabulary, Characters, a character\'s line and the camera notice open in the findings ' +
            'panel\'s place, one at a time, and never over the scene or a clue\'s card. The Decide card shows ' +
            'one line on who sends the answer, and the team\'s suggestions as small role badges on the options ' +
            '(before, a three-line box and a separate line of suggestions); the guide\'s tip on it arrives folded.',
        fixCommittedUtc: '2026-12-07',
        boundaryIsApproximate: false,
        boundaryNote: 'Every station_content_delivered row of the new pages carries reading "cut1", or "cut2" from the ' +
            'second cut the same day (seam SAID-ONCE), which keeps every change of this one; rows without it were shown ' +
            'the earlier pages. The AR view and the Decide card load with the same deployment, so a session\'s station ' +
            'rows date its AR rows too, save for a device that kept an older AR page open.',
        detection: 'station_content_delivered.data.reading is "cut1" or "cut2". character_line_opened (data.character_id, ' +
            'data.authored_line) marks each character line opened after the change.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the change is to the interface, not an error. Compare reading time, ' +
            'character use and suggestion timing across the date with the reading field; paper rows are untouched.'
    }, {
        id: 'RECORDER-SEAT',
        metric: 'who sends the team\'s answer at a decision and writes the team\'s report when the Recorder is not there ' +
            '(decision_made.submittedByRole, the report\'s submitting role, recorder_seat_handover, ' +
            'decision_recorder_gate_unlocked, writing_recorder_gate_unlocked)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 7 December 2026 (owner\'s decision) the app hands the Recorder\'s seat on by itself. The ' +
            'Recorder\'s phone checks in every 30 seconds while the scenario is on its screen, at any station ' +
            '(teamSeats, one record per team and scenario in a lesson). When the Recorder has not checked in for 90 seconds by ' +
            'the server\'s clock, or never checked in and the scenario opened 90 seconds before, a teammate at the ' +
            'station who follows the record (the last one to stand in, else the Critic, the Narrator, the Navigator) ' +
            'writes the report and sends the decisions for the rest of that station, and a Recorder whose phone ' +
            'comes back suggests and watches there and holds the seat again at the next station. A Recorder who is ' +
            'still at an earlier station keeps the seat. Before, a teammate had to tap ' +
            '"No Recorder in your team? ..." (decision_recorder_gate_unlocked, writing_recorder_gate_unlocked), offered ' +
            'at once when no Recorder claim was known and after 90 seconds otherwise. Since the same day the team\'s ' +
            'answer to a decision is written once, so a second sender can no longer overwrite it. No role\'s piece ' +
            'of the story moves with the seat.',
        fixCommittedUtc: '2026-12-07',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after the merge, so there ' +
            'is no single cutoff. A session with a recorder_seat_handover row is after it; one with an unlock row is ' +
            'before it.',
        detection: 'recorder_seat_handover (data.to_role, data.reason "silent" or "absent", data.quiet_seconds) marks ' +
            'each handover, logged once by the teammate\'s device that took the seat; decision_made rows after it ' +
            'carry that teammate\'s role as submittedByRole. decision_recorder_gate_unlocked and ' +
            'writing_recorder_gate_unlocked are no longer logged.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the change is to who may send, not an error. Count handovers with ' +
            'recorder_seat_handover after the date and with the two unlock events before it; paper rows are untouched.'
    }, {
        id: 'SAID-ONCE',
        metric: 'how much an AR student reads at a station and on the writing page (station_content_delivered and the ' +
            'time on each page)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 7 December 2026 (owner\'s test, second round) what the station pages said twice is said once, ' +
            'and no station content was removed. The role card and the shared brief print a role\'s witness line once ' +
            'when the role\'s piece or its scene line already holds it (before, 30 English and 21 Greek cards printed ' +
            'it twice, every tourism station among them). The writing supports wrap their chips onto as many rows as ' +
            'they need, every chip in view (before, each support was one sideways row a student had to scroll), and ' +
            'each support, the hints included, is named once by its toggle (before, again as the panel\'s title). ' +
            'The writing page no longer shows the task\'s genre badge, which the instruction and the form\'s title ' +
            'name already. In the AR view, Station Info no longer prints the station\'s name, which the header ' +
            'shows, and the Decide page has no "Waiting for the Recorder" line under "The Recorder sends it". The ' +
            'Full and Minimal supports themselves are unchanged.',
        fixCommittedUtc: '2026-12-07',
        boundaryIsApproximate: false,
        boundaryNote: 'Every station_content_delivered row of the new pages carries reading "cut2" (the earlier cut of ' +
            'the same day carried "cut1", seam READING-LOAD). The writing page and the AR view load with the same ' +
            'deployment, save for a device that kept an older page open.',
        detection: 'station_content_delivered.data.reading === "cut2".',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the change is to the interface, not an error. Compare reading time ' +
            'across the date with the reading field; paper rows are untouched.'
    }, {
        id: 'DECIDE-PAGE',
        metric: 'how an AR team reaches its answer at a decision (decision_made timing: timeToDecideSeconds, ' +
            'discussionDurationSeconds, timeToConsensusSeconds; decision-timeout)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 7 December 2026 (owner\'s test, second round) Decide is a page that covers the scene, the ' +
            'findings panel and the bar, under the header, whose Back closes it. Before, it was a card in the middle of ' +
            'the scene, and the scene, the findings panel and the bar showed around it. The discussion window still ' +
            'runs and still holds the sender\'s options (30 seconds, or the class\'s own 10 to 60), but no countdown ' +
            'shows, and its end shows no "Time to decide!" and no pulsing options: it only lets the sender send. ' +
            'Before, "Discuss: 30s" counted down on the card. The sender\'s confirm is a step in the page under the ' +
            'chosen option (before, a card over a dimmed screen that showed the answer again), and a decision left ' +
            'open is reopened from the Decide button, which carries a dot (before, from a pulsing "Decision Pending" ' +
            'button of its own over the bar).',
        fixCommittedUtc: '2026-12-07',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after the merge, so there ' +
            'is no single cutoff. The AR view loads with the station pages of reading "cut2" (seam SAID-ONCE), so a ' +
            'session whose station rows carry "cut2" had the Decide page too, save for a device that kept an older AR ' +
            'page open.',
        detection: 'No event of its own: date the decision rows by the session\'s station_content_delivered.data.reading ' +
            '("cut2"). decision_made.discussionWindowSeconds still records the window in force.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the change is to the interface, not an error. Compare decision timing ' +
            'across the date with the reading field; paper rows are untouched.'
    }, {
        id: 'REPORT-UNTIMED',
        metric: 'how long a team writes its report and when it is sent (task_phase_time, writing_submission timing, ' +
            'writing_timer_started, writing_timer_warning, writing_timer_expired, session_expired_no_submission)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 7 December 2026 (owner\'s test, second round: "let them take as much time as they want") the ' +
            'report has no clock of its own. A team writes for as long as it needs, and the lesson clock (45 minutes ' +
            'by default) ends the lesson and sends a report in progress (session_expired). Before, the writing page ran ' +
            'the Integrated Output phase as a countdown, "Report time", of five minutes, or 30 seconds a blank on a ' +
            'longer form (seven minutes for 13 blanks), and sent the report as it stood when it ran out. The phase ' +
            'notices are unchanged and still call the timing a guide, not a lock. The writing page shows the lesson ' +
            'clock throughout; before, only in the lesson\'s last five minutes. The paper arms never open the app: ' +
            'their phase plan, which the teacher runs from the kit, is unchanged, so the teacher-graded written ' +
            'output of the AR arms is no longer written under the same phase limit as before.',
        fixCommittedUtc: '2026-12-07',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after the merge, so there ' +
            'is no single cutoff. A session with a writing_timer_started row is before it; one whose station rows carry ' +
            'reading "cut2" is after it.',
        detection: 'writing_timer_started, writing_timer_warning and writing_timer_expired are no longer logged. A ' +
            'report that the timer used to send at its deadline is now sent by the team, or by the lesson clock at the ' +
            'end of the lesson.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the change is to the time a team may take, not an error. Do not compare ' +
            'writing time across the date as if the limit were the same; the Integrated Output phase is no longer ' +
            'timed.'
    }, {
        id: 'GENERIC-JOBS-GONE',
        metric: 'a role\'s job at a station (the role card\'s "Your job", the shared brief\'s "Everyone\'s job", the ' +
            'printed kit\'s mat and role slips) and the reading it adds (station_content_delivered and the time on the ' +
            'station page)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'From 8 December 2026 (owner\'s request) no role is given a job that repeats what its card already ' +
            'says, and no station content was removed. At the twelve stations of tourism-01 to tourism-06 every role ' +
            'had the same three general lines (the Navigator\'s began "Guide the team through the sharing sequence", ' +
            'the Narrator\'s "Read your role\'s information carefully", the Recorder\'s "Document what each team ' +
            'member shares", the Critic\'s "Listen carefully as your teammates share"). Those stations now give no ' +
            'role a job: the role card and the shared brief have no job section there, and the kit prints each ' +
            'role\'s quarter of the mat without steps. Seventeen role jobs elsewhere (week0-ministry-01, both ' +
            'stations, all four roles; hvac-refrigeration-01, station 1, and hvac-refrigeration-x1, both stations, ' +
            'the Navigator, the Narrator and the Critic) lost a last step that only told the student to tell the team ' +
            '("Read your report piece aloud to the team", "Say your role\'s info out loud — the form needs it", "Talk ' +
            'your role\'s info through with the team"), which the card\'s "Tell your team" and the brief\'s "Read ' +
            'yours aloud when it is your turn" already say. Each keeps its first two steps, in English and Greek.',
        fixCommittedUtc: '2026-12-08',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms the change reaches a device when it loads the bundle deployed after the merge; ' +
            'every station_content_delivered row of the new pages carries reading "cut3" (seam SAID-ONCE has ' +
            '"cut2"). In the paper arms the boundary is when the teacher printed the kit, not when the code shipped, ' +
            'and paper leaves no timestamp (as for R14-PAPER-SYM-KIT).',
        detection: 'station_content_delivered.data.reading === "cut3" in the AR arms. Not detectable from the data in ' +
            'the paper arms: it must come from the teacher\'s printing record.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the lines went as repeats, not as errors. Compare reading time at a ' +
            'station across the date with the reading field, and in the paper arms with the printing record.'
    }, {
        id: 'AR-VOCAB-GONE',
        metric: 'where an AR student opens a station\'s words (vocabulary_interaction) and the time spent in the AR view',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 8 December 2026 (owner\'s request) the AR view has no Vocabulary panel: its More menu opens ' +
            'Station Info and Characters. Before, a third row opened the station\'s word list with each word\'s ' +
            'meaning, the same list the station page shows as its Words chips and the writing page as its word bank, ' +
            'where a tap adds the word to the report. Both of those stay as they were. The Week 0 guide\'s hint at the ' +
            'licensing counter\'s complaints bell, which asked the student to tap a highlighted word to hear it, went ' +
            'the same day: the AR view marks no words, so the station keeps its two other hints.',
        fixCommittedUtc: '2026-12-08',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after the merge, so there ' +
            'is no single cutoff. The AR view loads with the station pages of reading "cut3" (seam GENERIC-JOBS-GONE), ' +
            'so a session whose station rows carry "cut3" had no Vocabulary panel, save for a device that kept an ' +
            'older AR page open.',
        detection: 'No event of its own. Before the date, a word opened from the panel that the app\'s dictionary ' +
            'holds logged vocabulary_interaction from the AR view, without data.locationIndex (the AR page has no app ' +
            'to name the station); after it, the AR view opens no words. Date the rows by the session\'s ' +
            'station_content_delivered.data.reading ("cut3"). guide_line rows with trigger "hotspot:complaints_bell" end ' +
            'on the same date.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the change is to the interface, not an error. Count vocabulary ' +
            'lookups across the date by page; the station page and the writing page are unchanged.'
    }, {
        id: 'ONE-LAYER',
        metric: 'what the AR view shows under its scene and over it: the guide\'s line (guide_line, guide_line_opened), ' +
            'the collaboration nudge (living_story_nudge) and the overlay\'s collaboration note; from the second ' +
            'sweep of the same day where the station page and the writing page show the nudge and a teacher\'s hint; ' +
            'and from the third where the writing page\'s Submit bar, the undo strip (writing_submission_undone_by_team, ' +
            'writing_submission_undone), the ' +
            'phase notices and the language switch stand; and from the fourth how the AR view\'s findings panel ' +
            'scrolls under the guide\'s slot',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 8 December 2026 (owner\'s request) the space between the AR view\'s scene and its bar shows one ' +
            'thing at a time. While Station Info, Characters or a character\'s line is open, the guide\'s folded line, ' +
            'a camera notice and a collaboration nudge are hidden with the findings and come back when it closes. ' +
            'Before, the guide\'s line stayed above the panel and, opened, lay over it. The guide\'s line now opens in ' +
            'the page\'s flow and pushes the findings down, and More\'s menu opens over an empty space, what is under ' +
            'the scene hidden in place. The overlay\'s collaboration note ("Share what you found with your team to find ' +
            'the cause."), drawn over the top of the scene once a role without the cause had found every clue, is now ' +
            'the second sentence of the findings panel\'s all-done line. LivingStory\'s concerned nudge sits under the ' +
            'guide\'s slot in the panel, not over the scene, and is not delivered while a panel or the menu is open. ' +
            'A second sweep the same day (the owner\'s phone test) did the same on the student app\'s own pages: on the ' +
            'station page and the writing page the nudge and a teacher\'s hint stood fixed over the screen\'s header ' +
            '(back button, lesson clock, language switch) and now stand under it, in the page. A nudge that comes ' +
            'while the student is further down the page is not shown and not delivered; a teacher\'s hint then is ' +
            'scrolled into view. A third sweep the same day (the owner\'s go-ahead after the same test) put in the ' +
            'page what still stood over the student app\'s pages. The writing page\'s Submit bar, fixed at the ' +
            'foot of the screen with the form scrolling under it, now comes right after the form, so a student ' +
            'scrolls to it. The "Response sent, undo" strip, fixed over the screen\'s foot for 30 seconds on every ' +
            'teammate\'s device, stands right after the Submit bar on the writing page and under the header on ' +
            'any other page, so a teammate further down that page does not see it. The phase notice ("About 30 ' +
            'seconds left in ..."), which floated at the foot, stands under the header the same way. The language ' +
            'switch, and on Team Setup the profile button, fixed in the screen\'s corners, stand in each screen\'s ' +
            'header or top row; the class banner and the progress page\'s tabs no longer stick to the top. A fourth ' +
            'sweep (the owner\'s phone test of 10 December 2026) made the AR view\'s findings panel scroll as one. ' +
            'Its findings had scrolled on their own under the guide\'s slot, so on an iPhone in the demo the ' +
            'fill-the-gap card\'s top went up under the guide\'s chip at every clue, and under the guide\'s opened line ' +
            'the card stood half hidden. Now the slot, a notice, the findings and the report button move together, ' +
            'in whole pieces, so nothing is cut at the panel\'s top edge; a line the student opens shows whole at the ' +
            'top with the card under it; and a panel too short for the fill-the-gap step takes the Finding Builder\'s ' +
            'heading from sight and closes up its lines, so the step fits under the folded chip. The report button ' +
            'follows the findings in the panel and is brought into sight when it is the step to act on. A line ' +
            'arriving flashes its chip from inside the chip\'s edge, where the ring round its outside went over ' +
            'the card under it.',
        fixCommittedUtc: '2026-12-08',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after the merge, so ' +
            'there is no single cutoff. Every station_content_delivered row of the new pages carries reading "cut4" ' +
            '(seam GENERIC-JOBS-GONE has "cut3").',
        detection: 'station_content_delivered.data.reading === "cut4". A guide line that arrives while a panel is open ' +
            'is logged (guide_line) when it arrives and seen when the panel closes, so its time on screen can start ' +
            'later than its row says; guide_line_opened is unaffected. living_story_nudge rows can fall, since a nudge ' +
            'is not delivered while a panel or the menu is open, nor, from the second sweep (dated by its deploy ' +
            'alone), on the station or writing page while the student is further down the page. From the third ' +
            'sweep (dated by its deploy alone) writing_submission_undone_by_team can fall, the strip being out of sight on ' +
            'a teammate\'s page further down, and the phase notices are seen only near the top of the page; the ' +
            'phasetimer rows are logged as before. From the fourth sweep (dated by its deploy alone) every event is ' +
            'logged as before; only what the AR view\'s findings panel shows at once on a short screen changed.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the change is to the interface, not an error. Compare guide_line_opened ' +
            'and living_story_nudge rates across the date with the reading field.'
    }, {
        id: 'JUSTIFIED-TEXT',
        metric: 'how the running text students read is set, and the reading time it may change (the station page, ' +
            'the writing page and the AR view\'s panels; from the second sweep also the progress page, the research ' +
            'questionnaire and the paper kiosk)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'From 8 December 2026 (owner\'s request, his rule for anything students read) running text is fully ' +
            'justified: the station\'s line, the clue, the key detail, a job, the shared brief, a word\'s meaning, the ' +
            'consent text, the training guide\'s steps, the writing task\'s instruction and hints, and in the AR view ' +
            'Station Info, a character\'s line, the guide\'s open line, the clue\'s question, sentence and gloss, the ' +
            'collaboration nudge and Decide\'s question and feedback. It reverses the ragged right of 3 December, ' +
            'measured then at up to 8.9x the natural word gap on a phone in Greek. Greek may break at syllables where ' +
            'the browser can; English words are never broken. Both arms\' briefs share the same classes, so the ' +
            'change is the same in both, and the paper arms\' printed deck was justified already. A second sweep the ' +
            'same day (the owner\'s phone test) justified the rest of what students read: the station\'s key ' +
            'information and the card\'s who-you-are line, the writing supports\' note and model text, the ' +
            'teammates\' lines, the review\'s checklist and the result\'s lines, the progress page\'s notes and the ' +
            'teacher\'s feedback, the research questionnaire\'s items, stems and scale keys (wording unchanged), the ' +
            'paper kiosk\'s notes and questions, the tour, the dialogs and the sign-in alerts.',
        fixCommittedUtc: '2026-12-08',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after the merge. In the ' +
            'AR arms station rows of the new pages carry reading "cut4"; a page with no such row (the consent and ' +
            'writing pages of a paper class) is dated by the deploy alone, as is the second sweep, which adds no ' +
            'reading marker.',
        detection: 'station_content_delivered.data.reading === "cut4" in the AR arms; elsewhere the session\'s date ' +
            'against the deploy of 8 December 2026.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the change is to how text is set, not an error. Compare reading and ' +
            'writing times across the date.'
    }, {
        id: 'LIVELY-WEEK0',
        metric: 'what an AR student sees at the training scenario\'s stations (ar_overlay_* and the time spent there)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Lively clues (js/ar-lively.js; owner\'s go-ahead of 27 November 2026): in the camera ' +
            'view the station card\'s own parts move with its clues (the four signature boxes light up ' +
            'in turn, the machine\'s screen blinks its error, a ticket slides out, a magnifier shows the ' +
            'stamp\'s engraving, and so on), each showing only what its clue\'s label already says. ' +
            'They are opened to students at the two Week 0 stations only (week0-ministry-01, the ' +
            'training scenario); every other station is unchanged, and the camera demo shows them ' +
            'wherever a station has them.',
        fixCommittedUtc: '2026-11-27',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after ' +
            'the merge. Detect it per station instead.',
        detection: 'ar_overlay_activated carries data.lively: true when the station\'s lively clues ' +
            'ran (the camera view at a Week 0 station), false otherwise. Rows without data.lively ' +
            'predate the field and had none.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: a design change at the training scenario, which is ' +
            'excluded from scoring by design. The regular stations of the four arms are untouched.'
    }, {
        id: 'DEPTH-WEEK0',
        metric: 'what an AR student sees at the training scenario\'s stations (ar_overlay_* and the time spent there)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The 3D room (js/ar-depth.js; owner\'s request of 27 November 2026): in the camera ' +
            'view the station card\'s own art is drawn as a small lit room, its parts at depth (the ' +
            'back wall deep in the card, the furniture standing on the floor, soft shadows), turning ' +
            'with the phone\'s tilt; the clues stay on their items and show what they showed before. ' +
            'It is opened to students at the two Week 0 stations only (week0-ministry-01, the ' +
            'training scenario); every other station is unchanged, and the camera demo shows it ' +
            'wherever a station has one.',
        fixCommittedUtc: '2026-11-27',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after ' +
            'the merge. Detect it per station instead.',
        detection: 'ar_overlay_activated carries data.depth: true when the camera view drew the ' +
            'station as a 3D room (a Week 0 station on a device that could), false otherwise. Rows ' +
            'without data.depth predate the field and had none. A phone too slow for the room drops ' +
            'it after a few seconds; the row still says true.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: a design change at the training scenario, which is ' +
            'excluded from scoring by design. The regular stations of the four arms are untouched.'
    }, {
        id: 'CAMERA-HOLD',
        metric: 'the AR medium: what an AR student sees once the camera has found a station card (ar_overlay_*, the time spent at a station)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The hold (js/camera-mode.js; owner\'s request of 28 November 2026): once the camera ' +
            'has found a station card, the card stays on the screen when the camera loses it, drawn ' +
            'from its own art in its place, with its clues and (at a station that has one) the 3D ' +
            'room still turning with the phone\'s tilt, so the student no longer has to keep the ' +
            'camera on the card; pointing the camera at the card again shows it live. Before, a lost ' +
            'card sent the view back to the search, the clues hidden, until it was found again ' +
            '(unless a clue was open). Every station in the camera view is affected; paper rows and ' +
            'the screen view are not.',
        fixCommittedUtc: '2026-11-27',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after ' +
            'the merge. Detect it per station instead.',
        detection: 'ar_overlay_activated carries data.hold: true when the camera view kept the card ' +
            'on the screen once found, false in the screen view or with the hold off. Rows without ' +
            'data.hold predate the field and went back to the search when the card was lost. How long ' +
            'each station showed the card live in the camera and held on the screen is in ' +
            'ar_camera_time (the stations table\'s ar_camera_live_sec and ar_camera_held_sec).',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the hold is a design change to the camera view, not ' +
            'an error. Split or control AR rows on data.hold (or the date with the boundary above) ' +
            'as the analysis needs; paper rows are untouched.'
    }, {
        id: 'DEPTH-ALL',
        metric: 'what an AR student sees at every station in the camera view (ar_overlay_* and the time spent there)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The 3D room at every station (js/ar-depth.js; owner\'s go-ahead of 28 November 2026, ' +
            'after the two Week 0 stations of DEPTH-WEEK0): in the camera view each station card\'s own ' +
            'art is drawn as a small lit room, its parts at depth (the back wall deep in the card, what ' +
            'stands on the floor or the table coming forward, soft shadows; a desk or a board seen from ' +
            'above has its papers and objects standing out of it), turning with the phone\'s tilt. While ' +
            'the camera sees the card the room is cut from the camera\'s own picture of it, so the real ' +
            'printed card pops up; held on the screen, it is drawn from the card\'s art. The camera ' +
            'image round the card is dimmed less than before (PIN_SHADE 0.5, was 0.9). The ' +
            'clues stay on their items and show what they showed before. It is opened to students at ' +
            'all thirty stations of the HVAC, tourism and training scenarios; paper rows and the ' +
            'screen view are unchanged.',
        fixCommittedUtc: '2026-11-27',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after ' +
            'the merge. Detect it per station instead.',
        detection: 'ar_overlay_activated carries data.depth: true when the camera view drew the ' +
            'station as a 3D room (any station from this build on, on a device that could), false ' +
            'otherwise. Rows without data.depth predate the field and had none; rows with ' +
            'data.depth false at a station other than the two Week 0 ones predate this change. A ' +
            'phone too slow for the room drops it after a few seconds; the row still says true. ' +
            'ar_camera_time carries room_s and picture_s from this build on: the seconds a visit ' +
            'showed the 3D room, and of those the seconds the room was cut from the camera\'s own ' +
            'picture of the card (the stations table\'s ar_camera_room_sec and ' +
            'ar_camera_picture_sec, null before). A dropped room adds no room time; a card held on ' +
            'the screen adds no picture time.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the room is a design change to the camera view, not ' +
            'an error. Split or control AR rows on data.depth (or the date with the boundary above) ' +
            'as the analysis needs; paper rows are untouched.'
    }, {
        id: 'LIVELY-ALL',
        metric: 'what an AR student sees at every station in the camera view (ar_overlay_* and the time spent there)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Lively clues at every station (js/ar-lively.js; owner\'s go-ahead of 28 November 2026, ' +
            'after the two Week 0 stations of LIVELY-WEEK0): in the camera view each station card\'s own ' +
            'items move with their clues. Displays show their readings, a gauge\'s needle swings to its ' +
            'reading, a marker pen runs over the lines of a document the clue is about, the items a clue ' +
            'counts light up one by one, dashes run round an empty place (a blank field, a missing room), ' +
            'water ripples, a dimension line measures a span, a stamp lands on a record, what thaws ' +
            'drips, a pin marks a place, liquid or vapour runs along its line, flakes fall, dots turn ' +
            'where something is still pending, and the card\'s own lights, fans and clocks are alive. ' +
            'Each shows only what its clue\'s label already says, ' +
            'and no effect points from one clue to another. It is opened to students at all thirty ' +
            'stations of the HVAC, tourism and training scenarios; paper rows and the screen view are ' +
            'unchanged.',
        fixCommittedUtc: '2026-11-28',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after ' +
            'the merge. Detect it per station instead.',
        detection: 'ar_overlay_activated carries data.lively: true when the station\'s lively clues ' +
            'ran (any station in the camera view from this build on), false otherwise. Rows without ' +
            'data.lively predate the field and had none; rows with data.lively false in the camera ' +
            'view at a station other than the two Week 0 ones predate this change.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the lively clues are a design change to the camera view, ' +
            'not an error. Split or control AR rows on data.lively (or the date with the boundary above) ' +
            'as the analysis needs; paper rows are untouched.'
    }, {
        id: 'BRIEF-V3',
        metric: 'what a student reads and does on the station page before the scene: the time to ' +
            'share (cases_info_sharing, rashomon_sharing), vocabulary_interaction counts, ar_view_opened ' +
            'and station durations',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The station page before the scene was redrawn (js/briefing-v3.js; owner\'s request of ' +
            '2 December 2026), one page for every class. The role card has no tabs (before: "Your job" ' +
            'and "Read"): who the student is and when, the role\'s piece as a list, its key detail inside ' +
            'the card and the job, in every role-divided class (before, a class without an arm saw no ' +
            'who, when, scene or key detail). The card comes first in every class (before, a class with ' +
            'a research arm had it after the scenario, key information and the word list). The "Mark ' +
            'shared with my team" button moved from the card to a team block after the scene picture, so ' +
            'in the asymmetric arm the share is pressed after the scene doorway rather than straight ' +
            'after reading (a behaviour change). The tone line and the AR overlay chips are no longer ' +
            'drawn. The Story Timeline became the team block: the four roles, told or not yet, the same ' +
            'content (role and tick in class), shown from the station\'s opening rather than from the ' +
            'first share. Vocabulary is a row of chips whose meaning opens on a tap; vocabulary_interaction ' +
            'is logged when a meaning opens, not on every tap, and before every definition was in view, ' +
            'so tap counts are not comparable across the seam. The station\'s scene picture is shown, ' +
            'frosted, as a button into the AR view (every arm and class), and it is the only AR View ' +
            'button on the page: Writing Task, Previous and Next sit after the words, with no bar at the ' +
            'foot of the screen and no station dots, and from 768 px wide (900 px in the plan) the card ' +
            'has the left column (owner\'s request of 7 Dec 2026). The shared brief is no longer folded on ' +
            'a phone in a class without an arm. Paper rows are untouched (the printed slips follow in a ' +
            'later change).',
        fixCommittedUtc: '2026-12-03',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after ' +
            'the merge. Detect it per row instead.',
        detection: 'station_content_delivered carries data.brief: \'v3\' from this build on; rows ' +
            'without it were shown the earlier page. A student\'s later events at the same station follow ' +
            'the page their station_content_delivered names. Event counts: before this build the old ' +
            'page repainted the briefing by calling showRoleActions again (js/briefing-v2.js), so every ' +
            'return from the AR view logged station_content_delivered twice (and ' +
            'cases_exclusive_info_viewed twice in the asymmetric arm), and so did a shared brief drawn ' +
            'in the first few seconds after a page load. From this build each fires once per arrival. ' +
            'Dedupe those two events per student, station and arrival before counting, or do not ' +
            'compare their raw counts across the boundary.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the station page is a design change, not an error. Split ' +
            'or control station-page measures (vocabulary taps, time to share, time to the scene) on ' +
            'data.brief; the content of what is shared and decided is unchanged.'
        }, {
        id: 'PRESCENE-TEXT-V2',
        metric: 'what a student reads at a station (the station line, the role card and the shared brief ' +
            'before the scene, Station Info and the finding card in the AR view, the decision options) and ' +
            'what is measured on it: reading and station durations, the time to share (cases_info_sharing, ' +
            'rashomon_sharing), the facts a team can share, and the content and grading of the report',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'From 9 December 2026 (the owner\'s limits in the handover notes of 8 December) the station ' +
            'texts of the fifteen built-in scenarios were rewritten, in English and Greek. A role\'s piece is ' +
            'told in two speaking frames, "My record shows" and "It does not show" (Greek "Το αρχείο μου ' +
            'δείχνει" and "Δεν δείχνει"), the second naming a gap another role fills; it holds at most two ' +
            'numbers, and no sentence runs past 15 words. Before the scene a student meets at most 90 words ' +
            '(the station line and the card), and the shared brief of the symmetric arm holds at most 150. ' +
            'At most stations the scene line is the piece\'s own first line, printed once; the key detail is ' +
            'one short sentence; a job is one short sentence or none (the two extension scenarios keep one ' +
            'for every role). The key information block before the scene went. Station Info is at most 45 ' +
            'words, the description 30, a decision option 15, and the finding card\'s explanations 15 (17 ' +
            'in Greek). A piece now runs to 19 words on average and a role\'s page with the station line ' +
            'to 43, in both languages; before, 124 and 339 in English (131 and 366 in Greek). Names, the ' +
            'characters and their lines, the AR scenes and their readings, the hotspots, the decision ' +
            'prompts, consequences and feedback, the vocabulary, and the writing task and its answers did ' +
            'not change; a few guide lines were reworded where a card no longer held what they asked for. ' +
            'A piece now carries one or two facts, so many facts of the old texts are gone: what a team can ' +
            'share and a report can hold is smaller, and the grading terms each role holds changed.',
        fixCommittedUtc: '2026-12-09',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms the change reaches a device when it loads the bundle deployed after ' +
            'the merge; every station_content_delivered row of a built-in scenario then carries text 2. A ' +
            'teacher\'s own copy of a scenario saved in the hub before the change keeps the old texts and ' +
            'logs no text field; a copy saved after it carries the marker even where the teacher edited ' +
            'its texts. In the paper arms the boundary is when the teacher printed the kit, and paper ' +
            'leaves no timestamp (as for R14-PAPER-SYM-KIT).',
        detection: 'station_content_delivered.data.text === 2 in the AR arms (app.js _textVersion, from ' +
            'the scenario\'s textVersion). Not detectable from the data in the paper arms: it must come ' +
            'from the teacher\'s printing record.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the texts are a design change, not an error. Split or ' +
            'control station measures (reading and station durations, time to share) and report content ' +
            'and grading on data.text, and in the paper arms on the printing record; do not pool reports ' +
            'across the boundary without it, since what each role holds changed.'
    }, {
        id: 'ROOM-DRAWN',
        metric: 'what an AR student sees at every station in the camera view (ar_overlay_* and the time spent there)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The 3D room held still (js/ar-depth.js; owner\'s iPhone video of 10 December 2026, in ' +
            'which the room flickered and shook): at every station the room is drawn from the card\'s ' +
            'art, also while the camera sees the card. Before, it was cut from the camera\'s own picture ' +
            'of the card (DEPTH-ALL), which each pose\'s small error moved against the card from frame ' +
            'to frame and a wrong pose smeared dark. Without the phone\'s motion sensors (an iPhone ' +
            'before "Tap to see in 3D", or one refused motion access) the room now holds its rest view; ' +
            'before, it turned with the card\'s angle as the tracker measured it, and swung. The hint to ' +
            'tilt the phone waits for the sensors. From the next deploy the same day, the camera image ' +
            'round the pinned card is covered (PIN_SHADE 1, was 0.5): each pose\'s small error moved it ' +
            'round the still room, and it flickered there (the owner\'s second iPhone video). The ' +
            'room\'s parts, the models and the clues are unchanged; paper rows and the screen view are ' +
            'untouched.',
        fixCommittedUtc: '2026-12-10',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after ' +
            'the merge. Detect it per visit where the data allow.',
        detection: 'ar_camera_time.picture_s is 0 from this build on (the stations table\'s ' +
            'ar_camera_picture_sec): a visit with picture time predates it. A visit with room time and ' +
            'no picture time may lie on either side (a phone too slow to cut the picture, or without ' +
            'WebGL, had none before either); the date decides there. The still view without the sensors ' +
            'leaves no mark in the data until MODELS-3D, which logs the seconds the sensors turned the room.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the drawn room is a design change to the camera view, ' +
            'not an error. Split or control AR rows on the date with the boundary above, and on ' +
            'picture_s where it is above 0, as the analysis needs; paper rows are untouched.'
    }, {
        id: 'MODELS-3D',
        metric: 'what an AR student sees at every station in the camera view (ar_overlay_* and the time spent there)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The stations\' 3D models (js/ar-models.js; owner\'s go-ahead of 10 December 2026): in the ' +
            'camera view the 3D room draws each part that has a model as that model, once the student taps ' +
            '"Tap to see in 3D" on the stage. One tap holds for the page, and on an iPhone the same tap asks ' +
            'for motion access, with which the room turns with the phone. The models went live with the ' +
            'deploy of 10 December 2026 that switched them on, and the data said nothing of them until a ' +
            'later deploy the same day, from which ar_camera_time carries the seconds the models were drawn ' +
            '(models_s), the seconds the motion sensors turned the room (tilt_s) and whether the button had ' +
            'been tapped on the page by then (tapped_3d). Paper rows and the screen view are untouched.',
        fixCommittedUtc: '2026-12-10',
        boundaryIsApproximate: true,
        boundaryNote: 'Both changes reach a device when that device loads the bundle deployed after their ' +
            'merge. Detect the logged visits per visit; between the two deploys only the date decides.',
        detection: 'ar_camera_time carries models_s, tilt_s and tapped_3d from the logging build on (the ' +
            'stations table\'s ar_camera_models_sec, ar_camera_tilt_sec and ar_camera_tapped_3d, null ' +
            'before). A visit with models_s above 0 saw the models; one with tapped_3d true and models_s 0 ' +
            'tapped where the models had not loaded, or were turned off on a phone too slow for them. A ' +
            'visit with room time and no tilt time saw the room held still. Visits on 10 December 2026 ' +
            'before the logging build carry none of the three, and may have seen the models.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the models are a design change to the camera view, not an ' +
            'error. Split or control AR rows on ar_camera_models_sec and ar_camera_tapped_3d where they ' +
            'are reported, and on the date before them, as the analysis needs; paper rows are untouched.'
    }, {
        id: 'SCENE-3D',
        metric: 'what an AR student sees in the screen view at a station whose picture is a teacher\'s own ' +
            'scene with objects placed on it (the time spent there)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A teacher\'s scene in 3D (js/scene-3d.js; owner\'s go-ahead of 10 December 2026): where a ' +
            'scene built in the Scene Builder holds objects from the object pool, the screen view\'s bar offers ' +
            '"See in 3D", which turns the picture into a 3D room. The objects stand out of the background, each ' +
            'drawn as its stock 3D model where the pool has one, and the room turns with the phone\'s tilt (with ' +
            'the mouse on a computer); the dots on the objects move with them. The same build logs ' +
            'ar_scene_3d_time for each visit at which the view was offered: the seconds it was shown ' +
            '(shown_s), of them the seconds the models were drawn (models_s) and the seconds it was being ' +
            'turned (turn_s), and whether "See in 3D" had been tapped on the page by then (tapped_3d). Library ' +
            'scenes, the stations\' camera view and paper rows are untouched.',
        fixCommittedUtc: '2026-12-10',
        boundaryIsApproximate: true,
        boundaryNote: 'The view and its logging reach a device together, when that device loads the bundle ' +
            'deployed after the merge, so the event itself marks the visits that could see the view.',
        detection: 'ar_scene_3d_time (the stations table\'s ar_scene_3d_sec, ar_scene_3d_models_sec, ' +
            'ar_scene_3d_turn_sec and ar_scene_3d_tapped). Every visit at which the view was offered reports ' +
            'at its end, with 0 seconds where the student did not use it. A station row with none did not ' +
            'offer it: its scene held no placed objects, it was a library scene, the build was older, or the ' +
            'browser lacked what the view needs.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the 3D view is a design change to the screen view, not an ' +
            'error. Split or control AR rows at teachers\' scenes on ar_scene_3d_sec and ar_scene_3d_tapped ' +
            'as the analysis needs; paper rows are untouched.'
    }, {
        id: 'CARD-PICTURES',
        metric: 'what an AR student is told while the camera looks for the station card, and when the ' +
            'camera view falls back to the screen view for want of the card (no_lock)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The stations told apart by their cards\' pictures (js/camera-mode.js, js/station-cards.js; ' +
            'owner\'s request of 11 December 2026). The class station cards the hub prints carry no QR code: ' +
            'the student app opens each station and the camera then finds its card. At a station the camera ' +
            'also knows the cards of the scenario\'s other stations: one of them in view is named ("The card in ' +
            'the camera is for Station 2. Your team is at Station 1."), never drawn on, and the 10-second rule that falls ' +
            'back to the screen view waits while it is in view, then starts again. The same build logs ' +
            'ar_camera_other_card for each sighting. The screen view and paper rows are untouched.',
        fixCommittedUtc: '2026-12-11',
        boundaryIsApproximate: true,
        boundaryNote: 'The change and its logging reach a device together, when that device loads the bundle ' +
            'deployed after the merge. Cards printed before then keep their QR code, which opens its station ' +
            'straight in the scene viewer.',
        detection: 'ar_camera_other_card (the stations table\'s ar_camera_other_cards and ' +
            'ar_camera_other_card_stations): one event each time another station\'s card came into the ' +
            'camera at the station, 0 where none did. A no_lock fallback can come later than before at a ' +
            'station where such a card was in view.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: naming the card is a design change to the camera view, not an ' +
            'error. A row with ar_camera_other_cards above 0 had another station\'s card in the camera at ' +
            'some point; split or control AR rows on it, and on the date, as the analysis needs; paper rows ' +
            'are untouched.'
    }, {
        id: 'INFO-PAGES',
        metric: 'what an AR student sees while Station Info, Characters or a character\'s line ' +
            '(character_line_opened) is open',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 11 December 2026 (owner\'s phone test) Station Info, Characters and a character\'s line ' +
            'open as pages under the header that cover the scene, the findings panel and the bar, as Decide does ' +
            '(seam DECIDE-PAGE); the header\'s Back or the page\'s × closes them. Before, they opened in the ' +
            'findings panel\'s place under the scene (seam ONE-LAYER), with the scene and the bar in view. What ' +
            'they say is unchanged, and the collaboration nudge still waits while one is open.',
        fixCommittedUtc: '2026-12-11',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after the merge, so ' +
            'there is no single cutoff.',
        detection: 'No event of its own: date the AR rows by the deploy date. character_line_opened is logged as ' +
            'before.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the change is to the interface, not an error. Split or control AR ' +
            'rows on the date as the analysis needs; paper rows are untouched.'
    }, {
        id: 'DECIDE-CLOSES',
        metric: 'how an AR teammate who is not the sender suggests at a decision and learns the team\'s answer ' +
            '(decision_vote, and how often a suggestion is changed)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 12 December 2026 (owner\'s test) a teammate\'s tap on an option closes the Decide page: a ' +
            'line over the station\'s name says what they suggested and to whom, and the Decide button reopens the ' +
            'page, where another tap changes the suggestion. When the team\'s answer comes in with the page closed, ' +
            'the same line says who sent what and the button reads "See answer" until the page is opened. Before, the ' +
            'page stayed open after the tap, with the header\'s Back as the way out, and nothing on the scene said ' +
            'that the answer had come. The sender\'s page (confirm, feedback, Continue), the discussion window and ' +
            'what is logged are unchanged.',
        fixCommittedUtc: '2026-12-12',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after the merge, so ' +
            'there is no single cutoff.',
        detection: 'No event of its own: date the AR rows by the deploy date. decision_vote and decision_made are ' +
            'logged as before.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the change is to the interface, not an error. Split or control AR ' +
            'rows on the date as the analysis needs; paper rows are untouched.'
    }, {
        id: 'CAMERA-CLASS-FIXED',
        metric: 'which view an AR station uses and how often a student changes it (ar_camera_choice, ar_overlay_activated)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The 15 December decision supersedes CAMERA-AR-CHOICE. Class tabs lose the Camera/Picture ' +
            'button and ignore saved choices. The screen view remains the automatic fallback with Try camera ' +
            'again. Both demos and opted-in local tests keep the button.',
        fixCommittedUtc: '2026-12-16',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'ar_camera_choice stops in class tabs. ar_overlay_activated still records data.view and ' +
            'ar_camera_fallback still records a fallback.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Use data.view for the actual view and split choice counts by date.'
    }, {
        id: 'SUBMIT-REVIEW-INLINE',
        metric: 'what the student sees before sending the team report (writing_submission)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The review checklist and confirmation buttons now appear after the Submit bar on the writing ' +
            'page. Previously a dialog covered the report while the student decided whether to send it.',
        fixCommittedUtc: '2026-12-16',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'The review has no event of its own. writing_submission is logged as before.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Only the placement of the review changed.'
    }, {
        id: 'STUDENT-DIALOGS-INLINE',
        metric: 'how students see questions, warnings and session end messages',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Student-facing dialogs became in-page cards. Session end messages replace the working screen.',
        fixCommittedUtc: '2026-12-17',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Research logging is unchanged. The change in presentation has no event of its own.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Only presentation and focus changed.'
    }, {
        id: 'DEMO-CONSENT-INLINE',
        metric: 'where a visitor reads the student consent text on the demo start page',
        affectedConditions: ['not_assigned'],
        summary: 'The demo now shows the student consent text above the demo paths. Previously a dialog covered the page.',
        fixCommittedUtc: '2026-12-17',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Opening the demo consent text has no event of its own. Consent choices and logging are unchanged.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Only the placement of the demo consent text changed.'
    }, {
        id: 'DEVICE-INFO-MINIMAL',
        metric: 'sessions.device (the device details kept on each session)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A session keeps the device type, language setting, screen size and touch support, as the consent ' +
            'notice lists them. It no longer keeps the full browser string (userAgent).',
        fixCommittedUtc: '2026-12-17',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A session written since the change has no device.userAgent.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Older sessions keep the browser string they were written with.'
    }, {
        id: 'CONSENT-FOLLOWS-ACCOUNT',
        metric: 'which devices collect after a student declines or withdraws',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A signed-in student\'s refusal is kept with the account (consentRecords) and stops collection on ' +
            'every device they sign in on. Before, it stopped collection only on the device where it was made.',
        fixCommittedUtc: '2026-12-17',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment and the student signs in.',
        detection: 'No event marks it. After a refusal, no new rows are written for that student on any device.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Rows a second device wrote after a refusal, before the change, are not removed.'
    }, {
        id: 'KIOSK-OWNER-REQUIRED',
        metric: 'questionnaires and paper_micro_surveys answered at a kiosk',
        affectedConditions: ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A kiosk sends an answer only when a teacher owns it (the teacher signed in to the hub on the device, ' +
            'or the class session the device joined). Before, an answer with no owner was saved as admin-only.',
        fixCommittedUtc: '2026-12-17',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Kiosk answers written since the change all carry teacherUid.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Older kiosk answers with no owner stay admin-only.'
    }, {
        id: 'LANGUAGE-AIM',
        metric: 'what a student reads over the report form while the template is on screen (the task line), ' +
            'and so possibly the language of the report, at five stations',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'By the owner\'s decision (MV-X-34) a writing task whose instruction asks for a kind of language ' +
            'keeps that aim on a line under the task\'s first sentence while the template is on screen ' +
            '(writingTask.languageAim: hvac-refrigeration-01 station 2, hvac-refrigeration-02 both stations, ' +
            'tourism-x1 both stations). Before, the task line over the template was the first sentence alone ' +
            '(seam READING-LOAD), so "Use past tense for events that already happened." and the like were not ' +
            'on screen. Without the template the whole instruction shows, as before. The printed report sheet ' +
            'prints the instruction whole, as before, and now also the two tourism-x1 aims, which their ' +
            'instructions do not state in a sentence of their own; the three HVAC aims were sentences of the ' +
            'printed instruction already. The aim is the same in every arm.',
        fixCommittedUtc: '2026-12-17',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms the change reaches a device when it loads the bundle deployed after the ' +
            'merge. In the paper arms only a tourism-x1 kit changed, from when the teacher printed it, and paper ' +
            'leaves no timestamp.',
        detection: 'No event of its own: date the AR rows by the deploy date and the paper rows by the printing ' +
            'record. What is logged is unchanged.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the aim is a change to the scaffold, not an error. Split or control ' +
            'report measures at the five stations on the date as the analysis needs.'
    }, {
        id: 'STARTERS-BY-GENRE',
        metric: 'the sentence starters a team is offered and uses (hint_usage with hintType sentence_starter, ' +
            'its content the starter), and so possibly the wording of the report',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'By the owner\'s decision (MV-X-38) the sentence starters follow the task\'s genre ' +
            '(writingTask.genreFamily): a fault, inspection or incident report, a reply to a customer or guest, ' +
            'or an internal note, eight English starters each (scenarios-shared.js getSentenceStartersForTask). ' +
            'Before, every task offered one general list ("We found that", "The inspection revealed" and six ' +
            'more), which stays for a task without a genre (a teacher-made task, the training licence form). ' +
            'Where the starters are offered and whether they start open is unchanged, and so is their count ' +
            '(sentenceStartersCount, 8). The printed report sheet now prints the same list, at both levels; ' +
            'before, the paper arm had no sentence starters.',
        fixCommittedUtc: '2026-12-17',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms the change reaches a device when it loads the bundle deployed after the ' +
            'merge. In the paper arms it starts with the kit the teacher printed after it, and paper leaves no ' +
            'timestamp.',
        detection: 'hint_usage rows of hintType sentence_starter carry the starter: one that is not in the ' +
            'general list ("Thank you for", "The current situation is", "This happened because" and the like) ' +
            'was offered by this build. The paper rows need the printing record.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the starters are a change to the scaffold, not an error. Do not ' +
            'compare starter use or report wording across the date without splitting on it; in the paper arms ' +
            'the starters are new, so a paper-versus-AR comparison of starter-like wording holds only after it.'
    }, {
        id: 'WORD-BANK-B1',
        metric: 'the word bank and the words list at hvac-refrigeration-02 station 2 and hvac-refrigeration-03 ' +
            'station 2 (scaffolding_intensity_delivered.wordBankTermsCount, hint_usage of hintType word_bank, ' +
            'vocabulary_interaction, and the scenario terms a report uses)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'By the owner\'s decision (MV-X-37) the two stations whose vocabulary was all B2 carry two B1 ' +
            'support terms each: "error code" and "warning" at the machinery room, "salesperson" and "service ' +
            'call" at the customer station. A class at A1, A2 or B1 is now offered those two terms in the word ' +
            'bank (wordBankTermsCount 2); before, it was offered the four B2 terms, the easiest the station had. ' +
            'A B2 class is offered all six. Every class sees six words on the station page, and the printed word ' +
            'bank of the two scenarios holds the four new terms.',
        fixCommittedUtc: '2026-12-17',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms the change reaches a device when it loads the bundle deployed after the ' +
            'merge. In the paper arms it starts with the word bank the teacher printed after it, and paper ' +
            'leaves no timestamp.',
        detection: 'scaffolding_intensity_delivered at those two stations carries wordBankTermsCount 2 for a ' +
            'class at B1 or below from this build on (4 before); a hint_usage or vocabulary_interaction naming ' +
            'one of the four new terms comes from this build. The paper rows need the printing record.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the terms are a change to the scaffold, not an error. Split ' +
            'word-bank use and scenario-term counts at the two stations on the date; elsewhere nothing changed.'
    }, {
        id: 'STRUCTURED-TYPING-TURNS',
        metric: 'turn_balance and the typing turns it counts (cases_collaborative_contribution, action "typing"), and ' +
            'the CASES words contributed per role',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 18 December 2026 (owner\'s decision) typing in the structured template counts as typing turns, ' +
            'as typing in the free-writing box always has: one cases_collaborative_contribution per 5-second turn, ' +
            'with the role and the words typed into the blanks, never the template\'s printed labels. The template is ' +
            'the writing surface of the full-support weeks and of a station whose support a teacher raised. Before, ' +
            'only the free-writing box counted, so a team writing in the template logged no typing turns there and ' +
            'its turn_balance rested on shares and votes alone.',
        fixCommittedUtc: '2026-12-17',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when that device loads the bundle deployed after the merge, so ' +
            'there is no single cutoff. Only pilot records precede it.',
        detection: 'No event of its own: date the AR rows by the deploy date. The station\'s support level ' +
            '(scaffolding_level_per_session, and scaffolding_intensity_delivered after a teacher\'s bump) says which ' +
            'stations were written in the template.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: turns that were not logged cannot be recovered. Treat turn_balance at ' +
            'template stations before the date as blind to typing, or leave those pilot rows out; free-writing ' +
            'stations and paper rows are untouched.'
    }, {
        id: 'REPORT-CREDIT-RECORDER',
        metric: 'whose session carries a team report (writing_submission: written_output_text, word_count, ' +
            'professional_vocab_ratio, and the per-student averages and session totals built on them)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 18 December 2026 (owner\'s decision) the research exports credit each team report to the ' +
            'session of the student who submitted it, data.recorderStudentId (the Recorder, or the teammate holding ' +
            'the Recorder\'s seat): that student\'s session for the same teacher and scenario, the latest that ' +
            'started at or before the report was logged, so the report\'s text, word count and vocabulary count with ' +
            'the Recorder\'s participant id, role and condition. Before, a report counted in the session of whichever ' +
            'teammate\'s device committed it when the 30-second undo window closed, which was often not the ' +
            'Recorder\'s, since Recorders leave for the AR view inside the window. From the same day a device whose ' +
            'student has withdrawn no longer commits a report: the report waits for a consenting teammate\'s ' +
            'device, which commits and records it, where before such a win left it recorded nowhere.',
        fixCommittedUtc: '2026-12-17',
        boundaryIsApproximate: false,
        boundaryNote: 'The crediting is done by the export and nothing stored changes, so every export made after ' +
            'the deploy credits every report, the pilot records included, and no export made before it did. The ' +
            'refusal on a withdrawn device reaches a device when it loads the bundle deployed after the merge.',
        detection: 'A writing_submission whose data.recorderStudentId differs from its participantId was committed ' +
            'by a teammate\'s device, and the export places it in the Recorder\'s session. One whose Recorder has no ' +
            'such session in the read (out of the export\'s days, or marked for erasure) stays in the session that ' +
            'committed it. The value erased means the student who sent the report had their data erased.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'The stored events keep the committing session, so the earlier attribution can be rebuilt from ' +
            'the events (sessionId, participantId) beside data.recorderStudentId. Per-student and per-session ' +
            'writing columns of files exported before the change are not comparable with later ones: export again ' +
            'rather than join old and new files.'
    }, {
        id: 'DECIDE-AT-ITS-STATION',
        metric: 'where and when a team can open a decision (decision events, teamDecisions and decision timing)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A decision is asked and answered only at its own station, in both directions. Before, Decide ' +
            'opened the team\'s next unanswered decision wherever the student was: after the last decision of a ' +
            'station it opened the next station\'s (from 17 December 2026 the button only named that station), ' +
            'and a team that skipped a station\'s decision got it at the next station; either was logged with the ' +
            'locationIndex of the station where it was answered. Now a later station\'s decision opens nothing ' +
            'until the student is there, and a missed earlier one sends the student back to its station ("Go to ' +
            'Station N"). Decision ids and the shared order are unchanged.',
        fixCommittedUtc: '2026-12-17',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'No event of its own. From the change on, decision_vote, decision_made and teamDecisions carry the locationIndex of the decision\'s own station.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Decisions opened early before the change keep their record.'
    }, {
        id: 'LESSON-SCENARIO-ONLY',
        metric: 'which scenario a student can work on during a live lesson (writing_submission, decisions and events of other weeks)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'During a live lesson only the lesson\'s scenario opens for work. Before, a student could open an ' +
            'earlier unlocked week from Scenarios and submit its report during the lesson, which reached the ' +
            'research data as ordinary work for that week; an AR link from an earlier lesson, opened again, let ' +
            'the team suggest and confirm that week\'s decisions, and its session, events and teamDecisions ' +
            'carried the running lesson\'s classSessionId. The AR page now checks the lesson\'s scenario on ' +
            'entry and closes for work on another week (no session, events, suggestions or answers), and the ' +
            'app checks it again before a report or a live draft is sent. Finished scenarios keep their review ' +
            'card; outside a lesson nothing changed.',
        fixCommittedUtc: '2026-12-18',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'No event of its own. From the change on, rows written during a live lesson belong to its ' +
            'scenario. Before it, a row whose classSessionId names a lesson of another scenarioId is such work.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Reports of another week written during a lesson before the change stay as they are.'
    }, {
        id: 'RECORDER-NOT-IN-RESEARCH',
        metric: 'who writes the team\'s report and sends its decisions when the Recorder is not taking part in the research ' +
            '(the report\'s submitting role, decision_made.submittedByRole, recorder_seat_handover)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A student who declined or withdrew keeps working with the team and their device sends nothing that ' +
            'records them, so a report from it is refused. Before, a Recorder in that state kept the Recorder\'s seat: ' +
            'their report reached no teammate and no teacher, while their device said it was sent, and the team had no ' +
            'report for the station. Their device now follows the seat record without checking in, so the seat passes ' +
            'by the RECORDER-SEAT rule to a teammate in the research, who writes the report and sends the decisions; ' +
            'until it does, or where nobody can take it, the Recorder\'s page says that nothing is sent. The team\'s ' +
            'answer at a decision follows the same rule: a device not in the research only suggests (aloud), so every ' +
            'official answer comes from a device in the research and has its decision_made. A teammate not in the ' +
            'research takes no seat as heir either. The heir\'s note no longer says the Recorder is away.',
        fixCommittedUtc: '2026-12-18',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'recorder_seat_handover keeps its definition by check-ins: reason "absent" (never checked in) or ' +
            '"silent" (quiet for 90 seconds). From the change on it also marks a Recorder who is present but not in ' +
            'the research, whose device does not check in; the consent records tell the two apart.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Stations whose report was lost this way before the change have no report row.'
    }, {
        id: 'LOCK-IS-A-PAUSE',
        metric: 'what a student sees when the teacher locks a running lesson (no logged value changes)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A teacher\'s Lock before the lesson\'s clock runs out now reads "Class paused" on the app and the AR ' +
            'page, and the class banner says the teacher paused the class, with no button. Before, every device read ' +
            '"Session Complete" and the banner offered "Continue independently". After an Unlock the banner no longer ' +
            'offers Leave while the lesson runs; before, a student could press it, lose the banner and stay in the ' +
            'lesson. Nothing is captured at a pause, as before; End and the deadline read "Session Complete" as before. ' +
            'Right after an end the banner offers no "Continue independently" either: the Session Complete page holds ' +
            'the next step, and the button only cleared the class link.',
        fixCommittedUtc: '2026-12-18',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'No event of its own. The lock and its capture rules are unchanged.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Nothing to fold: no logged value changes.'
    }, {
        id: 'ROLE-HELD-ONE',
        metric: 'the role a student enters a lesson with (sessions.role, session_start, roleRotationHistory, team members)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'On Team Setup a page could show a role the student did not hold: the loser of two picks for one ' +
            'seat saw a blank picker with Start off while holding their own role; a role cleared and picked again ' +
            'fast left Start on without a claim, and the team entry listed old roles (two Recorders); and one student ' +
            'with the app in two tabs entered the same lesson as two roles, with both roles\' private clues and two ' +
            'session_start events. Now the weekly claim record decides: each page shows the role the student holds ' +
            'there, Start claims only a free role or the one held, a stale tab follows the record, a tab already in ' +
            'the lesson leaves it when the role moves (the AR view included, which closes for work), and the team ' +
            'entry follows the claims, an empty role ' +
            'included. A device whose final id was reserved after it joined keeps its seat under the provisional ' +
            'id the team holds.',
        fixCommittedUtc: '2026-12-18',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Two session_start events of one student in one class session with different roles, or a team ' +
            'entry whose role no claim record holds, were written before the change.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'DECISION-ONE-ANSWER',
        metric: 'decision_made (one per team decision) and the score it carries',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Two tabs of one Recorder could confirm different answers to one team decision at once: each tab ' +
            'showed its own score and logged decision_made, while teamDecisions kept the first. Now the answer is ' +
            'written in a transaction that keeps one already there, and a tab that finds one there shows the ' +
            'team\'s answer and logs nothing. From cbcdaba\'s review on, a refused or failed commit is never taken ' +
            'for "no record": an answer confirmed offline waits and is logged only once the record takes it, and ' +
            'none is sent after the teacher\'s Lock or End, or from a page whose role the student no longer holds. From ' +
            'ff5ef7b\'s review on, nor after a pause the device missed offline (Lock counts pauses, pausedCount); an ' +
            'answer waiting at a reload is sent once the record can be reached, in the same running lesson, and its ' +
            'measures (time to decide, time to consensus, discussion length) are taken as of the Confirm.',
        fixCommittedUtc: '2026-12-18',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Two decision_made events for one team and decisionId, with different selectedOption values, were ' +
            'written before the change; the one matching teamDecisions.optionId is the team\'s. A decision_made ' +
            'logged while classSessions.state was locked or ended was written before the change. A decision answered ' +
            'offline is timed at its Confirm, as before.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'ROLE-WEEK-FROM-ID',
        metric: 'which roles a student may pick in a week of the six-week rotation (roleRotationHistory, sessions.role)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A role claim in flight when the teacher moved the class to the next week could write the new week ' +
            'into the previous week\'s claim record (T001_w2.week became 3). The rotation then left that week out of ' +
            'the history, so roles came round again (in two six-week runs all four repeated their Week 4 roles in Week ' +
            '5). Now a claim record\'s week is the week in its id, a claim whose record was left behind writes nothing ' +
            'there, and the history reads each record\'s week from its id, records drifted before the change included.',
        fixCommittedUtc: '2026-12-18',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A roleRotationHistory record whose week differs from the week in its id ({teamId}_w{N}) was ' +
            'written before the change. role_repeat_forced marks a repeat the rotation allowed on purpose.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records; the app reads the week from the id.'
    }, {
        id: 'END-CAPTURE-ANY-PAGE',
        metric: 'which reports the lesson\'s end hands in (writing_submission at the deadline or the teacher\'s End; ' +
            'session_expired_no_submission)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The end of a lesson (the deadline, the teacher\'s End) hands in the team\'s unsent report, as decided ' +
            'on 12 Dec 2026. Before, it did so only when the Recorder had the writing page open: a report whose Submit ' +
            'review was open at the end, a drafted report left on the station page (as after a pause and Unlock), and ' +
            'any report at an End during a pause were not handed in, and devices logged session_expired_no_submission. ' +
            'Nor was a report when the Recorder was in the AR view, had reloaded, or was back on Team Setup ' +
            '(browser Back, "Continue where you left off") at the end; and a report reopened after a reload could come ' +
            'up blank on the Recorder\'s phone, whose broadcast then replaced the team\'s draft with the bare template. ' +
            'Now each is handed in once, for the ending lesson\'s station, from that station\'s own draft only, never ' +
            'another station\'s text; a blank form the writer has not typed into never replaces answers in the team\'s ' +
            'draft, and the writer\'s phone takes the team\'s answers back when its own copy holds none. From 9a5aa64\'s ' +
            'review on, the phone saves its copy as the page hides, a newer team draft (an emptied one included) wins over ' +
            'an older phone copy, and tabs of one browser hand a station\'s report in, or log nothing written, once.',
        fixCommittedUtc: '2026-12-18',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'No event of its own. From the change on, fewer session_expired_no_submission rows stand beside a ' +
            'drafted report that the end left unsent.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Reports the end left unsent before the change have no writing_submission.'
    }, {
        id: 'GRADE-REAL-ACTIONS',
        metric: 'Engagement Score, Final Grade (1-20) and Grade Level in student-grades-<date>.csv, the grades the ' +
            'analytics page works out',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The engagement part of the grade (25%) counted five event types, of which the student app records ' +
            'one, vocabulary_interaction. A team that opened every point, told its information and voted had an ' +
            'engagement of 0, and its grade stopped at 15 of 20. Now it counts what a student does by hand under the ' +
            'names the app records: hotspot_tap (not one unmarked), vocabulary_interaction, cases_info_sharing and ' +
            'decision_vote, for each student in each scenario the team opened, against the same target of 10. ' +
            'Completion and writing count as before. The teacher\'s own grade, in its own column, is not touched.',
        fixCommittedUtc: '2026-12-22',
        boundaryIsApproximate: true,
        boundaryNote: 'The page works the grade out from the events at each download, so a file downloaded after the ' +
            'deployment has the new count for earlier lessons too.',
        detection: 'No event of its own. A file with an Engagement Score near 0 for teams whose events hold many ' +
            'hotspot_tap rows was downloaded before the change.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Nothing stored changes. Downloading the file again gives the new count.'
    }, {
        id: 'LATER-LESSON-REPORT',
        metric: 'which reports are handed in (writing_submission, its text and word count, and the team\'s shared ' +
            'report) and who writes them (recorder_seat_handover) when a class goes on with the same scenario in a ' +
            'later lesson',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A report that the end of a lesson handed in counted as sent for good on the Recorder\'s phone. In a ' +
            'later lesson with the same scenario the Recorder could write on in it, but teammates and the teacher did ' +
            'not see the typing, and when that lesson ended before Submit, what had been added was not handed in, ' +
            'unless the phone had been opened anew and stood on the writing page at the end. ' +
            'The station\'s last writing_submission then holds the earlier lesson\'s text. On another device, and for a ' +
            'teammate in the Recorder\'s seat, the form came up blank, and what was typed there replaced the team\'s ' +
            'report. The seat itself passed to a teammate as soon as one opened the AR view or the report before the ' +
            'Recorder was in, where a first lesson gives the Recorder 90 seconds. Now the form opens with the team\'s ' +
            'answers on whichever device writes, the writer\'s first edit in the later lesson opens the report again, ' +
            'and Submit or that lesson\'s end hands in the whole of it, so a station can have a writing_submission from ' +
            'each lesson, the last with everything the team wrote; the class standings and the teacher\'s figures count ' +
            'the newest of each station. A report nobody changed is not handed in a second time, one the team sent ' +
            'itself stays as it was sent, and the Recorder has the 90 seconds in every lesson, and again after a pause ' +
            'by the teacher, where the seat passed at once too.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'No event of its own. Before the change, a team with typing events in a later lesson of a scenario and ' +
            'no writing_submission in that lesson may have written on in a report that was not handed in, and a ' +
            'recorder_seat_handover whose quiet_seconds reach back before the lesson\'s start, or before the end of a ' +
            'pause, passed before the Recorder could come.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. What was added and not sent before the change is in no record.'
    }, {
        id: 'END-STAYS-AT-STATION',
        metric: 'what a teammate\'s device records as a lesson ends (location_visit, location_duration, ' +
            'station_content_delivered, cases_exclusive_info_viewed, scenario_completion, and the session\'s ' +
            'progressPercentage)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'As a lesson ended, a device that had the team\'s report open without being the one that writes it moved ' +
            'on to the next station by itself. It recorded a visit to that station, its own piece there as seen, and a ' +
            'progress of one station more, with the lesson over and the screen covered; at the last station it could ' +
            'record the scenario as completed. The class\'s next lesson then found the team at two stations. Now the ' +
            'end leaves every device at its station. The device that writes did not move before either.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'No event of its own. Before the change, a location_visit (or scenario_completion) within seconds of ' +
            'the same device\'s session_expired is the end\'s, not the student\'s.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Leave the rows that detection finds out of counts of stations visited.'
    }, {
        id: 'SEAT-KNOWN-AT-END',
        metric: 'which reports the end of a lesson hands in (writing_submission, its text and word count, and the ' +
            'team\'s shared report), session_expired, and seats that pass after the end (recorder_seat_handover)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'From 7 December 2026 (RECORDER-SEAT) a device could be wrong about who holds the seat as a lesson ' +
            'ended, because the station page did not read the record of it. A teammate in the seat who was in the AR ' +
            'view, or had come back from it, counted as a watcher, and the team\'s report was not handed in at all; ' +
            'nor was it when that teammate\'s phone was off by then. A Recorder\'s phone that had been dark while ' +
            'the seat passed, or while the Recorder went on with a tablet, and woke after the end, handed in its ' +
            'own, older copy as well, and that copy stood as the station\'s last report. A seat could pass after the ' +
            'end too, or during a pause, to a teammate\'s phone that was still lit, and the Recorder could no longer ' +
            'write at that station. A report that the writer had left unsent to go back to an earlier station was ' +
            'not handed in, nor was one whose writer\'s page had been loaded again in a pause that the lesson\'s end ' +
            'followed, one whose writer was in the AR view, or whose phone had closed the app, when the lesson\'s ' +
            'time ran out, one of a story that the teacher wrote whose writer was in the AR view at the end, or any ' +
            'in a pause that the teacher did not end; from the change on each is. A phone in the AR view goes back ' +
            'to the app then and logs session_expired there, which it did not; a page opened over a minute after the ' +
            'lesson, by its time or by the teacher\'s End, logs only a report that it hands in, at the time it does. ' +
            'Now a device knows the seat on every page of the station; every device but a Recorder\'s phone that was ' +
            'in touch all along reads the team\'s record before it hands anything in, for 10 seconds at most, and ' +
            'one whose app was closed in those seconds does so when it is next opened, for 2 hours; the Recorder\'s ' +
            'phone hands in for a teammate in the seat whose phone has not done so after 8 seconds; no seat passes ' +
            'once a lesson is over or paused; and the end hands in every station written in during the lesson and ' +
            'left unsent.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Before the change, two writing_submission events of a station in one lesson, the later one from a ' +
            'Recorder\'s phone and holding less, are the team\'s report and the older copy after it; typing events at a ' +
            'station with no writing_submission in that lesson are a report that was not handed in; and a ' +
            'recorder_seat_handover after the lesson\'s end passed with nobody writing.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Where detection finds two reports, take the earlier one.'
    }, {
        id: 'REPORT-RECORDED-ONCE',
        metric: 'writing_submission and the location_consensus beside it: their counts, and the totals of reports and ' +
            'words built from them',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A report that the team sent itself, with Submit, is recorded by the student whose device made it ' +
            'final. Every device of the team is told of it at each start of the app, and it was recognised by the ' +
            'student alone: when the same student opened the app on another device, or on one whose data had been ' +
            'cleared, the report was recorded once more, in the session and at the time of that day. Now only the ' +
            'device that made it final records it. The writer\'s page of such a report is closed from then on; before, ' +
            'it took more typing, which reached nobody.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Two or more writing_submission events with the same data.pendingSubmissionId and the same text. The ' +
            'earliest is the report; each later one is a repeat, with a location_consensus of the same station and ' +
            'session within a second of it.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Leave the repeats that detection finds out of counts of reports and words.'
    }, {
        id: 'TEACHER-COPY-FIRST-LESSON',
        metric: 'the wording of a ready scenario that the teacher changed, as the team reads it (station page, report form, ' +
            'hints, key words), and the text and word count of the report written in that form',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The app read the teacher\'s changes to a ready scenario as it started, by the device\'s class link, ' +
            'which only the entry into a lesson writes. In the first lesson on a device, and on a shared one in the ' +
            'first lesson after each change of student, the station page and the report therefore kept the original ' +
            'wording for the whole lesson, while the AR view showed the teacher\'s. The app now reads the changes for ' +
            'every lesson before the lesson opens, and waits five seconds for them at most. A scenario that no ' +
            'teacher changed, and one that the teacher wrote, read the same before and after.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'No event of its own. Where full writing help applies, a writing_submission carries the fixed words of ' +
            'its form: the original\'s, in a lesson later than the teacher\'s copy (customScenarios, updatedAt), is such ' +
            'a report.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Only classes whose teacher changed a ready scenario have such lessons.'
    }, {
        id: 'PAPER-FOUR-SIDES',
        metric: 'what a paper team holds at a station and how it reads it (the layout of the printed set)',
        affectedConditions: ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'],
        summary: 'The printed set of a station fits four sides of A4 for each team, two sheets printed on both ' +
            'sides, and one sheet for the teacher (owner decision of 23 December 2026). Before, each part was a ' +
            'sheet of its own (assembly guide, station mat, report sheet, role cards, word cards, evidence slips, ' +
            'a check page for each role, observer sheets), many were taller than the paper, and the set of one ' +
            'scenario came to about 23 pages, most of them almost empty. No authored text changed and no role ' +
            'reads evidence that it did not read before (in Week 0 the Recorder writes on paper what the app has ' +
            'them type). What a team holds differs: (1) The points of a built-in station stand on the picture ' +
            'as numbers, in the order of the AR rings, each beside its object with a line to it (on the phone a ' +
            'tap on the ring frames the object). Before, the picture had no numbers and a ' +
            'list under it gave each point\'s label and prompt. The label now stands with the answers, since ' +
            'the AR card does not give it before them, and the prompt, which says where to look, is not printed. ' +
            '(2) A clue that all four roles see is asked once, on the team\'s own case, with a column of boxes ' +
            'for each role, where each role had it on its own check page; a clue of some roles stays on the ' +
            'cards of those roles. (3) The answers are upside down, on the other side of the sheet or at the foot ' +
            'of the case, in place of a fold-back strip, and the first step says to cover them. (4) A symmetric team shares one evidence sheet with every ' +
            'role\'s piece, where each student held a copy with the own piece marked. (5) The station\'s words ' +
            'stand beside the report for the whole team, where the scenario\'s words were cut in four and each ' +
            'role held a quarter. (6) The four steps have the app\'s shares of the time: of 20 minutes, 4 to ' +
            'check, 7 to share, 4 to connect and decide and 5 to write; before, 5, 8, 4 and 3. (7) What each role ' +
            'does is printed with the evidence at every station; before, on cards printed once and kept. A Greek ' +
            'set says over the form that the report is written in English, as the app does; before, it did not. (8) The ' +
            'teacher\'s sheet has, on its front, the words expected in the blanks of the report form, those the ' +
            'hub shows in Grading, and on its back the answers to the checks, the key details and, for each option ' +
            'of a decision, what it leads to, to read out when every team has chosen. Where a sheet has more ' +
            'than one decision, the team takes one box at a time and hears the outcome before the next, as in ' +
            'the app. Before, the set had none ' +
            'of it, so a paper team never heard what its choice led to, which the app tells an AR team after the ' +
            'vote. (9) An observer has one sheet for all teams, where each team had its own; the codes are the ' +
            'same.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The teacher\'s print date, not the merge: a kit printed before the change keeps the older ' +
            'layout. Establish from the printing record which layout each paper class used in each week.',
        detection: 'Not detectable in the data: the printed set leaves no trace in any collection.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. The reports, the micro-surveys and the observer\'s codes keep their ' +
            'names and their meaning.'
    }, {
        id: 'STORY-FACTS',
        metric: 'what a student reads in some finding cards, decisions, pictures and pieces of the built-in ' +
            'scenarios, and which words nine blanks of the report accept',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The facts of the built-in scenarios were compared with each other, in both languages, and where a ' +
            'text, a finding card or a picture said another thing than the rest of its story, it was corrected. ' +
            'Tasks, stations, clues, roles and the number of options are the same. Week 0: the Greek Narrator reads ' +
            'the motto in English, as the report asks for it, and the ticket\'s note is the one on the picture. ' +
            'hvac-refrigeration-01: the service is 5 months overdue (last one 8 months ago, every 3 months); the card ' +
            'said 8. 02: 8 months overdue (14 months ago, every 6 months); the card said 14; the log on the picture ' +
            'covers 21:45 to 02:47; the shared-responsibility option names the three-hour wait for help, in place ' +
            'of an untrained guard whom no evidence shows. 03: the unit went in on 15 March, not six weeks ago, and ' +
            'the picture\'s 20 cm label is no longer half covered. 04: ODU-1 can be commissioned only after its ' +
            'pressure test and is off on the picture; the card called it commissioned and the picture showed it on. ' +
            '05: the picture shows the spare valve\'s name and size. 06: the plan has to fit 4 days; the answer ' +
            'said 10. tourism-01: the guest\'s ID is not checked and the bell not rung. 02: the first coffee break ' +
            'is behind schedule by 45 minutes; the card said that it overran, and its three words changed with that. ' +
            '05: the review rating falls from 4.7 towards 4.5; the picture\'s chart had the 4.5 above the curve. ' +
            '06: the sponsor has one name, OLIO HELLAS, where some texts ' +
            'said Naxos Gold; two overlaps are unresolved, where the card had four events overlap; and the best ' +
            'option says that the ballroom holds 180 of the 235 people. The extension scenarios have a few such ' +
            'corrections too, and a few answers to a decision no longer say more than the evidence does. Report blanks accept more: "depleted" and "depletion" (hvac-refrigeration-02), the ' +
            'time the coffee came, 10:45 (tourism-02, in place of 09:45, which no text gave), and "olio" ' +
            '(next to "naxos") and the deadline of the permit, 15 October (tourism-06).',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms each device changes when it loads the new bundle after deployment; in the ' +
            'paper arms the boundary is the teacher\'s print date. A teacher\'s own copy of a scenario saved before ' +
            'the change keeps its texts and its accepted words, while its finding cards and pictures are the new ones.',
        detection: 'No event of its own. In finding_attempt, step cloze of the clue coffee_break_delay_log ' +
            '(tourism-02) has other words behind choice 0, 1 and 2 after the change; the choice that is correct is ' +
            'the same.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. A blank is graded with the words of the day it is graded, so a report ' +
            'that said "depleted", 10:45, "olio" or 15 October before the change is right when it is graded again.'
    }, {
        id: 'REPORT-DECIMAL-TOLERANCE',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Decimal tolerances include their endpoints. On the pipe run, 27.2 and 27.8 bar count, as does 4.1 ' +
            'kg at the condensing unit. Subtraction could put these readings just outside the accepted band.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 2 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Check the pressure and refrigerant blanks of hvac-refrigeration-x1 against their saved report ' +
            'text.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-READINGS',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Numeric report blanks check the signed reading, both ends of a range and any recognised unit or ' +
            'denominator. A labelled quantity takes precedence over an incidental number such as a room or ' +
            'time. A bare number still works. An interval needs both ends.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 3 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Look for a sign, unit, interval, scale or multiple numbers in the saved answer. The indoor unit ' +
            'form uses eight rooms per floor.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-NUMERIC-TOKENS',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A numeric keyword matches a complete number. For example, 09:45 no longer supplies the 45-minute ' +
            'delay in tourism-02. Clock and date spellings with leading zeroes are accepted, including 19/05 ' +
            'for the review deadline.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 4 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Check answers containing times, dates, fractions, decimals or a minus sign against the authored ' +
            'alternatives.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-WRITTEN-COUNTS',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A count spelt out in English or Greek can earn the same mark as its digits on the form. This ' +
            'affects blanks such as the number of nights, service interval and rolls of insulation.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 5 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Check for a written count in the saved text of a numeric blank.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-KEYBOARDS',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'An exact alternative can also be entered with Greek capitals that look Latin, a nonbreaking hyphen' +
            ' or a subscript 2. This only adds matches after the ordinary bilingual check fails.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 6 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Compare the submitted characters to the corresponding Latin spelling, especially HOT, MA-45 and ' +
            'N2.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-EQUIVALENT-WORDING',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The key accepts lower edge as the bottom of the gasket and 3ος όροφος as Floor 3. Other wordings ' +
            'keep the same marks.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 7 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Confirm the wording in the submitted text. The device also needs the matching refrigeration ' +
            'catalogue.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'CLASS-RANK-TIES',
        metric: 'Class standings and leaderboard CSV Rank',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Teams with equal scores on the same basis share a rank. The following rank counts all teams ahead ' +
            'of it. Provisional paper teams stay below graded teams.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result.',
        detection: 'On an earlier board two tied scores in the same group have consecutive ranks. In a new CSV the ' +
            'ranks match.',
        columns: {
            raw: 'Rank',
            corrected: null,
            flag: null
        },
        notFolded: 'Original events, saved marks and research outcome tables are unchanged.'
    }, {
        id: 'CLASS-PENDING-TEAMS',
        metric: 'Class board rank and score, class average and top score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Teams with no scored run have no place or percentage. When all teams are pending there is' +
            ' no class average or top score.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result.',
        detection: 'Check the pending flag in the published snapshot. A measured zero still has a place. Pending rows ' +
            'have empty score cells in the CSV.',
        columns: {
            raw: 'classLeaderboards.teams[].rank',
            corrected: null,
            flag: 'classLeaderboards.teams[].pending'
        },
        notFolded: 'Original events, saved marks and research outcome tables are unchanged.'
    }, {
        id: 'CLASS-FIRST-RESULT',
        metric: 'Leaderboard Progress Delta and previousScore',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A first result has no trend. A previous zero is retained, and a zero change requires two real ' +
            'results.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result.',
        detection: 'Read Session Count before interpreting a zero Progress Delta in a prior leaderboard CSV. It is now' +
            ' empty with one session.',
        columns: {
            raw: 'Progress Delta',
            corrected: null,
            flag: 'Session Count'
        },
        notFolded: 'Original events, saved marks and research outcome tables are unchanged.'
    }, {
        id: 'CLASS-SHARED-WEIGHTS',
        metric: 'Leaderboard Info Sharing and effective weights',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'For a shared brief the breakdown and CSV omit the unavailable sharing score and give the effective' +
            ' weights, rounded to two decimal places. The composite is unchanged.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result.',
        detection: 'For a shared brief Weight Info Sharing is now zero with an empty Info Sharing cell. Older files ' +
            'give the full preset with an apparent sharing score of zero.',
        columns: {
            raw: 'Info Sharing',
            corrected: 'Weight Word Count, Weight Turn Balance, Weight Info Sharing',
            flag: 'infoSharingMeasurable'
        },
        notFolded: 'Original events, saved marks and research outcome tables are unchanged.'
    }, {
        id: 'CLASS-FIRST-INPUT',
        metric: 'Leaderboard time to first input',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The result card now shows the mean recorded latency in seconds across team inputs, excluding ' +
            'missing times. Older pooled team cards showed a dash even when timed events existed.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result.',
        detection: 'Compare breakdown.timeToFirstInput with the time_to_first_input events after de-duplication by ' +
            'event id. A missing measurement now stores null.',
        columns: {
            raw: 'classLeaderboards.teams[].breakdown.timeToFirstInput',
            corrected: null,
            flag: null
        },
        notFolded: 'Original events, saved marks and research outcome tables are unchanged.'
    }, {
        id: 'PAPER-GRADE-SCALE',
        metric: 'Paper standings score and rank',
        affectedConditions: ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'],
        summary: 'A grade with a denominator contributes its percentage to the team mean. For example, 8/10 ' +
            'contributes 80. A bare number remains a mark out of 100. Invalid marks do not count as grades.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result.',
        detection: 'Use the saved paper_progress writing_grade values to recompute each team mean without training. ' +
            'Earlier boards used the numerator. The original writing_grade text is kept.',
        columns: {
            raw: 'paper_progress.writing_grade',
            corrected: 'classLeaderboards.teams[].compositeScore',
            flag: 'provisional'
        },
        notFolded: 'Original events, saved marks and research outcome tables are unchanged.'
    }, {
        id: 'CLASS-PAPER-PARTICIPATION',
        metric: 'Leaderboard average and top score, health and CSV Score Basis',
        affectedConditions: ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'],
        summary: 'An ungraded paper team has a participation percentage. It ranks below grades and stays out of the ' +
            'class mean and maximum. Paper teams have no app-only metrics or health assessment.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result.',
        detection: 'Use Score Basis to separate Writing grade and Participation from Composite. An earlier CSV lacks ' +
            'this flag. Use the paper progress grid for the original grades and ticks.',
        columns: {
            raw: 'Composite Score',
            corrected: null,
            flag: 'Score Basis'
        },
        notFolded: 'Original events, saved marks and research outcome tables are unchanged.'
    }, {
        id: 'CLASS-CSV-SCORES',
        metric: 'Leaderboard CSV component scores',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The three component score headers now say Score (%). The mean professional vocabulary column is a ' +
            'percentage. Column positions and units stay the same.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result.',
        detection: 'Headers Word Count, Turn Balance and Info Sharing identify the earlier file. The value 50 in Word ' +
            'Count means a score of 50%, corresponding to about 85 words.',
        columns: {
            raw: 'Word Count, Turn Balance, Info Sharing, Professional Vocab Ratio',
            corrected: 'Word Count Score (%), Turn Balance Score (%), Info Sharing Score (%), Mean Professional Vocabulary' +
            ' (%)',
            flag: null
        },
        notFolded: 'Original events, saved marks and research outcome tables are unchanged.'
    }, {
        id: 'CLASS-VOCAB-COVERAGE',
        metric: 'Leaderboard mean professional vocabulary',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The mean includes final reports with a recorded ratio, including zero. A completed run with no ' +
            'writing event now has an empty vocabulary cell.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result.',
        detection: 'Check for a final writing_submission with professionalVocabRatio at each station. Previously a ' +
            'missing ratio lowered the mean and a missing set of reports showed zero.',
        columns: {
            raw: 'Mean Professional Vocabulary (%)',
            corrected: null,
            flag: null
        },
        notFolded: 'Original events, saved marks and research outcome tables are unchanged.'
    }, {
        id: 'CLASS-LOCAL-STANDINGS',
        metric: 'Weekly team position and local word and impact totals',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The weekly view and locally completed results follow the current team and class when a student ' +
            'changes teams and keeps the same display name.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result.',
        detection: 'Compare the teacher, class and team stamps on local sessions. A row identifying a different team ' +
            'is excluded. Legacy sessions without stamps still use the name.',
        columns: {
            raw: 'local leaderboard and growth',
            corrected: null,
            flag: null
        },
        notFolded: 'Original events, saved marks and research outcome tables are unchanged.'
    }, {
        id: 'MATCH-ONLY-UNIQUE-RENAMED-CLASS',
        metric: 'Student weekly standing after a class rename',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'If the linked name is absent and several classes contain the same team name, no class rank is ' +
            'inferred. The first matching class used to win.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result.',
        detection: 'Look for a stale class name and multiple matching team names among the teacher snapshots. Reload ' +
            'after the class link is updated.',
        columns: {
            raw: 'rank, compositeScore',
            corrected: null,
            flag: null
        },
        notFolded: 'Original events, saved marks and research outcome tables are unchanged.'
    }, {
        id: 'CLASS-GRADEBOOK-TEAMS',
        metric: 'Team count, completion and grades on the dashboard and gradebook CSV',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Teams with the same display name have separate rows. Manual grades follow the roster id. A name ' +
            'alone needs a unique match.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the dashboard reloads and the teacher exports again.',
        detection: 'In the session data look for a teamName shared by several teamIds or classes. A new gradebook ' +
            'includes the available class and team id in its Team cell.',
        columns: {
            raw: 'Team, Completion %, Final Grade (1-20), Teacher Grade',
            corrected: null,
            flag: null
        },
        notFolded: 'Saved events, teacher marks and research outcome tables stay as recorded.'
    }, {
        id: 'TEAM-PROGRESS-STORIES',
        metric: 'Team Progress, submitted stations and completion status',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Count a station once in each story on the row. A completed story no longer fills a new one.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the dashboard reloads and the teacher exports again.',
        detection: 'Check teams with multiple scenarioIds. The denominator is the number of attempted stories times ' +
            'the number of stations per story.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Saved events, teacher marks and research outcome tables stay as recorded.'
    }, {
        id: 'LIVE-TEAM-MEMBER',
        metric: 'Active Teams and team status',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Count a team when the same member session is both open and recent. A closed phone cannot keep an ' +
            'abandoned run online.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the dashboard reloads and the teacher exports again.',
        detection: 'Compare endTime, lastActivityAt and the latest event separately on each session for the team.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Saved events, teacher marks and research outcome tables stay as recorded.'
    }, {
        id: 'TEAM-STORY-RESOLUTION',
        metric: 'Narrative Arc Progression, Resolution bar',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Each team contributes one finish per story regardless of how many phones record completion. The ' +
            'station bars already count team reports.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the dashboard reloads and the teacher exports again.',
        detection: 'Find scenario_completion in multiple sessions of the same team and scenario. Count each pair once ' +
            'for the graph.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Saved events, teacher marks and research outcome tables stay as recorded.'
    }, {
        id: 'LAST-REPORT-VOCAB',
        metric: 'Professional terms, vocabulary ratio, type-token ratio and writing quality',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The dashboard uses the last hand-in of each team report. A continuation replaces the terms and ' +
            'ratios of the earlier copy.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the dashboard reloads and the teacher exports again.',
        detection: 'Group writing_submission by team, story and locationIndex and keep the latest timestamp. ' +
            'Vocabulary interactions still count on both days.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Saved events, teacher marks and research outcome tables stay as recorded.'
    }, {
        id: 'GRADE-REPLAY-COPIES',
        metric: 'Grade shown beside a writing submission',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A grade attached to any stored copy of a replayed event is shown against the single hand-in. An ' +
            'ungraded copy used to hide it.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the dashboard reloads and the teacher exports again.',
        detection: 'Match gradingDecisions ids to all writing_submission document ids for the same eventId. The ' +
            'original decision is unchanged.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Saved events, teacher marks and research outcome tables stay as recorded.'
    }, {
        id: 'UNREAD-GRADEBOOK',
        metric: 'Completion and calculated grade while session history is incomplete',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A team with unread activity shows incomplete data in place of a progress figure and calculated ' +
            'grade. The teacher grade remains visible in the CSV.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the dashboard reloads and the teacher exports again.',
        detection: 'Look for eventsComplete false in the raw session download or Incomplete data in Grade Level. ' +
            'Reopen the dashboard until earlier activity loads and export again.',
        columns: {
            raw: 'Submissions, Completion %, Writing Score, Engagement Score, Final Grade (1-20)',
            corrected: null,
            flag: 'eventsComplete, Grade Level'
        },
        notFolded: 'Saved events, teacher marks and research outcome tables stay as recorded.'
    }, {
        id: 'UNMEASURED-DASHBOARD',
        metric: 'Time and word means, completion, vocabulary, role and support rates',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'An average or share without observations displays a dash or a chart gap. A report without a ' +
            'writing time leaves the time denominator alone. Measured zeros count.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the dashboard reloads and the teacher exports again.',
        detection: 'Check for no eligible team, report, duration, support or role event. For the chart check ' +
            'timeSpentSeconds on each final report.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Saved events, teacher marks and research outcome tables stay as recorded.'
    }, {
        id: 'FIRST-INPUT-ZERO',
        metric: 'stations.time_to_first_input_sec',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A first input rounded to zero seconds exports as 0. With only milliseconds recorded, the station ' +
            'uses tenths of a second as in learning_analytics.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Match the first time_to_first_input event per session and location. A 0 in ' +
            'data.timeToFirstInputSec or a millisecond-only value formerly left this station cell empty.',
        columns: {
            raw: 'time_to_first_input_sec',
            corrected: null,
            flag: null
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'STATION-RETURN-TIME',
        metric: 'stations.station_duration_sec, station_end_time and dashboard average station minutes',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The duration covers all timed visits to the station within its session, without counting ' +
            'overlapping intervals twice. The last timed exit supplies the end. A zero-second span has an end.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'For a session and locationIndex, recover each interval from the timestamp and data.durationSeconds' +
            ' of location_duration. Compare the union with the first interval.',
        columns: {
            raw: 'station_duration_sec, station_end_time',
            corrected: null,
            flag: null
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'UNMEASURED-LONGITUDINAL',
        metric: 'analysis_longitudinal sharing totals, hints, consensus and double-count flag',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'An entry with no AR station has null AR counts and flags. Zero and false require an observed AR ' +
            'station.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Check medium and the presence of station rows for the session. For older files an empty word_count' +
            ' with 0 shares and FALSE consensus is a candidate for re-export.',
        columns: {
            raw: 'info_sharing_events, hints_used, consensus_reached',
            corrected: 'info_sharing_events_deduped',
            flag: 'info_sharing_double_counted'
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'PAPER-WEEK-ARM',
        metric: 'analysis_longitudinal.condition, medium, mechanism',
        affectedConditions: ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'],
        summary: 'A kiosk week can recover its assigned paper arm through the explicit questionnaire link in any ' +
            'wave. The kiosk code stays in the row.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Look for this entry and compare the kiosk student_id with questionnaires.paper_student_id under ' +
            'the same teacher. Earlier exports can show UNKNOWN despite a unique match. Unlinked or conflicting' +
            ' matches remain unknown.',
        columns: {
            raw: 'questionnaires.paper_student_id',
            corrected: 'analysis_longitudinal.condition',
            flag: null
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'ATTENDANCE-CLASS-WEEKS',
        metric: 'analysis_main.sessions_attended, sessions_expected, attendance_rate',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Session attendance counts distinct weeks for the class on the latest session in both counts. With ' +
            'no class ID the teacher fallback applies even when the lesson has a join code.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Look for this entry. Earlier exports can exceed 1 for a pupil attending two classes and can count ' +
            'only one expected week when a live join code stands in for a class. Paper register counts are ' +
            'unchanged.',
        columns: {
            raw: 'sessions.week_number',
            corrected: 'analysis_main.attendance_rate',
            flag: 'attendance_source'
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'ATHENS-STUDY-DAYS',
        metric: 'Study membership, study_overlap, sessions.session_date and session_log.date',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Study boundaries, overlap days and lesson dates follow Europe/Athens, including the summer offset.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Look for this entry and Europe/Athens in the study cut. Compare the source startTime or timestamp ' +
            'with local midnight. Earlier study cuts depended on the exporting device zone and the session ' +
            'dates used UTC. Original ISO times are unchanged. station_start_time, station_end_time and ' +
            'coded_at are UTC times without a zone mark: add two hours in winter and three in summer.',
        columns: {
            raw: 'sessions.startTime',
            corrected: 'session_date, date',
            flag: null
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'SURVEY-INSTANT',
        metric: 'pretest_surveys, posttest_surveys, delayed_posttest_surveys and paper_micro_surveys timestamp',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Survey timestamps retain the submission time and milliseconds for all three waves and paper ' +
            'stations.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Earlier research tables hold only a calendar date. A full timestamp includes T and a UTC time with' +
            ' Z. The raw questionnaires and micro-surveys already retain those instants.',
        columns: {
            raw: 'timestamp',
            corrected: 'timestamp',
            flag: null
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'SESSION-ISSUE-STATUS',
        metric: 'sessions.technical_issues',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Without a recorded observation the technical_issues cell is empty. Explicit true and false ' +
            'responses remain distinct.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Look for this entry. On earlier exports check the session technicalIssues field before ' +
            'interpreting false. Missing data used to produce the same value as a negative response.',
        columns: {
            raw: 'sessions.technicalIssues',
            corrected: 'sessions.technical_issues',
            flag: null
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'DASHBOARD-EMPTY-STUDY',
        metric: 'Dashboard learning_analytics, rashomon_sharing, session_log',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Dashboard downloads filter local rows for demo data and study days before exporting, even when no ' +
            'real remote rows exist.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Look for this entry. Earlier dashboard files from devices with only sample data or no merged ' +
            'results may include local rows outside the selected study or sample rows. Re-export from the ' +
            'research panel.',
        columns: {
            raw: 'la_sessions',
            corrected: 'session_log.date',
            flag: null
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'EVENT-ORDER-STATION',
        metric: 'learning_analytics.time_to_first_input and word_count',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Session tables use event time within a session to select the first input and the last report when ' +
            'a station reopens.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Look for this entry. On earlier hub downloads with multiple input or writing events for one ' +
            'station, compare the earliest time_to_first_input and latest writing_submission by timestamp. ' +
            'Document order could select a different event.',
        columns: {
            raw: 'events.timestamp',
            corrected: 'time_to_first_input, word_count',
            flag: null
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'REPORT-CREDIT-LESSON',
        metric: 'Recorder credit for writing_submission, word count, writing and vocabulary averages',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A session with a conflicting team, class or live lesson code cannot receive credit for the report.' +
            ' Without a matching session the existing fallback keeps it on the committing device.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Look for this entry. On older exports compare the credited session with the team in ' +
            'writing_submission.data and the class and live code on the committing session. A previous run of ' +
            'the same story could receive the report.',
        columns: {
            raw: 'writing_submission.data.recorderStudentId',
            corrected: 'stations.word_count, learning_analytics.word_count',
            flag: null
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'STATION-TEAM-DECISION',
        metric: 'stations and learning_analytics consensus_reached and consensus_source, ' +
            'analysis_longitudinal.consensus_reached',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A measured team decision reaches each observed member at the same live station, including the ' +
            'writer. A report alone no longer overrides a recorded split on a different phone.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Look for this entry. On older exports compare decision_made by teacher, class, live lesson, team, ' +
            'story and station. Only the confirming device logged it, so other rows could show none or ' +
            'submission_fallback. Counts of raw decisions are unchanged.',
        columns: {
            raw: 'decision_made.data.consensusReached',
            corrected: 'consensus_reached',
            flag: 'consensus_source'
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'STATION-TEAM-BALANCE',
        metric: 'turn_balance in stations, learning_analytics and analysis_longitudinal, ' +
            'analysis_main.avg_turn_balance',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The four-role turn balance at an identified live station includes contributions across the team ' +
            'phones. A team value repeats on the participating station rows.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Look for this entry. On earlier exports equal contributions on four devices can read 0.25 per ' +
            'device instead of 1. Group observed turns by teacher, class, lesson, team, story and station. ' +
            'Without a reliable live group the local evidence remains.',
        columns: {
            raw: 'role-tagged contribution events',
            corrected: 'turn_balance',
            flag: null
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'UNREAD-ATTENDANCE',
        metric: 'session_log.attended',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A session with no loaded events and an incomplete dashboard read has blank attendance. An observed' +
            ' event still establishes attendance.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Look for this entry. On older dashboard downloads, false can include sessions awaiting their first' +
            ' events. Compare with the full hub export. The dashboard window warning still applies.',
        columns: {
            raw: 'eventsComplete',
            corrected: 'session_log.attended',
            flag: 'exportMetadata.truncated'
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'SIMULTANEOUS-TEAM-SHARES',
        metric: 'rashomon_sharing row count',
        affectedConditions: ['AR_ASYMMETRIC'],
        summary: 'A share by another team with the same role, station and millisecond retains its own row. Replay ' +
            'copies still count once.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Look for this entry. On older exports compare rashomon_sharing events with identical ' +
            'sharing_timestamp, role_shared and location_index across distinct teams. Only the first team could' +
            ' appear.',
        columns: {
            raw: 'rashomon_sharing.team_id',
            corrected: null,
            flag: null
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'DASHBOARD-ROLE-VIEWS',
        metric: 'How often each role opened its information (earlier title: Role-Specific Info Access)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The chart shows the share of role card views. A share press no longer adds two more views.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the dashboard reloads and the teacher exports again.',
        detection: 'Group cases_exclusive_info_viewed by role. Falling back to cases_info_sharing or rashomon_sharing ' +
            'also counts sharing as access.',
        columns: {
            raw: 'cases_exclusive_info_viewed',
            corrected: 'role share of views',
            flag: null
        },
        notFolded: 'Saved events, teacher marks and research outcome tables stay as recorded.'
    }, {
        id: 'BOARD-VOCABULARY-HELP',
        metric: 'Class standings and CSV, Hints Used',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The board includes requests for vocabulary help in Hints Used, with the same four actions as the ' +
            'station export. This does not affect scores.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result.',
        detection: 'Include each hint_usage plus vocabulary_interaction with action tap, view, audio_play or ' +
            'definition_expand. Earlier boards counted only hint_usage.',
        columns: {
            raw: 'hint_usage and vocabulary_interaction',
            corrected: 'Hints Used',
            flag: null
        },
        notFolded: 'Original events, saved marks and research outcome tables are unchanged.'
    }, {
        id: 'REPORT-CALENDAR-DATE',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The same day and month on a service record or deadline count with an optional year, including a ' +
            'dotted date such as 15.3.2025.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 8 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Check the date blanks and the exact day and month. A year after the month does not change those ' +
            'two fields.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-CLOCK-NOTATION',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Clock blanks recognise the hour and minute in 23h15, 23 15 and 09.00.00 as well as a ' +
            'colon-separated time.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 9 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Check the arrival, courtesy call and alarm times against the report. The hour and minute must ' +
            'match the key.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-NUMBER-GROUPS',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Amounts with a space as the thousands separator count alongside the listed comma form. Room ' +
            'labels, 24/7 service and slash-separated Celsius readings keep their meaning.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 10 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Compare the original text to the listed numeric alternatives. A grouped amount still needs the ' +
            'entire number.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-MIXED-MASS',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The refrigerant blank recognises a charge written as kilograms plus grams, including Greek and ' +
            'English words for the units.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 11 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Check the mass in hvac-refrigeration-x1 against the saved report. The same tolerance applies to 4 ' +
            'kg and 200 g as to 4.2 kg.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-TIME-LABELS',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Both pressure readings can be given together with the time before or after each value. The ' +
            'requested clock label selects the pressure.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 12 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Check the pressure log at 08:00 and 09:00. A dotted clock can also precede a labelled temperature.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-READING-DIFFERENCE',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A temperature or pressure can be accompanied by how far it is above or below normal. The ' +
            'difference no longer substitutes for the measured reading.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 13 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Inspect answers that give both a reading and a difference such as 2 °C above normal. The dash ' +
            'before a stated difference does not start a range.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'TRAINING-WEEK-ZERO',
        metric: 'session_number, week_number, scaffolding_level, attendance, manipulation_check',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A training mission started after the class advances exports as week 0 with high support. Its ' +
            'telemetry stays separate from a later lesson in the same class week.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Find week0- scenario ids whose recorded class week is positive. Rebuild derived tables from the ' +
            'session documents. The extension scenarios still use the class week.',
        columns: {
            raw: 'sessions.weekNumber',
            corrected: 'week_number and session_number',
            flag: 'sessions.scenarioId'
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'SESSION-DECISION-FIRST',
        metric: 'analysis_longitudinal.consensus_reached',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A hand-in at a station without a vote cannot override measured disagreement elsewhere in that ' +
            'session. The report fallback applies when there are no measured decisions.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including rows from earlier lessons.',
        detection: 'Group stations by session_id. If any row has consensus_source decision_events, check for agreement' +
            ' among those rows alone. Otherwise keep the submission fallback.',
        columns: {
            raw: 'stations.consensus_reached',
            corrected: 'analysis_longitudinal.consensus_reached',
            flag: 'stations.consensus_source'
        },
        notFolded: 'Source documents stay as written. Re-export earlier periods for comparisons.'
    }, {
        id: 'REPORT-STAFFING-PERCENT',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The two Tourism 02 staffing answers accept the thirty percent cut written in words or as a ' +
            'negative change.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 14 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Check the cause and briefing blanks in the second station for a signed percentage or a written ' +
            'amount. Other keys keep their own sign.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-MEASUREMENT-AM-PM',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A clock such as 6 pm no longer supplies the temperature or pressure. The log can distinguish its ' +
            'two measurements in twelve-hour notation.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 15 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Inspect readings with AM, PM, π.μ. or μ.μ. and two-reading pressure logs.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-REFERENCE-NUMBERS',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The reading can follow the test or booking reference, a numbered room, a device label or a date. ' +
            'An alarm code alone cannot supply the temperature.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 16 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Inspect reports that include identifiers such as TR-114 or E07. Compare the quantity with the ' +
            'evidence in the identified record.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-TARGET-READING',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A labelled target before an actual reading does not supply the measured value. An explicit wrong ' +
            'unit before the comparison remains wrong.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 17 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Look at answers quoting a set point as well as a current reading, in particular both temperatures ' +
            'from the freezer display.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-MEASUREMENT-SCALE',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Measurements on the form also accept equivalent metric scales for pipe length and pressure. The ' +
            'vacuum reading distinguishes Torr and millitorr.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 18 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Compare the magnitude and unit together, for example 2200 kPa for 22 bar or 0.92 Torr for 920 ' +
            'microns. Thousands groups apply to the smaller units.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-DEGREE-KEYBOARDS',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A letter o or ο or a small ring between a digit and F or C carries the same scale as a degree ' +
            'sign.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 19 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Look for entries such as 6oF or 6οF in a Celsius blank. Bare numbers and ordinary phrases such as ' +
            '6 of 8 are unaffected.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-WRITTEN-SCALES',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The room counts out of eight and the rating out of ten read both parts in words or digits. An ' +
            'explicit wrong denominator after the word rooms no longer earns credit.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 20 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Inspect the two floor summaries and the tourism extension rating. Compare both parts of the ' +
            'reported count with the scale printed on the form.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-NUMBER-SEPARATORS',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A minus directly after a word keeps its sign. A dash after a room label or between two clock times' +
            ' can introduce the room number or final time.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 21 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Look at answers such as Temp−29°C, Room no. –507 and time intervals ending at the reported clock ' +
            'time.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-ELAPSED-MINUTES',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The shift report and four fact blanks accept the delay of forty-five minutes in words. A stated ' +
            'delay such as 00:45 can supply elapsed minutes.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion ' +
            'of 22 or higher identifies the new check. Lower versions use the earlier check. An absent version ' +
            'is unmarked, normally an older page. A load mixing cached files cannot be dated reliably. ' +
            'Check whether the student reported how late the service ran or gave the time it started. The time ' +
            '09:45 alone cannot supply 45 minutes.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-EVERYDAY-ANSWERS',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Forms of a right answer that students write every day now count: an article inside a phrase ("reject the ' +
            'heat" for "reject heat", in both languages); an amount without its separator (22000 for 22,000); days ' +
            'for nights where a blank asks for the length of a stay; several numbers of the key written side by side ' +
            '(rooms 301/302); a reading that starts a list with a dash ("- 22 bar" is 22 bar, only a temperature can ' +
            'be below zero); and a word after a reading that begins like "to". No wrong answer of the comparison with ' +
            'the check before became right.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion of 23 or higher ' +
            'identifies the new check. The changed keys of REPORT-KEYS-REVIEWED went live with it.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-KEYS-REVIEWED',
        metric: 'structured report factualCorrect and score of the built-in scenarios',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The key of every blank was compared with what the station\'s texts, finding cards and pictures say, in ' +
            'both languages. More than a hundred blanks accept more words for the same right answer. Some answers ' +
            'that the evidence does not support no longer count (station, then the number of the blank): ' +
            'hvac-refrigeration-01 st. 2 blank 12: 3 months, not 3 to 4. 02 st. 1: blank 4, 8 °C and no longer 7 to ' +
            '9; blank 11, a bare 17. 03 st. 1 blank 12: 24 °C, not 18. 04 st. 1: blank 4, 8:00, not 9:30 or 10; blank ' +
            '10, not 40 or full. 04 st. 2 blank 23: rooms 304 to 308 or the third floor, not 301 to 303; blanks 4 and ' +
            '7 show "/8" after the gap. x1 st. 1: blanks 3 and 4, exactly 30 bar at 08:00 and 27.5 bar at 09:00; ' +
            'blank 7, dark or flaking scale left by brazing without nitrogen, for which oxide stays right. x1 st. 2 ' +
            'blank 1: exactly 920 microns. tourism-01 st. 1 blank 14: not breakfast. 03 st. 2 blank 11: theft counts ' +
            'only where the answer says that there was none. 04 st. 1 blank 7: the airport transfer invoice of 4,700, ' +
            'not the other amounts of the page; st. 2 blank 5: not 205. 05 st. 1 blank 12: 22,000, not 1,000. x1 st. ' +
            '1 blank 7: not 350.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new catalogue. The grading pane checks earlier reports again. A ' +
            'teacher\'s own copy of a scenario saved before the change keeps the key it was saved with.',
        detection: 'data.answerMatchVersion of 23 or higher in cases_info_integration_validation: the keys and that version ' +
            'of the check went live together, in a week without lessons. Compare the saved report text with the ' +
            'blanks above.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded. The raw answers are in the report text, so ' +
            'both periods can be graded again with one key.'
    }, {
        id: 'STORY-WORDS-REVIEWED',
        metric: 'what a student reads in some prompts, hints, finding cards, character lines and outcomes of the built-in ' +
            'scenarios',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A second reading of the built-in scenarios, after STORY-FACTS. Tasks, stations, clues, roles, the number ' +
            'of options and the right choice of every decision are the same. A prompt names the place where the ' +
            'picture shows the thing (hvac-refrigeration-02: the puddle is on the floor; 03: the blank fields are on ' +
            'the checklist on the wall), a hint asks for what the station shows (tourism-01: the cost difference and ' +
            'who pays it), and a text no longer says more than the evidence does. Facts that changed: ' +
            'hvac-refrigeration-01, the condenser is identified as dirty, not cleaned; 03, Sofia never saw the limits ' +
            'in writing, where she said that nobody gave her anything in writing although the email is; 04, ODU-3 has ' +
            'its power but not its communication wiring; 05, the smaller valve is a risk of hunting and bearing ' +
            'damage, not a certainty; x1, the span without clips is 4.5 m, not 3. tourism-02, the guest Wi-Fi card. ' +
            '04, the invoice becomes harder to verify after 3 October, not impossible; the lift part is ordered by ' +
            'the end of October; the contracts are for meat, wine and HVAC. 05, six parties, not six guests. 06, the ' +
            'chefs beyond the kitchen\'s capacity cook at partner restaurants, without a number that did not add up. ' +
            'x1, the breakfast attendant was moved, and the guest is still owed €46.00. The names of two stations and ' +
            'several Greek sentences read better.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms each device changes when it loads the new bundle after deployment; in the paper arms the ' +
            'boundary is the teacher\'s print date. A teacher\'s own copy of a scenario saved before the change keeps ' +
            'its texts.',
        detection: 'No event of its own: date the rows by the deploy date. No class had a lesson between STORY-FACTS and ' +
            'this change.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied.'
    }, {
        id: 'SCENE-PICTURES-REVIEWED',
        metric: 'what an AR student sees and taps at seventeen built-in stations, and with it the time to a finding and the ' +
            'first call on it; the picture of ten of them on the printed set',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Pictures and tap points were compared with the clue that they carry. Redrawn in part: Week 0, the office ' +
            '(a window beside the plant) and the counter (a velvet cushion under the stamp), as their prompts say; ' +
            'hvac-refrigeration-01, the cooler (the water is at the door) and the condenser (the dial reads 22 bar); ' +
            '02, the freezer (its door, and round tubs for the ice cream); 03, the technician\'s view (the call\'s ' +
            'transcript is on the tablet, where a phone had it) and the customer\'s view (the email is on the phone, ' +
            'the law on the desk and the call log on the wall; before, the log was on the phone, the law on the wall ' +
            'and the email on the laptop, so that prompt and picture disagreed; the neighbour\'s point is at the ' +
            'statement, no longer a heat map on the window); 05, the restaurant cooler (the needle stands at 0.5 ' +
            'bar); 06, the electrical room (the bars of the schedule show 3½ days); tourism-x1, the office (the ' +
            'whiteboard no longer shows "Refund today · voucher to the GM", the right choice of the decision that ' +
            'follows). Only points and labels moved, off the readings that they covered: 02 compressor (the oil point ' +
            'is at the glass on the crankcase), 04 outdoor and indoor units, 05 repair, 06 server room. In ' +
            'hvac-refrigeration-x1 an open point draws what its words name (the foam on tee J4 and on the flare nut, ' +
            'the dark scale on joint J7, the gap in sleeve W2); before, the screen showed a red drop, bright copper ' +
            'and a filled sleeve. The clues, their order, their calls and their words are the same.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms each device changes when it loads the new bundle after deployment; in the paper arms the ' +
            'boundary is the teacher\'s print date. A camera finds a station card printed before the change less ' +
            'surely where the picture was redrawn: print those cards again.',
        detection: 'No event of its own: date the rows by the deploy date. Compare times to a finding and first calls at ' +
            'these stations within one side of that date.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied.'
    }, {
        id: 'EDIT-LENGTH-RESTORED',
        metric: 'text_change events and possible_paste_events',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'An edit of the free answer is measured from the text that is already in the box. Before, the length ' +
            'started at 0 each time the writing page opened, so the first key in a saved or inherited answer of more ' +
            'than 50 characters was logged as a rapid addition of the whole text, with possiblePaste, and a first ' +
            'deletion was missed.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'In a session, the first text_change of a station with changeType rapid_addition whose charsAdded is ' +
            'about the length of the text that the team draft already held, with no paste behind it.',
        columns: {
            raw: 'text_change.data.possiblePaste',
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. Leave the rows that detection finds out of counts of pasted text.'
    }, {
        id: 'PAUSE-ONE-VISIT',
        metric: 'location_visit and location_duration counts, living_story_health',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A teacher\'s pause no longer splits a visit. Before, Unlock opened the same station again: a ' +
            'location_duration up to that moment and a second location_visit were logged. Now there is one visit and ' +
            'one duration, which includes the pause, as the two did together. In the role-divided arm the team\'s ' +
            'collaboration score stops at the pause and goes on afterwards from where it was, and the pause is not ' +
            'idle time; before, it started again at its first value. A lesson that closes unfinished, a change of ' +
            'team and a new lesson end the score and the clock of the one before. From 25 December 2026 the score also ' +
            'starts from its first value at each station, and a share ends its idle time at once: the trend of the first ' +
            'living_story_health after a new station or a share compares with that station\'s own figure.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Two location_visit events of one session and locationIndex with a location_duration of the same station ' +
            'right before the second, at the time of an Unlock.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied. STATION-RETURN-TIME adds the visits of a station up, so its durations compare ' +
            'across the date.'
    }, {
        id: 'REPORT-LESSON-KEPT',
        metric: 'the session that holds writing_submission and its location_consensus, and Recorder credit',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A report that becomes final after its lesson is logged in the session in which it was sent, where it ' +
            'went to whichever session was open by then. When a teammate\'s device makes the report final, the event ' +
            'carries the time of Send on the writer\'s phone, recorderSubmittedAtMs, and the credit goes by that time ' +
            'and not by the teammate\'s clock. A report sent offline is made final on the writer\'s phone once the ' +
            'server has it. When the seat may have passed to a teammate during a long silence, the report is recorded ' +
            'only if the server accepts it.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'writing_submission.data.recorderSubmittedAtMs is there only after the change, and only when a teammate ' +
            'made the report final. Before it, compare the timestamp of a writing_submission with the end of its ' +
            'session.',
        columns: {
            raw: 'writing_submission.data.recorderSubmittedAtMs',
            corrected: null,
            flag: null
        },
        notFolded: 'Source documents stay as written. REPORT-CREDIT-LESSON covers the credit in the exports.'
    }, {
        id: 'DECISION-SENDER-SEATS',
        metric: 'decision_made and decision_vote: who sends, and the consensus and votes that go with it',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'While teammates were still joining, a phone could take the team for smaller than it is and give the ' +
            'sending of the decision to another role. The sender now follows the seats that the teacher assigned. ' +
            'Agreement is measured from the suggestions that the Recorder saw at Confirm; before, one that arrived ' +
            'while the answer was on its way counted too. Every answer confirmed without a connection is kept until ' +
            'it is sent; before, only the last one was. The first vote of a student is stored with previousVote null; ' +
            'before, the missing value could keep the event off the server until the page was loaded again.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'No event of its own: date the rows by the deploy date. A decision_vote with previousVote null and ' +
            'isVoteChange false was written after the change.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied.'
    }, {
        id: 'SESSION-ONE-TEAM',
        metric: 'sessions and their events: which team, lesson and role a session belongs to',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'An analytics session closes when its student enters another lesson, moves to another team or finds the ' +
            'role taken on another device, and a session of one team is never resumed for another. Before, a moved ' +
            'student could go on in the old session, and the earlier reports in it then counted for the new team. ' +
            'Events that wait for a connection stay on the device while uploads are paused or fail; before, a ' +
            'reconnect could drop some.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Events whose teamId differs from the teamId of their session were written before the change. More ' +
            'sessions with fewer events each are to be expected after it when students move.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'SHARES-PER-WEEK',
        metric: 'teamShares and the shares that a student sees and logs (cases_info_sharing, rashomon_sharing)',
        affectedConditions: ['AR_ASYMMETRIC'],
        summary: 'What a team has shared at a station belongs to that team, story and week. Before, a phone that changed ' +
            'team or played the same story in another week showed the earlier shares as done: "Mark shared with my ' +
            'team" was already ticked and nothing was logged. A story that runs outside its own week has a sharing ' +
            'record of its own, whose name ends in _w and the week.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'teamShares documents whose id ends in _w and a number were written after the change. Before it, look for ' +
            'a second run of a story in which a role logged no share although its teammates did.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: a share that was not logged cannot be recovered.'
    }, {
        id: 'SHARE-OF-TWO-ROLES',
        metric: 'teamShares and the completeness that a teammate\'s phone logs',
        affectedConditions: ['AR_ASYMMETRIC'],
        summary: 'A student who holds two roles marks both as shared, also when one of the two is already recorded. ' +
            'Before, when a team lost its Navigator or Narrator for good in the middle of a station, the record ' +
            'refused the second share, and teammates\' phones went on without it.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Look for a rashomon_sharing event of a role that the teamShares document of its station does not hold.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'ARM-OF-OWN-TEAM',
        metric: 'the study condition of a student who changed team (sessions.condition, research_condition and the events of the session)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The study condition that a phone keeps belongs to the team it came from and goes with it. Before, a student ' +
            'moved from a team in a study condition to a class without one kept the old condition: the sessions and events ' +
            'of the new team carried it, and after a paper class the phone went on opening the paper page. A phone whose ' +
            'paper class was corrected to the app now returns to the app by itself.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A session that carries a condition while its team record has none was written before the change; the team ' +
            'record is right.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'DECISION-LOST-REPLY',
        metric: 'decision_made (one per team decision) when the connection breaks at the moment of the answer',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A team answer that was saved, but whose reply was lost on the way, is recognised by the sending phone as its ' +
            'own and logged like any other. Before, the phone took it for a teammate\'s: teamDecisions held the answer and ' +
            'no decision_made was logged for it.',
        fixCommittedUtc: '2026-12-23',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A teamDecisions document with an optionId and no decision_made for its team and decisionId was written before ' +
            'the change, or by a team whose sending phone never uploaded its events.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'REPORT-DATES-TIMES-WORDS',
        metric: 'structured report factualCorrect and score',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The check reads a date, a clock time and a short form in the usual ways of writing it. For 15 March: 15th ' +
            'March, the 15th of March, March the 15th, March 15, 15-March, Mar 15. For 15:00: 3 pm, three p.m., 3:00, ' +
            'three o\'clock, at 3, 3 in the afternoon; for 23:15 also quarter past eleven. An hour up to 11 without a.m. ' +
            'or p.m. can name the afternoon; 3 am and 3 at night are still wrong for 15:00. A span such as 2 to 3 pm is ' +
            'read as typed, so it counts only where the key itself has 3 pm (tourism-x1 st. 1 blank 4). For "was not": ' +
            'wasn\'t, also with the apostrophe that a phone types. Minus 17 is −17, and a count in words can be followed ' +
            'by ago, late or left (fourteen months ago). A hyphen between two letters reads as a space, in the key and in ' +
            'the answer (wake-up call, wake up call), and a key with the hyphen also takes the words joined (wakeup). A ' +
            'hyphen beside a digit stays a range, a minus sign or part of a code. A wording that ends in a digit ends the ' +
            'number too (joint 4 is not joint 40). "I do not know", "I am not sure" or "no idea" in the present tense, in ' +
            'either language and in every kind of blank, is left out before the check, and with it a clause that it opens ' +
            'with if, about, what, who, the and similar words, up to a full stop, a dash, a "but" or a comma that no if ' +
            'follows. Before, a word of the key inside such a clause counted in every blank ("I do not know if it is ' +
            'dirty"), and the phrase alone counted in tourism-x1 st. 1 blanks 5 and 6, whose keys take the bare "not" and ' +
            '"δεν", in tourism-02 st. 1 blank 14 ("δεν γνωρίζω") and in tourism-03 st. 2 blank 10 ("no idea"). What ' +
            'stands after "why" or after the dash still counts. At tourism-02 st. 1 blank 14, which asks for the claims ' +
            'not yet explained, only the phrase goes.',
        fixCommittedUtc: '2026-12-24',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new matcher. The grading pane checks earlier reports again.',
        detection: 'In cases_info_integration_validation with data.graded = answers, data.answerMatchVersion of 24 or higher ' +
            'identifies the new check.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded.'
    }, {
        id: 'REPORT-KEYS-EVERYDAY-ENGLISH',
        metric: 'structured report factualCorrect, openTotal and score of the built-in scenarios',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: '211 of the 273 keyed blanks also take plain wordings of the right answer that their key lacked, as a learner ' +
            'writes them: Sofia said that she "was not told", at breakfast there was "no food", the hidden cost is "the ' +
            'contract". They stand in a list of their own (accept.also), which the teacher\'s key, the printed key and ' +
            'the editor of the hub leave out. A wording that also fits the opposite or another fact of the station ' +
            'carries the words that tell them apart, or counts only where it opens or closes a clause ("it works", not ' +
            '"it works badly"). A denial can still slip through ("not lost" holds "lost"), as with every key. Two keys ' +
            'ask for something else than before: hvac-refrigeration-04 st. 1 blank 15 also takes the unions, which the ' +
            'station\'s own finding says are low; 03 st. 1 blank 1 no longer takes the month alone in Greek, which let 29 ' +
            'March stand for the day of the installation. One more wording came on 25 December 2026: the lower corner, ' +
            'for the place of the worn seal (hvac-refrigeration-01 st. 1 blank 7). From the same day the last blank of that ' +
            'form, the words of "[ ] Other", counts among the open answers (openTotal) only when its box is ticked or it is ' +
            'filled in: a complete report there could not reach full marks.',
        fixCommittedUtc: '2026-12-24',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new catalogue. The grading pane checks earlier reports again. A ' +
            'teacher\'s own copy of a scenario saved before the change keeps the key it was saved with.',
        detection: 'data.answerMatchVersion of 24 or higher in cases_info_integration_validation: the keys and that version ' +
            'of the check went live together (REPORT-DATES-TIMES-WORDS).',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded. The raw answers are in the report text, so ' +
            'both periods can be graded again with one key.'
    }, {
        id: 'CARD-UNIONS',
        metric: 'what a student reads and builds on one finding card, and the material the report then names',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'At hvac-refrigeration-04 st. 1 the finding card on low materials asks about the stock of 3/8" unions ' +
            'and has the student write that the unions must be replenished. Before, it said 3/8" pipe, of which ' +
            'the station has 18 m: the clue and the writing tip name the unions. The calls, their order and ' +
            'the right choice are the same.',
        fixCommittedUtc: '2026-12-24',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms each device changes when it loads the new bundle after deployment; in the paper arms the ' +
            'boundary is the teacher\'s print date.',
        detection: 'No event of its own: date the rows by the deploy date.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied.'
    }, {
        id: 'CARD-BRAZING-LOG',
        metric: 'what the Critic reads and shares at one station, and the joint that the report then names',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'At hvac-refrigeration-x1 st. 1 the Critic\'s record has joint J7 brazed without nitrogen and J9 with ' +
            'it. Before, it had J7 to J9 without nitrogen, while the picture, the clue and the report give J7 as ' +
            'the only dark joint and the ones beside it as clean. The terms that show a shared card are still J7 and J9.',
        fixCommittedUtc: '2026-12-24',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms each device changes when it loads the new bundle after deployment; in the paper arms the ' +
            'boundary is the teacher\'s print date.',
        detection: 'No event of its own: date the rows by the deploy date.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied.'
    }, {
        id: 'STORY-WORDS-FEEDBACK',
        metric: 'what a student reads in one outcome of a decision and in two guide lines of the built-in scenarios',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'hvac-refrigeration-03: the outcome of blaming the technician alone says that the next customer gets a unit ' +
            'that is too small, as in the rest of the story; before, it said oversized. tourism-x1: the Critic\'s guide ' +
            'line at st. 1 asks what the hotel must do about the €46, and the Recorder\'s at st. 2 what was booked, how ' +
            'early and what nobody planned; before, they asked for reasons and a name that the two cards do not hold. The ' +
            'options, their order and the right choice are the same.',
        fixCommittedUtc: '2026-12-24',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms each device changes when it loads the new bundle after deployment; in the paper arms the ' +
            'boundary is the teacher\'s print date. A teacher\'s own copy of a scenario saved before the change keeps ' +
            'its texts.',
        detection: 'No event of its own: date the rows by the deploy date.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied.'
    }, {
        id: 'STORY-WORDS-TRADE',
        metric: 'what the Critic and the Narrator read at two stations, two outcomes of one decision, and the wording of a ' +
            'few findings, words and lines between stations',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'hvac-refrigeration-04 st. 2: the Critic\'s record has rooms 201 to 204 star-wired, not chained, and the star ' +
            'wiring loses communication. Before, it had them the other way round, while the makers of these units ask for a chain. ' +
            '04 st. 1: ODU-2 cannot start up before the electrical work is complete; before, it could not be pressure-tested. ' +
            '03 st. 2: Article 534 is of the Civil Code; before, of the Consumer Protection Law. 06 st. 2: the main power feeds ' +
            'stay overhead; before, the high-voltage feeds. tourism-05, the last decision: the right answer gives the journalist ' +
            'the interview she asked for, and the cheapest one moves her with no interview and no care; before, any move of ' +
            'hers was said to bring a bad article, although the right answer moves her too. At st. 2 more complaints, not one, can ' +
            'take the rating below 4.5. The terms that showed a shared card still show it. The questions, the options and ' +
            'the right choices are the same. The other changes are of spelling and of names in Greek.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms each device changes when it loads the new bundle after deployment; in the paper arms the ' +
            'boundary is the teacher\'s print date. A teacher\'s own copy of a scenario saved before the change keeps ' +
            'its texts.',
        detection: 'No event of its own: date the rows by the deploy date.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied.'
    }, {
        id: 'NEW-WEEK-ROLE',
        metric: 'the role on sessions and events, and the week\'s roleRotationHistory record, in the first lesson of a new week',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A phone opened in a running lesson with the role of an earlier week is asked for the week\'s own role before ' +
            'the lesson opens. Before, it entered on the old role and lost it a moment later: the student worked with no ' +
            'role, any teammate could send the report, and the week had no role record. A class moved to the next week ' +
            'before the bell also took the role from a student who came back from the AR view.',
        fixCommittedUtc: '2026-12-24',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A session of a team with no roleRotationHistory record for its week, or events of one session that carry a ' +
            'role at first and none after, were written before the change.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'RELOAD-KEEPS-STATION',
        metric: 'location_visit and location_duration after a page reload',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A reload opens the station the student is at. Before, on a phone that had come back from the AR ' +
            'view, it opened the station of that return again: one visit more to the earlier station, and its ' +
            'time and events on the wrong station until the student moved on.',
        fixCommittedUtc: '2026-12-24',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'In one session, a visit to an earlier station right after a page load, without a navigation event to ' +
            'it, was written before the change or by a student who went back.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'STORY-TOTAL-TIME',
        metric: 'totalTimeSeconds of the scenario_completion event',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The time counts from the opening of the story in the lesson to its end, across the pages the phone ' +
            'loads on the way. Before, every return from the AR view and every reload started it again, so it ' +
            'held only the time since the last one.',
        fixCommittedUtc: '2026-12-24',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A totalTimeSeconds below the sum of the location_duration events of the same session and story was ' +
            'written before the change. No export column reads the field; the event keeps it.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'TILT-CHROME-152',
        metric: 'the seconds the motion sensors turned the 3D room (tilt_s of ar_camera_time) on Android phones with Chrome 152 or later',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Chrome 152 brought the question for motion access that only iPhones had. The camera view took such a phone ' +
            'for an iPhone: its 3D room stood still, with no hint to tilt the phone, until the student tapped "Tap to see in ' +
            '3D". The room now turns from the start wherever the sensors are allowed, as on earlier versions of Chrome.',
        fixCommittedUtc: '2026-12-24',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment. The start is each phone\'s own ' +
            'update to Chrome 152.',
        detection: 'Before the change, a visit on such a phone with tapped_3d false has room time and no tilt time.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'DEMO-EXIT-TAB',
        metric: 'the phase times of a station (phase_complete, location_phase_summary) opened in a tab that had shown the demo',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Exit now takes the demo\'s own records out of the tab. Before, when Exit was pressed in the AR view, the tab ' +
            'kept the demo\'s phase clock and session record. A real lesson that opened the same station of the same story in that tab ' +
            'soon after went on from the demo\'s clock.',
        fixCommittedUtc: '2026-12-24',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A station whose first phase starts more than a second before its session does. The phase log is in ' +
            'whole seconds, so an ordinary first station can start up to a second before its session.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'ARM-AFTER-END',
        metric: 'sessions.condition (and conditionSetAt) of a lesson that has ended',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A finished session keeps the arm it was played in. Before, a change of the class\'s arm between two lessons ' +
            'also put the new arm on the last session of every phone whose page was still open.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A session whose conditionSetAt is later than its endTime. Its events carry the arm it was played in.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Stored sessions stay as recorded.'
    }, {
        id: 'ARM-ON-REOPEN',
        metric: 'the briefing a student sees after the AR view or a reload (content_type, condition and visibility of ' +
            'station_content_delivered), and the end, last activity and progress on the session record',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC'],
        summary: 'A scene that opens again, after the AR view or a reload, opens with the arm of its team. Before, it mostly ' +
            'opened without one: an AR_SYMMETRIC student saw the role-divided page with the share button, the station row ' +
            'said not_assigned, and the session record took no more updates until the next AR view, so its end and last ' +
            'activity are too early. The events themselves kept coming, and the arm on the session record is right.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'station_content_delivered with condition not_assigned after an earlier one of the same session that carries an ' +
            'arm. (With no such earlier row, the class got its arm in the middle of the lesson.) In an ' +
            'AR_SYMMETRIC session such a row with content_type role-specific is a divided page the student was shown. ' +
            'For the end of such a session take its last event.',
        columns: {
            raw: null,
            corrected: null,
            flag: 'station_content_delivered.data.condition'
        },
        notFolded: 'No correction is applied to stored records. The arm on the session record holds for all its stations.'
    }, {
        id: 'CONSENT-CLOCKS',
        metric: 'the times of a story, a station and its phases for a student who gave consent in the middle of a lesson',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The clocks now start at the consent. Before, they went on from the time when the student was not in the research, so the ' +
            'first phase_complete, location_phase_summary, task_phase_time and location_duration after the consent, and ' +
            'scenario_completion, held the minutes from before it.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A station whose first phase starts more than a second before its session does, or a duration more than a second ' +
            'longer than the time since the participant\'s first event of the lesson. Times are in whole seconds, so an ordinary ' +
            'first station can stand up to a second before.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'REPORT-KEYS-CARD-WORDS',
        metric: 'structured report factualCorrect and score of the built-in scenarios',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: '23 keyed blanks of seven built-in scenarios also take an answer that the station itself states, in the words of its role ' +
            'cards, its word list or its points, and that their key lacked: the shift handover paper that "went to the wrong ' +
            'mailbox" (tourism-02 st. 2), the "Junior Suite" beside 601 (tourism-01 st. 2), "too much current" for the overload ' +
            'code (hvac-refrigeration-02 st. 2). One answer lost its mark: "clearance" alone for the installation records ' +
            '(hvac-refrigeration-03 st. 2), which also took the 20 cm left after the wall was built.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new catalogue. The grading pane checks earlier reports again. A ' +
            'teacher\'s own copy of a scenario saved before the change keeps the key it was saved with.',
        detection: 'data.answerMatchVersion of 25 or higher in cases_info_integration_validation: the keys and that version ' +
            'of the check go live together.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded. The raw answers are in the report text, so ' +
            'both periods can be graded again with one key.'
    }, {
        id: 'REPORT-USES-CARDS',
        metric: 'integrationMatched, openEarned and score of the structured reports, the score of the free-text reports of ' +
            'hvac-refrigeration-05 and hvac-refrigeration-06, and the collaboration score that takes them in',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The check whether a report uses the information of each role card reads the card\'s fact in every form in which ' +
            'students write it: "8 minutes" for 8-minute, "6 °C" for 6°C, "9:15 am" for 09:15, "4700" for €4,700, "TES 12" for ' +
            'TES-12, and a right 6 in a blank that prints °C. Before, the fact had to stand letter for letter, and 175 of 258 ' +
            'sample sentences counted (now 251), so the figure was too low. What no longer counts is a piece of a number or of a ' +
            'time (the 000 of €15,000 for €168,000), the date and the names at the head and foot of a form, and a name in the ' +
            'card\'s sentence on what it does not show.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle.',
        detection: 'data.answerMatchVersion of 25 or higher in cases_info_integration_validation. Before, the free-text reports ' +
            'carried no version.',
        columns: {
            raw: 'cases_info_integration_validation.data.integrationMatched',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored scores and teacher grades stay as recorded. The raw answers are in the report text, so both periods ' +
            'can be checked again with one rule.'
    }, {
        id: 'SEAT-TEAM-OFFLINE',
        metric: 'who writes the report and sends the team\'s answer after the whole team was without internet, or after a ' +
            'change of language on the report\'s page (recorder_seat_handover, the report\'s submitting role, ' +
            'decision_made.submittedByRole)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'When a team lost the internet for 90 seconds or longer, or the database had reached its daily limit, ' +
            'the first teammate back took the Recorder\'s seat at once, because the Recorder\'s check-ins were still on ' +
            'the way. The Recorder, who had been there all the time, could only watch for the rest of the station, and ' +
            'an answer they had confirmed meanwhile was dropped. Now a phone that was out of touch for 30 seconds or ' +
            'longer waits 90 seconds from its return before it takes the seat. A phone whose language was changed on the ' +
            'report\'s page no longer watched the seat, so its student never took it, and the next teammate in the order ' +
            'did, 15 seconds later. Now it goes on watching.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A recorder_seat_handover in a team whose Recorder has events with a timestamp inside ' +
            'the quiet_seconds before it, more than 30 seconds after they began: the Recorder was at work and out of touch. ' +
            'Check-ins are 30 seconds apart, so events in the first 30 seconds are also there when the Recorder has just left.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the reports and answers are the team\'s own, sent by the teammate named.'
    }, {
        id: 'SEAT-CHECK-IN-40',
        metric: 'when the Recorder\'s seat passes after the Recorder\'s phone has died or gone dark (recorder_seat_handover)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The Recorder\'s phone checks in with the database every 40 seconds, before every 30, because each check-in ' +
            'counts against the daily limit. The seat passes as before when 90 seconds have gone by since the last ' +
            'check-in, so after a phone has died it passes up to 10 seconds sooner, and about 5 on average. A teammate\'s ' +
            'phone that was out of touch for 20 seconds, before for 30, counts the 90 seconds from its return.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Not from the stored rows: quiet_seconds holds the time since the last check-in, 90 or a little more, ' +
            'as before.',
        columns: { raw: null, corrected: null, flag: null },
        notFolded: 'No stored row changes. The event keeps its name and its fields.'
    }, {
        id: 'DECISION-PAGE-LEFT',
        metric: 'decision_made and the Recorder\'s decision_vote when the Recorder leaves the page right after Confirm',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'On a slow connection a Recorder who pressed Confirm and left the page, or loaded it again, before the reply ' +
            'came had the team\'s answer saved in teamDecisions, and no decision_made was logged for it: the next page took ' +
            'the answer for a teammate\'s. The next page now knows it by the time of the Confirm and logs it, with the ' +
            'measures as of the Confirm.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'As for DECISION-LOST-REPLY: a teamDecisions document with an optionId and no decision_made for its team and ' +
            'decisionId. From this change on its updatedAt is the time of the Confirm.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'ARM-CHANGE-REDRAWS',
        metric: 'the briefing a student reads after the teacher changes the arm of a class in the middle of a lesson',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A station that is open when the arm of the class changes is drawn again in the new arm, and logs one more ' +
            'station_content_delivered. The same when the Information setting of a class with no arm changes. ' +
            'Before, it stayed as it was until the next station: after a change to AR_SYMMETRIC the ' +
            'student went on with the role-divided page while the records carried AR_SYMMETRIC. The same held for a phone that came ' +
            'back from the AR view after the change. A phone in the AR view now goes back to the station; before, it kept the ' +
            'clues of the old arm there, and its events carried that arm.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A condition_changed event after a location_visit, to AR_SYMMETRIC or from it to AR_ASYMMETRIC, with no ' +
            'station_content_delivered of the new arm before the next location_visit of the session. A change before the first ' +
            'station, or from no arm to AR_ASYMMETRIC, leaves the page as it is, before and after.',
        columns: {
            raw: null,
            corrected: null,
            flag: 'condition_changed'
        },
        notFolded: 'Stored events stay as recorded: the briefing on the screen is the one of the last station_content_delivered.'
    }, {
        id: 'CRITIC-KEEPS-ROLE',
        metric: 'what a Critic saw and logged after the team of three lost a member in the middle of a lesson',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The Critic keeps the role. Before, when the teacher took a teammate off a team of three, the Critic at a station had ' +
            'no role until the page was opened again: the next station showed no role card and logged no station_content_delivered, ' +
            'and the form of the team\'s report was open for the Critic beside the Recorder\'s.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A location_visit with no station_content_delivered at the same station, in a session with the role critic of a team ' +
            'that has come down to two students.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Stored events stay as recorded. The session record and the team\'s claim record kept the role.'
    }, {
        id: 'ANSWER-OUTSIDE-LESSON',
        metric: 'analysis_main (one row per student, the questionnaire scores and changes, teacher_id, class_id, attendance, ' +
            'arm_check, never_joined_class), class_id of the questionnaire tables, the T2 and T3 means of manipulation_check, and ' +
            'duplicate_wave_count and duplicate_wave_rank in questionnaires.csv',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A signed-in student who answers a questionnaire outside a live lesson leaves an answer that names no teacher: ' +
            'every student on paper, and a pre-test given before the first lesson. The admin\'s analysis_main gave such a ' +
            'student a second row that held the scores alone and read never_joined_class TRUE. The answer now joins the one ' +
            'teacher whose answers, sessions, teams or paper log hold the student code, and a class_id left blank or typed in ' +
            'words takes the one class that lists it. In questionnaires.csv, which keeps every answer as it was given, a pre-test ' +
            'filled in at home and again in class read duplicate_wave_count 1 twice; it now reads 2, with ranks 1 and 2.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including answers from earlier weeks.',
        detection: 'In an earlier analysis_main the same student_id stands in two rows, one of them with no teacher_id. A code ' +
            'that two teachers hold, or none, keeps its row without a teacher. In an earlier questionnaires.csv the same ' +
            'student_id and timepoint stand in two rows that both read duplicate_wave_count 1.',
        columns: {
            raw: 'questionnaires.student_id',
            corrected: 'analysis_main.teacher_id, analysis_main.class_id',
            flag: null
        },
        notFolded: 'Source documents stay as written, and only an admin can read an answer that names no teacher. Re-export ' +
            'earlier periods for comparisons.'
    }, {
        id: 'TRAINING-OUTSIDE-LESSON',
        metric: 'analysis_main (one row per student, never_joined_class) and the rows of manipulation_check',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The waiting room offers the training mission before the teacher starts the lesson. A device that has joined no ' +
            'lesson yet writes that session with no teacher. The admin\'s analysis_main gave such a student a second row with no ' +
            'teacher_id, never_joined_class TRUE and an attendance_rate of 1, and manipulation_check gave the team one more row, for ' +
            'week 0, without its self-report means. The session now joins the one teacher whose answers, sessions, teams or paper log ' +
            'hold the student code. It adds nothing to the student\'s averages, attendance or arm, and no row to ' +
            'manipulation_check.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including sessions from earlier weeks.',
        detection: 'In an earlier analysis_main the same student_id stands in two rows, one of them with no teacher_id and with ' +
            'sessions_attended above 0. In an earlier manipulation_check, a row of week 0 with t2_responses and t3_responses 0 beside ' +
            'other rows of the same team_id that have some. A code that two teachers hold, or none, keeps its row.',
        columns: {
            raw: null,
            corrected: 'analysis_main.teacher_id',
            flag: null
        },
        notFolded: 'The session keeps its own rows in the session, station and longitudinal tables, and only an admin can read it. ' +
            'Re-export earlier periods for comparisons.'
    }, {
        id: 'ARM-CHECK-TWO-ARMS',
        metric: 'arm_check in analysis_main',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A student whose lessons were played in more than one of the four arms, as when the teacher changes the arm of the ' +
            'class between two lessons, reads mismatch. Before, only the newest arm was compared with the arm pinned on the ' +
            'class, so such a row read match (or unknown in a class with no pin), though its averages take in the lessons of ' +
            'both arms. Sessions outside a lesson and sessions with no arm do not count.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including earlier weeks.',
        detection: 'In analysis_longitudinal, a student_id of one teacher with two different arms in condition. In an earlier ' +
            'analysis_main the row of that student can read match.',
        columns: {
            raw: 'analysis_longitudinal.condition',
            corrected: 'analysis_main.arm_check',
            flag: null
        },
        notFolded: 'The row stays, with the newest arm in condition and averages over all the lessons. For such a student use ' +
            'analysis_longitudinal, which has a row per session with its own condition.'
    }, {
        id: 'CHANGE-SCORE-DECIMALS',
        metric: 'sflcas_change, wtc_change, sflcas_change_delayed, wtc_change_delayed in analysis_main',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A change score is the later mean minus the T1 mean, with the three decimals of the means. Before, it was ' +
            'rounded to two, and the mean of the eight anxiety items moves in steps of 0.125: a rise of 0.125 read 0.13 and ' +
            'a fall of 0.125 read -0.12, so every second possible anxiety change stood 0.005 too high. The WTC changes, in ' +
            'steps of 0.1, were right.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including earlier answers.',
        detection: 'In an earlier analysis_main, sflcas_change differs from sflcas_total_post minus sflcas_total by 0.005; the ' +
            'same for sflcas_change_delayed with sflcas_total_delayed.',
        columns: {
            raw: 'analysis_main.sflcas_total, analysis_main.sflcas_total_post, analysis_main.sflcas_total_delayed',
            corrected: 'analysis_main.sflcas_change, analysis_main.sflcas_change_delayed',
            flag: null
        },
        notFolded: 'The answers and the means were right. Re-export, or subtract the means.'
    }, {
        id: 'EARLY-SEAT-JOINED',
        metric: 'never_joined_class in analysis_main',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A student who took a seat in a team before the S### was reserved (consent given later in the lesson, or a slow ' +
            'network) stays in the team record under a provisional code. never_joined_class read TRUE for such a student, as ' +
            'for one no class lists. The export now follows the reservation from the provisional code to the S###, so the ' +
            'flag reads FALSE. When the reservations cannot be read, the flag is empty.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including earlier weeks.',
        detection: 'In an earlier analysis_main, never_joined_class is TRUE on a row whose sessions name a team that exists.',
        columns: {
            raw: null,
            corrected: 'analysis_main.never_joined_class',
            flag: null
        },
        notFolded: 'The team record keeps the provisional code. No other column changes.'
    }, {
        id: 'SEATS-FOLLOW-LIST',
        metric: 'the pieces of the story, the clues and the shares of a student with a pair of roles, in a team that has lost a student ' +
            'for good',
        affectedConditions: ['AR_ASYMMETRIC', 'not_assigned'],
        summary: 'A team that has lost a student gives its roles out as the smaller team does: in a team of three the Navigator is ' +
            'also the Narrator, and in a team of two the Recorder is also the Critic. The card, the clues of the scene and \'Mark ' +
            'shared\' now hold both roles. Before, they counted the size the team was formed with: the student saw one of the two ' +
            'pieces, nobody on the team could reach the other, and its share was missing, while the role history credited both.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A roleRotationHistory record whose teamSize is smaller than the maxSize of the team, with one half of a pair in ' +
            'roles and the other half in nobody\'s shares.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Stored shares and events stay as recorded. The shares of such a team before the change are one or two roles short.'
    }, {
        id: 'KIOSK-NAME-ACCENTS',
        metric: 'paper_micro_surveys.student_id and the P_ code of kiosk questionnaires (paperStudentId of signed-in paper students too)',
        affectedConditions: ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The kiosk code is made from the class and the name a student types. It ignored capitals and spaces but not ' +
            'accents, and Greek capitals carry none: a student who typed the name in capitals at one station and in small ' +
            'letters at the next stood in the data as two participants. Accents are ignored too now, in the name and in the class. ' +
            'Of the class only letters and digits count, and the Greek and Latin capitals that look the same are one letter: "P 7" ' +
            'and "P7" gave two codes. The exports find the class of a typed name in the same way. Before, a class whose name holds ' +
            'a space was never found, and its stations had the id paper_W#_S# of an unmapped class.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment. A device keeps a code it has given.',
        detection: 'Before the change, two P_ codes of one class that answer different stations of the same week and never the same one.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Stored codes stay as recorded. A name typed with an accent gives another code than before the change on a ' +
            'device that had not met it.'
    }, {
        id: 'REVISION-NOT-RECORDED',
        metric: 'sessions and events of a student who has finished every week of the track',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'After the last week the app opens in review mode, whose banner says that nothing is recorded. A story opened ' +
            'there started a learning session all the same, with its station, scene and writing events. It starts none now, in ' +
            'the app and in the AR view.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Before the change, sessions of a participant that start after the end of the class\'s last lesson, in a story ' +
            'the team had not played (the training or a library story).',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Stored sessions and events stay as recorded. Leave these sessions out of counts of lessons and time on task.'
    }, {
        id: 'OWN-CLOCK-AFTER-AR',
        metric: 'session_timer_started events of a phone that plays with no lesson open',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A phone that plays with no lesson open (the training mission before the teacher\'s Start) counts its own 45 ' +
            'minutes. That clock began again at every return from the AR view and logged session_timer_started each time. It ' +
            'goes on now, so the event marks a real start. A lesson that a teacher started keeps the class clock, as before.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Before the change, a session_timer_started that follows an ar_view_opened of the same session.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Stored events stay as recorded. Count the first session_timer_started of a session only.'
    }, {
        id: 'LESSON-END-RIGHT-CLOCK',
        metric: 'reports handed in by the end of the lesson, station and session times of lessons with a wrong clock',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A wrong clock no longer ends a running lesson. A second computer of the teacher whose clock was ahead by more ' +
            'than the time left locked the lesson as over when its hub or live page opened, and every phone handed in its ' +
            'report as it stood. A phone whose clock was behind and was put right in the lesson did the same for its team. ' +
            'Both go on to the lesson\'s own end now.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Before the change, a report or a last event of a lesson with a server time (savedAt) well before ' +
            'liveStartTimeMs + durationMs of its classSessions record, though that record has lockedReason time-expired. ' +
            'For a phone put right in the lesson the record shows nothing: its event timestamps jump forward between two events.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Stored reports and events stay as recorded. Read such a lesson as cut short.'
    }, {
        id: 'SHARED-DEVICE-ACCOUNT',
        metric: 'consentRecords, sessions and events of students on a shared phone or computer; stage times in events',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A student who signs in after a guest on the same device is asked for their own consent; before, the guest\'s ' +
            'refusal was taken for theirs and written to their account, and no rows of theirs were collected. The stage and ' +
            'seat clocks of a tab start anew at a log out; before, the next student in the tab went on with the clock of the one ' +
            'before, so their first stage counted time from before they signed in. A student page left open closes when another ' +
            'account signs in in the browser; before, it went on and logged under the new account, a teacher\'s included.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Before the change: a declined consentRecords row of a student who does not remember refusing (ask them; the ' +
            'data does not tell it from a real refusal); a stage time longer than the time since the student\'s session began; ' +
            'sessions or events whose userId is a teacher\'s.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Stored rows stay as recorded. A refusal taken over from a guest stays on the account until the student ' +
            'consents on a device.'
    }, {
        id: 'LESSON-SAYS-WEEK',
        metric: 'the role on sessions and events, and the roleRotationHistory record it is held in, of a student who joins a lesson ' +
            'around a change of the class\'s week',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A lesson\'s record (classSessions.week) says the class week at Start, and every phone takes the lesson\'s roles ' +
            'from that week. Before, each phone went by the class week it knew: one that joined after the teacher had moved ' +
            'the class on, or had the lesson before the new week, held its role in another week\'s record than its ' +
            'teammates, and a team could have the same role twice. The week also holds through a pause: before, a class moved ' +
            'on in a pause took the role from every phone, and an End there handed the reports in with no role.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'A lesson has the week once the teacher\'s page and the students\' devices have loaded the new bundle after ' +
            'deployment.',
        detection: 'A classSessions row with a week was started after the change. Before it: two sessions of one team and one ' +
            'classSessionId with the same role and different students.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied to stored records.'
    }, {
        id: 'SURVEY-REFUSAL-DEVICE',
        metric: 'paper_micro_surveys and questionnaires answered on a device with a refusal on it',
        affectedConditions: ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The paper survey page starts no survey on the phone of a student who declined or withdrew in the app, and ' +
            'answers kept there offline are not sent after a withdrawal; before, it recorded both. The questionnaire kiosk of a ' +
            'signed-in teacher stays open when a guest or another student left a refusal on the computer; before, it showed ' +
            'every student that a withdrawal is recorded and took no answer.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Nothing in the data marks it. Before the change, a class with paper micro-surveys and no questionnaires of ' +
            'the same week may have met the closed kiosk: ask the teacher.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Stored rows stay as recorded. The code a kiosk makes from a typed name is not linked to the account, so an ' +
            'answer a student who refused gave on the teacher\'s device is not found by it.'
    }, {
        id: 'STATION-TIME-NEW-TEAM',
        metric: 'location_duration events and stations.station_duration_sec of a student moved to another team in a lesson',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The station\'s clock starts anew when the student leaves a team. Before, the first station with the new ' +
            'team also held the minutes with the old one, or the new team\'s session got a row for the station at which the ' +
            'student had left the old team.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Before the change, in a session whose participant has another session of the same scenario with another ' +
            'teamId on the same day: a location_duration longer than the time since the session began.',
        columns: {
            raw: 'station_duration_sec',
            corrected: null,
            flag: null
        },
        notFolded: 'Stored events stay as recorded. Take the time since the session\'s start as the most such a station can have.'
    }, {
        id: 'GRADEBOOK-CUT-LESSON',
        metric: 'Completion %, Writing Score, Engagement Score and Final Grade (1-20) in student-grades-<date>.csv, and the ' +
            'same figures on the dashboard',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The dashboard reads the newest 500 sessions, which can begin part way through a lesson, or through those ' +
            'of classes that worked at the same time. Such a lesson is left out of the calculated figures now; before, a station whose report was in an earlier session of the lesson ' +
            'counted as not done, so the teams of one class had a lower completion and grade. A team with no other lesson ' +
            'in the window is in the file only with the grade its teacher gave by hand, its calculated figures empty.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the dashboard reloads and the teacher exports again.',
        detection: 'A gradebook whose Sessions column adds up to 500 before the change: the class with the oldest lesson in ' +
            'it has the lower figures. After the change the column adds up to less than 500.',
        columns: {
            raw: 'Sessions, Submissions, Completion %, Writing Score, Engagement Score, Final Grade (1-20)',
            corrected: null,
            flag: null
        },
        notFolded: 'Stored sessions and events, saved teacher marks and the research tables are unchanged.'
    }, {
        id: 'OWN-STORY-REPORTS',
        metric: 'Completion, Team Progress and the calculated grade on the dashboard and in the gradebook CSV, for a story ' +
            'that a teacher wrote',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A story counts the reports that it asks for. A story from the hub\'s wizard has one, at its last station; ' +
            'before, two were expected, so a team that had sent everything stood at 50% and lost 4 of the 20 points of ' +
            'the calculated grade. The ready stories ask for two and read as before.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the hub reloads and the teacher exports again.',
        detection: 'A session whose scenarioId begins with custom-. In an earlier gradebook its team has at most 50 in ' +
            'Completion % when it played no other story.',
        columns: {
            raw: 'Completion %, Final Grade (1-20)',
            corrected: null,
            flag: null
        },
        notFolded: 'A story that the teacher has deleted, and the dashboard opened outside the hub, still count two reports ' +
            'a story (until STORY-REPORTS-RECORDED). Saved events, teacher marks and research outcome tables stay as recorded.'
    }, {
        id: 'RESEARCH-COLUMNS-FILLED',
        metric: 'rashomon_sharing.session_number, analysis_longitudinal.class_id on paper-only rows, and ' +
            'paper_progress.writing_grade',
        affectedConditions: ['AR_ASYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Three columns of the research tables hold what was empty or missing. A share logged without its week takes ' +
            'the week of its session; before, session_number was empty. The row of a week that only the paper stations\' ' +
            'short questionnaire recorded carries the C## of the class in the station id; before, class_id was empty on ' +
            'every such row. The researcher\'s paper_progress ends with the writing grade as the teacher typed it, as the ' +
            'hub\'s export already did; before, it had no such column. A week read from a scenario id counts only from 1 to ' +
            '52, in learning_analytics and session_log too: the time that ends the id of a teacher\'s own story is no week.',
        fixCommittedUtc: '2026-12-25',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including data from earlier weeks.',
        detection: 'In an earlier export: a rashomon_sharing row with an empty session_number, an analysis_longitudinal row ' +
            'of a P_ code with an empty class_id, or a paper_progress file that ends with station2_done. A session_number ' +
            'above 52 is the time in a story\'s id.',
        columns: {
            raw: null,
            corrected: 'rashomon_sharing.session_number, analysis_longitudinal.class_id, paper_progress.writing_grade',
            flag: null
        },
        notFolded: 'Stored rows stay as recorded; export again for the filled columns. session_number stays empty when the ' +
            'session names no week either, and class_id when no class fits the typed name or the week\'s surveys name two.'
    }, {
        id: 'STORY-FACTS-LAW',
        metric: 'what students read in fourteen built-in scenarios, and factualCorrect, integrationMatched and score ' +
            'of the structured reports of eight of them',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The built-in stories tell the facts of the trade and of the law as they are, and their numbers agree ' +
            'inside each story. hvac-refrigeration-01: the gasket and the defrost timer both let the ice come ' +
            'back; before, only the gasket. hvac-refrigeration-02: everything thawed in one long failure; before, ' +
            'it had partly frozen again. hvac-refrigeration-03: the articles of the Civil Code are 535A and 542; ' +
            'before, 534 and 540; the company corrects the refrigerant charge for free. hvac-refrigeration-04: ' +
            'the nitrogen pressure test is 38 bar for 24 hours, with the open branches capped; before, 28 bar; ' +
            'the kinked pipe is cut out, the water in the tray comes from a drain test, and the temporary breaker ' +
            'is removed. hvac-refrigeration-05: a valve that is too small cools too little; before, it made the ' +
            'system hunt; the compressor is off during the repair, the fish is at +8 °C and not +12 °C, and the ' +
            'option to wait for the correct valve no longer names Monday; +7 °C is the limit of the restaurant\'s ' +
            'own food-safety plan, €5,000 for a false report is a term of the contract, and after a second ' +
            'serious violation the restaurant may close until it is put right; before, all three were told as ' +
            'fixed rules, with 12 months and 3 to 5 days. hvac-refrigeration-06: the route without water near the ' +
            'switchboard is called the safest, and the protected crossing has its conditions. tourism-01: a room ' +
            'under repair cannot be freed by an override, and the Greek names both allergens, crustaceans and ' +
            'molluscs. tourism-02: the 30% is a cut in the staffing budget. tourism-03: no camera films the ' +
            'bedroom corridor or the pool. tourism-04: the power goes off at once under the leak, and no law sets ' +
            'two weeks\' notice or an operating licence. tourism-05: the law asks for accommodation of the same ' +
            'category in the same area, the transfer and any price difference paid, with a fine of up to €5,000, ' +
            'and the limit of 1 km is a term of the journalist\'s booking; before, the story had 12 and 14 hours ' +
            'of legal notice, €5,000 for each guest, €15,000 for a late notice and the policy of a real booking ' +
            'site. tourism-06: the private dining room is for a food journalist and not a guide\'s inspector, the ' +
            'municipality gives the sound permit, and the plan has five gas stations; before, six. tourism-x1: ' +
            'four attendants cleaned 18 rooms each instead of 12; before, 17 instead of 13. week0-ministry-01: ' +
            'the Greek word for the clipboard. Word lists: hunting, superheat, airflow, escalation and night ' +
            'auditor have new definitions, liquid slugging and two terms of hvac-refrigeration-06 a new Greek ' +
            'word, and the words of the Tourism stories real examples. The keys follow: hvac-refrigeration-02 st. ' +
            '1 blank 8 also takes the alarm, and blank 20 no second freezing; hvac-refrigeration-04 st. 1 blank 2 ' +
            'takes 38 bar and not 28; tourism-01 st. 1 blanks 6 and 17 also take the names of the two allergens, ' +
            'st. 2 blank 8 takes no room 504, and blank 10 also the honest reason; tourism-03 st. 1 blanks 6 to 9 ' +
            'take no 08:00 and no 17:00, and st. 2 blanks 3 to 6 the new camera\'s time; tourism-04 st. 2 blank 6 ' +
            'also takes the certificate, and blank 8 only the witness statement; tourism-05 st. 1 blank 9, now ' +
            '"What the law asks the hotel to do", takes the category, the area, the transfer, the price ' +
            'difference and the fine, and no notice in hours; st. 2 blank 7, now "Fact about insurance or booking ' +
            'terms", takes no notice; blank 5 also takes the booking terms in Greek; tourism-06 st. 1 blank 5 ' +
            'also takes the two allergens and blank 7 only the ten chefs or the €25,000, st. 2 blanks 3 to 6 no ' +
            'name of a guest of honour, blanks 8 to 11 the municipality, blank 12 no six stations and blank 13 ' +
            'only the insurance or its cost; tourism-x1 st. 2 blank 5 takes 18 and not 17. Where a role\'s card ' +
            'changed, the terms that show the card in a report changed with it. The right choices are the same; ' +
            'the wording of one option changed in hvac-refrigeration-05 and in tourism-06.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms each device changes when it loads the new bundle after deployment; in the paper arms the ' +
            'boundary is the teacher\'s print date. The grading pane checks earlier reports again with the new keys. A ' +
            'teacher\'s own copy of a scenario saved before the change keeps its texts and its keys.',
        detection: 'data.answerMatchVersion of 26 or higher in cases_info_integration_validation: the texts, the keys and that ' +
            'version of the check go live together. For the paper arms, the print date.',
        columns: {
            raw: 'cases_info_integration_validation.data.factualCorrect, cases_info_integration_validation.data.integrationMatched',
            corrected: null,
            flag: 'cases_info_integration_validation.data.answerMatchVersion'
        },
        notFolded: 'Stored validation scores and teacher grades stay as recorded. A report written from the earlier cards is ' +
            'right for the text its team had, so check it with the earlier key.'
    }, {
        id: 'TEAM-REPORT-STAYS',
        metric: 'Submissions, Completion %, Writing Score and Final Grade (1-20) in student-grades-<date>, and the report ' +
            'columns of the research tables (written_output_text, word_count, the vocabulary columns)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A report that a team handed in stays with the team when the student whose phone sent it has their data ' +
            'deleted, from the request on. Before, the report left Grading and the gradebook with that student, so the ' +
            'marks of the teammates fell, and it left the research tables when the phone of one student had sent the ' +
            'report of another. Now it stays in the gradebook, and in the row of the teammate who wrote it. The report ' +
            'of a student whose own data was deleted is in no row of the research tables, as before.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies to requests processed after the daily job is updated. A report that a finished deletion had ' +
            'already removed does not come back.',
        detection: 'In an earlier gradebook: a team with fewer reports in Submissions than in the export before a deletion request.',
        columns: {
            raw: 'Submissions, Completion %, Writing Score, Final Grade (1-20), written_output_text, word_count',
            corrected: null,
            flag: null
        },
        notFolded: 'The Engagement Score, and its part of the final grade, are counted from the students who remain.'
    }, {
        id: 'PAPER-ANSWERS-ERASED',
        metric: 'The rows of a student in paper_micro_surveys, questionnaires and analysis_main under a P_ code',
        affectedConditions: ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'],
        summary: 'What a student of a paper class answered at the shared computer can be deleted: together with their own ' +
            'request, when they also signed in and typed the same name and class in a questionnaire, or at the request of ' +
            'their teacher in the hub. The rows leave the research files from the day after the request. Before, they ' +
            'stayed. A signed-in student of a paper class can now withdraw in the app as well, on their profile.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies to requests processed after the daily job and the site are updated. Earlier requests of ' +
            'signed-in students did not take the answers at the shared computer with them.',
        detection: 'A P_ code that an earlier export holds and a later one does not.',
        columns: { raw: 'student_id (P_ codes), paper_student_id', corrected: null, flag: null },
        notFolded: 'Two students of one class who typed the same name share a code, so their answers leave together.'
    }, {
        id: 'STANDINGS-WHOLE-CLASS',
        metric: 'Class standings that students see, the hub\'s Team Leaderboard and its file: Rank, Composite Score, Session Count',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The standings count every lesson of the class. Before, the ones that students see counted the newest 500 ' +
            'sessions of all the teacher\'s classes, so with three classes of 28 the first weeks fell out after six, and ' +
            'the hub\'s counted only the lessons since the class was last renamed. A new class with the name of a deleted ' +
            'one no longer has that one\'s teams among its own, and the standings of a deleted class are removed.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the teacher\'s dashboard loads the new bundle and publishes the standings again.',
        detection: 'A published team whose sessionCount is lower than the number of stories that its sessions show as finished.',
        columns: {
            raw: 'Rank, Composite Score, Session Count',
            corrected: null,
            flag: null
        },
        notFolded: 'Stored sessions and events and the research tables are unchanged. A standing published earlier is ' +
            'replaced at the next one, not kept.'
    }, {
        id: 'GRADEBOOK-WHOLE-CLASS',
        metric: 'The teams in student-grades-<date> and every figure on their lines, and the Grades table of the dashboard',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The grade file holds every team of the teacher with all its lessons. Before, it was made from the newest ' +
            '500 sessions of the account: a team with none among them was missing, with the grade its teacher had given by ' +
            'hand, and the others were graded on their latest lessons only. When the lessons or the teacher\'s own ' +
            'grades cannot be read, no file is made. Before, it was made without them. The Grades table counts the same lessons once its tab has been opened.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the dashboard reloads and the teacher exports again.',
        detection: 'Before the change the Sessions column of a teacher\'s file adds up to 500 at most.',
        columns: {
            raw: 'Team, Sessions, Students, Submissions, Completion %, Writing Score, Engagement Score, Final Grade (1-20), Teacher Grade',
            corrected: null,
            flag: null
        },
        notFolded: 'Stored sessions and events, saved teacher marks and the research tables are unchanged. In an ' +
            'administrator\'s file the teams of other teachers still come from the newest 500 sessions.'
    }, {
        id: 'TEACHER-FILES-EXCEL',
        metric: 'The files made for teachers: student-grades-<date>, leaderboard-<date> and marsvet-teams-<date>',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'They are Excel workbooks (.xlsx) and no longer CSV, with the same columns in the same order. Excel changed ' +
            'some text of the CSV on opening: a teacher\'s grade 10/20 could become a date, a code 007 became 7, and a name that starts ' +
            'with = + - or @ carried a leading apostrophe. In the workbook each is as typed.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'Applies when the hub reloads and the teacher exports again.',
        detection: 'The file name ends in .csv before the change and in .xlsx after it.',
        columns: {
            raw: 'Team, Team Name, Code, Teacher Grade, Graded By',
            corrected: null,
            flag: null
        },
        notFolded: 'The research exports stay CSV and JSON. A CSV that was opened and saved in Excel keeps what Excel made of it.'
    }, {
        id: 'STORY-REPORTS-RECORDED',
        metric: 'session_start and session_resume (a new field, storyReports); completion, Team Progress and the calculated ' +
            'grade on the dashboard and in the gradebook CSV, for a story that the open hub does not hold or holds changed',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A session records how many reports its story asks for, as the student plays it, and Analytics counts by that ' +
            'number. Before, an administrator\'s Analytics expected two reports of a colleague\'s own story, and a teacher\'s ' +
            'expected two of a story that was deleted since, also when the story asked for one or for three. A story that was ' +
            'edited after a lesson counts for that lesson as it was played. The ready stories ask for two and read as before.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment; the figures when the hub reloads.',
        detection: 'A session_start without storyReports was recorded before the change, or on a page that does not hold the ' +
            'story (the AR view).',
        columns: {
            raw: 'Completion %, Final Grade (1-20)',
            corrected: null,
            flag: null
        },
        notFolded: 'A session without the number counts as in OWN-STORY-REPORTS: what the open hub knows of the story, else two ' +
            'reports. Saved events, teacher marks and research outcome tables stay as recorded.'
    }, {
        id: 'PAPER-CLASS-CHOSEN',
        metric: 'student_id (P_ codes) and station_id of paper_micro_surveys, student_id, paperStudentId and classId of questionnaires',
        affectedConditions: ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'],
        summary: 'On a device where a teacher is signed in to the hub, the station survey and the questionnaire offer that ' +
            'teacher\'s paper classes, and the class\'s own name goes in the student\'s code and the station id. Before, the class ' +
            'was typed at every station and wave, a class that uses the app was taken too, and two spellings gave one student two ' +
            'codes. For a paper student signed in on their own phone, paperStudentId is made from the name of the class their ' +
            'team is in; before, from what they typed.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'A P_ code that answered at one station or wave only, while the class has another with as few answers.',
        columns: {
            raw: 'student_id, station_id',
            corrected: null,
            flag: null
        },
        notFolded: 'Stored rows stay as recorded. The class is still typed where the device holds no paper class of a signed-in ' +
            'teacher, and on a paper student\'s phone that has no connection or no team.'
    }, {
        id: 'SURVEY-Q1-ONE-ARM',
        metric: 'self_shared_info of paper_micro_surveys',
        affectedConditions: ['PAPER_SYMMETRIC'],
        summary: 'The station survey asks a PAPER_SYMMETRIC class two questions: how much the student spoke, and whether the ' +
            'team discussed before it wrote. "I shared my unique information with my team" is asked in PAPER_ASYMMETRIC alone: ' +
            'where everybody holds the same pages nobody has information of their own to share. The app\'s counterpart, the ' +
            '"I shared it" button, exists in the asymmetric arm alone too. Such a row has no selfSharedInfo and the column is ' +
            'empty: not asked in this arm, never a "no". Before, every paper class was asked all three.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'An empty self_shared_info in a row that has speaking_amount and team_discussed.',
        columns: {
            raw: 'self_shared_info',
            corrected: null,
            flag: null
        },
        notFolded: 'Stored rows stay as recorded. A class whose arm the device does not know (typed, with no list of the ' +
            'teacher\'s classes there) is still asked all three: read self_shared_info for PAPER_ASYMMETRIC classes only.'
    }, {
        id: 'LEFT-CODE-NOT-USED',
        metric: 'student_id of questionnaires answered on a device where a teacher is signed in to the hub',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Where a teacher is signed in to the hub, the questionnaire asks for the class and the name and no longer ' +
            'takes the S### that a student left there; before, the first answer of a whole class was filed under that student ' +
            'and everybody after them read "already submitted". The code still serves its own student when they are signed in ' +
            'there. With a refusal left beside the code, each student is asked first whether they chose to stay outside the ' +
            'research; whoever says yes, or gives the name the teacher\'s teams hold for that code, answers nothing, the ' +
            'station survey included. Waiting answers go under the code they were given, but those of the student who refused.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Before the change: a questionnaire under an S### on a day when only paper classes answered, and no answers ' +
            'from the rest of that class.',
        columns: {
            raw: 'student_id',
            corrected: null,
            flag: null
        },
        notFolded: 'Stored rows stay as recorded. With no teacher signed in to the hub the device\'s code is taken as before.'
    }, {
        id: 'WAVE-SENT-SAID-FIRST',
        metric: 'questionnaires of a student who signed in again, and duplicate_wave_count',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'A signed-in student who opens a wave that was sent before reads so at once, on any phone and after signing ' +
            'in again. Before, the whole wave could be filled in once more: it was refused at Submit, or, sent once within a ' +
            'class session and once outside it, stored twice, the second time by a student who had read the items already.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'duplicate_wave_count above 0 for a student whose two rows differ in teacherUid.',
        columns: {
            raw: 'student_id, timepoint',
            corrected: null,
            flag: null
        },
        notFolded: 'Stored rows stay as recorded. A phone with no connection cannot ask, and takes the answers as before. A wave ' +
            'sent within the lesson of a teacher who is not the team\'s own is not found.'
    }, {
        id: 'PAPER-WEB-PICTURES',
        metric: 'what a paper team holds at a station of a teacher\'s own story with pictures by web address',
        affectedConditions: ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'],
        summary: 'A picture or diagram that a teacher gave a station by its web address prints on the case side of the set, ' +
            'with its caption, for the whole team. Before, it stood in the app alone, under Station Info, and was on no ' +
            'sheet, so a paper team worked without a picture that an app team had. A picture whose server does not give it ' +
            'is still not printed, and the teacher reads its name over the pages.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'A set changes when it is printed with the new bundle; sheets printed before stay as they are.',
        detection: 'Not detectable in the data: the printed set leaves no trace in any collection.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No value in the files changes, and no built-in story has such a picture.'
    }, {
        id: 'PAPER-LOG-EVERY-TEACHER',
        metric: 'paper_progress; attendance, arm_check and never_joined_class of analysis_main for paper students',
        affectedConditions: ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'],
        summary: 'An administrator\'s export holds the paper progress logs of every teacher. Before, it held those of the ' +
            'administrator\'s own account alone, so the paper students of every other teacher had no row in paper_progress, ' +
            'no attendance in analysis_main, and never_joined_class TRUE when only the log lists them. paper_progress ends ' +
            'with teacher_id, the TCH# of the class\'s teacher: every teacher has a C01, so class_id alone names no class.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including data from earlier weeks, once the database rules let an ' +
            'administrator list the logs. Until then the export says that it holds the logs of one account.',
        detection: 'A paper_progress file that ends with writing_grade, or an administrator\'s file with one teacher_id where ' +
            'more teachers have paper classes.',
        columns: {
            raw: null,
            corrected: 'paper_progress.teacher_id',
            flag: null
        },
        notFolded: 'A teacher\'s own export holds the teacher\'s own classes, as before. teacher_id is empty for a log without ' +
            'an owner, for a teacher without a TCH# code, and in the file that a teacher takes from the hub.'
    }, {
        id: 'NO-ACCOUNT-IDS',
        metric: 'response_id of questionnaires, pretest_surveys, posttest_surveys and delayed_posttest_surveys; id of teachers',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'No research file holds the account id of a teacher. response_id (q_T1_<account id>_S001) and the id column of ' +
            'the teachers table did. Eight digits made from the account id stand in its place: the same for the same teacher ' +
            'in every file and every export, so a response_id stays unique, the tables of the hub and of the dashboard still ' +
            'join on it, and the teachers table shows whose digits they are (id beside teacher_id).',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'The change applies to new exports, including data from earlier weeks.',
        detection: 'A response_id whose part between the wave and the student code, or an id in the teachers table, is longer ' +
            'than eight characters.',
        columns: {
            raw: null,
            corrected: 'response_id, teachers.id',
            flag: null
        },
        notFolded: 'The stored answers keep their ids. A file from before does not match a new one on response_id: match the two ' +
            'on student_id, the wave and timestamp.'
    }, {
        id: 'SENT-REPORT-STAYS',
        metric: 'which report a team hands in at a station where a teammate took the Recorder\'s seat while the Recorder\'s ' +
            'phone had no connection (writing_submission, pendingSubmissions, teamDrafts)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A report that the Recorder had sent with no connection is the team\'s when it comes in, as long as no ' +
            'teammate has sent one. Before, it was refused, and the teammate\'s older draft was handed in. The teammate ' +
            'who was writing meanwhile sees which of their lines it lacks and can take it back with Undo; the lines then ' +
            'go into its empty blanks. Where the lesson ended first, the station has two writing_submission events of ' +
            'the team: the draft that the end handed in, and later the report that was sent. A report sent less than a ' +
            'minute after the connection was lost may be there twice with the same data.pendingSubmissionId, once from ' +
            'the Recorder\'s phone (data.finalizedVia local-offline) and once from the phone of the teammate.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment. Where one student holds the ' +
            'Critic and the Recorder (a team of two), the report was refused until 1 January 2027.',
        detection: 'Two writing_submission events of one team, story and station in one lesson: the one with a ' +
            'data.pendingSubmissionId is the report that the team sent, and the one to analyse. A report lost before the ' +
            'change has a recorder_seat_handover at the station and a writing_submission without that field.',
        columns: {
            raw: 'writing_submission.data.responseText',
            corrected: null,
            flag: 'writing_submission.data.pendingSubmissionId'
        },
        notFolded: 'Reports that were refused before the change stayed on the student\'s phone and cannot be brought back. ' +
            'Exports list every event; none is dropped or merged. The change holds for the Recorder: a report that a ' +
            'teammate in the Recorder\'s seat sent with no connection is still refused once a third student has the seat.'
    }, {
        id: 'ROOM-BUTTON-BAR',
        metric: 'what an AR student sees in the camera view before the 3D room\'s models (ar_camera_time: tapped_3d, ' +
            'models_s, tilt_s)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'The button that shows the 3D models stands in the bottom bar, before Decide, and reads "See in 3D". ' +
            'Before, it lay on the picture as "Tap to see in 3D" and could cover a sign of the scene or a clue\'s reading ' +
            'until it was tapped. What a tap does is unchanged.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when it loads the page deployed after the merge.',
        detection: 'Not marked in the data: date AR rows by the deploy.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'How often the button was tapped may differ on the two sides of the date. The screen view and paper ' +
            'rows are untouched.'
    }, {
        id: 'CHECKLIST-OWN-PARTS',
        metric: 'checklist_tick, and the list "What to include" that a student sees where the report has no form to fill in',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The list names only the parts that the team writes. Before, it began with the report\'s own title and ' +
            'named lines that come filled in ("Location: Guest Arrival and Welcome", "Outgoing Team: ..."), each with a ' +
            'tick box. Every other line keeps its itemIndex.',
        fixCommittedUtc: '2026-12-31',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a device when it loads the page deployed after the merge.',
        detection: 'A checklist_tick with itemIndex 0 in a built-in story comes from before the change, as its first ' +
            'line was the title.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Ticks never counted toward hints_used, and saved ticks stay as recorded. The forms of weeks 0 to 3 ' +
            'are untouched.'
    }, {
        id: 'SFLCAS-PUBLISHED-ITEMS',
        metric: 'sflcas_1 to sflcas_8 of the questionnaires and the anxiety scores taken from them (sflcas_total, ' +
            'sflcas_total_post, sflcas_total_delayed, sflcas_change, sflcas_change_delayed)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The eight anxiety items are the published short form, the S-FLCAS (Botes et al., 2022, doi ' +
            '10.1093/applin/amac018), in its own order, in a Greek translation made for this study. Items 4 (not worried ' +
            'about mistakes) and 5 (confident when speaking) are positive: an answer x counts as 6 - x in the mean, and a ' +
            'higher mean is more anxious. Before, eight other items of the long FLCAS (Horwitz, Horwitz and Cope, 1986) ' +
            'stood under the same column names and none was reversed; those scores are not S-FLCAS scores.',
        fixCommittedUtc: '2027-01-01',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Not marked in the data: date an answer by its timestamp and the deploy.',
        columns: {
            raw: 'sflcas_1 to sflcas_8',
            corrected: null,
            flag: null
        },
        notFolded: 'The item columns hold the answers as given: reverse sflcas_4 and sflcas_5 before working out a ' +
            'reliability from them. A new export scores every stored answer as the S-FLCAS, so leave out answers from ' +
            'before the change: they belong to other items and cannot be pooled or compared with later ones.'
    }, {
        id: 'SAME-TOOL-STUDY',
        metric: 'condition, medium, mechanism and scaffolding_level of the classes of the second study type, and every ' +
            'measure of their writing (word_count, professional_vocab_ratio, hints_used, the score of ' +
            'cases_info_integration_validation)',
        affectedConditions: ['AR_ASYMMETRIC_SCAFFOLDED', 'AR_ASYMMETRIC_UNSCAFFOLDED'],
        summary: 'A class can take part in one of two studies, and study_type says which. AR_VS_PAPER is the 2x2 of medium ' +
            'and information, unchanged. In SAME_TOOL both groups use the AR stories with role-divided cards, and the ' +
            'condition decides the writing help: AR_SCAFFOLDED has the form, the word list, the sentence starters and the ' +
            'hints in every week (scaffolding_level HIGH), AR_UNSCAFFOLDED has the task and an empty page (NONE); a task ' +
            'that asks to complete a form says there to write the report. The ' +
            'training scenario is the same in both, with help. A teacher\'s "Add writing support" changes nothing there. ' +
            'After sending, AR_SCAFFOLDED reads how many of its checked answers match; AR_UNSCAFFOLDED reads that the ' +
            'report was sent and that the teacher will assess it, as a free text has no answer key.',
        fixCommittedUtc: '2027-01-01',
        boundaryIsApproximate: true,
        boundaryNote: 'No class could take part in it before the page deployed after the merge.',
        detection: 'study_type is SAME_TOOL.',
        columns: {
            raw: 'condition',
            corrected: null,
            flag: 'study_type'
        },
        notFolded: 'Both conditions read medium AR and mechanism ASYMMETRIC: a model of the 2x2 keeps the rows with study_type ' +
            'AR_VS_PAPER. Between the two groups compare the grades and the questionnaires. Their word counts, the ' +
            'vocabulary ratio and the automatic score are taken from filled blanks in the one and from free prose in the ' +
            'other, and without help hints_used counts the words looked up alone.'
    }, {
        id: 'HVAC-LATE-FORMS',
        metric: 'checklist_tick and the list "What to include" in hvac-refrigeration-05 and hvac-refrigeration-06, and their ' +
            'reports where a teacher added writing support',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'The two HVAC stories of weeks 5 and 6 have a form with an answer key, as every other story. In the weeks of ' +
            'light help the form is not shown; the list names its parts. Before, these two stories had no list, and "Add ' +
            'writing support" had no form to open.',
        fixCommittedUtc: '2027-01-01',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new catalogue.',
        detection: 'A checklist_tick in one of the two stories comes from after the change.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'Ticks never counted toward hints_used. Reports written as free text are scored as before.'
    }, {
        id: 'BEGUN-FORM-STAYS',
        metric: 'word_count and the text of a report in weeks 4 to 6, where a teacher added writing support and took it back',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'A form that a team has begun stays on the page, with its answers, when the teacher takes the added help ' +
            'back. Before, the page went back to the empty box, and the report held only what the team wrote there.',
        fixCommittedUtc: '2027-01-01',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'Not marked in the data: such a team has a scaffolding_selection with level high and then low at the ' +
            'same station.',
        columns: {
            raw: 'word_count',
            corrected: null,
            flag: null
        },
        notFolded: 'Answers that were hidden before the change are not brought back.'
    }, {
        id: 'SUGGESTED-GRADE-KEY-ONLY',
        metric: 'The grades that teachers give to reports written as free text (gradingDecisions, the grade file of a class)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'],
        summary: 'Grading suggests a grade only for a report whose answers were compared with an answer key, and 0 for an ' +
            'empty one. Before, a free text had one too, marked "estimate — no answer key": the share of the role ' +
            'cards\' information found in it, up to 100, which stood in the grade box, so that one tap recorded it.',
        fixCommittedUtc: '2027-01-01',
        boundaryIsApproximate: true,
        boundaryNote: 'The change reaches a teacher when their browser loads the page deployed after the merge.',
        detection: 'Not marked in the data. A grade from before that equals the score of the report\'s ' +
            'cases_info_integration_validation, times 100, where that event has no graded field, may be the suggestion.',
        columns: {
            raw: 'grade',
            corrected: null,
            flag: null
        },
        notFolded: 'Stored grades stay as the teacher saved them. The check is logged as before, and no grade is worked ' +
            'out from it for a free text.'
    }, {
        id: 'WORD-BANK-SIX-WORDS',
        metric: 'The word bank of the writing page (scaffolding_intensity_delivered.wordBankTermsCount, hint_usage of ' +
            'hintType word_bank) and the words on the printed report sheet',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', 'not_assigned'],
        summary: 'Each writing task has helper words: everyday words of its station, at A2 or B1 in the CEFR-J Wordlist. ' +
            'In the app they fill the word bank up to six words for a class at any level; before, a class at B1 or ' +
            'below had one or two words at most refrigeration stations. On a Greek page each word of the bank shows its ' +
            'Greek. On paper the helper words stand on one line under the station\'s terms, for every class.',
        fixCommittedUtc: '2027-01-01',
        boundaryIsApproximate: true,
        boundaryNote: 'In the AR arms each device changes when it loads the new bundle after deployment. In the paper ' +
            'arms the change starts with the set that the teacher printed after it, and paper leaves no timestamp.',
        detection: 'wordBankTermsCount is 6 or more in every scaffolding_intensity_delivered whose word bank is on offer. ' +
            'A hint_usage of hintType word_bank that names a word outside the station\'s vocabulary comes from this ' +
            'build. The paper rows need the printing record.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the words are a change to the scaffold, not an error. The stations\' terms, ' +
            'their levels and every measure of vocabulary use are unchanged.'
    }, {
        id: 'WORDS-AT-THE-BLANK',
        metric: 'The use of the word bank on the writing page (hint_usage of hintType word_bank, which counts in ' +
            'hints_used, and writing_support_toggled of support wordBank)',
        affectedConditions: ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'AR_ASYMMETRIC_SCAFFOLDED', 'not_assigned'],
        summary: 'On the report form a button, "Words", stands under the blank in use and opens the word bank\'s words ' +
            'there. Before, they stood only in "Help me write" below the form, on a phone two to three screens from the ' +
            'first blank. Students may use them more often from then on.',
        fixCommittedUtc: '2027-01-02',
        boundaryIsApproximate: true,
        boundaryNote: 'Each device changes when it loads the new bundle after deployment.',
        detection: 'From this build on writing_support_toggled carries place: blank for the button under a blank, help ' +
            'for "Help me write". An event without it is from before. hint_usage does not say where a word was tapped.',
        columns: {
            raw: null,
            corrected: null,
            flag: null
        },
        notFolded: 'No correction is applied: the scaffold\'s place changed, not its words. The report\'s text and ' +
            'scaffolding_intensity_delivered, which says what is shown on arrival, are unchanged.'
    }],
    };
    }

    /**
     * The seams, or a marker saying why they are absent.
     *
     * Built HERE rather than at load time on purpose: the O-07 block quotes
     * `MARSVET_O07_SEAM`, which lives in the export module and therefore loads
     * AFTER export-seams.js. Reading it lazily means the load order of the two does
     * not matter — and a wrong load order would otherwise have produced an
     * `undefined` inside a published seam, which is worse than a missing one.
     *
     * Never returns an empty structure: silence reads as "no discontinuities",
     * which is a confident claim of continuity.
     */
    root.MARSVET_exportSeams = function () {
        var o07 = root.MARSVET_O07_SEAM ||
            { COMMIT_UTC: 'unknown', DEDUPE_WINDOW_MS: 'unknown' };
        return SEAMS(o07);
    };

    /** Present for tests and for anyone reading the file; the accessor is the API. */
    root.MARSVET_EXPORT_SEAMS_SOURCE = SEAMS;
})(typeof window !== 'undefined' ? window : globalThis);
