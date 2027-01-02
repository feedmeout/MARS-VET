/**
 * The export seams reach the analyst.
 *
 * The principle: *a discontinuity recorded only in a repo markdown file is a
 * discontinuity nobody analysing the CSV will ever see.* So seams ship in the
 * export metadata, beside the data they describe, from a file a page loads:
 *     hub.html, analytics/teacher-dashboard.html  ->  analytics/data-export.js
 *     analytics/research-analytics-export.js is loaded by the dashboard too
 * analytics/research-data-export.js is loaded by no page, so blocks written only
 * there would reach nobody. research-analytics-export.js is on the page and
 * carries marsvetExportSeams() and metadata in both output formats; otherwise
 * analysis_main and analysis_longitudinal, the flagship files, would ship with no
 * gaps and no discontinuities, which reads as "there are none". The discontinuity
 * and the Do-Not-Track gap are recorded in a shared file (analytics/export-seams.js)
 * for the same reason `js/erasure-filter.js` exists: a shared home fixes the class,
 * and its tests assert the predicate is written exactly once.
 *
 * THE PAGE SET IS DERIVED, NOT LISTED. The test reads the pages and asks which of
 * them load an export module, and does not trust a note about which pages those
 * are (a `grep -l research-analytics-export` also matches a COMMENT in
 * paper-survey.html, and `analytics/teacher-dashboard.html` loads the module too).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const AR = resolve(repo, 'ar-app');
const SEAMS = read('ar-app/analytics/export-seams.js');
const DATA_EXPORT = read('ar-app/analytics/data-export.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * Load the seam module in a bare realm.
 *
 * `o07` is FABRICATED here, and the first version of the suite did only that —
 * which hid the bug completely. `MARSVET_O07_SEAM` is a top-level `const` in a
 * classic script and is therefore NOT a property of `window`, so in the browser
 * the window read resolved to `undefined` and the codebook shipped "timestamps within
 * unknownms". The fixture supplied the global the writer never produced, and
 * every assertion passed. `loadForReal` below is the one that matters; `loadSeams`
 * stays only for the two edge cases that cannot be reached with real files.
 */
function loadSeams({ o07 = { COMMIT_UTC: '2026-07-25T16:04:59Z', DEDUPE_WINDOW_MS: 2000 } } = {}) {
    const ctx = {};
    ctx.window = ctx;
    if (o07) ctx.MARSVET_O07_SEAM = o07;
    vm.createContext(ctx);
    vm.runInContext(SEAMS, ctx);
    return ctx;
}

/**
 * Load the seam module and a real export module into one realm, in the order a
 * page loads them, with NOTHING fabricated. What an analyst receives is what
 * the loader produces.
 */
function loadForReal(exportModule = 'ar-app/analytics/data-export.js') {
    const ctx = {
        console: { warn() {}, error() {}, log() {} },
        document: { addEventListener() {}, querySelector: () => null, createElement: () => ({ style: {} }) },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        navigator: { userAgent: 'test', onLine: true },
        setTimeout, clearTimeout, setInterval, clearInterval, fetch: () => Promise.resolve(),
        Blob: class {}, URL: { createObjectURL: () => '', revokeObjectURL() {} },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(SEAMS, ctx);
    vm.runInContext(read(exportModule), ctx);
    return ctx;
}

/** Every .html under ar-app/, as [relative path, source]. */
function pages() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (name.endsWith('.html')) out.push([full.replace(repo + '/', ''), readSource(full, 'utf8')]);
        }
    };
    walk(AR);
    return out;
}

/**
 * Where a real `<script src>` tag for `file` sits, or -1.
 *
 * The INDEX OF THE TAG, never of the bare filename: teacher-dashboard.html
 * names `data-export.js` in a comment 30 lines above the tag, and an
 * `indexOf(file)` ordering check therefore failed against correctly-ordered
 * markup. Same lesson as every other proximity assertion in the suite.
 */
const tagAt = (src, file) =>
    src.search(new RegExp(`<script src="[^"]*${file.replace(/\./g, '\\.')}"`));
const loads = (src, file) => tagAt(src, file) !== -1;

// ---------------------------------------------------------------------------
// The seams reach the export a page actually produces.
// ---------------------------------------------------------------------------

test('every page that loads an export module loads the seams first', () => {
    // Derived from the pages, not from a list. The ordering matters less than
    // the presence (the accessor is called at export time), but a page that
    // loads neither is a page whose export publishes no seams at all.
    const offenders = [];
    for (const [rel, src] of pages()) {
        const exporter = ['data-export.js', 'research-analytics-export.js']
            .find((f) => loads(src, f));
        if (!exporter) continue;
        if (!loads(src, 'export-seams.js')) { offenders.push(`${rel} (loads ${exporter})`); continue; }
        assert.ok(tagAt(src, 'export-seams.js') < tagAt(src, exporter),
            `${rel}: the seams must be loaded before ${exporter}`);
    }
    assert.deepEqual(offenders, [],
        `these pages export without publishing the seams:\n  ${offenders.join('\n  ')}`);
});

