# P3 claims check

The page checks four statements in the technical paper (C1 to C4) against the
code. It is a report: no code changed for it.

Two states are kept apart, because C2 and C4 differ between them:

- **main `f454923`**: the code that was deployed when the paper was written.
- **PX branch `123f380`** (`claude/mars-vet-px-sandbox-4dcizt`): the code the
  PX sandbox runs. It is main plus the PX scripts, the two class settings
  "Information" (A3) and "Deliberation time before group decisions" (A4), and
  the marker and camera copy fixes (A5).

C2a's branch column also covers one later fix, on `px/arm-window-fix`: a
student who carries a research arm always runs the 30-second window, and a
device the app matches to no class drops the class settings it had cached.
Nothing else in the report depends on it. Its evidence has its own table under
C2a, with line numbers exact at that branch's tip.

C2b's branch column covers the leaderboard scoring setting the owner approved
afterwards, built on `px/leaderboard-weights`. Its evidence also has its own
table, under C2b, with line numbers exact at that branch's tip.

Every cited line was read in both trees, with `git show f454923:<path>` for main
and the working tree at `123f380` for the branch. Line numbers are exact at the
commit named in each column. A dash means the line does not exist in that
state. If the code moves, follow the symbol or string named beside the number.
All paths are from the repo root.

## Status after PR #986 (30 October 2026)

The owner's rule: the platform follows the manuscript, and the manuscript stays
as written. PR #986 builds what the check found missing, so every claim below
now holds. The sections after the table record the code as the check found it,
at `f454923` and `123f380`; their "Suggested wording" paragraphs are
superseded. Symbols are named instead of line numbers.