test('the shipping export attaches the seams to every metadata block', () => {
    const body = code(DATA_EXPORT);
    const attached = (body.match(/\.\.\.marsvetExportSeams\(\)/g) || []).length;
    assert.equal(attached, 3,
        `expected the seams on every export metadata block, found ${attached}`);
    // Counted, not "at least": a metadata block that stopped spreading them
    // would leave one export silently seamless while the other two pass.
    const blocks = (body.match(/^\s*const metadata = \{/gm) || []).length;
    assert.ok(blocks <= attached,
        `${blocks} metadata blocks but only ${attached} carry the seams`);
    // And no block still carries a privately-defined seam.
    assert.ok(!/const MARSVET_PAPER_ID_SEAM = \{/.test(body),
        'a seam defined inside an export module is a seam that can be stranded again');
});

// ---------------------------------------------------------------------------
// What the seams say.
// ---------------------------------------------------------------------------

test('every seam is published, including the two that were stranded', () => {
    const s = loadForReal().MARSVET_exportSeams();
    // `.join()`, not deepEqual: the arrays are built in the VM realm, and
    // deepStrictEqual compares prototypes across realms.
    // The fix added the AR-only-process gap, and it is the largest one in the
    // study: the process measures come from a different instrument in each
    // medium (app telemetry for AR, self-reported micro-surveys for paper) and
    // each set is NULL for the other arm. The design had meant to close that
    // with a human observer coding the paper lessons; there is none, so the
    // gap is permanent and disclosure is the whole remedy.
    // Without it a paper row's empty turn_balance reads as a zero — "the team
    // never took turns" — which is a finding, not an absence.
    assert.equal(s.knownGaps.map((g) => g.id).join(','), 'R16-AR-ONLY-PROCESS,C1-DNT');
    // The PAPER_SYMMETRIC print-kit seam: the kit was the asymmetric one for
    // every paper class, so rows labelled mechanism=SYMMETRIC describe a
    // manipulation that did not happen. Undetectable from the data — the app
    // is not open in the paper arm — so disclosure is the whole remedy, which
    // is exactly what the discontinuities list is for.
    // CLASS-INFO-SHARED: a class with no research condition may be set to
    // Shared information, so shared content and an AR_ASYM hotspot tag can
    // now co-occur for not_assigned rows; the visibility field tells them apart.
    // INTERDEP-SHARE-BUTTON: the interdependence score's sharing component
    // follows the share button now, not the arm, which rescored not_assigned
    // role-divided rows and AR_ASYMMETRIC training-scenario rows.
    // CAMERA-AR-ON: the camera AR mode switched on, so AR rows before and after
    // it were collected in different views; ar_overlay_activated's view says which.
    // LIVELY-WEEK0: the training scenario's two stations come alive in the
    // camera view for students too; ar_overlay_activated's lively says where.
    // DEPTH-WEEK0: the same two stations are drawn as a 3D room in the camera
    // view; ar_overlay_activated's depth says where.
    // DEPTH-ALL: every station is drawn as a 3D room in the camera view (after
    // the two Week 0 stations of DEPTH-WEEK0); ar_overlay_activated's depth says where.
    // CAMERA-HOLD: once found, the card stays on the screen when the camera
    // loses it; ar_overlay_activated's hold says where.
    // LIVELY-ALL: every station's lively clues open to students (after the
    // two Week 0 stations of LIVELY-WEEK0); ar_overlay_activated's lively says where.
    // BRIEF-V3: the station page before the scene was redrawn;
    // station_content_delivered's brief says where.
    // CAMERA-AR-CHOICE: a student can turn the camera on or off in the AR
    // view; ar_camera_choice marks each
    // press and ar_overlay_activated's view says which view each station ran in.
    // AR-VIEW-TIDY: the AR view lost its Next (the station page moves between
    // stations) and the guide's lines arrive folded (the same day);
    // guide_line_opened marks each line opened.
    // READING-LOAD: the reading at a station was cut (the same day): the
    // scene printed once, the writing prompt gone, one layer at a time in the
    // AR view, one line per character, the Decide card's suggestions as
    // badges; station_content_delivered's reading says where.
    // RECORDER-SEAT: the Recorder's seat passes to a teammate by itself when
    // the Recorder is away (the same day); recorder_seat_handover marks each.
    // SAID-ONCE, DECIDE-PAGE, REPORT-UNTIMED: the second round of
    // changes the same day. What the pages said twice is said once, Decide is a page of
    // its own with no countdown, and the report has no clock;
    // station_content_delivered's reading "cut2" dates all three.
    // GENERIC-JOBS-GONE, AR-VOCAB-GONE: no role's job repeats its card (every
    // arm, the printed kit too), and the AR view has no Vocabulary panel;
    // reading "cut3" dates both in the AR arms.
    // ONE-LAYER, JUSTIFIED-TEXT: one thing at a time under the AR scene and
    // nothing over it, and running text fully justified; reading "cut4".
    // PAPER-KIT-LOUPE: the printed slips ask the AR loupe's judgement instead
    // of printing each clue's expected finding; the teacher's print date is
    // the boundary, as for R14-PAPER-SYM-KIT.
    // PAPER-FOUR-SIDES: the printed set of a station is four sides of A4 for
    // a team, where it was a pile of sheets; the same boundary.
    // STORY-FACTS: the texts, finding cards and pictures of one story say the
    // same thing; dated by the deploy, and on paper by the print date.
    // PRESCENE-TEXT-V2: the station texts of the fifteen built-in scenarios
    // cut to the set limits; station rows carry text 2.
    // ROOM-DRAWN: the 3D room drawn from the card's art, never the camera's
    // picture, and still without the motion sensors; picture_s turns 0.
    // MODELS-3D: the stations' 3D models after "Tap to see in 3D", logged as
    // models_s, tilt_s and tapped_3d.
    // SCENE-3D: a teacher's scene with placed objects seen in 3D ("See in
    // 3D"), logged as ar_scene_3d_time.
    // CARD-PICTURES: class cards without a QR code, and another station's
    // card named in the camera, logged as ar_camera_other_card.
    // INFO-PAGES: Station Info, Characters and a character's line open as
    // pages under the header, as Decide does; dated by the deploy.
    // DECIDE-CLOSES: a suggestion closes the Decide card, and the team's
    // answer is said when it comes in; dated by the deploy.
    // DEVICE-INFO-MINIMAL, CONSENT-FOLLOWS-ACCOUNT, KIOSK-OWNER-REQUIRED: the
    // consent notice and kiosk owner changes of 18 Dec 2026.
    // LANGUAGE-AIM: the task's language aim stays under its first sentence
    // over the template, and prints on the kit; dated by the deploy.
    // STARTERS-BY-GENRE: the sentence starters follow the task's genre, and
    // print on the kit; hint_usage's starter dates it in the AR arms.
    // WORD-BANK-B1: two B1 support terms at each of the two stations whose
    // words were all B2; wordBankTermsCount dates it there.
    // STRUCTURED-TYPING-TURNS: typing in the structured template counts as
    // typing turns, as in the free-writing box; dated by the deploy.
    // REPORT-CREDIT-RECORDER: the exports credit a team report to the
    // session of the student who submitted it, not of the committing device.
    // DECIDE-AT-ITS-STATION: a decision opens only at its own station; dated
    // by the deploy.
    // LESSON-SCENARIO-ONLY: during a live lesson only its scenario opens for
    // work; dated by the deploy.
    // LOCK-IS-A-PAUSE: a teacher's Lock mid-lesson reads "Class paused", and
    // the banner offers no Leave in a running lesson; dated by the deploy.
    // END-CAPTURE-ANY-PAGE: the end hands the report in under an open
    // review, from the station page, at an End during a pause, from the AR
    // view, after a reload and from Team Setup; a reopened report never
    // overwrites the team's answers.
    // GRADE-REAL-ACTIONS: the grades the analytics page works out count, for
    // engagement, the actions the student app records; at each download.
    // LATER-LESSON-REPORT: in a later lesson with the same scenario whoever
    // writes finds the team's answers and the first edit opens the report
    // again; the Recorder has 90 s to come in every lesson, and after a pause.
    // END-STAYS-AT-STATION: a lesson's end moves no teammate's device on to
    // the next station.
    // SEAT-KNOWN-AT-END: the end hands in the report of whoever holds the
    // Recorder's seat, also from the AR view, and no older copy after it, and
    // every station left unsent; no seat passes after it or in a pause.
    // REPORT-RECORDED-ONCE: a report the team sent is recorded by the device
    // that made it final, not again on the same student's next device.
    // TEACHER-COPY-FIRST-LESSON: a ready scenario that the teacher changed
    // reads as they wrote it from the first lesson on a device.
    // DECISION-ONE-ANSWER: one team answer and one decision_made across tabs;
    // dated by the deploy.
    // ROLE-HELD-ONE: the weekly claim record decides the role a page shows
    // and Start enters with; a stale tab follows it; dated by the deploy.
    // ROLE-WEEK-FROM-ID: a claim record's week is the one in its id; dated
    // by the deploy.
    // RECORDER-NOT-IN-RESEARCH: a Recorder who is not in the research keeps
    // no seat, so a teammate in the research writes and sends; dated by the
    // deploy, and recorder_seat_handover marks each station.
    // NEW-WEEK-ROLE: a lesson no longer opens on a role of an earlier week;
    // dated by the deploy.
    // RELOAD-KEEPS-STATION: a reload after the AR view opens the station the
    // student is at, not the one of that return; dated by the deploy.
    // STORY-TOTAL-TIME: scenario_completion counts the whole story, across
    // page loads; dated by the deploy.
    // TILT-CHROME-152: the 3D room turns with the tilt before any tap on
    // Android phones with Chrome 152 or later; dated by the deploy.
    // DEMO-EXIT-TAB: the demo's Exit takes its phase clock and session record
    // out of the tab, so a real station there starts its own; dated by the deploy.
    // ARM-ON-REOPEN: a scene opened again after the AR view or a reload keeps
    // its team's arm; dated by the deploy.
    // REPORT-KEYS-CARD-WORDS: blanks also take what the station's own cards say;
    // dated by the deploy and by version 25 of the check.
    // CONSENT-CLOCKS: a consent given in the middle of a lesson starts the
    // story's, the station's and the phase's clock; dated by the deploy.
    // REPORT-USES-CARDS: a role card's fact counts however a student writes it;
    // dated by the deploy and by version 25 of the check.
    // SEAT-TEAM-OFFLINE: a team back from a time without internet keeps its
    // Recorder; dated by the deploy.
    // DECISION-PAGE-LEFT: the answer of a Recorder who left the page right after
    // Confirm keeps its decision_made; dated by the deploy.
    // ARM-CHANGE-REDRAWS: a station open when the arm changes is drawn again; dated by the deploy.
    // ARM-AFTER-END: a finished session keeps its arm when the class changes later; dated by the deploy.
    // CRITIC-KEEPS-ROLE: a Critic whose team comes down to two keeps the role; dated by the deploy.
    // SEATS-FOLLOW-LIST: a team that has lost a student shares its roles as the smaller team; dated by the deploy.
    // EARLY-SEAT-JOINED: never_joined_class follows a provisional seat to its S###.
    // ANSWER-OUTSIDE-LESSON: a questionnaire answered outside a live lesson
    // joins its student's row; dated by the deploy.
    // TRAINING-OUTSIDE-LESSON: a training mission played before the first lesson
    // joins its student's row; dated by the deploy.
    // CHANGE-SCORE-DECIMALS: the change scores keep the decimals of the means; dated by the deploy.
    // ARM-CHECK-TWO-ARMS: lessons in two arms read mismatch in arm_check; dated by the deploy.
    // KIOSK-NAME-ACCENTS: a name typed at a kiosk gives one code with and
    // without its accents; dated by the deploy.
    // REVISION-NOT-RECORDED: a story opened in review mode starts no session; dated by the deploy.
    // OWN-CLOCK-AFTER-AR: the clock of a phone with no lesson open goes on after the AR view; dated by the deploy.
    // SHARE-OF-TWO-ROLES: the second share of a student who holds two roles is recorded; dated by the deploy.
    // SHARED-DEVICE-ACCOUNT: consent, clocks and open pages follow the account
    // on a shared device; dated by the deploy.
    // SURVEY-REFUSAL-DEVICE: a refusal on a device speaks for its own student
    // on the two survey pages; dated by the deploy.
    // GRADEBOOK-CUT-LESSON: the lesson the 500-session window cuts is in no calculated grade; dated by the deploy.
    // OWN-STORY-REPORTS: a teacher's own story counts the reports it asks for; dated by the deploy.
    // RESEARCH-COLUMNS-FILLED: the week of a share, the class of a paper week and the
    // writing grade are in the research tables; dated by the deploy.
    // STANDINGS-WHOLE-CLASS: the standings count every lesson of the class; dated by the deploy.
    // GRADEBOOK-WHOLE-CLASS: so does the grade file, with every team in it; dated by the deploy.
    // TEACHER-FILES-EXCEL: the files made for teachers are Excel workbooks; dated by the deploy.
    // STORY-REPORTS-RECORDED: a session says how many reports its story asks for; dated by the deploy.
    // PAPER-LOG-EVERY-TEACHER: an administrator's files hold every teacher's paper logs; dated by the deploy.
    // NO-ACCOUNT-IDS: no research file holds a teacher's account id; dated by the deploy.
    // LESSON-END-RIGHT-CLOCK: a wrong clock no longer ends a running lesson; dated by the deploy.
    // LESSON-SAYS-WEEK: a lesson's roles are those of the class week at its Start; dated by the deploy.
    // STATION-TIME-NEW-TEAM: the station's clock starts anew with a new team; dated by the deploy.
    // STORY-FACTS-LAW: the facts of the trade and of the law in all the built-in stories;
    // dated by the deploy and by version 26 of the check.
    // PAPER-ANSWERS-ERASED: a paper student's answers at the shared computer can be deleted; dated by the deploy.
    // TEAM-REPORT-STAYS: a report stays with the team when a student's data goes; dated by the deploy.
    // STORY-WORDS-TRADE: a few words of trade and law in the stories, two of
    // them on role cards; dated by the deploy.
    // SEAT-CHECK-IN-40: the Recorder's phone checks in every 40 s, before 30; dated by the deploy.
    // PAPER-CLASS-CHOSEN: the paper pages take the class from the teacher's list; dated by the deploy.
    // SURVEY-Q1-ONE-ARM: question 1 of the station survey is asked in PAPER_ASYMMETRIC alone; dated by the deploy.
    // LEFT-CODE-NOT-USED: a code left on a teacher's device is not used for the class; dated by the deploy.
    // WAVE-SENT-SAID-FIRST: a wave sent before is said when it is opened again; dated by the deploy.
    // PAPER-WEB-PICTURES: a teacher's pictures by web address print on the case side; dated by the deploy.
    // ROOM-BUTTON-BAR: the camera view's 3D button stands in the bottom bar; dated by the deploy.
    // CHECKLIST-OWN-PARTS: the list of what to include leaves out the report's title and ready lines; dated by the deploy.
    // SENT-REPORT-STAYS: a report sent with no connection counts though the seat has passed; dated by the deploy.
    // SFLCAS-PUBLISHED-ITEMS: the anxiety items are the published short form, two of them reversed; dated by the deploy.
    // SAME-TOOL-STUDY: a second study type, AR with and without scaffolding; study_type marks its rows.
    // HVAC-LATE-FORMS: the HVAC stories of weeks 5 and 6 have a form; dated by the deploy.
    // BEGUN-FORM-STAYS: a begun form stays when the added help is taken back; dated by the deploy.
    // SUGGESTED-GRADE-KEY-ONLY: no suggested grade for a free text; dated by the deploy.
    // WORD-BANK-SIX-WORDS: helper words fill the word bank; wordBankTermsCount dates it in the AR arms.
    // WORDS-AT-THE-BLANK: the words open under the blank in use too; place on writing_support_toggled dates it.
    assert.equal(s.knownDiscontinuities.map((d) => d.id).sort().join(','),
        '33b-paper-id-namespace,ANSWER-OUTSIDE-LESSON,AR-VIEW-TIDY,AR-VOCAB-GONE,ARM-AFTER-END,ARM-CHANGE-REDRAWS,ARM-CHECK-TWO-ARMS,ARM-OF-OWN-TEAM,ARM-ON-REOPEN,ATHENS-STUDY-DAYS,ATTENDANCE-CLASS-WEEKS,BEGUN-FORM-STAYS,BOARD-VOCABULARY-HELP,BRIEF-V3,CAMERA-AR-CHOICE,CAMERA-AR-ON,CAMERA-CLASS-FIXED,CAMERA-HOLD,CARD-BRAZING-LOG,CARD-PICTURES,CARD-UNIONS,CHANGE-SCORE-DECIMALS,CHECKLIST-OWN-PARTS,CLASS-CSV-SCORES,CLASS-FIRST-INPUT,CLASS-FIRST-RESULT,CLASS-GRADEBOOK-TEAMS,CLASS-INFO-SHARED,CLASS-LOCAL-STANDINGS,CLASS-PAPER-PARTICIPATION,CLASS-PENDING-TEAMS,CLASS-RANK-TIES,CLASS-SHARED-WEIGHTS,CLASS-VOCAB-COVERAGE,CONSENT-CLOCKS,CONSENT-FOLLOWS-ACCOUNT,CRITIC-KEEPS-ROLE,DASHBOARD-EMPTY-STUDY,DASHBOARD-ROLE-VIEWS,DECIDE-AT-ITS-STATION,DECIDE-CLOSES,DECIDE-PAGE,DECISION-LOST-REPLY,DECISION-ONE-ANSWER,DECISION-PAGE-LEFT,DECISION-SENDER-SEATS,DEMO-CONSENT-INLINE,DEMO-EXIT-TAB,DEPTH-ALL,DEPTH-WEEK0,DEVICE-INFO-MINIMAL,EARLY-SEAT-JOINED,EDIT-LENGTH-RESTORED,END-CAPTURE-ANY-PAGE,END-STAYS-AT-STATION,EVENT-ORDER-STATION,FIRST-INPUT-ZERO,GENERIC-JOBS-GONE,GRADE-REAL-ACTIONS,GRADE-REPLAY-COPIES,GRADEBOOK-CUT-LESSON,GRADEBOOK-WHOLE-CLASS,HVAC-LATE-FORMS,INFO-PAGES,INTERDEP-SHARE-BUTTON,JUSTIFIED-TEXT,KIOSK-NAME-ACCENTS,KIOSK-OWNER-REQUIRED,LANGUAGE-AIM,LAST-REPORT-VOCAB,LATER-LESSON-REPORT,LEFT-CODE-NOT-USED,LESSON-END-RIGHT-CLOCK,LESSON-SAYS-WEEK,LESSON-SCENARIO-ONLY,LIVE-TEAM-MEMBER,LIVELY-ALL,LIVELY-WEEK0,LOCK-IS-A-PAUSE,MATCH-ONLY-UNIQUE-RENAMED-CLASS,MODELS-3D,NEW-WEEK-ROLE,NO-ACCOUNT-IDS,O-07,ONE-LAYER,OWN-CLOCK-AFTER-AR,OWN-STORY-REPORTS,PAPER-ANSWERS-ERASED,PAPER-CLASS-CHOSEN,PAPER-FOUR-SIDES,PAPER-GRADE-SCALE,PAPER-KIT-LOUPE,PAPER-LOG-EVERY-TEACHER,PAPER-WEB-PICTURES,PAPER-WEEK-ARM,PAUSE-ONE-VISIT,PRESCENE-TEXT-V2,R14-PAPER-SYM-KIT,READING-LOAD,RECORDER-NOT-IN-RESEARCH,RECORDER-SEAT,RELOAD-KEEPS-STATION,REPORT-CALENDAR-DATE,REPORT-CLOCK-NOTATION,REPORT-CREDIT-LESSON,REPORT-CREDIT-RECORDER,REPORT-DATES-TIMES-WORDS,REPORT-DECIMAL-TOLERANCE,REPORT-DEGREE-KEYBOARDS,REPORT-ELAPSED-MINUTES,REPORT-EQUIVALENT-WORDING,REPORT-EVERYDAY-ANSWERS,REPORT-KEYBOARDS,REPORT-KEYS-CARD-WORDS,REPORT-KEYS-EVERYDAY-ENGLISH,REPORT-KEYS-REVIEWED,REPORT-LESSON-KEPT,REPORT-MEASUREMENT-AM-PM,REPORT-MEASUREMENT-SCALE,REPORT-MIXED-MASS,REPORT-NUMBER-GROUPS,REPORT-NUMBER-SEPARATORS,REPORT-NUMERIC-TOKENS,REPORT-READING-DIFFERENCE,REPORT-READINGS,REPORT-RECORDED-ONCE,REPORT-REFERENCE-NUMBERS,REPORT-STAFFING-PERCENT,REPORT-TARGET-READING,REPORT-TIME-LABELS,REPORT-UNTIMED,REPORT-USES-CARDS,REPORT-WRITTEN-COUNTS,REPORT-WRITTEN-SCALES,RESEARCH-COLUMNS-FILLED,REVISION-NOT-RECORDED,ROLE-HELD-ONE,ROLE-WEEK-FROM-ID,ROOM-BUTTON-BAR,ROOM-DRAWN,SAID-ONCE,SAME-TOOL-STUDY,SCENE-3D,SCENE-PICTURES-REVIEWED,SEAT-CHECK-IN-40,SEAT-KNOWN-AT-END,SEAT-TEAM-OFFLINE,SEATS-FOLLOW-LIST,SENT-REPORT-STAYS,SESSION-DECISION-FIRST,SESSION-ISSUE-STATUS,SESSION-ONE-TEAM,SFLCAS-PUBLISHED-ITEMS,SHARE-OF-TWO-ROLES,SHARED-DEVICE-ACCOUNT,SHARES-PER-WEEK,SIMULTANEOUS-TEAM-SHARES,STANDINGS-WHOLE-CLASS,STARTERS-BY-GENRE,STATION-RETURN-TIME,STATION-TEAM-BALANCE,STATION-TEAM-DECISION,STATION-TIME-NEW-TEAM,STORY-FACTS,STORY-FACTS-LAW,STORY-REPORTS-RECORDED,STORY-TOTAL-TIME,STORY-WORDS-FEEDBACK,STORY-WORDS-REVIEWED,STORY-WORDS-TRADE,STRUCTURED-TYPING-TURNS,STUDENT-DIALOGS-INLINE,SUBMIT-REVIEW-INLINE,SUGGESTED-GRADE-KEY-ONLY,SURVEY-INSTANT,SURVEY-Q1-ONE-ARM,SURVEY-REFUSAL-DEVICE,TEACHER-COPY-FIRST-LESSON,TEACHER-FILES-EXCEL,TEAM-PROGRESS-STORIES,TEAM-REPORT-STAYS,TEAM-STORY-RESOLUTION,TILT-CHROME-152,TRAINING-OUTSIDE-LESSON,TRAINING-WEEK-ZERO,UNMEASURED-DASHBOARD,UNMEASURED-LONGITUDINAL,UNREAD-ATTENDANCE,UNREAD-GRADEBOOK,WAVE-SENT-SAID-FIRST,WORD-BANK-B1,WORD-BANK-SIX-WORDS,WORDS-AT-THE-BLANK');
});

// Fails without the two fields that ARM-ON-REOPEN lacked, and passes with them.
test('every entry says which columns it touches and what is not corrected', () => {
    for (const s of loadForReal().MARSVET_exportSeams().knownDiscontinuities) {
        if (s.id === '33b-paper-id-namespace') continue;   // a note of another shape
        assert.deepEqual(Object.keys(s.columns || {}).sort(), ['corrected', 'flag', 'raw'], s.id);
        assert.ok(s.notFolded && s.detection, s.id);
    }
});

// Fails without the condition that each of the three lacked: without it, the
// rule also caught a class given its arm in the middle of a lesson, an arm that
// arrived before the first station, and a Recorder who had just left.
test('three rules to find affected rows leave the ordinary rows out', () => {
    const rule = (id) => loadForReal().MARSVET_exportSeams().knownDiscontinuities.find((s) => s.id === id).detection;
    assert.match(rule('ARM-ON-REOPEN'), /after an earlier one of the same session that carries an arm/);
    assert.match(rule('ARM-CHANGE-REDRAWS'), /after a location_visit, to AR_SYMMETRIC or from it to AR_ASYMMETRIC/);
    assert.match(rule('SEAT-TEAM-OFFLINE'), /more than 30 seconds after they began/);
});

test('demo consent placement has an approximate boundary without changing logged values', () => {
    const change = loadForReal().MARSVET_exportSeams().knownDiscontinuities.find(s => s.id === 'DEMO-CONSENT-INLINE');
    assert.ok(change);
    assert.equal(change.fixCommittedUtc, '2026-12-17');
    assert.equal(change.boundaryIsApproximate, true);
    assert.deepEqual(Object.values(change.columns), [null, null, null]);
    assert.match(change.detection, /no event/i);
});

// MV-X-03 and MV-X-12. Fails against the unmodified tree: 1 of 1.
test('the class camera and review changes have approximate boundaries and disclose their logging', () => {
    const seams = loadForReal().MARSVET_exportSeams().knownDiscontinuities;
    for (const [id, evidence] of [['CAMERA-CLASS-FIXED', /ar_camera_choice stops in class tabs/], ['SUBMIT-REVIEW-INLINE', /writing_submission is logged as before/]]) {
        const change = seams.find(s => s.id === id);
        assert.ok(change, id);
        assert.equal(change.fixCommittedUtc, '2026-12-16');
        assert.equal(change.boundaryIsApproximate, true);
        assert.match(change.detection, evidence);
    }
});

test('student dialog placement is dated without a change to logging', () => {
    const seams = loadForReal().MARSVET_exportSeams().knownDiscontinuities;
    const change = seams.find(s => s.id === 'STUDENT-DIALOGS-INLINE');
    assert.equal(change.fixCommittedUtc, '2026-12-17');
    assert.equal(change.boundaryIsApproximate, true);
    assert.match(change.summary, /in-page cards/);
    assert.match(change.detection, /logging is unchanged/);
});

test('a REAL load publishes the live O-07 constants, not "unknown"', () => {
    // Guards against "unknownms" in the codebook. The block quotes
    // MARSVET_O07_SEAM, which is a top-level `const` in the export module — and
    // a top-level const in a classic script is NOT a property of `window`. With
    // the seam module loaded exactly as a page loads it, and nothing supplied by
    // the fixture, a missing assignment would publish:
    //
    //     detection: "same role + same location_index, timestamps within unknownms"
    //
    // into the codebook of a live export. The export module now assigns the
    // constant to `window` explicitly.
    for (const mod of ['ar-app/analytics/data-export.js',
                       'ar-app/analytics/research-analytics-export.js']) {
        const o07 = loadForReal(mod).MARSVET_exportSeams()
            .knownDiscontinuities.find((d) => d.id === 'O-07');
        assert.equal(o07.fixCommittedUtc, '2026-07-25T16:04:59Z', `${mod}: stale or unread`);
        assert.match(o07.detection, /within 2000ms/, `${mod}: the window is not the live one`);
        assert.ok(!/unknown/.test(JSON.stringify(o07)), `${mod}: published an unread constant`);
    }
});

test('and it quotes the window the export ACTUALLY dedupes with', () => {
    // Not a second copy of the number. Change the constant and the codebook
    // follows it; that is the whole reason the read is lazy instead of a
    // literal in the seam module.
    const ctx = loadForReal();
    const o07 = ctx.MARSVET_exportSeams().knownDiscontinuities.find((d) => d.id === 'O-07');
    assert.match(o07.detection, new RegExp(`within ${ctx.MARSVET_O07_SEAM.DEDUPE_WINDOW_MS}ms`));
    assert.equal(o07.fixCommittedUtc, ctx.MARSVET_O07_SEAM.COMMIT_UTC);
});

test('the three copies of the O-07 constant still agree', () => {
    // Three export modules each own a copy, because the dedupe is runtime code
    // that must not stop working when a documentation file fails to load. Each
    // publishes onto the same global. Divergence would mean the codebook quotes
    // one window while the CSV was collapsed with another — a discrepancy in
    // the metadata instead of the metric.
    const seen = new Set();
    for (const mod of ['ar-app/analytics/data-export.js',
                       'ar-app/analytics/research-analytics-export.js']) {
        const c = loadForReal(mod).MARSVET_O07_SEAM;
        seen.add(`${c.COMMIT_UTC}|${c.DEDUPE_WINDOW_MS}`);
    }
    assert.equal(seen.size, 1, `the copies disagree: ${[...seen].join('  vs  ')}`);
});

test('the lazy read is lazy — load order of the two files cannot matter', () => {
    const ctx = loadSeams({ o07: { COMMIT_UTC: '2026-01-01T00:00:00Z', DEDUPE_WINDOW_MS: 1234 } });
    const o07 = ctx.MARSVET_exportSeams().knownDiscontinuities.find((d) => d.id === 'O-07');
    assert.equal(o07.fixCommittedUtc, '2026-01-01T00:00:00Z');
    assert.match(o07.detection, /1234ms/);
});

test('a missing O-07 constant says "unknown" rather than publishing undefined', () => {
    const ctx = loadSeams({ o07: null });
    const o07 = ctx.MARSVET_exportSeams().knownDiscontinuities.find((d) => d.id === 'O-07');
    assert.equal(o07.fixCommittedUtc, 'unknown');
    assert.ok(!/undefined/.test(JSON.stringify(o07)),
        'a published seam must never contain the word undefined');
});

// ---------------------------------------------------------------------------
// Absence is announced, never silent.
// ---------------------------------------------------------------------------

test('if the seam module never loads, the export SAYS so', () => {
    // An absent `knownDiscontinuities` key reads as "there are none", which is
    // a confident claim of continuity — worse than the bug the row fixes.
    //
    // The marker CANNOT live in the seam module: the case it covers is that
    // module not having loaded. So it is the export module's fallback, and the test
    // loads the export module ALONE, exactly as a page with a broken script tag
    // would. The first version of the test reached for the marker inside the
    // seam module and could never have found it there.
    for (const mod of ['ar-app/analytics/data-export.js']) {
        const ctx = {
            console: { warn() {}, error() {}, log() {} },
            document: { addEventListener() {}, querySelector: () => null, createElement: () => ({ style: {} }) },
            localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
            navigator: { userAgent: 'test', onLine: true },
            setTimeout, clearTimeout, setInterval, clearInterval, fetch: () => Promise.resolve(),
            Blob: class {}, URL: { createObjectURL: () => '', revokeObjectURL() {} },
        };
        ctx.window = ctx;
        vm.createContext(ctx);
        vm.runInContext(read(mod), ctx);        // the seam module is NOT loaded
        assert.equal(typeof ctx.MARSVET_exportSeams, 'undefined',
            `${mod}: the seam module must genuinely be absent for this test to mean anything`);

        const s = vm.runInContext('marsvetExportSeams()', ctx);
        assert.equal(s.knownGaps[0].id, 'SEAMS-UNAVAILABLE', mod);
        assert.equal(s.knownDiscontinuities[0].id, 'SEAMS-UNAVAILABLE', mod);
        assert.match(s.knownGaps[0].summary, /Do not read their absence as continuity/);
    }
});

test('no export module falls back to a silent {}', () => {
    // The shape to refuse: `...(window.X ? window.X() : {})` publishes
    // an export with no knownDiscontinuities key at all, which is exactly the
    // confident claim of continuity the marker exists to refuse.
    // The third module is the ONLY producer of analysis_main and
    // analysis_longitudinal, the flagship files, so it needs an accessor or
    // those two would ship with no gaps and no discontinuities. The page
    // loaded export-seams.js, which is what the reachability test above checks;
    // loading it is not the same as attaching it.
    for (const rel of ['ar-app/analytics/data-export.js',
                       'ar-app/analytics/research-analytics-export.js']) {
        const body = code(read(rel));
        assert.ok(!/MARSVET_exportSeams\(\)\s*:\s*\{\s*\}/.test(body),
            `${rel}: an empty-object fallback publishes silence as continuity`);
        assert.match(body, /function marsvetExportSeams\(\)/,
            `${rel}: spreads the seams but has no announcing fallback`);
    }
});

test('the analysis datasets actually carry the seams to the analyst', () => {
    // The module is IIFE-wrapped (deliberately — data-export.js declares the
    // same top-level const), so the accessor is not a global and the VM loop
    // above cannot reach it. Pin the seam-bearing method and its wiring
    // instead, which is the part that decides whether an analyst ever sees it.
    const body = code(read('ar-app/analytics/research-analytics-export.js'));
    assert.match(body, /exportSeams\(\) \{/, 'a seam-bearing entry point exists');
    assert.match(body, /appliesTo: \['analysis_main', 'analysis_longitudinal'\]/);
    assert.match(body, /\.\.\.marsvetExportSeams\(\),/);
    // NOT folded into formatExport: that is the shared serialiser for ~15
    // tables and two suites parse its current array shape directly.
    const fe = body.indexOf('formatExport(tableName, records, format)');
    assert.ok(fe > 0);
    assert.match(body.slice(fe, fe + 200), /return JSON\.stringify\(records, null, 2\);/);
});

test('the dashboard downloads the seam companion beside the datasets', () => {
    // Loading the seam module on the page was never the test — nothing called
    // the accessor, so the seams reached the page and not the analyst.
    const dash = read('ar-app/analytics/teacher-dashboard.html');
    const at = dash.indexOf('async function exportAnalysisDataset(format)');
    assert.ok(at > 0);
    const fn = dash.slice(at, at + 2600);
    assert.match(fn, /ex\.exportSeams\(\), `analysis_seams_\$\{dateStr\}\.json`, 'application\/json'/);
    // Both formats — the JSON path was as bare as the CSV one — and after the
    // empty-study guard, so an empty study still short-circuits.
    const guard = fn.indexOf("indexOf('No analysis_main')");
    assert.ok(guard > 0 && fn.indexOf('exportSeams') > guard);
});

test('the seams are written down in exactly one place', () => {
    // The whole point of a shared home: a block written into an export module
    // can sit in a module nobody loads.
    // Keyed on the seam IDS, not on the array literal's punctuation: the point
    // is that a given seam is written down once, and a reformat must not be
    // able to slip a second copy past the check.
    const IDS = ['C1-DNT', 'O-07', '33b-paper-id-namespace'];
    const offenders = [];
    for (const rel of ['ar-app/analytics/data-export.js',
                       'ar-app/analytics/research-analytics-export.js']) {
        const body = code(read(rel));
        for (const id of IDS) {
            if (new RegExp(`id:\\s*'${id}'`).test(body)) offenders.push(`${rel} defines ${id}`);
        }
    }
    assert.deepEqual(offenders, [],
        `a seam is defined inside an export module again:\n  ${offenders.join('\n  ')}`);
    // And each is defined exactly once in the module that owns them.
    const seamBody = code(SEAMS);
    for (const id of IDS) {
        const n = (seamBody.match(new RegExp(`id:\\s*'${id}'`, 'g')) || []).length;
        assert.equal(n, 1, `${id} is written down ${n} times in export-seams.js`);
    }
});