| Claim | Now | Where |
|---|---|---|
| **C1a** | TRUE | A class setting, `cefrLevel` (A1, A2, B1 or B2; B1 when absent), in the hub's Settings sub-tab and New class modal. `mcValidCefrLevel` in `hub.html` and `validClassSettingsValues` in `firestore.rules` check it; the student app caches it in `_applyClassSettings`, `getStudentCEFRLevel` returns it, and every session records it. Test: `tests/unit/cefr-class-setting.test.mjs`. |
| **C1b** | TRUE | Every scenario, the training scenario and the two extension scenarios included, declares `cefrVariants`: A1 to B2 mapped to vocabulary tiers, scaffolding modes and toggleable writing supports. Per-learner adaptation stays specified, not built, as the manuscript says. Test: `tests/unit/cefr-content-model.test.mjs`. |
| **C2a** | TRUE | Deliberation time before group decisions is a class setting, 10 to 60 s, with the default (30 s) marked in the hub's choice list and its help text; the window ends early once every teammate has suggested an answer. A research condition keeps the study's 30 s. |
| **C2b** | TRUE | Leaderboard scoring is a per-class choice of three presets; the defaults (35/25/25 and +15) are shown in the hub and in `docs/architecture/04-collab-realtime.md`. A class with a research condition keeps the defaults. |
| **C3** | TRUE | The student app's root size is `clamp(1rem, 0.94rem + 0.3vw, 1.125rem)` times the learner's text-size choice, and no small text goes below 0.75rem (12 px at the default scale; the AR overlay keeps 11 px as its own floor and follows the text-size choice). Test: `tests/unit/learner-text-floor.test.mjs`. |
| **C4** | TRUE with the camera switch off; FALSE for the camera mode from 27 November 2026 | No marker or camera wording is left in anything a student sees with the switch off; the "ANCHOR LOCKED" badge and the unused camera key are gone. Since 26 November 2026 a camera AR mode is built behind a safety switch (`CAMERA_AR_ENABLED` in `ar-app/js/camera-ar-config.js`). It shipped off until 27 November 2026, and is **on** from then (the owner's decision, for the pilots): a student in an AR class now sees each station through the phone camera on its printed card, the consent screen carries its camera line, and the camera mode's wording reaches the scene viewer. So C4 is false for the app as deployed from that day, and the manuscript has to describe the camera mode for any session after it (the seam `CAMERA-AR-ON` in the exports marks it). With the switch set off again, no page asks for the camera and its wording, kept in the camera mode's own files, reaches no page; `tests/unit/camera-ar-switch.test.mjs` pins that, and the copy linter's `no-markers` rule exempts only those files. `Permissions-Policy` refuses the camera (`camera=()`) on every route except `scene-viewer.html`, which allows the site itself (`camera=(self)`). The camera demo (`camera-demo.html`, linked from the public demo page) shows the camera mode whatever the switch says, in demonstration tabs on sample data only. |

## Summary at the time of the check

| Claim | main `f454923` | PX branch `123f380` | In one line |
|---|---|---|---|
| **C1a** "The operative CEFR level is set by the educator for a whole class" | NOT FOUND | NOT FOUND | No CEFR control or class level field exists. The student app's level lookup returns a fixed `'B1'`, and nothing calls it. |
| **C1b** "A CEFR-referenced content model was authored for every scenario" | NOT FOUND | NOT FOUND | No scenario has content that differs by level. Each carries a band label (`A2-B1` or `B1-B2`) that no app code reads. |
| **C2a** "The deliberation floor … [is] educator-configurable with documented defaults" | NOT FOUND | PARTLY TRUE | Main: a fixed 30 s. Branch: a class setting, 10 to 60 s, default 30, for students without a research arm; every research arm runs 30 s and the row is read-only on research-pinned classes. In both, the window is a maximum that lifts early, not a floor. |
| **C2b** "… the leaderboard weighting [is] educator-configurable with documented defaults" | PARTLY TRUE | TRUE on `px/leaderboard-weights` (presets; defaults 35/25/25/+15 shown in the hub and in `04-collab-realtime.md`) | Main: fixed weights in code (0.35, 0.25, 0.25, plus a flat 15-point consensus bonus), written down only in developer docs. Branch: a per-class choice of three presets with the defaults stated where the teacher chooses and on the class's leaderboard; a class with a research condition keeps the defaults. |
| **C3** "A minimum text size scaled to the viewport guards small-screen readability" | PARTLY TRUE | PARTLY TRUE | Only the AR scene viewer's overlay text uses `clamp(px, vw, px)`. Its floors are fixed pixel sizes that take effect only below about 310 to 350 px wide. |
| **C4** Marker and camera wording: the AR view tracks markers and uses the camera | FALSE | FALSE | Neither tree tracks markers or opens the camera. On main, 23 places in the app's copy said otherwise; the branch rewords all of them. Three related items are left for the owner to decide. |

## C1a. "The operative CEFR level is set by the educator for a whole class"

**Verdict: NOT FOUND on main and on the PX branch.**

No screen lets a teacher choose a CEFR level, for a class or for anyone, and the
word "CEFR" does not occur in the teacher hub in either tree. A class record
holds a name, a subject track, a curriculum week and a pseudonymised id; on the
branch it can also hold the two new settings, deliberation time and information
mode. The student app does have a level lookup, but it returns a fixed `'B1'`
and no code calls it. The only teacher-facing CEFR panel, in the standalone
dashboard, never renders and was designed for one level per student plus a
session-wide override, not for a class.

| File | main | branch | Verbatim quote | Why it matters |
|---|---|---|---|---|
| `ar-app/hub.html` (`mcV2SubmitCreateClass`) | 12306 | — | `classes.push({ name, week, track });` | The class a teacher creates on main has no level field. `grep -ci cefr ar-app/hub.html` returns 0. |
| `ar-app/hub.html` (`mcV2SubmitCreateClass`) | — | 12581 | `const newClass = { name, week, track };` | Same on the branch. Lines 12583 and 12584 add only `deliberationSeconds` and `infoMode`, and only when they differ from the defaults. `grep -ci cefr` still returns 0. |
| `ar-app/hub.html` (`saveClasses`) | 7438-7442 | 7462-7466 | `db.collection('teacherClasses').doc(window.currentTeacher.uid)` | The class document in Firestore is `{ classes: stamped, ownerUid, updatedAt }`. No level is stored for a class. |
| `ar-app/hub.html` (`mcRenderSettingsSubtab`) | 9908 | 10026 | `hubT('hub.mc.settings.condHdr', 'Research condition'),` | The Settings rows on main are Research condition (9908), Curriculum week (9915), Class name (9922) and Delete Class (9897). On the branch they are Research condition (10026), Curriculum week (10033), Information (10040), Deliberation time before group decisions (10050), Class name (10061) and Delete Class (10015). None sets a level, and neither does the New class modal. |
| `firestore.rules` | 1444-1445 | 1444-1445 | `// world-readable at settings/classes. Docs hold class names + week` | The rules describe class docs as names, week numbers and spec ids. The branch adds two optional, range-checked fields (comment at 1453-1456); neither is a level. |
| `ar-app/app.js` | 6854 | 6855 | `this._applyClassTrack(matched);` | When the student app matches a student to a class, it applies the track, then the week (main 6856, branch 6863). The branch also applies the two class settings in between (6861, `this._applyClassSettings(matched);`). No level is read. |
| `ar-app/app.js` (`getStudentCEFRLevel`) | 1089-1091 | 1089-1091 | `return 'B1'; // Default level` | `this.cefrEnabled = true;` (875), but nothing defines `window.CEFRContentAdapter`, so the lookup returns `'B1'`. Its only callers are `adaptContentForCEFR` (1117, call at 1122) and `getCEFRScaffoldingConfig` (1136, call at 1141), and nothing calls either of those. |
| `ar-app/app.js` | 1101 | 1101 | `this.studentCEFRLevel = await window.CEFRContentAdapter.getEffectiveLevel(email);` | Even the unused path looks a level up per student email, not per class. |
| `ar-app/teacher-dashboard/dashboard.js` | 3535-3537 | 3536-3538 | `// teacher-dashboard/index.html has no #cefr-panel, so every method below` | The CEFR panel never renders: `initCEFRManagement` takes the `if (!cefrShipped) {` branch (main 3548, branch 3549). |
| `ar-app/teacher-dashboard/dashboard.js` | 3626 | 3627 | `When enabled, content adapts to each student's individual CEFR level.` | The panel was designed around each student's own level. |
| `ar-app/teacher-dashboard/dashboard.js` | 3671 | 3672 | `<div class="override-help">Override all individual levels for this session</div>` | The only group-wide level is a session override. `this.cefrSessionOverride = level \|\| null;` (main 3845, branch 3846) keeps it in memory, with no class key. |
| `ar-app/teacher-dashboard/dashboard.js` | 3995 | 3996 | `async setStudentLevel(email, level) {` | The setter is keyed by student email and hands off to `window.CEFRLearnerModel` (main 4000, branch 4001), which nothing defines. |
| `firestore.rules` | 1198 | 1198 | `// learner's identity-linked CEFR profile (doc id = sanitised email).` | The only CEFR store in the rules is per learner. |
| `ar-app/scenarios-shared.js` | 34 | 34 | `* content would be adapted based on each student's teacher-set CEFR level.` | The design note says the model is per student; line 24 marks it DORMANT. |
| `ar-app/js/research-config.js` (`getScaffoldingLevel`) | 74 | 74 | `getScaffoldingLevel(weekNumber) {` | The one class-wide "level" a teacher controls comes from the week: HIGH for weeks 0 to 3, LOW for weeks 4 to 6 (`SCAFFOLDING_LEVELS: ['HIGH', 'LOW'],` at 54). It is not a CEFR band. |

**Suggested wording.** "The current prototype does not set CEFR levels
operationally. The educator gives each class a name, a subject track and a
curriculum week, and the week sets the scaffolding level (high for weeks 0 to 3,
low for weeks 4 to 6). Scenarios carry a descriptive target band (A2–B1 for the
Week 0 training scenario, B1–B2 for the others) that the software does not act
on. Per-student CEFR levels with a session-wide teacher override were designed
but are not active."

## C1b. "A CEFR-referenced content model was authored for every scenario"

**Verdict: NOT FOUND on main and on the PX branch.**

No scenario has content written for different CEFR levels. Loading the three
scenario files the pages use (`scenarios-shared.js`, `scenarios-hvac.js`,
`scenarios-tourism.js`) in a VM gives 14 entries with 13 unique ids, because the
Week 0 training scenario is in both subjects; none declares `cefrVariants`, so
the helper returns the same generic template for all 14. Each scenario has only
a band label, `"A2-B1"` for Week 0 and `"B1-B2"` for the twelve subject
scenarios, and no app code reads it. The one CEFR model is a generic A1 to B2
template of presentation settings, which its own file calls dormant.

The scenario files are identical in both trees; only `hub.html` and
`known-unknowns.md` have different line numbers below.

| File | main | branch | Verbatim quote | Why it matters |
|---|---|---|---|---|
| `ar-app/scenarios-shared.js` | 24 | 24 | `* CEFR CONTENT ADAPTATION MODEL (Phase 5) — DORMANT` | The shared scenario file marks the model dormant. Both pages load it: `hub.html` (main 4977, branch 4996) and `index.html` (1503 in both). |
| `ar-app/scenarios-shared.js` | 28 | 28 | ``scenario declares a `cefrVariants` object. The template and helper below are`` | The file states that no scenario declares variants. The VM parse agrees: 0 of 14 entries. |
| `ar-app/scenarios-shared.js` | 96 | 96 | `const CEFR_VARIANTS_TEMPLATE = {` | The only CEFR model: one template keyed A1, A2, B1, B2, holding presentation settings (`vocabularyLevel`, `scaffoldingMode`, `readingTimeMultiplier`, `showWordBank`, `hintAvailability` and others). It is the same for every scenario. |
| `ar-app/scenarios-shared.js` | 153 | 153 | `return CEFR_VARIANTS_TEMPLATE;` | `getCEFRVariantsForScenario` falls back to the template; it does so for all 14 entries. |
| `ar-app/scenarios-shared.js` | 156 | 156 | `// Exported for a future content adapter; no shipped page reads either export.` | Under `ar-app/`, the two exported names occur only in their definitions and their `window` exports, here and in the canonical `scenarios-data.js` that `scripts/build-scenarios.mjs` splits into the three loaded files. No page loads `scenarios-data.js` itself. |
| `ar-app/scenarios-hvac.js` | 24 | 24 | `"targetLevel": "A2-B1",` | The Week 0 scenario has only a band label. `scenarios-tourism.js` line 24 is the same. |
| `ar-app/scenarios-hvac.js` | 1361 | 1361 | `"targetLevel": "B1-B2",` | All twelve subject scenarios carry the same label: HVAC lines 1361, 2770, 4138, 5552, 8126, 9422; Tourism lines 1361, 2664, 3934, 5405, 6780, 8201. |
| `ar-app/hub.html` | 14071, 16108 | 14351, 16388 | `targetLevel: 'B1-B2',` | Teacher-made scenarios (the editor and the story wizard) get the same label hard-coded. The two writes are the only other occurrences under `ar-app/` apart from the 14 labels in the canonical `scenarios-data.js`, which no page loads. No app code reads `targetLevel`. |
| `tests/unit/hvac-legacy-scenario-metadata.test.mjs` | 92 | 92 | ``assert.equal(s.targetLevel, 'B1-B2', `${id} targetLevel`);`` | The only reader of `targetLevel` is the test, which checks the label is present. |
| `ar-app/app.js` | 1091 | 1091 | `return 'B1'; // Default level` | No level-specific content is ever selected (see C1a). |
| `ar-app/analytics/data-export.js` | 306 | 306 | `this.cefrVocabulary = {` | A second A1 to B2 artefact: an HVAC word list that nothing reads. It is not scenario content. |
| `docs/architecture/known-unknowns.md` | 81 | 84 | `Whether the CEFR adaptation model is planned or abandoned.` | The architecture docs say the same as the code. |
| `tests/unit/cefr-header-dormant.test.mjs` | 98 | 98 | `test('4. the fact behind the header: no scenario declares cefrVariants', () => {` | A unit test fails if any scenario adds `cefrVariants`, so the absence is enforced. |

**Suggested wording.** "Each scenario is tagged with a broad target CEFR band
(A2–B1 for the Week 0 orientation, B1–B2 for the twelve sector scenarios). The
tag is descriptive; the software does not act on it. A generic A1–B2
adaptation template was designed but is not active, and no scenario has
content that differs by CEFR level."

## C2a. "The deliberation floor … [is] educator-configurable with documented defaults"

**Verdict: NOT FOUND on main. PARTLY TRUE on the PX branch.**

On main, the discussion window before a group decision is a fixed 30 seconds
in code, with no teacher control and no documented default. On the PX branch, a
teacher sets it per class under "Deliberation time before group decisions" (10
to 60 seconds, "30 seconds (default)"), except on a class with a pinned research
condition, where the row is read-only, and a student who carries a research arm
always runs 30 seconds whatever the class stores. In both states the window is a
maximum, not a floor: in team mode the Recorder's official submit is held until
the window runs out **or** every teammate has posted a suggestion, whichever
comes first. With a team of two, one teammate's tap can lift the hold within a
second or two.

Details that matter for a methods section:

- **Main.** No teacher control, stored field or scenario field changes the
  window. The scenario files' `minimumDiscussionTime` field (24 occurrences) is
  never read. The 30 s is written only in the code, the timer chip's markup, a
  unit test and an internal architecture doc, always as a fixed value and never
  as a default shown to a teacher.
- **Branch: where the setting lives.** Settings → "Deliberation time before
  group decisions", and the same field in the New class modal; 10 to 60 seconds
  in steps of five. The Firestore rules refuse a value outside 10 to 60 for a
  teacher's first ten classes; past those, the hub and the student app both
  discard it.
- **Branch: research classes.** While a research condition is pinned, the row
  is read-only and shows "30 seconds (default)". At `123f380` a value set
  before the pin kept applying to the class's students until the teacher
  picked 30 again. With the fix the student side decides: any device that
  carries a research arm (an `AR_*` or `PAPER_*` value, in ConditionSystem or
  its stored copy) resolves 30 s whatever is cached, and the app caches no
  class value for a team that carries an arm, so a value set before the pin
  stays in the class record but does not apply to students who carry the arm.
  That also covers teams armed from the Teams tab in an unpinned class, and
  teams that keep their arm when a pin is cleared. Every `decision_made` event
  records the window it ran under, so research decisions log 30.
- **Branch: who gets it.** Only students the app matches to a class record,
  and who carry no research arm, receive the setting. The value is cached on
  the device. At `123f380` the matcher left that cache in place when it found
  no class (`app.js` 6730, 6735 and 6849, all inside `_applyClassWeek`), so
  anyone it did not match kept whatever the device last cached. With the fix
  it drops the cache when the device has no team or no class matches the team,
  including a match it refuses as ambiguous, so they get 30 s from the next
  class-list read; an empty class list still changes nothing. Signing out
  ("Log out" in the student's profile panel, "Sign out" on the login page),
  "Continue as Guest" and a sign-in under a different account also clear the
  cache with the rest of the previous student's device state
  (`MARSVET_clearStudentState`, `ar-app/firebase-config.js` 164). A changed
  value applies from the next scene load, and a decision already open keeps
  its window.
- **Both: the hold.** It applies only in team mode (a team id and more than one
  member). Minimising and reopening the decision panel resumes the countdown,
  so the window counts time with the panel open.

### Evidence on main `f454923`

| File | Line | Verbatim quote | Why it matters |
|---|---|---|---|
| `ar-app/js/decision-system.js` | 10 | `const DISCUSSION_WINDOW_SECONDS = 30;` | The window is a module constant. The comment above it (7-9) calls it the one source for the countdown, the resume path and the analytics. |
| `ar-app/js/decision-system.js` | 19 | `this.discussionTime = DISCUSSION_WINDOW_SECONDS;` | The constructor seeds from the constant and takes no options. |
| `ar-app/js/decision-system.js` (`startTimer`) | 1118-1119 | `? Math.min(DISCUSSION_WINDOW_SECONDS, Math.ceil(n))` | Any value passed in is clamped down to 30, and a fresh decision starts at 30 (`: DISCUSSION_WINDOW_SECONDS;`). |
| `ar-app/js/decision-system.js` | 653 | `this._discussHold = !!(this.teamId && this.teamSize > 1);` | The hold exists only in team mode. |
| `ar-app/js/decision-system.js` | 34 | `// reaches 0 or every teammate's suggestion is in.` | The code's own description (31-34): the submit stays disabled until the timer reaches 0 or all suggestions are in. That is a maximum, not a minimum. |
| `ar-app/js/decision-system.js` | 1898 | `if (this._discussHoldActive() && this._allSuggestionsIn()) {` | Early exit: once every teammate has suggested, the timer stops and the hold lifts (`this._liftDiscussHold();` at 1905). |
| `ar-app/js/decision-system.js` (`onTimerEnd`) | 1188 | `this._liftDiscussHold();` | The other way the hold ends is the timer running out, so 30 s is the longest the submitter can be held. |
| `ar-app/js/decision-system.js` (`_allSuggestionsIn`) | 1201 | `if (!need) return true;` | Only `teamSize - 1` suggestions are needed (1200); in a team of two, one teammate's tap lifts the hold. |
| `ar-app/js/decision-system.js` | 1470 | `'Discuss with your team first — you can submit when the timer ends or every teammate has made a suggestion.',` | The note students see states the either/or rule. |
| `ar-app/js/decision-system.js` (`reopen`) | 587 | `this.startTimer(this.discussionTime);` | Reopening a minimised panel resumes the remaining seconds, so the 30 s counts time with the panel open; the wall-clock hold can be longer. |
| `ar-app/scene-viewer.html` | 1241 | `<div class="decision-timer" id="decision-timer">⏱️ Discuss: 30s</div>` | The timer chip's markup also says 30 s. |
| `ar-app/scenarios-hvac.js` | 2616 | `"minimumDiscussionTime": 5,` | An inert scenario field: 6 in HVAC, 6 in Tourism, 12 in `scenarios-data.js`. A grep of `ar-app/`, `tests/`, `scripts/` and `functions/` finds no reader. |
| `docs/architecture/01-student-flow.md` | 522-523 | ``(`teamId` and team size > 1) a **30-second discussion window**`` | The only prose documentation is an internal architecture doc, and it describes a fixed constant, not a default. |
| `tests/unit/minors-content-and-scoring.test.mjs` | 325 | `assert.match(DS, /const DISCUSSION_WINDOW_SECONDS = 30;/);` | The tests pin the literal 30. |
| `ar-app/hub.html` | 12764 | `const durationMinutes = autoLockMinutes ? parseInt(autoLockMinutes) : 45;` | The hub's only timer setting on main is the live-session auto-lock, in minutes. It is unrelated to the decision window. |

### Evidence on the PX branch `123f380`

| File | Line | Verbatim quote | Why it matters |
|---|---|---|---|
| `ar-app/hub.html` (`mcRenderSettingsSubtab`) | 10050 | `hubT('hub.mc.settings.delibHdr', 'Deliberation time before group decisions'),` | The Settings row. Its select is `#mc-settings-deliberation` (10056) and its handler `mcSettingsUpdateDeliberation` (10142). |
| `ar-app/js/hub-i18n.js` | 321 | `'hub.mc.settings.delibHelp':      { en: 'How long a team discusses before it can submit a group decision. It ends early once every teammate has suggested an answer.',` | The help text a teacher sees says the window ends early. The teacher hub renders English only. |
| `ar-app/hub.html` (`mcDeliberationOptionsHtml`) | 9845 | `const values = defaultOnly ? [30] : [10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60];` | The choices: 10 to 60 s in steps of five. The 30 s option is labelled `'{n} seconds (default)'` (`hub-i18n.js` 328). |
| `ar-app/hub.html` (`mcValidDeliberationSeconds`) | 9820 | `return Number.isInteger(n) && n >= 10 && n <= 60;` | The hub accepts exactly the integers 10 to 60. |
| `firestore.rules` (`validClassSettingsValues`) | 1474 | `return seconds is int && seconds >= 10 && seconds <= 60 &&` | The backend refuses any other value for the first ten classes in a teacher's list; past index 9, the hub and the student app both clamp (comment at 1461-1471). |
| `ar-app/hub.html` (`mcDeliberationLocked`) | 9862 | `return !!mcClassPinnedCondition(className);` | The row is read-only while the class has a pinned research condition. The help then reads "Set by the research condition above: the discussion window is part of the study design." (10054). |
| `ar-app/hub.html` (`mcSettingsUpdateDeliberation`) | 10150 | `if (locked && secs !== 30) {` | On a pinned class, the handler refuses every value except 30, which clears a value set before the pin. |
| `ar-app/hub.html` (`mcV2SyncNewClassLocks`) | 12492 | `if (locked) delibSel.value = '30';` | In the New class modal, choosing a research condition resets the field to 30 and disables it. |
| `ar-app/hub.html` (`mcV2SubmitCreateClass`) | 12583 | `if (deliberationSeconds !== 30) newClass.deliberationSeconds = deliberationSeconds;` | Only a non-default value is stored, and none when a research condition is chosen. |
| `ar-app/app.js` (`_applyClassSettings`) | 6970-6971 | `if (Number.isInteger(secs) && secs >= 10 && secs <= 60) {` | The student app caches a valid class value as `marsvet-deliberation-seconds` and removes anything else. It runs only for a student matched to a class record. |
| `ar-app/js/decision-system.js` | 14 | `const DISCUSSION_WINDOW_SECONDS = 30;` | Still 30, now the default. The bounds are `DISCUSSION_WINDOW_MIN_SECONDS = 10` (17) and `DISCUSSION_WINDOW_MAX_SECONDS = 60` (18). |
| `ar-app/js/decision-system.js` (`resolveDiscussionWindowSeconds`) | 1978-1985 | `? n : DISCUSSION_WINDOW_SECONDS;` | Missing, non-integer or out-of-range storage gives 30. |
| `ar-app/js/decision-system.js` (`triggerDecision`) | 682 | `this.discussionWindowSeconds = DecisionSystem.resolveDiscussionWindowSeconds();` | The window is read once per fresh decision, so a resumed decision keeps its window. |
| `ar-app/js/decision-system.js` (`startTimer`) | 1138-1142 | `? Math.min(full, Math.ceil(n))` | The countdown seeds from, and is capped at, the window in force for the decision. |
| `ar-app/js/decision-system.js` | 664 | `this._discussHold = !!(this.teamId && this.teamSize > 1);` | Unchanged: the hold exists only in team mode. |
| `ar-app/js/decision-system.js` | 45 | `// reaches 0 or every teammate's suggestion is in.` | Unchanged: the window is still a maximum. The early exit is at 1924 (`if (this._discussHoldActive() && this._allSuggestionsIn()) {`) with `this._liftDiscussHold();` at 1931; timer expiry lifts it at 1214; `if (!need) return true;` is at 1227. |
| `ar-app/js/decision-system.js` | 1496 | `'Discuss with your team first — you can submit when the timer ends or every teammate has made a suggestion.',` | The note students see is unchanged. |
| `ar-app/js/decision-system.js` | 931 | `discussionWindowSeconds: this.discussionWindowSeconds \|\| DISCUSSION_WINDOW_SECONDS,` | Each decision record carries its window; `ar-app/analytics/la-module.js` 1601 passes it into the `decision_made` event. Events logged before the setting existed ran under 30 s. |
| `ar-app/scene-viewer.html` | 1243 | `<div class="decision-timer" id="decision-timer">⏱️ Discuss</div>` | The chip's markup no longer hard-codes 30 s. |
| `docs/architecture/01-student-flow.md` | 535-538 | `teammate's suggestion is in. The window is 30 seconds` | The architecture doc now describes 30 s as a default that a class can override. `docs/architecture/02-teacher-flow.md` 363-365 and `docs/DATA_MODEL.md` 643-644 document the setting. |
| `tests/unit/deliberation-window-class-setting.test.mjs` | 270 | `test('case 13: a research-pinned class cannot change its window', () => {` | The setting, its propagation, its bounds and the research lock are pinned by 13 unit cases. |

### Evidence for the research-arm fix (`px/arm-window-fix`)

| File | Line | Verbatim quote | Why it matters |
|---|---|---|---|
| `ar-app/js/decision-system.js` (`resolveDiscussionWindowSeconds`) | 1988 | `if (DecisionSystem._deviceResearchArm()) return DISCUSSION_WINDOW_SECONDS;` | A device that carries a research arm gets 30 s before any class value is read. |
| `ar-app/js/decision-system.js` (`_deviceResearchArm`) | 2005 | `const isArm = (c) => typeof c === 'string' && /^(AR\|PAPER)_/.test(c);` | Any `AR_*` or `PAPER_*` value counts, read from `ConditionSystem.getCondition()` and then the stored `marsvet-condition` blob. It reads only. |
| `ar-app/js/decision-system.js` | 932 | `discussionWindowSeconds: this.discussionWindowSeconds \|\| DISCUSSION_WINDOW_SECONDS,` | Unchanged: each decision records the window it ran under, so 30 for a research arm. |
| `ar-app/app.js` (`_applyClassSettings`) | 6996, 7000 | `if (!teamArmed && Number.isInteger(secs) && secs >= 10 && secs <= 60) {` | No class value is cached for a team that carries an arm (`teamArmed = !!(team && team.condition);`), the same team check `_sharedInformation` makes. |
| `ar-app/app.js` (`_applyClassWeek`) | 6741-6742, 6862-6863 | `this._applyClassSettings(null);` | With no team, or no class matched, both cached settings are removed: 30 s and role-divided. |
| `ar-app/hub.html` (`mcRenderSettingsSubtab`) | 9937 | `? mcDeliberationOptionsHtml(30, true)` | A locked row shows "30 seconds (default)", disabled (10063), whatever the class stores. |
| `ar-app/js/hub-i18n.js` | 323 | `'hub.mc.settings.delibHelpLocked': { en: "Set by the research condition above: while it is assigned, students use the study's 30 seconds, because the discussion window is part of the study design. Clear the research condition to change it here.",` | The locked row's help. Unpinned, a class whose teams already carry an arm adds "Some teams in this class already carry a research arm, so their students keep the study's 30 seconds." (325). |
| `ar-app/hub.html` (`mcSettingsUpdateDeliberation`) | 10156 | `if (mcDeliberationLocked(selected)) {` | On a pinned class, the handler refuses every change; the stored value is kept. |
| `tests/unit/deliberation-window-class-setting.test.mjs` | 319 | `test('case 14: a device that carries a research arm resolves 30 s whatever the class cached', () => {` | Cases 13 to 17 pin the arm rule, the cache, the locked row and the handler; `tests/unit/class-info-mode-seam.test.mjs` case 15 (358) pins the no-match path. |

**Suggested wording.**

- For the study as deployed (main): "In team mode, the Recorder's official
  submit is held for up to 30 s, a fixed value in the deployed release, while
  teammates post advisory suggestions. The hold lifts when the timer expires or
  as soon as every teammate has suggested, so 30 s is the longest wait, not a
  guaranteed minimum."
- For the build with the class setting (the PX branch, if merged): "In team
  mode, the Recorder's official submit is held for up to a deliberation window
  that the educator sets per class (10–60 s, default 30 s) while teammates post
  advisory suggestions. The hold lifts when the window expires or as soon as
  every teammate has suggested, so the window is a maximum wait, not a
  guaranteed minimum. Students assigned to a research condition always have
  the 30 s window, and each logged decision records the window in force."

## C2b. "… the leaderboard weighting [is] educator-configurable with documented defaults"

**Verdict: PARTLY TRUE on main and at `123f380`; TRUE on
`px/leaderboard-weights`.** On main only "documented" holds, and only partly.

The leaderboard score uses four fixed values in code: word count 0.35, turn
balance 0.25 and information sharing 0.25, each normalised to a set range, plus
a flat 15-point bonus when the team reaches consensus. Nothing in the hub, the
dashboard, Firestore or the init options changes them, so "educator-configurable"
is NOT FOUND. The values are written down in a developer architecture doc and a
code comment, neither of which calls them defaults or is shown to educators;
the "MARS-VET Implementation Guide" the code cites is not in the repo. No
leaderboard setting was built at `123f380`; the owner approved one afterwards,
and it is on `px/leaderboard-weights` (below).

The files below are identical in both trees except `hub.html` and the unit
test, whose cited line 241 is the same in both.

| File | main | branch | Verbatim quote | Why it matters |
|---|---|---|---|---|
| `ar-app/js/leaderboard-system.js` | 14 | 14 | `// Updated scoring weights per MARS-VET Implementation Guide` | The cited guide is not in the repo (`git ls-files` matches "guide" only in two unrelated test files). |
| `ar-app/js/leaderboard-system.js` | 16 | 16 | `METRICS_WEIGHTS: {` | A literal property of `LeaderboardSystem`. A repo-wide grep finds only reads of it (212-214, 230-233), never an assignment. |
| `ar-app/js/leaderboard-system.js` | 17 | 17 | `wordCount: 0.35,        // Normalized word_count (20-150)` | Word count, weight 0.35. |
| `ar-app/js/leaderboard-system.js` | 18 | 18 | `turnBalance: 0.25,      // turn_balance (0.5-1.0)` | Turn balance, weight 0.25. |
| `ar-app/js/leaderboard-system.js` | 19 | 19 | `infoSharing: 0.25,      // info_sharing_events (0-8)` | Information sharing, weight 0.25. |
| `ar-app/js/leaderboard-system.js` | 20 | 20 | `consensusBonus: 15      // Fixed bonus if consensus_reached` | A flat 15 points, not a weight. Line 21 closes the object; the four keys are all of it. |
| `ar-app/js/leaderboard-system.js` (`init`) | 117 | 117 | `init(options = {}) {` | Reads only `classId`, `className`, `teamId` and `teacherUid`. There is no weights option. |
| `ar-app/hub.html` | 7630 | 7654 | `LeaderboardSystem.init({ classId: lbSpec \|\| 'default-class', className: lbName });` | The hub passes class scoping only. |
| `ar-app/js/leaderboard-system.js` (`calculateCompositeScore`) | 235 | 235 | `? (wordScore + balanceScore + sharingScore) * (0.85 / applicable)` | The scorer hard-codes 0.85 (0.35 + 0.25 + 0.25). When information sharing cannot be measured (the symmetric arm), the other two weights are rescaled to fill it; the score is capped at 100. |
| `ar-app/js/leaderboard-system.js` | 196 | 196 | `* - word_count (35%)` | The code comment (195-199) restates the values as fixed formula values. |
| `ar-app/js/leaderboard-ui.js` | 238 | 238 | `${this._metricRow(this._t('leaderboard.metric.wordCount', 'Word Count'), currentTeam.breakdown?.wordCount, '35%')}` | The breakdown chips are hard-coded strings: '35%' here, '25%' at 239 and 240, '+15' at 244. |
| `ar-app/js/leaderboard-ui.js` | 419 | 419 | `<button class="lb8-btn-text" onclick="LeaderboardUI.exportCSV()">` | The leaderboard toolbar (411-420) has Demo, Refresh, Exit Demo and Export CSV, and no input, select or slider anywhere in the file. |
| `ar-app/hub.html` | 4494 | 4513 | `<span data-i18n="hub.an.lb.title">Team Leaderboard</span>` | The hub's Leaderboard sub-tab is a heading and a render container, with no settings. |
| `docs/architecture/04-collab-realtime.md` | 731 | 731 | `` `METRICS_WEIGHTS` (line 16): `wordCount` 0.35 (normalized 20-150), `turnBalance` `` | The only prose record of the values (731-733, rescale at 735-739). It is a developer note and does not call them defaults. |
| `tests/unit/minors-content-and-scoring.test.mjs` | 241 | 241 | `assert.equal(withBonus - without, LB.METRICS_WEIGHTS.consensusBonus,` | Tests read the constant and never override it. |

**Suggested wording (main).** "The leaderboard's composite score uses fixed weights
set in code: word count 0.35, turn balance 0.25 and information sharing 0.25,
each normalised to a set range, plus a flat 15-point bonus when the team
reaches consensus, capped at 100. When information sharing cannot be measured,
the remaining weights are rescaled. Educators cannot change the weights in
the current version; they are recorded in the project's developer
documentation."

### On `px/leaderboard-weights`

**Verdict: TRUE.** The teacher picks one of three presets per class in the
hub (My Classes › Settings › "Leaderboard scoring", or the New class dialog).
The defaults are the main branch's values, 35, 25 and 25 points plus +15,
renamed "Standard (default)"; the row's help lists every preset's weights, the
class's Leaderboard pane states the weights in force above the table, and the
developer doc carries the same table. Every preset adds up to 85 plus the 15
bonus, so the 100-point scale and the student's "+15" chip are unchanged, and
a class that never touches the setting scores exactly as on main. Two limits
belong in the paper: a class with a research condition is held at the
defaults (the row is read-only and every team with a research arm scores with
them on every surface), and the published standings and the leaderboard CSV
record the weights each score used.

| File | Line | Verbatim quote | Why it matters |
|---|---|---|---|
| `ar-app/js/leaderboard-system.js` | 27 | `WEIGHT_PRESETS: Object.freeze({` | The three presets; `default` (28-33) holds main's four values unchanged, line 29 `wordCount: 0.35,        // Normalized word_count (20-150)`. |
| `ar-app/js/leaderboard-system.js` | 35 | `collaboration: Object.freeze({ wordCount: 0.25, turnBalance: 0.30, infoSharing: 0.30, consensusBonus: 15 })` | With `writing` at 34: each preset sums to 0.85 plus 15. |
| `ar-app/js/leaderboard-system.js` | 39 | `get METRICS_WEIGHTS() {` | The old name is the default preset itself, so every reader of it is unchanged. |
| `ar-app/js/leaderboard-system.js` | 165 | `this.classPreset = this.presetId(options.weights) \|\| this.resolveClassPreset();` | `init` now takes the class's preset. |
| `ar-app/js/leaderboard-system.js` | 277 | `? (wordScore + balanceScore + sharingScore) * (total / applicable)` | The hard-coded 0.85 became the preset's own total (275), exactly 0.85 for the default. |
| `ar-app/js/leaderboard-system.js` | 346 | `if (arm && arm !== 'not_assigned') return 'default';` | Any session with a research arm scores with the defaults. |
| `ar-app/js/leaderboard-system.js` | 356 | `weightsRecord(preset) {` | The weights a score used, recorded on each team entry and so in the published standings. |
| `ar-app/js/leaderboard-system.js` | 2150 | `'Scoring Preset', 'Weight Word Count', 'Weight Turn Balance',` | The leaderboard CSV appends the weights after its old columns. |
| `ar-app/hub.html` | 10161 | `<select id="mc-settings-weights" aria-label="${hubT('hub.mc.settings.weightsHdr', 'Leaderboard scoring')}" …` | The educator's control, disabled while a research condition is pinned (`mcLeaderboardWeightsLocked`, 9933). |
| `ar-app/hub.html` | 7671 | `weights: mcLeaderboardPresetFor(lbName) });` | The hub's Leaderboard pane scores with the class's preset. |
| `ar-app/js/hub-i18n.js` | 349 | `'hub.mc.settings.weights.defaultDetail': { en: 'Standard: word count 35, turn balance 25, info sharing 25',` | The defaults as the teacher reads them in the row's help (338-353). |
| `ar-app/js/leaderboard-ui.js` | 343 | `_scoringLine(teams, demoModeEnabled) {` | "Scoring: Standard (word count 35 · turn balance 25 · info sharing 25 · consensus +15)" above the teacher's table, followed by a sentence when a listed team was scored with other weights (a team with a research arm, or standings published before the class's preset changed). |
| `firestore.rules` | 1479 | `preset in ['default', 'writing', 'collaboration'];` | Only the three presets can be stored. |
| `docs/architecture/04-collab-realtime.md` | 740 | `` `default` — "Standard" `` | The first row of the presets table (35, 25, 25, +15): the documented defaults, with the other two presets and the research-arm rule below it. |

**Suggested wording (branch).** "The leaderboard's composite score weights word
count, turn balance and information sharing, each normalised to a set range,
plus a flat 15-point bonus when the team reaches consensus, capped at 100.
Educators choose the weighting per class from three documented presets:
Standard, the default (35, 25 and 25 points), Writing first (45, 20, 20) and
Collaboration first (25, 30, 30), each with the same 15-point bonus. Classes
assigned to a research condition always use the Standard weights, and the
published standings record the weights each score used."

## C3. "A minimum text size scaled to the viewport guards small-screen readability"

**Verdict: PARTLY TRUE on main and on the PX branch.**

The claim holds only for the overlay in the AR scene viewer, where 12 text
rules use `clamp(fixed px floor, vw, px cap)`. The floors (7 to 13 px) are fixed,
not scaled to the viewport, and they take effect only on screens narrower than
about 310 to 350 px; on a common 360 px phone the viewport term sets the size,
for example 7.2 px for the gauge chip. The rest of the student app and the
teacher hub use fixed rem or px sizes; the student app's only viewport-scaled
sizes belong to heading classes no page uses, and some small-screen rules make
text smaller. The student landing screen has a user-chosen 100/125/150% text
size, which does not depend on the viewport.

Only `app.js` and `hub.html` have different line numbers below.
`scene-viewer.html` and `index.html` also changed between the trees, but not
at the cited lines.

| File | main | branch | Verbatim quote | Why it matters |
|---|---|---|---|---|
| `ar-app/js/ar-overlay.js` | 174 | 174 | `'.arov-callout .p1{font:700 clamp(11px,3.4vw,15px)/1.25 "Commissioner",sans-serif;color:#F7F9FB}',` | A typical overlay rule: an 11 px floor, a 3.4vw term and a 15 px cap. The 12 font clamps are at 127, 130, 132, 137, 174, 176, 177, 188, 189, 204, 209 and 210; the clamps at 179 and 208 set widths. |
| `ar-app/js/ar-overlay.js` | 132 | 132 | `'.arov-gauge .chip{font:700 clamp(7px,2vw,11px)/1.1 "Commissioner",sans-serif;color:#0B1018;background:#5FCB99;border-radius:4px;padding:3px 6px;text-align:left;white-space:nowrap}',` | The lowest floor, 7 px, takes over only below 350 px wide (7 / 0.02). At 360 px the chip is 7.2 px. |
| `ar-app/js/ar-overlay.js` | 177 | 177 | `'.arov-callout .s2{font:400 italic clamp(8px,2.4vw,11px)/1.2 "Commissioner",sans-serif;color:rgba(247,249,251,.5);margin-top:2px}',` | Secondary text: an 8 px floor that takes over below about 333 px; 8.6 px at 360 px. Lines 127, 137, 189 and 210 use the same 8 px floor. |
| `ar-app/js/ar-overlay.js` | 172 | 172 | `'.arov-callout .rc{font:700 8px/1 "Commissioner",sans-serif;letter-spacing:.06em;color:#0B1018;border-radius:3px;padding:2px 5px}',` | Not all overlay text is clamped: `.rc` is a fixed 8 px, `.n` 11 px (171) and `.vc` 9 px (173). |
| `ar-app/scene-viewer.html` | 87 | 87 | `<script src="js/ar-overlay.js"></script>` | Only the AR scene viewer loads the overlay; the hub mentions it only in comments (main 6712, branch 6731) and `index.html` never loads it. |
| `ar-app/app.js` (`openARCameraView`) | 13794 | 13864 | `window.location.href = arViewerUrl;` | The student app opens the viewer as a separate page, so the overlay rules never apply to the student app's own screens. |
| `ar-app/scene-viewer.html` | 893 | 893 | `.ar-header h1 { font-size: 0.9rem; }` | The viewer's own interface uses fixed rem sizes. In its short-landscape query (887) the header shrinks and body copy grows to a fixed `1.08rem` (905; base `1.05rem` at 716). |
| `docs/AR_SCENE_PLAYBOOK.md` | 217 | 217 | `` `clamp()` so everything scales phone→desktop. `` | The only repo doc on clamp text sizing describes scaling, not a readability minimum. |
| `ar-app/app-styles.css` | 64 | 64 | `--type-display-xl: clamp(2.5rem, 1.4rem + 4vw, 4.5rem);` | The student stylesheet's only viewport-scaled text sizes (also 65, 4509, 4776). They are used only by the classes `.t-display-xl`, `.t-h1` and `.t-display-l`, which no page or script uses. |
| `ar-app/app-styles.css` | 4506 | 4506 | `spec — git history). Vocabulary only — not applied here beyond` | The stylesheet itself says the three type classes are not applied. |
| `ar-app/app-styles.css` | 1106-1108 | 1106-1108 | `font-size: 2rem;` | Inside `@media (max-width: 480px)` (1101), the landing heading `.logo-container h1` drops from 2.5rem (209) to 2rem. On small screens the student app shrinks some text rather than holding a minimum; the scenario-card seal also drops from 0.72rem to 0.66rem (5818, query at 5816). |
| `ar-app/app-styles.css` | 94 | 94 | `font-size: calc(100% * var(--font-scale));` | The text-size control multiplies the root size by 1.25 or 1.5 (`[data-font-scale]` selectors, 80-88). It never reads the viewport. |
| `ar-app/index.html` | 1177 | 1177 | `var ALLOWED = ['1', '1.25', '1.5'];` | The scale is a user choice from a fixed list, set from the buttons in the `#a11y-settings` panel (334) and stored in `localStorage`. `scene-viewer.html` never reads it. |
| `tests/unit/ar-guide-banner-avoidance.test.mjs` | 239 | 239 | `assert.match(OV, /\.arov-guide\{position:absolute;left:3%;bottom:3\.5%;top:auto;width:clamp\(190px,60%,330px\)/);` | The only test that touches an overlay clamp checks a width. No test checks a text-size minimum. |

The hub has no viewport-scaled text: none of its `font-size` lines (473 on main,
478 on the branch) uses `clamp(`, `vw`, `vmin` or `vmax`.

**Suggested wording.** "In the AR scene viewer, overlay labels and callouts
are sized with CSS `clamp()`: they scale with viewport width (2–4.2 vw) between
fixed pixel floors (7–13 px) and caps (11–22 px), and the floors take effect
only on viewports narrower than about 310–350 px. The rest of the student app
and the teacher hub use fixed rem/px sizes, and the student landing screen
offers a user-selectable 100/125/150% text size."

## C4. Marker and camera wording

**Verdict: FALSE on main and on the PX branch** for any statement that the AR
view tracks printed markers or uses the device camera.

In both trees the AR view is a 2D illustrated scene of the workplace, with a
script-drawn overlay of numbered hotspots, callouts and animated fault
indicators. It never asks for the camera and tracks no marker. On main, 23
places in the app's copy still described a marker or a camera: teacher attention
cards, the hint a teacher sends, the AR View button's spoken label, hub help
text and hidden legacy screens. The branch rewords all of them, and its copy
linter (`npm run test:copy`, rule `no-markers`) reports none; three related
items remain for the owner to decide.

**Settled, 30 October 2026.** The owner decided all three to follow the
manuscript, which describes a scene drawn on the screen with no camera and no
marker: the "ANCHOR LOCKED" badge and the unused `app.cameraAccessFailed` key
are gone, and the `Permissions-Policy` header now refuses the camera
(`camera=()`). The table below records the state the check found.

### What the code does (both trees)

**Markers: none are tracked.**

| File | main | branch | Verbatim quote | Why it matters |
|---|---|---|---|---|
| `ar-app/js/ar-overlay.js` | 1 | 1 | `// ar-overlay.js — AR vertical-slice overlay engine (Phase 1, no camera).` | The overlay engine draws on an illustration of the scene; it has no tracking input. |
| `ar-app/vendor/` | — | — | `chart.umd.min.js`, `lucide.min.js`, `qrcode.min.js` | The only third-party scripts the app hosts: charts, icons and QR image generation. No tracking library is loaded. |
| `ar-app/scenarios-hvac.js` | 7066-7070 | 7066-7070 | `"url": "markers/cooler-crisis.png"` | Scenario data still carries four `"marker"` entries (HVAC 7066, 7471, 8346, 8747) and 24 `markerId` fields (10 HVAC, 14 Tourism). No runtime code tracks them, and `ar-app/markers/` does not exist in either tree. |
| `ar-app/js/dialogue-system.js` | 428 | 428 | `window.addEventListener('marker-detected', (e) => {` | The only runtime reader of the scenario `markerId` field (472) sits in a listener for an event that no code dispatches. |

**Camera: never opened.**

| File | main | branch | Verbatim quote | Why it matters |
|---|---|---|---|---|
| all of `ar-app/`, vendor included | — | — | `getUserMedia`, `mediaDevices`, `enumerateDevices`: 0 matches | No code asks the browser for the camera, so no camera permission prompt can appear. `tests/unit/ar-camera-screen-legacy.test.mjs` line 60 pins `'app.js requests no camera'`. |
| `ar-app/index.html` | 685 | 685 | `<button id="ar-camera-btn" class="nav-btn ar-view-btn" onclick="openARCameraView()"` | The "AR View" button on the location screen. |
| `ar-app/app.js` (`openARCameraView`) | 13751, 13793-13794 | 13821, 13863-13864 | `const arViewerUrl = 'scene-viewer.html?' + params.toString();` | The button logs `ar_view_opened` and navigates to `scene-viewer.html` with the scenario, location, language, role and, when assigned, the research condition. That is all it does. |
| `ar-app/index.html` | 700-706 | 700-706 | `<video id="ar-camera-feed" autoplay playsinline></video>` | A hidden legacy screen (`#ar-camera-screen`, 703) still holds a video element. The comment at 700 says nothing shows the screen, and nothing feeds the video. |
| `ar-app/app.js` | 13747 | 13817 | `let arCameraStream = null;` | The stream is only ever set to `null`, so the track-stopping code in `closeARCameraView` and `launchARMarkerScanner` never runs. `launchARMarkerScanner` (main 13813, branch 13883), reachable only from the hidden screen, also just navigates to `scene-viewer.html`. |
| `firebase.json` | 50, 146 | 50, 146 | `"value": "camera=(self), microphone=(), geolocation=(), payment=(), usb=()"` | The hosting header lets the site's own pages ask for the camera; no page does. |
| `ar-app/hub.html` | 6235 | 6254 | `<div style="font-weight: 600;">Scan to open MARS-VET</div>` | The class QR code is read by the phone's own camera app, outside MARS-VET, and only opens the student app. The quoted wording is accurate. |

### Wording fixed on the branch: reachable strings

Old text is at the main line, new text at the branch line. The teacher hub
renders English only (`HubI18n.getLanguage()` returns `'en'`), so Greek in
teacher-facing rows is never shown; Greek in student-facing rows is shown to a
student whose interface is Greek.

| Where it appears | File and key | main | branch | Old (EN / EL) | New (EN / EL) |
|---|---|---|---|---|---|
| Hub, My Classes, "Needs attention": team-stuck card (teacher) | `ar-app/teacher-dashboard/attention-spec.json`, `signals.team-stuck.detail` | 42-43 | 42-43 | "No location advance in {minutes} minutes. They may not be finding the AR marker." / "Καμία πρόοδος εδώ και {minutes} λεπτά. Ίσως δεν βρίσκουν τον δείκτη AR." | "No location advance in {minutes} minutes and no hotspot activity in the last 5 minutes. They may need help with the scene." / "Καμία μετάβαση σε νέα τοποθεσία εδώ και {minutes} λεπτά και καμία δραστηριότητα στα σημεία ενδιαφέροντος τα τελευταία 5 λεπτά. Ίσως χρειάζονται βοήθεια με τη σκηνή." |
| "Send hint" on that card, shown to the team (student) | `ar-app/teacher-dashboard/attention-queue.js`, `case 'send-hint':` | 1456-1460 | 1467-1477 | "Teacher hint: check the AR marker again" / "Δάσκαλος: ελέγξτε ξανά τον δείκτη AR" (the Greek was chosen by the teacher's language, which the hub fixes at English) | `text` "Teacher hint: open AR View again and look closely — there may be clues you missed." / `textEl` "Υπόδειξη εκπαιδευτικού: ανοίξτε ξανά την Προβολή AR και κοιτάξτε προσεκτικά — ίσως υπάρχουν στοιχεία που σας ξέφυγαν." |
| Permission card (teacher) | `attention-spec.json`, `signals.permission-denied` headline and detail | 73-74, 77-78 | 73-74, 77-78 | "camera permission blocked" / "η κάμερα είναι μπλοκαρισμένη"; "Tried to open the AR view but the browser denied camera access. They can't see the scene." / "Προσπάθησε να ανοίξει την AR αλλά ο περιηγητής δεν επέτρεψε την κάμερα. Δεν βλέπει τη σκηνή." | "browser permission blocked" / "ο περιηγητής απέρριψε μια άδεια"; "The browser on this device refused a permission the app asked for, so part of the activity may not work for them." / "Ο περιηγητής σε αυτή τη συσκευή αρνήθηκε μια άδεια που ζήτησε η εφαρμογή, οπότε μέρος της δραστηριότητας ίσως δεν λειτουργεί." The icon changed from `camera-off` to `shield-alert` (71). The card fires on any `NotAllowedError` a student session reports. |
| "Send fix steps" on that card (student) | `attention-queue.js`, `case 'send-fix-link':` | 1513-1519 | 1537-1542 | "Enable the camera in your browser settings" / "Ενεργοποίησε την κάμερα στις ρυθμίσεις περιηγητή"; link to Chrome's camera help (`answer/2693767`) | `text` "Allow this site in your browser's site settings, then reload the page." / `textEl` "Δώστε άδεια σε αυτόν τον ιστότοπο στις ρυθμίσεις ιστότοπου του περιηγητή σας και μετά φορτώστε ξανά τη σελίδα."; link to Chrome's site-settings help (`answer/114662`). The stored `kind: 'camera-permission'` is kept. |
| AR View button, spoken label (student, screen reader) | `ar-app/js/login-i18n.js`, `a11y.arView`; static `index.html` 685 | 1066 | 1076 | "Open augmented reality camera view" / "Άνοιγμα προβολής επαυξημένης πραγματικότητας" | "Open AR View" / "Άνοιγμα Προβολής AR" |
| Story & Content Editor, step 6 "Media & Vocabulary" (teacher) | `ar-app/js/hub-i18n.js`, `hub.ce.s6.arVisual.p`; static `hub.html` main 3591, branch 3610 | 795-796 | 837-838 | "Add images, diagrams, and videos that appear in the AR camera view at each scene." / "Πρόσθεσε εικόνες, διαγράμματα και βίντεο που εμφανίζονται στην προβολή κάμερας AR σε κάθε σκηνή." | "Add images, diagrams, and videos that appear in the AR view at each scene." / "Πρόσθεσε εικόνες, διαγράμματα και βίντεο που εμφανίζονται στην προβολή AR σε κάθε σκηνή." |
| Analytics, Data Collection, Navigation tab: "AR Engagement" card (teacher) | `hub-i18n.js`, `hub.an.data.c.arEngage.p`; static `hub.html` main 4720, branch 4739 | 1430 | 1478 | "Camera activations, overlay views, zoom interactions" / "Ενεργοποιήσεις κάμερας, προβολές επικάλυψης, αλληλεπιδράσεις ζουμ" | "AR view openings, overlay views, hotspot taps" / "Ανοίγματα της προβολής AR, προβολές επικάλυψης, πατήματα σε σημεία ενδιαφέροντος". Each is a logged event; no zoom event exists. |
| Same tab: "Physical Movement" card (teacher) | `hub-i18n.js`, `hub.an.data.c.movement.p`; static `hub.html` main 4715, branch 4734 | 1428 | 1473 | "Location sequence, time at stations, QR scans" / "Ακολουθία τοποθεσιών, χρόνος στους σταθμούς, σαρώσεις QR" | "Location sequence, time at stations" / "Ακολουθία τοποθεσιών, χρόνος στους σταθμούς". No QR-scan event is logged. |
| Standalone dashboard, canned hint 2 (student; page reachable only by direct URL) | `ar-app/teacher-dashboard/dashboard.js`, `sendHint()` | 1855-1856 | 1856-1857 | "Check the AR marker again - there might be clues you missed." / "Ελέγξτε ξανά τον δείκτη AR - ίσως υπάρχουν στοιχεία που σας ξέφυγαν." | "Look at the scene again - there might be clues you missed." / "Κοιτάξτε ξανά τη σκηνή - ίσως υπάρχουν στοιχεία που σας ξέφυγαν." |
| Standalone dashboard, Send Message quick button (teacher label, student message) | `ar-app/teacher-dashboard/index.html` | 454-455 | 454-455 | label "Check AR markers"; message "Ελέγξτε ξανά τους δείκτες AR για στοιχεία." | label "Look at the scene again"; message "Κοιτάξτε ξανά τη σκηνή για στοιχεία που ίσως σας ξέφυγαν." |

The team-stuck card itself is unchanged: it fires when a team has not changed
location for 10 minutes and has no hotspot activity in the last 5 (main 563-564,
branch 568-569). Only its description was wrong. The attention cards are now
headed by the team's name (`team.name || team.code`, branch 499, 574, 615, 677,
721) instead of its code.

The spec's own usage note (`attention-spec.json` line 10, not rendered) also
changed: "the marker re-acquires" became "the team moves on or taps a hotspot".

### Wording fixed on the branch: hidden or unreachable strings

All student-facing. None has a caller or a visible surface in either tree; they
were reworded so the copy linter can hold the rule everywhere.

| File and key | main | branch | Old (EN / EL) | New (EN / EL) | Why it is not reachable |
|---|---|---|---|---|---|
| `login-i18n.js`, `state-permission.eyebrow` / `.title` / `.body` | 133-135 | 136-138 | "Camera blocked" / "Η κάμερα απαγορεύεται"; "MARS-VET needs camera access for the AR scene" / "Το MARS-VET χρειάζεται πρόσβαση στην κάμερα για τη σκηνή AR"; "Open your browser's site settings, allow camera for ar-vet.web.app, then refresh. We do not record, store, or send the camera feed — it stays on your phone." / "Άνοιξε τις ρυθμίσεις του περιηγητή, επίτρεψε την κάμερα για το ar-vet.web.app και ανανέωσε. Δεν καταγράφουμε ούτε αποστέλλουμε το βίντεο — μένει στη συσκευή σου." | "Permission blocked" / "Η άδεια απορρίφθηκε"; "The browser blocked a permission MARS-VET asked for" / "Ο περιηγητής απέρριψε μια άδεια που ζήτησε το MARS-VET"; "Open your browser's site settings, allow this site, then refresh the page." / "Άνοιξε τις ρυθμίσεις ιστότοπου του περιηγητή σου, επίτρεψε αυτόν τον ιστότοπο και μετά ανανέωσε τη σελίδα." | No code renders a `'permission'` state card. |
| `login-i18n.js`, `tracking-strip.msg`; fallback `js/ms-states.js` main 177, branch 180 | 260 | 264 | "Tracking lost · point at the marker again" / "Απώλεια εντοπισμού · στόχευσε ξανά τον δείκτη" | "View interrupted · open AR View again" / "Η προβολή διακόπηκε · άνοιξε ξανά την Προβολή AR" | `MarsStates.showTrackingStrip` has no caller. |
| `login-i18n.js`, `arcam.guideDefault`; static `index.html` 714 | 671 | 679 | "Point your camera at the equipment to see augmented information..." / "Στρέψε την κάμερα στον εξοπλισμό για να δεις επαυξημένες πληροφορίες..." | "Explore the scene to see augmented information..." / "Εξερεύνησε τη σκηνή για να δεις επαυξημένες πληροφορίες..." | Inside the hidden `#ar-camera-screen`. |
| `login-i18n.js`, `arcam.markers`; static `index.html` 733 | 672 | 680 | "Markers" / "Δείκτες" | "Scene" / "Σκηνή" | Hidden screen; changed so the button's visible and spoken labels agree. |
| `login-i18n.js`, `app.obsRemainingAR`; fallback `app.js` main 12012, branch 12082 | 683 | 691 | "…Point your camera at the marker and tap each pending item." / "…Στρέψε την κάμερα στον δείκτη και πάτησε κάθε εκκρεμές στοιχείο." | "…Open AR View and tap each pending item." / "…Άνοιξε την Προβολή AR και πάτησε κάθε εκκρεμές στοιχείο." | Its gate needs `window.MARSVET_INDEX_OBSERVATION_GATE === true` (branch `app.js` 8219), which nothing sets. |
| `login-i18n.js`, `ar.camControls.region`; static `index.html` 730 | 1077 | 1087 | "AR camera controls" / "Χειριστήρια κάμερας AR" | "AR view controls" / "Χειριστήρια προβολής AR" | Hidden screen. |
| `login-i18n.js`, `ar.scanBtn`; static `index.html` 731 | 1078 | 1088 | "Launch AR marker scanner" / "Άνοιγμα σαρωτή δεικτών AR" | "Open the AR scene" / "Άνοιγμα της σκηνής AR" | Hidden screen. |
| `login-i18n.js`, `ar.closeCam`; static `index.html` 743 | 1081 | 1091 | "Close AR camera view" / "Κλείσιμο προβολής κάμερας AR" | "Close AR view" / "Κλείσιμο προβολής AR" | Hidden screen. |

Run against main's `ar-app/`, the branch's copy linter reports 23 findings, all
`no-markers`, among the strings in the two tables above: 9 in `login-i18n.js`, 5
in `index.html`, 3 in `attention-spec.json`, 2 each in `hub-i18n.js` and
`hub.html`, and 1 each in the standalone dashboard's `dashboard.js` and
`index.html`. On the branch it reports none.

### Listed only, not changed

| File and line (branch) | Text | Status |
|---|---|---|
| `ar-app/js/ar-overlay.js` 336 (same on main) | badge "ANCHOR LOCKED" / "ΣΤΑΘΕΡΟ ΣΗΜΕΙΟ" | Reachable: visible from about 2.9 s to 5.4 s into every AR view's intro (opacity set at 621), and never when the device prefers reduced motion. It suggests a tracking lock but names no marker or camera. Owner decision, recorded in `docs/architecture/known-unknowns.md` (35). |
| `firebase.json` 50, 146 (same on main) | `Permissions-Policy: camera=(self)` | A production header that grants a permission nothing uses. Owner decision, recorded in `known-unknowns.md` (56). |
| `ar-app/js/login-i18n.js` 1174 (main 1164) | `app.cameraAccessFailed` "Could not access camera. Please check permissions." / "Δεν ήταν δυνατή η πρόσβαση στην κάμερα. Έλεγξε τα δικαιώματα." | An orphan key; nothing looks it up. Owner decision, recorded in `known-unknowns.md` (81). |
| `ar-app/hub.html` 6254 (main 6235) | "Scan to open MARS-VET" | Accurate: the phone's own camera app reads the class QR code. |
| `ar-app/hub.html` 8408 (main 8384) | Scene Builder animation option "Scan / flag evidence" | Accurate: the animation draws a sweeping scan line. |
| `ar-app/js/ar-overlay-spec.js` 169-170 (same on main) | captions "Point at the cooler scene" / "Target acquired", with design data describing a planned image-tracking build | Never rendered: `ar-overlay.js` does not read `caption`. |
| Scenario story content | security and thermal cameras, a film crew, "VIP special request marker" and similar | Objects in the stories, not the app. |

Code identifiers were kept so research data and tests keep their meaning: event
names such as `ar_markers_launched` and `cases_marker_interaction`, fields such
as `markerId` and `markerInteractions`, the hint `kind: 'camera-permission'`,
and function and element names such as `openARCameraView` and
`#ar-camera-screen`.

**Suggested wording.** "Students explore each station in an 'AR View': a 2D
illustrated scene of the workplace with an interactive overlay of numbered
hotspots, callouts and animated fault indicators. The current prototype uses
neither the device camera nor marker tracking; the QR code a class is given is
read by the phone's own camera app and only opens the web app. The teacher
dashboard flags a team as stuck when it has not changed location for 10 minutes
and has had no hotspot activity in the last 5."
