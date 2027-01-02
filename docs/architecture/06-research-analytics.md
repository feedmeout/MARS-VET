# Research instrumentation and learning analytics

Everything the study measures passes through four places: one event writer
(`ar-app/analytics/la-module.js`), one Firestore adapter
(`ar-app/analytics/firebase-service.js`), two export modules
(`ar-app/analytics/data-export.js`, `ar-app/analytics/research-analytics-export.js`),
and one id firewall (`ar-app/js/pseudonymised-ids.js`). The psychometric and
paper-arm instruments are separate pages writing their own collections.

The read scoping described here is enforced by `firestore.rules`, not by the
client.

---

## Pipeline at a glance

```
student device                          Firestore                 teacher / researcher
──────────────                          ─────────                 ────────────────────
LA.logEvent(type, data)  ──┬─► localStorage la_session_<id> ─┐
                           └─► FirebaseService.saveEvent ──► events ──┬─► analytics/teacher-dashboard.html
LA.startSession/heartbeat ───► FirebaseService.saveSession ► sessions ┤   (live panels)
                                                                     ├─► data-export.js  (hub.html + dashboard)
research-questionnaire.html ───────────────────────────────► questionnaires
paper-survey.html                                                    ├─► research-analytics-export.js
  └─ components/paper-micro-survey.js ─────────────────────► paper_micro_surveys      (dashboard only)
hub.html Paper Mode grid ──────────────────────────────────► paperProgress
PseudonymisedIds.reserveStudentId ─────────────────────────► pseudonymised_ids
                                                             pseudonymised_ids_meta
```

Exactly two pages load the LA writer: `ar-app/index.html` and
`ar-app/scene-viewer.html` (both load `analytics/la-module.js`).
`ar-app/analytics/teacher-dashboard.html` and `ar-app/hub.html` load the
readers/exporters. `ar-app/paper-survey.html` and
`ar-app/research-questionnaire.html` load neither the LA module nor
`analytics/erasure-filter.js` — they are write-only kiosks.

---

## Study design: arms, weeks, and how a class is assigned

### Two study types, six arms

A class takes part in one of two studies, or in none (`not_assigned`):

- **AR vs paper** (`study_type` `AR_VS_PAPER`): the 2×2 of medium (AR / Paper) ×
  mechanism (Asymmetric / Symmetric). Its four arms are the cells. The writing
  help follows the week.
- **Same tool** (`SAME_TOOL`): both groups use the AR stories with role-divided
  cards, and the arm decides the writing help. `AR_ASYMMETRIC_SCAFFOLDED` has the
  form, the word list, the sentence starters and the hints in every week;
  `AR_ASYMMETRIC_UNSCAFFOLDED` has the task and an empty page in every week. What
  is not writing help stays in both: the clues, the decisions, the coaching, the
  vocabulary pop-ups and the check before sending. The training scenario is the
  same in both, with help.

The list is `ResearchConfig.CLASS_CONDITIONS`; `studyTypeOf(condition)` gives the
study and `isSameToolCondition(condition)` asks for the second one.
`tests/unit/same-tool-study.test.mjs` holds every other list in the app, and the
database rules, to it.

Three spellings of the arms exist and each has one owner:

| Where | Values | File |
|---|---|---|
| Runtime, stamped on sessions/events | `AR_ASYMMETRIC`, `AR_SYMMETRIC`, `PAPER_ASYMMETRIC`, `PAPER_SYMMETRIC`, `AR_ASYMMETRIC_SCAFFOLDED`, `AR_ASYMMETRIC_UNSCAFFOLDED` | `ar-app/js/condition-system.js` (`CONDITIONS` holds the AR values; the two `PAPER_*` values pass `isPaperCondition()`) |
| Teacher UI labels | `AR + Asymmetric`, `AR + Symmetric`, `Paper + Asymmetric`, `Paper + Symmetric`, `AR with scaffolding`, `AR without scaffolding` | `ar-app/js/pages/hub/controller.js` `CONDITION_LABELS` |
| Export codes | `AR_ASYM`, `PAPER_ASYM`, `AR_SYM`, `PAPER_SYM`, `AR_SCAFFOLDED`, `AR_UNSCAFFOLDED` | `ar-app/js/research-config.js` `CONDITIONS` (the 2×2); mapping in `research-analytics-export.js` `mapCondition()` |

`ar-app/analytics/research-analytics-export.js` `deriveFactors()` is the only
place a code becomes factor levels, and it is a lookup table with no default
arm:

```js
'AR_ASYM'    -> { medium: 'AR',    mechanism: 'ASYMMETRIC' }
'AR_SYM'     -> { medium: 'AR',    mechanism: 'SYMMETRIC'  }
'PAPER_ASYM' -> { medium: 'PAPER', mechanism: 'ASYMMETRIC' }
'PAPER_SYM'  -> { medium: 'PAPER', mechanism: 'SYMMETRIC'  }
'AR_SCAFFOLDED', 'AR_UNSCAFFOLDED' -> { medium: 'AR', mechanism: 'ASYMMETRIC' }
anything else-> { medium: 'UNKNOWN', mechanism: 'UNKNOWN' }
```

Both arms of the Same tool study carry the factor levels of `AR_ASYM`, which they
share, so a model of the 2×2 keeps the rows with `study_type = 'AR_VS_PAPER'`. The
column stands last in `stations` (and `stations_export`), `sessions_export`, `classes`,
`analysis_main`, `analysis_longitudinal`, `manipulation_check` and `observer_codes`
(`studyTypeOf()`; `UNKNOWN` for a row with no arm). `teams` and `learning_analytics`
keep the stored condition, which names the study by itself.

`mapCondition()` deliberately passes an unrecognised value through unchanged, so
`not_assigned` — the literal `la-module.js` writes when `ConditionSystem` has
resolved nothing — survives into the `condition` column while both factor
columns read `UNKNOWN`. `medium != 'UNKNOWN'` selects the assigned participants.
Never re-derive the factors with a `startsWith`/`includes` test; the file says
why (a string test silently defaults an unresolved arm into a real cell).

### Where an arm is decided and how it reaches a device

A class has one arm; its teams inherit it. The chain, in order:

1. **Teacher pins the class.** Hub → Multi-Class → Settings → Research
   Condition. The pin is stored in `localStorage['marsvet-condition-assignments']`
   keyed by class **name**, then written to `teacherConditions/{uid}` (per-teacher,
   and only the classes the action changed, as a field merge:
   `assignments.<class>` set or deleted, `cleared.<class>` deleted or set to the
   time of a clear, rename or class delete) and to the legacy global
   `settings/conditionAssignments` (read-merge-write, as before)
   (`ar-app/hub.html` `saveConditionAssignments`). Changing an existing pin —
   or pinning a class that already has stamped teams or a live session — goes
   through a confirmation dialog first. On every teacher sign-in the hub reads
   `teacherConditions/{uid}`, and while the hub is open an `onSnapshot` listener
   follows it; both apply the server's copy (never the browser's cached one) to
   the local pins class by class, and compare no clocks: a class recorded
   as cleared loses the pin held here, however late its `assignedAt`; a class
   the cloud assigns takes the cloud's pin; and a pin the cloud has no record of
   is kept and given back for that class alone, by a write that removes no clear
   record. A pin set offline after a clear still survives unless its write is
   lost with its tab: the queued write is applied over what the server holds
   until it lands, and landing removes the clear record. So an arm cleared or
   changed on one of the teacher's browsers reaches the tabs open on the others
   within seconds, and their next Teams paint restamps the class's teams from
   it. Concurrent pin changes resolve by the order the server applies them: a
   pin queued offline *before* another browser cleared the class lands after the
   clear and re-pins it, and every browser then follows that pin. That is
   last-writer-wins on one class, not the defect the sync closed (a save
   writing back pins its action had not changed). It reads the legacy global doc
   only as a first-run migration (per-teacher doc empty **and** local map
   empty), and then takes only the pins whose class names are in the device's
   `marsvet-classes`, whose `assignedBy` is the teacher's email and whose class
   the per-teacher doc has no clear record for, because the legacy doc is one
   map shared by every teacher and class names collide across teachers.
2. **The pin is stamped onto team docs.** `TeamManager.setClassCondition(className, condition)`
   (`ar-app/js/team-manager.js`) walks the class's local teams, sets
   `t.condition`, and pushes each changed team to Firestore via
   `syncTeacherFieldsToFirebase`. It returns `{changed, synced}`; the hub
   attaches a `.then` to `synced` and warns the teacher when a cloud write
   failed, because the cloud
   team doc is the only copy a student reads. `mcReconcileClassCondition()` in
   `ar-app/hub.html` re-applies the pin whenever the Teams tab paints.
3. **The device reads the team doc.** `app._resolveConditionAuthoritative()`
   (`ar-app/app.js`) reads `teams/{teamId}.condition` at boot and
   `app._initConditionWatch()` keeps an `onSnapshot` on it, so a mid-lesson
   correction applies within seconds. Both also write the doc's arm into the
   device's cached team (`app._cacheTeamCondition()`), because
   `loadConditionFromClassAssignment()` reads that cache on every Start and
   would otherwise put the device back on the arm the teacher changed away
   from. Both are skipped when the Firebase user has
   no email — the `teams` read rule authorises students by roster email, so an
   anonymous session would only ever be denied.
4. **`ConditionSystem.setCondition()`** caches the value in
   `localStorage['marsvet-condition']`, logs `condition_assigned`, writes
   `sessions/{sessionId}.condition` plus a `conditions` collection doc, and
   dispatches `condition-changed`. The arm goes with its team:
   `forgetOtherTeam()` drops it when the student leaves the team
   (`_onTeamMembershipLost`), and at the start and on every Start when it names
   another team than the saved one.
5. **`la-module.js` listens for `condition-changed`** (wired in its
   `init()`), and calls `trackConditionChange()` when the value differs from
   `sessionData.condition`, so a mid-session correction reaches the record
   instead of leaving the session filed in the wrong cell. The listener dedupes
   against the current value because step 3 re-asserts the same arm on every boot.

Students never read the class pin: `settings/conditionAssignments` and
`teacherConditions` are teacher-scoped, and `conditions` is `allow read: if
isTeacher()` in `firestore.rules` (its docs carry the team's real name beside
its arm — that is the allocation schedule).

`ConditionSystem.init()` no longer falls back to reading the team's latest
`sessions` doc; the file records that the read is now denied to students by the
teacher-scoped rules. On the student app it runs first in
`app.js` `init()`, because the app opens a saved scene before
`DOMContentLoaded`; the module's own call at that event serves the AR page.

### AR_ASYMMETRIC vs AR_SYMMETRIC: what actually differs

The manipulation is entirely in what each role is shown at a station. The
condition itself (`isAsymmetric()`, `isSymmetric()`) lives in
`ar-app/js/condition-system.js`; the content is decided by the AR predicate
below.

- The timeline assembly panel is asymmetric-only: `shouldShowTimelineAssembly()`
  returns `isAsymmetric()`.
- In AR, one predicate decides what each role sees:
  `ar-app/js/ar-hotspots.js` `ARHotspots.isVisibleTo(item, role, condition)`
  returns `true` for every item when the condition value does not contain
  `_ASYM`; only an asymmetric value applies the `roleVisibility` jigsaw, and it
  applies it to the student's seat: a paired seat in a team of two or three
  sees the hotspots of both its roles, as its briefing shows both. The scene
  markers and the observation count (`visibleSubset`), the overlay rings
  (`ar-overlay.js` `visibleToRole`, which only turns a missing condition into
  the `AR_ASYM` default and a tour role into a shared value) and the briefing
  (`app.js` `_sharedInformation`, under the value `_visibilityCondition`
  resolves) all ask it, so moving a class between the arms changes one value.
  `tests/unit/visibility-predicate.test.mjs` compares its decisions with the
  four rules it replaced over every scenario, location, role, condition and
  team size.

Two measurement consequences follow directly and are load-bearing when reading
the data:

- **`cases_info_sharing` cannot exist in the symmetric arm.** The "Mark shared
  with my team" button is built only by the asymmetric briefing renderer.
  `cases-framework.js` `calculateInterdependenceScore()` therefore *skips* the
  sharing component wherever the briefing is the shared brief, and shrinks its
  denominator instead of scoring 0/25. It asks the briefing's own test
  (`_sharedBriefing` → `app.js` `_sharedInformation`), so the component is
  skipped in the symmetric arm, for a no-arm class on Shared information and on
  the Week-0 training scenario in every arm, and counted everywhere the button
  was on screen, a no-arm class on role-divided information included. It
  decided from the arm alone until 23 Nov 2026 (the `INTERDEP-SHARE-BUTTON`
  seam).
- **Paper arms open no app at all.** `app._isPaperStudent()` consults
  `ConditionSystem.isPaperAuthoritative()` (in-memory value *or* the persisted
  blob) and `app._routeToPaperLanding()` replaces the location with
  `student-progress.html?tab=research&paper=1`, stopping the session timer. So a
  paper student writes no `sessions` and no `events` document, ever. Their
  register is `paper_micro_surveys`, `questionnaires` and the teacher's
  `paperProgress` log. That page asks the student's teams
  (`leaveCorrectedPaperArm()` in `js/pages/student-progress/progress.js`): when
  none of them is on paper any more, the phone drops the arm and returns to the
  app.

### Weeks and scaffolding

`ar-app/js/research-config.js` is frozen and is the single source:

- `INTERVENTION_WEEKS: [1..6]`, `STATIONS_PER_SESSION: 2`, `TOTAL_STATIONS: 12`,
  `STATION_DURATION_SECONDS: 1200`, `SESSION_DURATION_SECONDS: 2700`.
- `SCAFFOLDING_LEVELS: ['HIGH','LOW']` — there is no MEDIUM.
  `getScaffoldingLevel(week)`: week 0 (training) → `HIGH`, weeks 1–3 → `HIGH`,
  weeks 4–6 → `LOW`, out of range → warn and default `HIGH`.
- `getScaffoldingLevel(week, condition)` with an arm of the Same tool study: `HIGH`
  or `NONE` in every week (`SAME_TOOL_SCAFFOLDING`), whatever the week. At `NONE`
  nothing is offered (`NO_SCAFFOLDING_FEATURES`). Callers leave the condition out
  for the training scenario, and the exports do the same (`_helpArm`,
  `MARSVET_helpArm`).
- `ROLE_ASSIGNMENT_STRATEGY: 'rotation'` — teams fixed for six weeks, roles
  rotate (`ar-app/js/role-rotation.js`).

The week itself is a device-local pointer, `localStorage['marsvet-current-week']`.
`la-module._currentWeekNumber()` prefers `app.getCurrentWeek()` where `app.js`
is loaded (which returns 6 in demo mode) and otherwise parses the key, treating
an **absent** key as week 1 (the pointer is only written when the class week
changes) and any value outside 0–6 as `null`.

The exports do **not** trust `ResearchConfig`'s live-UI default: both
`data-export._getScaffoldingLevel()` and
`research-analytics-export.getScaffoldingLevel()` return `null` for a
non-numeric week *and* for a numeric week outside 0–6, so an unknown week never
gets a fabricated factor level. In the Same tool study the level is the arm's,
so it is known without the week.

---

## Event instrumentation

### The writer: `window.LA`

`ar-app/analytics/la-module.js` defines `class LearningAnalytics`, instantiates
it as `window.LA`, and keeps `window.LearningAnalytics` as a deprecated alias
(the file documents that every call site now uses `window.LA` and that a test
pins both facts). `LA.logEvent(eventType, data)` is the only writer; there are
no siblings — `ar-app/js/ar-overlay.js` has a private `logEvent(name, data)`
helper that simply forwards to `global.LA.logEvent`, and
`ar-app/js/cases-framework.js` has `logResearchEvent(type, data)` which forwards
as `LA.logEvent('cases_' + type, data)`.

### The event envelope

Every event document has the shape below (`la-module.js` `logEvent`):

```js
{
  eventId:        'evt_<ms>_<rand6>',   // minted here; the only cross-copy key
  sessionId:      'sess_<ms>_<rand9>',  // LA's own session, not the class session
  participantId:  'S001' | 'S001-k3f9x2q',
  teacherUid:     <uid|null>,           // frozen at session start, else re-read
  classSessionId: 'session_<ms>' | null,// the classSessions doc, a different id space
  teamId:         <team doc id|null>,
  eventType:      '<type>',
  timestamp:      '<ISO>',
  data:           { …per-type payload… }
}
```

`FirebaseService._eventDoc()` adds `userId` (the Firebase uid) and a
`savedAt` server timestamp, and strips the local-only `_synced` flag before the
write. An event is stored under its own id (`events/{eventId}`, `_eventRef()`), so
one that is sent twice is one document. Before January 2027 each copy got a random
id: in a trial lesson of 8 phones, 915 events were 1,046 documents. A phone that
still runs an older version writes that way, so every consumer dedupes on the
`eventId` field.

### Gates: when nothing is written

In order, `logEvent` returns early when:

1. `this.isActive` is false (no session, or consent declined).
2. `window.MARSVET_SESSION_OVER === true` — set by `ar-app/js/ar-session-guard.js`
   on the AR surface after the window closes.
3. No spec-format participant id can be minted (`ensurePseudonymisedId()`
   returns null) — it refuses rather than logging under a legacy id.

`startSession()` refuses outright in guest mode, asking `ConsentManager.isGuestMode()`
where `app.js` is loaded and `window.MARSVET_isGuestMode()` otherwise (the AR
surface does not load `app.js`).

`FirebaseService._isWriteBlocked()` gates the *server* side of
`saveSession`/`saveEvent`/`saveEventsBatch`
on guest mode **and** on `window.MARSVET_doNotTrack()`
(`ar-app/firebase-config.js`: true when `navigator.globalPrivacyControl === true`,
or when `navigator.doNotTrack`/`msDoNotTrack`/`window.doNotTrack` is `'1'` or
`'yes'`; `'0'`, `'unspecified'` and null are **not** read as a request). DNT is
deliberately not cached — a browser setting can be turned on mid-session — and
deliberately covers only passive telemetry: `pendingSubmissions`, `teamDrafts`,
`teamDecisions`, `questionnaires` and `paper_micro_surveys` are written elsewhere
and are unaffected. The gap is disclosed to analysts as the `C1-DNT` seam.

`ar-app/js/guest-mode.js` holds the guest predicate itself with no dependency on
`app.js`, so every surface can answer it: `localStorage['marsvet_guest_mode'] === 'true'`,
or a `marsvet_research_consent` record with `declined === true` or
`dataCollection === false`. It fails towards collection — absent or unreadable
storage answers `false`, because a student who has not decided yet is not a
guest and the consent wall, not the guest predicate, is what gates them.

### Sessions and the resume rule

`startSession(teamName, role, scenarioId, specialization, condition)` builds
`sessionData` and sets `isActive`. Fields worth knowing:

| Field | Source |
|---|---|
| `sessionId` | resumed from `sessionStorage['marsvet-la-session']` if the record matches participant **and** scenario and is under 2 h old, else freshly minted |
| `startTime` | the *original* start when resumed, so durations do not shrink |
| `classCode`, `className`, `teacherUid` | `localStorage['marsvet-active-class-session']` (written by `js/session-join.js`) |
| `teamId`, `classId` | `localStorage['marsvet-team']` (written by `app.saveTeamData`) |
| `condition` | argument, else `ConditionSystem.getCondition()`, else `'not_assigned'` |
| `weekNumber` | `_currentWeekNumber()` |
| `device` | platform, language, screen size, touch support (no full browser string since seam `DEVICE-INFO-MINIMAL`) |
| `scaffoldingLevelPerSession`, `scaffoldingIntensityDelivered` | initialised null/[]; the intensity list fills from the writing supports (below) |
| `cefrLevelPerSession` | `_currentCefrLevel()`: the class's CEFR level (`app.getStudentCEFRLevel()`, else `localStorage['marsvet-class-cefr-level']`; absent is B1), so every page's session carries it |

The resume rule exists because the AR round trip is a full page navigation: the
file records a measurement of one student walking one station producing **three**
session documents with 50 events split 26/17/7, which `exportStations()` then
emitted as two partial rows of the six core metrics.

`_persistSessionDoc()` writes `sessions/{sessionId}` immediately and then every
60 s, stamping `lastActivityAt` plus `_liveProgressFields()`:
`currentLocationIndex`, `progressPercentage` (`round((idx+1)/locations*100)`,
capped at 100, denominator from the scenario's own location count or
`ResearchConfig.STATIONS_PER_SESSION`), and
`collaborationMetrics.{interdependenceScore, infoSharingEvents, interdependenceComponents}`.
Any value that cannot be resolved is left **absent**, never written as 0.
`endSession()` re-stamps the same fields before the final write. A `cases_*`
event also forces an out-of-band `_persistSessionDoc()`.

### Event catalogue

Payload keys are the ones the producer writes. "Producer" is the file that
actually calls it; where a `la-module` tracker method exists but nothing outside
`la-module.js` calls it, the row says so — those types are declared but never
emitted.

**Session and design**

| Event | Payload | Producer |
|---|---|---|
| `session_start` / `session_resume` | `teamName, role, scenarioId, specialization, language, storyReports` — `storyReports` is the number of reports the story asks for as this student plays it (its stations with a writing task), left out on a page that does not hold the story (the AR view); Analytics works out completion and the calculated grade with it. `language` is the interface language the student starts or comes back in (`en` / `el`), resolved as the pages resolve it: the student shell's live state, then the scene viewer's `?lang=`, then the stored `marsvet_language`, English by default. Rows without it predate the field | `la-module.startSession` |
| `session_end` | `totalEvents, duration` | `la-module.endSession` |
| `research_condition` | `condition, teamName, role, scenarioId` | `la-module.trackSessionStart`, only when an arm resolved |
| `condition_assigned` | `condition, teamName, setBy` | `js/condition-system.js setCondition` (student device). The hub *also* writes a bare `events` doc `{eventType:'condition_assigned', className, condition, assignedBy, teacherUid, timestamp}` directly from `hub.html` (`mcSettingsAssignCondition` and the New class dialog's `mcV2SubmitCreateClass`, the same doc from both) — a different shape, with no `data` wrapper |
| `condition_changed` | `previousCondition, newCondition, reason` | `la-module.trackConditionChange`, driven by the `condition-changed` listener |
| `station_content_delivered` | `locationIndex, locationName, contentType, condition, visibility, role, brief, reading, text, timestamp, researchRelevant` — `brief: 'v3'` names the station page shown (seam `BRIEF-V3`); rows without it were shown the earlier page. `reading: 'cut1'` (from 7 December 2026, seam `READING-LOAD`) marks the pages of the reading-load cut; rows without it were shown the pages before it. `'cut2'` marks the second round the same day (seams `SAID-ONCE`, `DECIDE-PAGE`, `REPORT-UNTIMED`) `'cut3'` the third, of 8 December 2026 (seams `GENERIC-JOBS-GONE`, `AR-VOCAB-GONE`), and `'cut4'` the fourth, the same day (seams `ONE-LAYER`, `JUSTIFIED-TEXT`); each keeps the cuts before it. `text: 2` (from 9 December 2026, seam `PRESCENE-TEXT-V2`) marks a built-in scenario's station texts cut to the owner's limits, read from the scenario's `textVersion` (`app.js` `_textVersion`); a scenario without the field logs no `text` | `app.js` (2 call sites). `condition` is the arm or `not_assigned`. `contentType: 'shared'` with `condition: 'not_assigned'` means the class's **Information** setting was Shared (a class with no research condition, set in the hub); before that setting existed the pair was impossible. `visibility` (`'role'`/`'shared'`) restates `contentType` in the hotspot events' vocabulary |
| `week_number_assigned`, `scaffolding_level_per_session` | — | **declared only**: `trackScaffoldingLevelForSession` has zero callers (nothing logs the week-number event) outside `la-module.js` |
| `cefr_level_per_session` | `cefrLevel, source` (`'teacher_assigned'` when the class sets a level, `'system_default'` for B1 by absence), `assignedAt, researchRelevant` | `app.js _trackClassCefrLevel`, after the two scenario-entry `trackSessionStart` calls |

**Navigation and content**

| Event | Payload | Producer |
|---|---|---|
| `location_visit` | `locationIndex, locationName, scenarioId, timestamp` | `app.js` |
| `location_duration` | `locationIndex, durationSeconds` | `app.js` (2) |
| `content_interaction` | `contentType, action, …details` | `app.js` |
| `vocabulary_interaction` | `term, action` (+ `locationIndex` when `app.currentLocationIndex` resolves). Until 8 December 2026 the AR view's Vocabulary panel also opened words, without `locationIndex` (seam `AR-VOCAB-GONE`) | 3 call sites |
| `navigation` | `from, to, action` | 1 call site |
| `scenario_completion` | `scenarioId, totalTimeSeconds` (from the opening of the story to its end, seam `STORY-TOTAL-TIME`), `locationsCompleted` | 1 call site |
| `audio_event`, `collaborative_action`, `professional_vocabulary` | — | **declared only** (zero external callers) |

**Writing**

| Event | Payload | Producer |
|---|---|---|
| `writing_submission` | `locationIndex, responseText, responseLength, wordCount, timeSpentSeconds`, the six vocabulary metrics, plus `...additionalMetrics` | 4 call sites |
| `writing_progress` | `locationIndex, characterCount, wordCount, timestamp` | 1 |
| `writing_event` | `action, …details` | 1 |
| `time_to_first_input` | `locationIndex, timeToFirstInputMs, timeToFirstInputSec, taskType` | 1 |
| `text_change` | `locationIndex, changeType, …details` | 2 |
| `task_phase_time` | `locationIndex, phase, durationSeconds` | 1 |
| `hint_usage` | `locationIndex, hintType, hintContent` (first 100 chars). Always a student's request: `scaffold_hint` when the student opens the hints (`toggleWritingSupport`; hints shown on arrival, or repainted, log nothing), `sentence_starter` / `word_bank` when a chip inserts text | 2 |
| `checklist_tick` | `locationIndex, itemIndex, checked`. A tick on the writing task's checklist: the student checking their own text, so it never counts toward `hints_used` | `app.js trackChecklistItem` |
| `scaffolding_selection` | `level, locationIndex` | 1 |
| `scaffolding_intensity_delivered` | `locationIndex`, which supports started shown (`wordBankShown, sentenceStartersShown, templateShown, checklistShown, examplesShown, hintsShown`), `scaffoldingMode`, counts, `fadeLevel` (`HIGH`/`LOW`), `cefrLevel`, `intensityScore` | `app.js _resolveWritingSupports`, once per task and level |
| `writing_support_toggled` | `locationIndex, support` (`wordBank`/`sentenceStarters`/`examples`/`hints`), `shown, fadeLevel, cefrLevel`, `place` (`help`: "Help me write"; `blank`: "Words" under the blank in use) | `app.js toggleWritingSupport`, `toggleBlankWords` |
| `writing_timer_started/warning/expired` | timer state. Logged until 7 December 2026, when the report became untimed and the timer is no longer started (seam `REPORT-UNTIMED`) | `js/writing-task-timer.js` |
| `writing_submission_undone`, `writing_submission_draft_restored`, `empty_submission_blocked`, `autosave_quota_failed`, `draft_publish_failed`, `team_submission_sync_failed`, `team_submission_retract_failed` | operational context | `ar-app/app.js` |
| `writing_recorder_gate_unlocked` | `role`: a teammate took over the report with the "No Recorder in your team?" link. Logged until 7 December 2026, when the link went; `recorder_seat_handover` marks a handover since (seam `RECORDER-SEAT`) | `ar-app/app.js` |
| `writing_submission_undone_by_team`, `late_submission_attempt` | | `js/session-lock.js` |

**Collaboration (`cases_*`)**

Emitted by `js/cases-framework.js` `logResearchEvent`, which prefixes `cases_`:

| Emitted type | Payload | Live? |
|---|---|---|
| `cases_cases_session_start` | `scenarioId, teamRoles, teamSize, timestamp` — note the double prefix: `CASES.initializeScenario()` passes `'cases_session_start'` into a helper that prepends `cases_` | yes |
| `cases_exclusive_info_viewed` | `role, locationIndex, infoId, timestamp, viewed` | yes (2 callers) |
| `cases_info_sharing` | `role, method, infoId, locationIndex, timestamp` | yes (`app.js markInfoShared`, `js/rashomon-narrative.js`) — deduped at source on `(role, locationIndex)` |
| `cases_collaborative_contribution` | contribution record with `role` | yes (`js/collaboration-ui.js`), once per 5 s typing turn on either writing surface: the free-writing box and, from 18 December 2026, the structured template, which passes only the words typed into its blanks (seam `STRUCTURED-TYPING-TURNS`) |
| `cases_info_integration_validation` | varies by branch: the two inner emits carry the graded payload (`locationIndex, score, answerMatchVersion, missingElements`, for a structured report also `graded, factualCorrect/Total, openEarned/Total, integrationMatched/Total`, for a free-text one `matchedCount, totalRequired`); the wrapper's fallback carries `locationIndex, score, unvalidated, guarded, missingElements` | yes, on every path — `validateInfoIntegration` counts the inner emits and emits itself when none fired, covering the six early returns |
| `cases_negotiation_event`, `cases_decision_voting`, `cases_narrative_branch`, `cases_spatial_movement`, `cases_marker_interaction`, `cases_location_dwell_time` | — | **no**: their `cases-framework` methods have no callers |

> The consensus predicate in `la-module.getConsensusReached`,
> `data-export.MARSVET_consensusForLocation` and `js/leaderboard-system.js`
> tests for `cases_negotiation`; the framework's negotiation emitter would
> produce `cases_negotiation_event`. Both facts are moot today because nothing
> calls `trackNegotiationEvent`, but do not "fix" one without the other.

`cases_info_integration_validation.data.answerMatchVersion` identifies the matcher
the student used (on free-text reports from version 25 on). Compare it with the version in the
export register. A missing version is unmarked, usually an older page. The
teacher's mirror checks saved text with its current matcher. Neither a saved
validation score nor the teacher's recorded grade changes on export.

**Decisions**

| Event | Payload | Producer |
|---|---|---|
| `decision_made` | `decisionId, locationIndex, selectedOption, optionPoints, isOptimal, reflection, discussionDurationSeconds, timeToDecideSeconds, discussionWindowSeconds, consensusReached, isUnanimous, isMajority, timeToConsensusSeconds, votingPattern, voteCounts, expectedVotes, totalVotes, dissenterRoles, isTie, tiedOptions, researchRelevant, casesResearchQuestion` | `js/decision-system.js` → `LA.trackDecisionWithConsensus` |
| `decision_vote` | `decisionId, role, optionId, previousVote, isVoteChange, currentVoteCount, teamSize, locationIndex` | `js/decision-system.js logVoteEvent` — note it calls `logEvent` directly, **not** `LA.trackDecisionVote` (which has no callers) |
| `decision_recorder_gate_unlocked` | `role, decisionId, locationIndex`: a teammate unlocked the options with the "No Recorder in your team?" link. Logged until 7 December 2026, when the link went (seam `RECORDER-SEAT`) | `js/decision-system.js` |
| `recorder_seat_handover` | `scenario_id, location_index, to_role, reason, quiet_seconds` — the Recorder's seat passed at a station, one row from the heir's device (from 7 December 2026, seam `RECORDER-SEAT`). `reason` is `silent` (the Recorder's phone stopped checking in) or `absent` (no Recorder checked in); `quiet_seconds` is how long the Recorder had been quiet, counted from the heir's entry at the earliest in a later lesson of the scenario. From the handover on, the heir sends the station's decisions (`decision_made.submittedByRole` names them) and writes its report | `js/recorder-seat.js` (student shell and AR page) |
| `location_consensus` | `locationIndex, consensus_reached, timestamp` | 4 call sites, all passing `true`; the exports deliberately ignore it (see `MARSVET_consensusForLocation`) |
| `consensus_reached` | — | **declared only** |

**AR observation (hotspots and overlay)**

The hotspot family is the quantitative operationalisation of the AR contrast.
The five `hotspot_*` types are all minted by `la-module.js`
(`logHotspotLocationStart`, `logHotspotTap`, `logHotspotObservationSet`,
`logHotspotSubmissionBlocked`, `logHotspotsAtSubmission`); `hotspot_tap`
defaults `source` to `'ar_tap'` and `js/ar-hotspots.js` passes
`source:'paper_form'` from `markByIdFromPaperForm`, whose callers are
`renderHotspotChecklist()` in `ar-app/app.js`.

| Event | Payload | Caller |
|---|---|---|
| `hotspot_location_start` | `locationKey, hotspotCount, role, condition, visibility` | `js/ar-hotspots.js` |
| `hotspot_tap` | `locationKey, hotspotId, marked, order, role, condition, visibility, expectedDiagnosis, source` | `js/ar-hotspots.js` (2 sites) |
| `hotspot_observation_set` | `locationKey, totalTapped, durationMs, role, condition, visibility` | `js/ar-hotspots.js` (2 sites) |
| `hotspot_submission_blocked` | `locationKey, markedTotal, markedRequired, requiredTotal, role, condition` | `ar-app/app.js` |
| `hotspot_submission_snapshot` | `locationKey, role, condition, requiredTotal, markedRequired, markedTotal, complete, wordCount, tapSequence, isAutoSubmit` | `ar-app/app.js` |
| `ar_view_opened`, `ar_markers_launched`, `ar_capture` | | `ar-app/app.js` |
| `ar_overlay_activated / _hotspot_tap / _fault_revealed / _cta` | `ar_overlay_activated` carries `view`: `camera` when the station opened in the camera AR mode, `screen` in the screen view (a fallback logs a second activation with `screen`). Rows without `view` predate the field and were all in the screen view. The seam `CAMERA-AR-ON` reads it. It also carries `lively`: true when the station's lively clues ran (the camera view at a Week 0 station from 27 November 2026, at any station from 28 November 2026, and the camera demo); rows without it predate the field and had none. The seams `LIVELY-WEEK0` and `LIVELY-ALL` read it. And `depth`: true when the camera view drew the station as a 3D room (a Week 0 station from 27 November 2026, every station from 28 November 2026, and the camera demo); rows without it predate the field and had none. The seams `DEPTH-WEEK0` and `DEPTH-ALL` read it. And `hold`: true when the camera view kept the card on the screen once found (every station in the camera view, from 28 November 2026); rows without it predate the field and went back to the search when the card was lost. The seam `CAMERA-HOLD` reads it | `js/ar-overlay.js` |
| `ar_camera_time` | `scenario, location, role, visit, live_s, held_s, search_s, room_s, picture_s, models_s, tilt_s, tapped_3d, final` — where a station visit's camera view time went: seconds with the card live in the camera, held on the screen (the hold) and searched for; of them, the seconds the 3D room was shown (`room_s`), and of those the seconds the room was cut from the camera's own picture of the card (`picture_s`, the live picture at least half faded in), the seconds its parts were drawn as their 3D models (`models_s`) and the seconds the phone's motion sensors turned it (`tilt_s`); and whether "See in 3D" was tapped on the page by then (`tapped_3d`). Each visit (`visit`) reports its running totals when the page is hidden and once more (`final`) when the camera view ends; its last report counts. From 28 November 2026 (`room_s` and `picture_s` with the live picture, seam `DEPTH-ALL`); from 10 December 2026 the students' room is drawn from the card's art, so `picture_s` is 0 outside a phone test's `?room=live` (seam `ROOM-DRAWN`); `models_s`, `tilt_s` and `tapped_3d` from the logging build of 10 December 2026 (seam `MODELS-3D`) | `js/camera-mode.js` (`logTime`) |
| `ar_camera_fallback` | `scenario, location, role, reason` — `reason` is `unavailable`, `denied`, `error` or `no_lock`; the same scenario / location / role fields as `ar_overlay_activated` (`location` is the 0-based station index). One per fallback of the camera AR mode to the screen view; never written while the camera switch is off (it is on from 27 November 2026) | `js/camera-mode.js` (`logFallback`) |
| `ar_scene_3d_time` | `scenario, location, role, visit, shown_s, models_s, turn_s, tapped_3d, final` — at a station whose picture is a teacher's scene with objects placed on it, where the visit's time in its 3D view went ("See in 3D"): the seconds the view was shown, of them the seconds its objects were drawn as their 3D models (`models_s`) and the seconds it was being turned (`turn_s`: the phone's motion sensors, or the mouse over the picture on a computer), and whether "See in 3D" was tapped on the page by then (`tapped_3d`). Each visit at which the view was offered reports its running totals when the view is turned off and when the page is hidden, and once more (`final`) at the visit's end, with no time where the view was never shown; its last report counts. From 10 December 2026, seam `SCENE-3D` | `js/scene-3d.js` (`logTime`) |
| `ar_camera_choice` | `scenario, location, role, on` — one per press of the AR view's camera button (from 7 December 2026, owner's request): `on` is `true` when the student turned the camera on, `false` when they went back to the screen view. The choice holds for the browser tab, so later stations open in the chosen view; the same scenario / location / role fields as `ar_camera_fallback`. Seam `CAMERA-AR-CHOICE` | `js/camera-mode.js` (`logChoice`) |
| `ar_camera_other_card` | `scenario, location, role, card_scenario, card_location` — one each time the camera sees another station's card at a station (from 11 December 2026, owner's request): `card_location` is that card's 0-based station, `card_scenario` its scenario (in class always the station's own; the camera demo knows every station's card). The card is never drawn on: in class the caption says whose card it is and the 10-second rule waits while it is in view; in the camera demo it opens that station. The same scenario / location / role fields as `ar_camera_fallback`. Seam `CARD-PICTURES` | `js/camera-mode.js` (`logOther`) |
| `finding_attempt` | `locationKey, hotspotId, step ('judgement' \| 'cloze'), choice, correct, scenario, location, role, condition` — one row per answer on an Inspection Findings card, right or wrong; the logged observation itself is still the `hotspot_tap` that follows the correct word | `scene-viewer.html` (Findings `logAttempt`) |

`visibility` (`'role'` | `'shared'`) is what the student was shown: `'role'` when
the roleVisibility jigsaw applied, `'shared'` when every role saw the full set.
`condition` keeps its old meaning — the arm, or the `AR_ASYM` default for a
student with none — so a student with no arm in a class set to Shared
information logs `condition: 'AR_ASYM'` with `visibility: 'shared'` and a full
`hotspotCount`. Rows without `visibility` predate the field; for them the
condition tag alone decided. The export metadata discloses the mismatch as the
`CLASS-INFO-SHARED` seam (`analytics/export-seams.js`).

**Narrative, roles, teams, environment**

| Event | Payload | Producer |
|---|---|---|
| `rashomon_sharing` | `team_id, session_number, location_index, role_shared, sharing_timestamp, sharing_order, sharing_method, story_completeness` | `js/rashomon-narrative.js` — the payload is the exact schema of the `rashomon_sharing` export table |
| `role_action` | `role, action, actionLabel, weight, isExpectedForRole, timestamp, sessionId, …metadata` | `js/role-compliance.js` |
| `role_validation_failed`, `roster_placement_ambiguous`, `team_id_healed` | | `ar-app/app.js` |
| `role_repeat_forced` | `role, week, teamSize, playedRoles, freshSeats` — a role claimed again inside the rotation cycle because no unplayed role was open to the student (the picker's safety valve fired, e.g. after a missed week); `week` is null when the class week was unconfirmed | `ar-app/app.js` `_logForcedRepeat` |
| `team_composition`, `team_member_registered` | | `js/team-composition.js` — defined but never emitted: their producers (`showCompositionBanner`, `registerMember`) have no caller in the app |
| `living_story_health / _nudge / _intervention` | | `js/living-story.js` |
| `collab_scene_state` | `scenario_id, location_index, health, density, fog, previous_density, previous_fog` — the AR scene's state changed (density `rich` / `normal` / `sparse`, or the fog in tenths) | `js/collab-scene.js` (scene viewer, AR_ASYMMETRIC only) |
| `guide_line` | `kind, level, trigger, scenario_id, location_id, location_index, speaker, role, delivery, health, generic` — a guide-character line the student was shown: a trigger-keyed hint, a role prompt (or the team invitation, `role: 'team'`), or a mood line (`trigger: 'intervention'` for the intervention's). Not counted in `hints_used`, which keeps its `hint_usage` + vocabulary definition. From 7 December 2026 a line with `delivery: 'dock'` (the AR view's findings panel) arrives folded to one line, so the row means the line was offered, not read; `guide_line_opened` marks the ones opened (seam `AR-VIEW-TIDY`) | `js/dialogue-system.js` (scene viewer; hints and prompts in every AR arm, mood lines AR_ASYMMETRIC only) |
| `guide_line_opened` | `kind, level, trigger, scenario_id, location_id, location_index, speaker, role, opening, seconds_after_shown` — one per tap that opens a docked guide line (from 7 December 2026, owner's decision): the line's own fields as `guide_line` logged them, `opening` 1 for the line's first opening, 2 for its second, and so on, and the seconds since the line arrived | `js/dialogue-system.js` (scene viewer) |
| `character_line_opened` | `scenario_id, location_id, location_index, character_id, character_type, authored_line` — one per tap on a character in the AR view's Characters list (from 7 December 2026, seam `READING-LOAD`): the character said one line, its own `line` when it has one (`authored_line: true`), else its `keyInfo` or description | `scene-viewer.html` |
| `session_timer_started`, `session_timer_started_shared`, `session_warning_5min`, `session_warning_1min`, `session_expired`, `session_expired_no_submission`, `session_expired_cold_return` | | `js/session-timer.js` |
| `network_lost`, `network_restored` | | `js/offline-manager.js` |
| `language_changed` | `from, to, surface, scenario, location, role, condition` (and `screen` from the shell) — one row per EN/EL switch a student makes; `surface` is `scene` for the scene viewer's button and `app` for the student shell's, where `screen` is the open screen's id (`ar-screen`, `writing-screen`, …) and `scenario` / `location` are null before a scenario is open. Rows without `surface` predate the field and all came from the scene viewer. Not recorded: the student login page's toggle (before sign-in, no participant yet; the next `session_start` carries the language it chose) and the two survey pages' toggles (they do not load `la-module.js`). The JSON events export carries the whole payload; the CSV events export (`eventsToCSV`) has fixed columns, so its row shows the switch and the `role` but not `from` / `to` / `surface` | `scene-viewer.html`, `ar-app/app.js` `setLanguage` |
| `paper_micro_survey` | the micro-survey response object | `components/paper-micro-survey.js`, gated on `LA.isActive` — **unreachable from the kiosk**, which does not load `la-module.js` |
| `cefr_*` (twelve types) | — | **declared only**: their producers have been removed and nothing emits them |

`role_action`'s declared action set is deliberately Recorder-only
(`submit_writing`, `type_response`); Navigator/Narrator/Critic carry empty
`actions` lists in `js/role-compliance.js` by design, so between-roles
process compliance is *not* measured. See OPERATIONS.md.

### Persistence, retry and de-duplication

The `events` collection is an append-only stream for every client: nobody,
admins included, deletes an event or changes what it says, so the stream can
be audited and replayed. The rules allow `create`, `read` and one `update`: the
same event once more from the account that sent it, which moves its `savedAt`
and nothing else. The one path that removes events is the right to
erasure, run by the deletion processor on the Admin SDK
(`scripts/process-deletion-requests.mjs`). The LA dashboard's Clear Data clears
the dashboard's copy on the device only: the sample data and the copies of
sessions the database holds (`la_synced_sessions`); a session the device has not
sent yet stays, since its events exist nowhere else.

Each event is written twice by design and de-duplicated three ways.

1. **localStorage.** `saveToLocalStorage()` writes
   `la_session_<sessionId> = {session, events}` and appends the id to
   `la_sessions`. On `QuotaExceededError` it halves the retained events
   repeatedly, keeping the **newest** (`events.slice(-keep)` with
   `keep = floor(n/2)` down to 1), then falls back to metadata with
   an empty events array, stamping `_truncated: true` on the session so a trimmed
   session is not mistaken for a short one. It never prunes *other* sessions.
2. **Firestore, live.** `FirebaseService.saveEvent(event)` resolves `true` only
   when the document is in Firestore; `logEvent` then sets `event._synced = true`
   on the object held in the array and re-saves, so the replay skips it. A failed
   write is left unflagged and lands in the persisted offline queue
   (`localStorage['marsvet-fb-offline-queue']`, capped at 2000 newest-first);
   when the queue has sent it, `_markLocalEvents` flags the session's copy too.
   The SDK sends a write again when the line drops, or the page closes, before
   the answer came: the second copy lands on the event's own document.
3. **Firestore, replay.** `syncLocalStorageToFirebase()` walks `la_sessions`,
   skips ids listed in `la_synced_sessions`, and batches the events without
   `_synced` with `requeue:false`. It leaves out those that wait in the offline
   queue and those whose live save is under way (`_savingEvents`): they have
   their own way up. An event is flagged **only** when it landed, and a
   session is retired only when all its events are flagged, it is finished and
   its own row landed. An event whose live save was under way when the last page
   closed may be in Firestore already; sent again, it changes nothing there.
   Only under another account of the same phone is that second copy refused: the
   event then stays on the phone and is tried again on each load.
   A session row that fails here is not queued either: the copy in `la_sessions`
   is sent again on the next load, and a row in the queue would outlive the
   student it belongs to.
4. **Batch chunking.** `saveEventsBatch` commits in chunks of 450 (Firestore
   rejects a WriteBatch over 500); each chunk is atomic so a retry cannot
   duplicate a committed subset. The rules judge a batch whole, so a refused
   chunk goes up again in halves, down to the single event
   (`_commitEvents`): one event they refuse no longer holds back the others.
   `opts.saved` tells the caller which events landed.
5. **Read-side dedupe.** `research-analytics-export._dedupeByEventId()` (first
   occurrence wins, records with no `eventId` pass through untouched) and the LA
   dashboard's own `eventId` set in `updateCollaborativeMetrics`. The dashboard
   merge (`mergeEventArrays`) keys on `timestamp|eventType` instead.

---

## `ar-app/analytics/firebase-service.js`

The Firestore adapter, `window.FirebaseService`. Beyond auth and profiles it owns
three things that matter to research reads.

**Per-teacher scope.** `resolveTeacherScope()` returns `{uid, isAdmin}` for a
signed-in, non-anonymous user with a `teachers/{uid}` doc, and `null` for
everyone else (students, guests, and — explicitly — demo mode, detected via
`sessionStorage['marsvet-demo-mode'] === '1'`). `_scopedCollection(name)` adds
`where('teacherUid','==',uid)` unless the caller is an admin. The filter is not a
courtesy: `firestore.rules` allows a read of `sessions`/`events` only when
`request.auth.uid == resource.data.teacherUid` or the caller is an admin, and
rules are not filters — an unscoped list is denied outright. A null scope means
the query is denied and callers fall back to localStorage. The scope is decided
only after `init()` has finished (the constructor keeps its promise): `init()`
assigns `this.auth` after `enablePersistence` settles, and the LA dashboard's
first poll and realtime listener, started at `DOMContentLoaded`, used to find
no auth, resolve no scope and run unscoped, so an activated non-admin teacher's
first reads were denied and the listener stayed dead for the page
(`tests/unit/teacher-scope-waits-for-init.test.mjs`).

**Erasure filtering.** Every research read goes through `_visibleDocs(snapshot)`,
which calls `window.MarsErasure.keep(docs)` and then drops e2e probe fixtures
(`FirebaseService._isE2eProbe`: `teamName === 'e2e-team'`, or `teamName`/
`className` starting with `"E2E "`). If `MarsErasure` is missing it returns `[]`
and logs an error — it fails closed. The two exports that page the collections
themselves apply the same predicate: the hub's Admin export
(`dropE2eProbesForExport`) and `research-analytics-export.js` `getSessions` /
`getEvents`, which drop a probe session's events by its id (from the session
read or the probe's own `session_start`).

**Read paths.**

| Method | Shape | Notes |
|---|---|---|
| `saveSession(sessionData)` | `sessions/{sessionId}.set(…, {merge:true})` | merge because the heartbeat and `condition-system.js` both write the session doc |
| `saveEvent(event)` | `events.add(_eventDoc(event))` | returns `true` only on server ack |
| `getEventsForSession(id, limit=500)` | ordered `timestamp` **desc**, limited, then reversed | taking the newest N; ascending+limit would hide current activity. The read itself is `_readSessionEvents`, which the bulk reads call directly and which also reads `since` a timestamp |
| `getAllSessionsWithEvents(limit=500, {classId, className})` | `[{session, events, eventsComplete}]` | with a `classId` the window is the caller's own class, by its id, so the lessons from before a rename are in it; if that fails, the class by its `className`, and if the composite index rejects that too, the unscoped window; events under the read bound below |
| `getEarlierSessions(classId)` | same shape | the caller's own sessions, of one class or with no id of all, that a full window of the account leaves out; `[]` with no read while the window holds everything, `null` while its index is being built, and it throws on any other failure. Read once per page, then only what has left the window since |
| `subscribeToAllSessions(onChange, limit=500)` | same shape, live | 250 ms trailing debounce, refetches only sessions whose doc moved or that `snap.docChanges()` reports `modified`; events under the read bound below |
| `onSessionsUpdate`, `onEventsUpdate`, `onActiveSessionsUpdate` | raw doc arrays | attach asynchronously (scope must resolve) but return an unsubscribe synchronously |

`EVENTS_PER_SESSION_LIMIT = 500` is a safety cap, not an expected truncation.

**The read bound.** Production runs on the Spark plan (50,000 document reads a
day for the whole platform), and the two bulk reads share one bounded events
path, `_windowEvents` (constants at the top of `firebase-service.js`). Every
session of a window gets its events, newest first, a page of `EVENT_READ_PAGE`
(100) at a time, and a session longer than a page continues with the page before
the oldest it holds, up to `EVENTS_PER_SESSION_LIMIT`. Passes run one at a time,
and one pass reads at most `EVENT_READS_PER_PASS` (3,000) event documents. A
session is *quiet* once its doc's `savedAt` (server time) is `EVENT_QUIET_MS`
(10 minutes) old; reading quiet sessions the device does not hold yet is
history, and one page reads at most `EVENT_HISTORY_READS_PER_PAGE` (3,000) of
it in its life, while a live session costs the pass only. A quiet session read
whole is kept on the device (below), so a finished session is read once per
device and the next visit carries on where the last one stopped. Within a page
a session whose doc version (`savedAt`, `lastActivityAt`, `endTime`) has not
moved is never read again, a changed one reads only the events at or after the
newest it holds, and a failed read (or one that has not answered in
`EVENT_READ_TIMEOUT_MS`, 20 s) is charged a page and retried on the next pass.
The events are read from the server only: with no connection the read fails and
is retried, and the Firestore cache's empty answer is never kept as the lesson.
The page's memory cache keeps at most `EVENT_CACHE_SESSIONS` (600) sessions.
An entry not read in full yet carries `eventsComplete: false`; one cut at the
500-event cap is complete (its newest 500 are what the view keeps). Unbounded,
one refresh could read 500 sessions x 500 events = 250,000 documents, and the
dashboard paid it twice to open; bounded, a page reads at most 3,000 of history
plus the live lesson (each of its events about once and a read per heartbeat),
on top of the sessions query, so a hub visit (the hub and the dashboard in its
frame are two pages) costs at most 6,000 history reads on a device that holds
none of it and only the live lesson on one that does
(`tests/unit/la-dashboard-read-bound.test.mjs`,
`tests/unit/la-history-fill.test.mjs`). The per-session query's composite
indexes, `events (sessionId, timestamp DESC)` and its `teacherUid` twin, were
declared together with the bound; until then the newest-first read failed on a
real project (the emulators do not enforce indexes) and the dashboard's
per-session event lists were empty.
`tests/unit/firestore-index-coverage.test.mjs` checks every ordered, ranged or
array-contains query in the app against `firestore.indexes.json`.

**The device store.** `_storeRun` keeps those quiet sessions in IndexedDB
`marsvet-la-events` (`EVENT_STORE_DB`): store `sessions`, keyed
`{teacherUid}|{sessionId}`, holds `{ v: doc version, events }`, and `meta` the
keys in the order they were stored, so the newest `EVENT_STORE_SESSIONS`
(2,000) stay. A copy is used only at its session's current doc version, and a
copy the page has since read on past (the doc moved) is dropped. A session the
store lacked is looked up again after `EVENT_STORE_RECHECK_MS` (a minute), so
the hub and the dashboard in its frame, each with its own history budget, take
what the other has kept. Nothing is
kept for a page without a teacher scope (a student, the demo), and every
failure leaves the page with its memory cache only. It holds what the Firestore
cache holds for the same reads, and `MARSVET_clearFirestoreCache`
(`ar-app/firebase-config.js`) deletes it at sign-out with that cache.

**The research exports' copy of the events.** The hub's Admin export and the
tables that read Firestore directly (`research-analytics-export.js`: the analysis
pair, the manipulation check, Download all tables) need every event of the
account, about 59,000 for a term of three classes, more than the free plan's
50,000 reads a day. `ar-app/analytics/events-copy.js` keeps each page of that read
in the same store (`meta`, keys `export|{uid}|…`), so a read the day's limit
stopped goes on from where it stopped, and a later export, from either page, reads
only the events saved since (`savedAt`), beside the sessions and questionnaires,
which are read afresh. A read with a date range keeps no copy and uses none.

The files are those of a whole read, to the byte. Clients cannot change an event,
but the erasure script tags, deletes and redacts them, so an event is kept only
when an untagged session of the same learner, in the same account, vouches for it:
the script takes the two together. Any other event (tagged, without its session,
the hub's `condition_assigned`) is kept by its id alone and read again each time.
The first vouching session found tagged or gone drops the whole copy, and so does a
kept event that was tagged, or whose sender was redacted, since; the export then
reads the term again. Before a copy is used the server also counts the events up to
the last minute read (`count()`, one read for every thousand), and any other number
than the copy's drops it: that finds an event put back from a backup with its old
`savedAt`, or a day deleted by hand. If the server gives no count, the export goes on
with the checks above and says so in the console.

The copy is one account's. It goes at sign-out, and one of another account, or older
than seven days (the grace between a tag and the deletion), goes when a page opens
and before any read of events. The sender's uid is not kept. A read that began
before a sign-out keeps nothing after it. In a private window, or on a full disk,
the export reads everything each time.

The whole-collection reads take the server's answer only. With the line cut, or the
day's reads used up, no file is saved: the page names the collections it could not
read, says when the app works again and, when a page of events was kept, that the
next export goes on from there. The Firestore cache's empty page had looked like the
end (`tests/unit/research-export-event-copy.test.mjs`, and in a browser against the
emulators `tests/e2e/research-export-copy.spec.mjs`).

**What an export costs, and when to do it.** The first export on a computer reads
every event once: 4,611 reads for 4,610 events on the emulators, beside a read for
each session and questionnaire. The next one read 50 events. A term of three
classes is more than a day's reads, and those are everybody's, so do the first
export on a day without lessons: when it stops at the limit, stay signed in on that
computer and press the button again after 10:00 (Greek time) the next day. It goes
on from there and gives the file when all the events are in. After a sign-out, or
when the copy is seven days old, an export reads everything again. Opening the hub on
a computer that holds nothing reads up to 6,000 events more (the read bound, above).

The hub's leaderboard pools a team run's sessions (`_aggregateTeamsFromSessions`)
and does not score a run any of whose sessions is `eventsComplete: false`: it
counts it in the team's `loadingRuns`, the teacher's board says how many runs
are still loading on the device (`leaderboard.loading.runs`), and
`publishClassSnapshots` skips a class with any such run (its students keep the
last snapshot) until they are in.

**A class's whole programme.** The hub's board asks for its class by id, with a
window of its own. The publisher is handed the newest 500 sessions of the
account. Once those are not all of them, it adds the class's earlier ones
(`getEarlierSessions`, index `sessions (teacherUid, classId, startTime DESC)`), only
for a class with something new since the device last published it
(`marsvet-published-standings` in localStorage: the newest save, the preset and
the paper entries that the standings were made from). So a teacher whose classes
fit in the 500 pays nothing more, and one with three classes of 28 pays, from
the seventh week on, the class's sessions outside the window (up to about 60)
once after a lesson of it. If they cannot be read, the last standings stay
(`tests/unit/class-programme-by-id.test.mjs`).

A full window (500 sessions) begins part way through a lesson, or through those
of several classes that worked at the same time. `_olderSessions` reads the
sessions of the half day before the window (once per page, at most 200
documents; a read that failed is tried again after ten minutes at the
earliest), and `_markCut` gives `cut: true` to the entries of every lesson that
has one there: the same class and story, less than 12 hours before. A lesson
that begins at the window's end is whole and keeps no mark. When that read
fails, the lesson of the window's oldest session is marked. The leaderboard
asks for neither (`markCut: false`), because no figure of it uses the mark. The entries of a
marked lesson stay in the window, and the dashboard's scored panels, its
team table with the counts above it ("Total Sessions", teams online) and the gradebook
leave them out (`scoredSessions`), so a station
whose report is outside the window does not count as not done. The research
tables keep them.

A grade counts the whole programme. The Grades tab and the grade file add the
teacher's own sessions from before a full window (`getEarlierSessions` with no
class id: also the classes since renamed or deleted), read once per page, and
the teacher's cut lessons are whole with them. When that read fails, the page
goes on with the window and no grade file is made: one with teams missing would
look complete. For the file the window too is read from the server, never from
the device's own copy, and no file is made when it cannot be. The same holds for
the teacher's own grades (`gradingDecisions`): without them the file would call a
graded team "auto". On the page, the list of reports says that a grade could not
be read. In an administrator's file the teams of other teachers come from
the window alone. One of those whose only lesson there is cut, and which the
administrator graded by hand, has that grade, with the calculated figures empty
and the level "Incomplete data".

The LA dashboard's three research tables (`learning_analytics`,
`rashomon_sharing`, `session_log`) are built from that same window — the newest
500 sessions, the newest 500 events of each, and on a device still filling in
the history only the sessions read so far. When the window it received is full,
or any entry is `eventsComplete: false`, the dashboard says so (a notice in the
Research Export panel and an alert after each export) and the Export All JSON
bundle carries `exportMetadata.truncated: true`; below it the bundle carries
`false`. Both stamp `sessionWindow` / `eventsPerSessionWindow`.
The hub's Admin export reads the collections unbounded and is the complete copy.

---

## Metrics computed in `ar-app/analytics/la-module.js`

The client-side metrics follow. Each formula below is the code, not a
paraphrase.

**The six core per-location metrics** — `assembleLocationMetrics(studentId, sessionNumber, locationIndex)`
returns one flat record:

```js
{ student_id, session_number, location_index,
  word_count, time_to_first_input, turn_balance,
  info_sharing_events, consensus_reached, hints_used }
```

- `word_count` — `getWordCountForLocation`: the **last** `writing_submission` at
  that `locationIndex`, its `data.wordCount || 0`; `0` when there is none.
- `time_to_first_input` — first `time_to_first_input` event's
  `data.timeToFirstInputSec`, else `round(timeToFirstInputMs/1000*10)/10`, else
  `null`.
- `turn_balance` — `calculateTurnBalance(locationIndex)`. Filters events at that
  location whose type is in `window.MARSVET_ContributionTypes.list()`
  (`js/contribution-types.js`: `cases_collaborative_contribution`,
  `cases_info_sharing`, `decision_vote`, `cases_turn_taking`,
  `collaborative_action`, `writing_submission`, `writing_event`). Counts per role
  over the fixed vector `['navigator','narrator','recorder','critic']`, then
  `1 − Gini`:

  ```
  sorted = counts ascending, n = 4, total = Σcounts
  gini   = Σ_i (2(i+1) − n − 1)·sorted[i] / (n · total)
  return round(clamp01(1 − gini) · 100) / 100        // 0 when no contributions
  ```

  1 = perfectly equal, 0 = one role dominates. `js/contribution-types.js`
  documents that four copies of the list had drifted, and that
  `cases_turn_taking` and `collaborative_action` have no producer while
  `writing_submission`/`writing_event` carry no `role`.
- `info_sharing_events` — count of `cases_info_sharing` at that location.
  Asymmetric 0–4, symmetric always 0 *by construction*.
- `consensus_reached` — `getConsensusReached`: if any
  `cases_negotiation | decision_made | consensus_reached` event exists at the
  location, `every(e => e.eventType === 'consensus_reached' || e.data.consensusReached === true)`;
  otherwise fall back to "a `writing_submission` exists here" (tacit consensus).
  The exports carry a `consensus_source` column to separate the two.
- `hints_used` — `hint_usage` events at that location plus
  `vocabulary_interaction` events whose `data.action` is one of
  `tap|view|audio_play|definition_expand`. Every one is a student's request
  (a tap, a press, a tick); nothing is logged for a list that merely paints.
  `tests/unit/event-stream-append-only.test.mjs` pins the call sites.

**Vocabulary** — `analyzeVocabulary(text, specialization)`:

```
words        = text.toLowerCase().match(/\b[a-z]+\b/g)
uniqueWords  = |Set(words)|
typeTokenRatio = uniqueWords / words.length            (4 dp)
avgWordLength  = Σ len(w) / words.length               (2 dp)
professionalVocabCount = phrase hits in the normalised text (longest first)
                       + token hits the phrases did not use up
professionalVocabRatio = professionalVocabCount / words.length   (4 dp)
```

The wordlist is sector-specific and comes from `js/vocab-spec.json`
(`window.__vocabSpec`): `_getSectorVocabulary()` collects every slug under
`location-targets` keys prefixed `hvac-` or `tourism-` (chosen from
`sessionData.specialization`), resolves each through `dict[slug].en`, lowercases,
normalises it as the learner text is normalised (hyphens and any other non-letter
to spaces, so "Property Management System (PMS)" can match), and splits single
tokens from multi-word phrases. Phrases are matched against a normalised
haystack. The lists hold 21 HVAC and 24 Tourism terms: the ten seed keys, plus
one key per extension station (`hvac-refrigeration-x1-loc1`/`-loc2`,
`tourism-x1-loc1`/`-loc2`) carrying that station's authored vocabulary (owner's
decision, 30 October 2026). The pool is per sector, so writing in the twelve
weekly scenarios is scored against the extension terms too (a weekly report
that writes "refund" or "pressure test" now scores higher than before).
Phrases are matched first, longest first, and a match uses up its words, so a
nested term counts once ("refrigerant charge" does not also hit "refrigerant",
nor "check-in time" "check-in"); `scripts/px-fixtures.mjs` and
`js/demo-walkthrough.js` copy the scorer and agree with it. Ratios logged before and after the
change come from different lists. `tests/unit/extension-vocab-scoring.test.mjs`
pins the extension terms in. When no sector resolves, the
legacy generic hospitality set `fallbackProfessionalVocabulary` is used instead —
a different instrument, so check `specialization` before pooling.
`trackWritingSubmission` scores `additionalMetrics.userText` when the caller
supplies it, not the serialised template, so template boilerplate does not
inflate the ratio.

**Scaffolding intensity** — `calculateScaffoldingIntensityScore(data)`:
`wordBankShown +15`, `sentenceStartersShown +20`, `templateShown +25`,
`checklistShown +10`, `examplesShown +15`, `hintsShown +15`; then ×1.0 / 0.7 /
0.4 for mode `full` / `collapsed` / `minimal`; then ×1.0 if `autoExpanded` else
×0.8 if `userExpanded`; `min(100, round(score))`. No producer calls the tracker
that computes it.

**`getDecisionMetrics()`** over `decision_made` / `decision_vote` /
`consensus_reached`:

```
consensusRate      = round(|{consensusReached}| / |decisions| · 100)
unanimousRate      = round(|{isUnanimous}|      / |decisions| · 100)
scoredDecisions    = decisions where reflection !== true AND optionPoints !== null
optimalDecisionRate= round(|{isOptimal} ∩ scored| / |scored| · 100)   // null if none scored
avgTimeToConsensus = round(mean(timeToConsensusSeconds present))
avgDiscussionDuration = round(mean(discussionDurationSeconds present))
decisionsWithFullParticipation = |{ totalVotes >= 3 }|
frequentDissenters = tally of dissenterRoles
```

Unscored reflection prompts are excluded from both numerator and denominator of
the optimal rate.

**`getCEFRMetrics()`** aggregates `cefr_*` events: counts, `currentLevel` (last
`cefr_level_set`), `scaffoldingExpansionRate = round(expanded/total·100)`,
`avgHintsPerTask`, `avgVocabLookupsPerTask`, `taskCompletionRate`, autonomous-mode
state. No `cefr_*` event has a producer, so every field is
structurally empty.

**`getSessionSummary()`** rolls the above into one object for dashboards,
including `professionalVocabularyMetrics` (totals and 4-dp means over
`writing_submission` events), `casesMetrics`, `engagementMetrics`
(`readingWritingRatio = round(readingTime/writingTime·100)/100`), and
`coreLocationMetrics` (the six metrics per visited location).

**Collaboration score** is *not* computed in `la-module.js`. It is
`cases-framework.js` `calculateInterdependenceScore()`: four 25-point components
(information sharing, turn balance, information integration, negotiation), then
`round(score / applicable × 100)` where `applicable` accumulates 25 per
component that could be measured. Information integration always counts; the
other three are conditional — sharing is skipped wherever the student's briefing
had no share button (the symmetric arm, a no-arm class on Shared information, the
training scenario), turn balance is skipped when fewer than two roles have turns
on *the local device*, and negotiation is skipped while its count is 0 (no
emitter). The component **count**
(`round(applicable/25)`) is stamped as `collaborationMetrics.interdependenceComponents`
and published in `sessions.csv` as `collaboration_score_components`.

---

## Exports

Two modules, different audiences, different id handling. Both are pure
converters over data fetched by their host page.

### `ar-app/analytics/data-export.js`

`window.DataExport`. Loaded by `ar-app/hub.html` **and**
`ar-app/analytics/teacher-dashboard.html`. The module is the export that ships.

`_resolveSessionRecords` dedupes each injected record's events by `eventId`,
then moves each team report to the record of the student who submitted it
(`_creditTeamReportRecords`, see "Team reports are the Recorder's" below).

**The three session-derived tables** (`exportAllTables(format, injectedSessions)`;
CSV triggers three staggered downloads, JSON returns one bundle with
`exportMetadata` including `marsvetExportSeams()`):

`learning_analytics` — one row per student × session × location:

```
student_id, session_number, location_index, condition, word_count,
time_to_first_input, turn_balance, info_sharing_events, consensus_reached,
hints_used, info_sharing_events_deduped, info_sharing_double_counted,
consensus_source, team_id, scenario_kind
```

`_assembleLocationMetricsFromEvents()` recomputes the six metrics from the raw
event array (same formulas as `la-module`, with `turn_balance` returning `null`
rather than 0 when nothing role-tagged happened).

`rashomon_sharing` — one row per share, **only from the arms with role-divided cards on the app** (`AR_ASYMMETRIC` and
the two of the Same tool study, `MARSVET_isAsymmetricAr`):

```
team_id, session_number, location_index, role_shared, sharing_timestamp,
sharing_order, sharing_method, story_completeness, scenario_kind
```

Stored sessions of any other `condition` are
skipped; live records are dropped when the current condition is not asymmetric.
A share logged without its week (every early one, and one in week 0) takes its
session's, by `_weekFromSession()`.

`session_log` — one row per student × session:

```
student_id, session_number, date, attended, ar_technical_issue,
used_backup_paper, scaffolding_level, scenario_kind
```

`date` and `sessions.session_date` use the Athens calendar day. `attended` is "the session has events". A dashboard session with no loaded
events stays blank until its read completes. `ar_technical_issue` and
`used_backup_paper` come from `_getSessionFlags()` and are **`null` unless
recorded**; `setSessionFlags()` is the only writer and has no UI, so both columns
are empty in practice — deliberately, so the export does not assert perfect
protocol fidelity nobody observed. `scaffolding_level` derives from
`_weekFromSession()`. Both exporters use week 0 for the training mission
even when the class is further along. For other sessions the order is
`weekNumber` → `sessionNumber` → regex on `scenarioId`:
`/week[_-]?(\d+)/i`, else `/-0?(\d+)$/`, and only a number from 1 to 52: the time
that ends the id of a teacher's own story is no week. `research-analytics-export.extractWeekNumber()`
does the same but with `/-0?(\d)$/` — one digit, not one-or-more.

**`scenario_kind`** (`MARSVET_scenarioKind(scenarioId)`), appended to the three
tables above and to the generic `sessions.csv`: `extension` when the row's
scenario id names a library extension scenario (`<track>-x<n>`:
`hvac-refrigeration-x1`, `tourism-x1`; `extension: true` in the catalogue, outside
the six-week sequence), `sequence` for anything else — weeks 0–6 with the training
scenario, a teacher-made `custom-…` scenario, and a row with no scenario id. An
extension run is stamped with the class's current week, so `session_number` (and the
`scaffolding_level` derived from it) stays the week the class was on, as before;
`scenario_kind` is what tells the run apart. Derived at export time from the stored
`scenarioId`, so earlier rows carry it too; nothing is written. The rule reads the
id, not the catalogue (the analytics dashboard loads none), and
`tests/unit/export-scenario-kind.test.mjs` holds every catalogue scenario to it.

**The generic tables** (`exportAll` → `exportToCSV`): `events.csv`,
`sessions.csv`, `interventions.csv`, `summary.csv`, `group_aggregates.csv`.
No page or script calls `exportAll`, `quickExport`, `exportEvents`,
`exportSessions` or the `exportFor*` analysis exporters — they and their
fetchers (`getEvents`, `getSessions`, `getInterventions`, `getAggregates`) are
library code with no UI, so the generic tables cannot be downloaded from the app
today; the file header says so.
`events.csv` carries 28 columns including `response_text` truncated to 500
characters. `sessions.csv` computes its per-session outcome columns from the
events at export time (`_sessionAggregates`) — `final_location` is the max
observed `locationIndex` (never defaulted to 0), `total_words_written` sums the
**last** submission per location, `collaboration_score` is only ever the stamped
`collaborationMetrics.interdependenceScore` and is never reconstructed.

**The instrument tables** — converters the hub calls with docs it fetched
(`exportDataCSV()` in `ar-app/hub.html` downloads seven CSVs, eight with the
study overlap list; `exportDataJSON()` builds one bundle):

| Table | Columns |
|---|---|
| `questionnaires` | `response_id, student_id, timepoint, class_id, condition, timestamp, sflcas_1..8, wtc_meaning_1..5, wtc_form_1..5, icl_1..2, ecl_1..3, gcl_1..2, manip_asymmetry, manip_sharing, manip_role_clarity, age, gender, l1, years_english, prior_ar_experience, prior_vr_experience, paper_student_id, duplicate_wave_count, duplicate_wave_rank` |
| `paper_micro_surveys` | `id, station_id, student_id, timestamp, self_shared_info, speaking_amount, team_discussed` |
| `paper_progress` | `class_id, week, student_id, attended, station1_done, station2_done, writing_grade, teacher_id` — the free-text teacher `note` is dropped; `teacher_id` is the TCH#, and empty in a teacher's own export |
| `id_crosswalk` | `pseudo_id, provisional_id, assigned_at` |
| `study_overlap` | `teacher_id, student_id, studies, first_day, last_day` (`studyOverlapToCSV`): the learners seen in two studies' windows, with two or more studies; see "Cutting an export to one study" |

Column order is a contract: every added column in `data-export.js` is
**appended**, and the source says so at each site.

`questionnairesToCSV` never drops a row — it is the raw instrument archive — but
`_markWaveDuplicates()` labels every row with `duplicate_wave_count` and
`duplicate_wave_rank` (ranked by timestamp then doc id) so an analyst can filter
`duplicate_wave_rank == 1`. An `S###` answer that names no teacher (given outside a
lesson) counts with the same student's answers that name one. `class_id` runs
through `pseudonymiseId()` because the questionnaire's class field is free text sitting on a row with age, gender,
L1 and years-of-English.

`idCrosswalkToCSV()` emits **only** rows whose `internalId` passes
`PseudonymisedIds.isProvisionalStudentId()`. Anything else is skipped rather than
hashed, and the whole table fails closed if the module is absent — older
clients wrote typed names into `internalId`.

**Pseudonymisation.** `pseudonymiseId(value)` and `pseudonymiseTeamId(value)`
call `PseudonymisedIds.translate()`, accept the result only if it changed *or*
passes `_isExportable()` (which delegates to
`PseudonymisedIds.isExportablePseudonym`, with an inline literal kept only for a
stale-service-worker window), and otherwise return **`null`**. There is no hash
fallback: `hashValue()`/`generateSalt()` were removed, and the file records why —
against a class roster a 32-bit salted digest is reversible by anyone holding the
export and a list of names. `anonymizeRecord()` additionally deletes
`ipAddress`, `deviceId`, `userAgent` and folds `userEmail`/`userName`/`email`/
`name` into `participantId` before deleting them, recursing into nested objects.

### `ar-app/analytics/research-analytics-export.js`

`window.ResearchAnalyticsExport`. Loaded **only** by
`ar-app/analytics/teacher-dashboard.html`, and it is the only producer of the
analysis-ready views. Wrapped in an IIFE because it and `data-export.js` both
declare `MARSVET_O07_SEAM` / `MARSVET_dedupeInfoSharing` at top level, and two
classic scripts sharing a global scope would be a SyntaxError.

Data sources: `getSessions()` and `getEvents()` read localStorage *and*
Firestore and merge; `_readResearchCollection(name, applyRange)` pages Firestore
2000 docs at a time through `FirebaseService._scopedCollection`, ordered by the
range field (`startTime` / `timestamp`, compared as the ISO strings the writers
store) when a date range is given and then by `__name__` (hard stop 500 000,
which warns that the export is incomplete). Demo sessions are
excluded by `_isDemoSessionId()` (`demo_` prefix or membership of
`la_demo_session_ids`). Every read is filtered by `window.MarsErasure.keep()`.
Each Firestore read is made once per export: `_memoRead` hands the same
documents (never rows; every caller still filters them itself) to every table
that asks the same query, keyed on the signed-in account, the read scope and
the query's constraints, for a minute after the read lands and for the whole
of an `exportAllTables` batch. One **Download all tables** therefore reads
each collection once (it read `sessions` 7 times and `events` 4 times).
Only the server's answer counts. With the connection cut, Firestore answers a
plain `get()` from its cache, with part of the rows or none, so the pages are
asked for with `{ source: 'server' }` and `_memoRead` takes an answer from the
cache as a failed read: the export stops and names the collection. The hub's
Admin Export (`adminExportRead`) does the same.

`getEvents()` dedupes by `eventId`, orders by time and then credits each team
report to the session of the student who submitted it (`_creditTeamReports`,
over the sessions `getSessions` reads for the same days, which the memo makes
free), so every table built from it reads the report as the Recorder's.

**Team reports are the Recorder's** (`ar-app/analytics/report-credit.js`, seam
`REPORT-CREDIT-RECORDER`). A report is logged once, as a `writing_submission`,
by the device that wins the commit when the 30 s undo window closes, in that
device's own session; the Recorder often leaves for the AR view inside the
window, so the winner is often a teammate. The event names the submitter in
`data.recorderStudentId`. Both export modules move such an event to that
student's session for the same teacher and scenario (the scenario read from
`data.pendingSubmissionId`, else the committing session's), the latest that
started at or before the event, so its text, word count and vocabulary count
with the Recorder's participant id, role and condition. A conflicting team,
class or live lesson code disqualifies a candidate session. An event whose
Recorder has no such session in the read stays where it was logged. Nothing
stored changes: the hub's grading still reads the one `writing_submission` per
report. Both pages load `report-credit.js` before the export modules; without
it each module logs an error and leaves the reports where they were logged.

| Table | Grain | Notable columns |
|---|---|---|
| `schools` | one row per school | `school_id, teacher_count`, built from the `pseudonymousSchoolId` stamps on `teachers` (`getSchools` → `_teacherStampsByUid`); no school name, and the legacy `schools` collection is not read |
| `classes` | one row per class | `class_id, teacher_id, school_id, condition, medium, mechanism, study_type`, built from the hub's class lists (`teacherClasses/{uid}.classes`) and research-arm pins (`teacherConditions/{uid}.assignments`) by `getClasses` → `_classRecords`: every teacher's for an admin, the teacher's own for anyone else. `class_id` is the class's C## (`specId`), the id the team and session docs carry; an unpinned class is `not_assigned`. No class name, pin e-mail or per-class setting is exported, and the legacy `classes` collection, which nothing writes, is not read |
| `teachers`, `teams` | metadata | explicit non-identifying selections — `teachers`: `id, role, activated, isAdmin, createdAt, teacher_id, school_id` (`id` is the eight digits of the teacher's `response_id`s, never the account id; the `TCH#` and `SCH#` stamps); `teams`: `id, name, classId, condition, maxSize, memberCount, membersNotInStudy, isConfigured, isFull, isActive, createdAt` (localStorage fallback reads team-manager's `{ teams: [...] }`). `membersNotInStudy` counts the members whose account record (`consentRecords`) says declined or withdrawn, matched by address through `students`, for the admin only (null for anyone else): they stay in their team and send nothing, so team measures that count every member read them as silent |
| `sessions` | one row per session | `session_id, student_id, team_id, week_number, scaffolding_level, session_date, session_duration_sec, attended, technical_issues, scenario_kind` |
| `stations` | one row per session × station | see below |
| `pretest_surveys` (T1) | one row per response | demographics + items + `sflcas_total, wtc_meaning_total, wtc_form_total, wtc_total, duplicate_wave_count` |
| `posttest_surveys` (T2) | | items + totals + `icl_1..2, ecl_1..3, gcl_1..2, icl_mean, ecl_mean, gcl_mean, manip_*` |
| `delayed_posttest_surveys` (T3) | | items + totals + `manip_*` |
| `paper_micro_surveys` | one row per response | `micro_survey_id, station_id, student_id, timestamp, self_shared_info, speaking_amount, team_discussed` |
| `paper_progress` | student × week | `class_id, week, student_id, attended, station1_done, station2_done, writing_grade, teacher_id` |
| `analysis_main` | **one row per student** | see below |
| `analysis_longitudinal` | one row per student × session, plus paper-only rows | see below |
| `manipulation_check` | **one row per team × week** (AR sessions) | see below |
| `observer_codes` | **one row per team × week × station** (paper arm, where coded) | see below |

The three questionnaire tables and `paper_micro_surveys` keep the original
UTC submission instant, including milliseconds, in `timestamp`.
The questionnaire tables' `class_id` finds the class of a typed name as
`analysis_main` does (`_typedClassId`), and is empty when no class, or more than
one, fits it.

**`stations`** (`buildStationRecord`) carries the identifiers, the arm
(`condition, medium, mechanism`), `week_number, scaffolding_level, station_number`,
timing (`station_start_time, station_end_time, station_duration_sec`; the two
times are UTC, two hours behind Athens in winter and three in summer, while
`session_date` is the Athens day), the six core metrics, `professional_vocab_ratio` and `written_output_text` for **all**
conditions, then the appended `info_sharing_events_deduped`,
`info_sharing_double_counted`, `scenario_kind`, and the camera AR mode's
`ar_camera_fallbacks` (how many times the station fell back to the screen
view) and `ar_camera_fallback_reasons` (their reasons in order, `;`-separated).
The two camera columns read the session's `ar_camera_fallback` events by
`data.location`; the event carries no `locationIndex`, so it never enters the
station's own events and cannot move its duration. They are `0` and `''` with
the camera switch off and `null` on paper rows. Then `ar_camera_live_sec` and
`ar_camera_held_sec`: the seconds the station's camera view showed the card
live in the camera and held on the screen once found (the hold), from its
`ar_camera_time` events (each visit's largest report, summed over visits);
then `ar_camera_room_sec` and `ar_camera_picture_sec`: of that time, the
seconds the 3D room was shown, and of those the seconds it was cut from the
camera's own picture of the card (the live picture), summed over the visits
that reported them (`null` where none did, as before the live picture; 0
seconds of the live picture from 10 December 2026, when the students' room
became the drawn one); then `ar_camera_models_sec` and `ar_camera_tilt_sec`:
of the room's time, the seconds its parts were drawn as their 3D models and
the seconds the phone's motion sensors turned it, summed the same way, and
`ar_camera_tapped_3d`: whether "See in 3D" had been tapped on the page
by a visit's last report (true at any visit, false where every reporting
visit says false; `null` where none reported it, as before the logging build
of 10 December 2026, seam `MODELS-3D`);
`null` where nothing was reported (paper, the screen view, rows before the
event). Then `ar_scene_3d_sec`, `ar_scene_3d_models_sec`,
`ar_scene_3d_turn_sec` and `ar_scene_3d_tapped`: at a station whose picture is
a teacher's scene with objects placed on it, the seconds its 3D view was
shown, of them the seconds the objects were drawn as their 3D models and the
seconds the view was being turned, and whether "See in 3D" had been tapped on
the page by a visit's last report, from its `ar_scene_3d_time` events (each
visit's largest report, summed over visits; seam `SCENE-3D`); `0` and `false`
where the view was offered and not used, `null` where it was not offered
(paper, a scene without placed objects, a built-in station, rows before the
event). Then `ar_camera_other_cards` and `ar_camera_other_card_stations`: how
often the camera saw another station's card at the station, and those cards'
stations (1-based, in order, `;`-separated), from its `ar_camera_other_card`
events (seam `CARD-PICTURES`); `0` and `''` where none was seen, `null` for
paper stations. `study_type` closes the row. The six LA metrics are `null` whenever
`medium !== 'AR'` — including for an unresolved arm. `word_count` is the **last**
submission's count (a real `0` when the station was reached and left unwritten),
never the sum. `turn_balance` uses the same Gini over the fixed four-role vector,
rounded to 3 dp, and returns `null` when no contribution carried a role.
`consensus_source` is `'decision_events' | 'submission_fallback' | 'none'`.
For an identified team in a live lesson, `stations` and `learning_analytics` use
the same official decisions and role contributions on each observed member row.
Matching requires the same teacher, class, lesson, team, story and station.
The decision stays on the submitting phone's event stream. Without a reliable
match, the export retains the evidence on that phone alone.

**`analysis_main`** enumerates the *union* of sessions and questionnaire waves,
keyed by `_participantKey()` → `anonymizeId()`; records with no resolvable key
are dropped and counted in a console warning, never bucketed under `null`. For
a non-admin teacher the waves (and, in `analysis_longitudinal`, the paper
micro-surveys) are first trimmed by `_ownSurveyFilter()` to participants with a
session in her scope or a line in her `paperProgress` log — both collections are
read whole, so without it her file held every teacher's respondents; an admin's
export is unfiltered. Micro-surveys are keyed on the kiosk's free-text `P_` code,
so they join through a wave's `paperStudentId` bridge: an owned S### carries
its `P_` code into the set. A kiosk-only respondent with no signed-in
questionnaire, no session and no `paperProgress` line therefore stays out of a
teacher's file (the admin export still has them). An answer
that names no teacher (signed in, outside a live lesson) is first given to the one
teacher whose answers, sessions, teams or paper log hold its `S###` (`_withOwner`). Per
student it emits identifiers (`teacher_id` is the owning teacher's `TCH#`: the
exporting device's pseudonym map, else the `pseudonymousTeacherId` the hub stamps on
`teachers/{uid}` — `teacherIdOf` / `_teacherPseudonymsByUid`; `school_id` is the
`SCH#` the same teacher's doc carries, `pseudonymousSchoolId`, set from the School
field of her hub profile — `schoolIdOf` / `_schoolPseudonymsByUid` — and `null` when she
has set none or the row has no owning teacher), the arm and factors, demographics from the **T1
questionnaire** (never from the `students` collection, which holds only
name/email/uid/role/lastSeen), `cefr_level` from the most recent session's
`cefrLevelPerSession`, pre/post/delayed totals and change scores
(`change = post − pre`, `delayed change = T3 − T1`, 3 dp like the means, null if
either wave missing), cognitive-load means from T2, attendance, station aggregates
(`calculateMean`, 3 dp, ignoring null/NaN), the dedupe-corrected
`avg_info_sharing_deduped`, `duplicate_waves_pre/post/delayed`, and last the two
checks against the teachers' records, `arm_check` and `never_joined_class` (below).

Attendance is auditable rather than assumed:
`sessions_attended` counts **distinct weeks** with a session in the class on
the latest session. A live join code identifies a lesson and cannot identify the
class. The same scope applies to the count and the denominator.
`sessions_expected` is the number of distinct weeks that student's class ran
(falling back to the weeks run by the student's teacher when the class
cannot be resolved, and to all sessions only when `teacherUid` is also missing),
`attendance_rate = round(attended/expected·100)/100`, and `attendance_source` is
`'sessions' | 'paper_log' | 'none'`. When `medium === 'PAPER'` **or** the student
has no session documents at all, attendance is re-read from
`_paperAttendanceByStudent()` over `paperProgress`; with no register at all both
numbers are `null`, never 0. The rules `list` that log by owner alone, so an admin's
file has them only for the admin's own paper classes, and the panel says so.

`condition` comes from the student's sessions, else the questionnaires, and the
pupil's device stamps both. The two columns at the end of each row set it beside the
teachers' own records (`_classCheckRecords`, `_classCheck`), read as they stand at
export time, once per export and shared with the classes and teams tables:

- `arm_check` is `match` or `mismatch` when `condition` is one of the six arms and the
  owning teacher has pinned one on the student's class
  (`teacherConditions/{uid}.assignments`), and `unknown` otherwise. The class is the one
  the student's rows name (a session's `classId` or `className`, a questionnaire's
  `classId`) on that teacher's class list (`teacherClasses/{uid}`, by `specId` or name),
  newest session first, else the class of the one team or paper progress log that lists
  the student. A class pinned to another arm mid-study shows as `mismatch` on the rows
  written before the change. A student whose lessons were played in more than one of the
  arms reads `mismatch` whatever the pin, also when the class has none: `condition`
  is the newest arm, while the averages of the row take in the lessons of both. Sessions
  outside a lesson and `not_assigned` do not count. `analysis_longitudinal` has a row per
  session with its own `condition`.
- `never_joined_class` is `TRUE` when no team's `members` or `captainId` and no
  `paperProgress` log (its `students` and weeks) list the student, `FALSE` when one
  does, and empty when that cannot be told: the teams could not all be read, the export
  read no class record at all, or a team the student's sessions name is not among the
  teams read (deleted, or another teacher's). A member the team holds under a
  provisional id (a seat taken before the `S###` was reserved, as when consent comes
  later) is matched through the reservation's `internalId`. A student the teacher has removed from
  every team reads `TRUE`. An administrator's export reads every teacher's paper progress
  logs (seam `PAPER-LOG-EVERY-TEACHER`).

Both are flags: no row is dropped and no other column changes. Duplicate
questionnaires per student and time point were already marked:
`duplicate_waves_pre/post/delayed` here, `duplicate_wave_count` in the wave tables,
and `duplicate_wave_count` and `duplicate_wave_rank` on every response in
`data-export.js`'s questionnaires CSV.

**`analysis_longitudinal`** emits one row per session with per-session
aggregates. The AR totals and flags are empty without an observed AR station.
Where there are measured decisions, `consensus_reached` asks whether the team
agreed on all decisions at any one of those stations. A majority counts.
Only a session with no measured decision uses the presence of a report.
A second pass adds a row per (student, week) for paper
micro-surveys that no session row already covered — without that pass the paper
arm had no row in the repeated-measures table at all. Paper micro-surveys join on
(student, week) parsed from the kiosk station id
`paper_<class>_W<week>_S<station>` via `_parsePaperStationId()`; two `null` keys
never compare equal. A paper-only week retains the kiosk code. Its `class_id` is
the C## of the class in the station ids, empty when no class fits the typed name or
the week's surveys name two. Its condition can
come from a direct questionnaire match or a unique `paperStudentId` link to a
paper arm in T1, T2 or T3 under the same teacher. Without a match it stays
`UNKNOWN`. `speaking_amount` and `team_discussed` are emitted only when
`medium !== 'AR'` **and** a survey was actually found — otherwise `null`, not
`false`. Both row shapes end with `scenario_kind` (a paper row, keyed by week and
naming no scenario, is `sequence`) and `study_type`.

**`manipulation_check`** (`exportManipulationCheck` → `buildManipulationCheckRows`)
puts the asymmetry manipulation's telemetry beside its self-report, per team and
study week. Team-weeks come from the AR sessions (`teamId || teamName`, week
from `weekNumber` or the scenario id); a session with neither joins no row, and
the paper arm has none (no app telemetry, and its questionnaire rows carry no
team — its condition checks are in the T2/T3 tables). The row key also holds the
`scenario_kind`, so a team that ran the week's scenario and a library extension
scenario in one week gets a row for each rather than one row pooling both. Columns: `team_id,
class_id, condition, medium, mechanism, week_number, sessions`; role-exclusive
access — `role_only_deliveries` (`station_content_delivered` with `visibility:
'role'` or `contentType: 'role-specific'`), `role_only_taps` (`hotspot_tap` with
`visibility: 'role'`), `roles_with_role_only_access`; cross-role sharing —
`cross_role_shares`, **one act per role per location** over `cases_info_sharing`
(`role, locationIndex`) and `rashomon_sharing` (`role_shared, location_index`),
because one press logs one or two of each (O-07), with the raw
`cross_role_share_events_raw` beside it; `turn_balance_mean` (the team's
`calculateTurnBalance` per station over the canonical contribution types of all
its devices, averaged) and `turn_balance_stations`; then the team means of
`manip_asymmetry, manip_sharing, manip_role_clarity` at T2 and at T3 with
`t2_responses` / `t3_responses` (students join their team through their newest
session; the two waves repeat on each of the team's week rows), then
`scenario_kind` and `study_type`. Telemetry columns are `null` outside the AR arms.

**`observer_codes`** (`exportObserverCodes` → `buildObserverCodeRows`) is the paper
arm's process measures, coded by a person: the tallies the teacher or an observer
made on the printed set's observer sheet, typed into the hub's Grading pane
(collection `observer_codes`, read owner-scoped through `_readResearchCollection`).
The scheme is `ar-app/js/observer-codes.js`, which the sheet, the form and the export
all read; each code names the app-side column it fills, so the rows carry the
`stations` column names and join keys — `team_id` (`teamIdOf`), `class_id`,
`condition, medium, mechanism, week_number, station_number, scaffolding_level` — then
`data_source = 'OBSERVER_CODED'` and `coder` (`teacher | observer`), then the mapped
columns: `turn_balance` (the four role turn tallies scored by `calculateTurnBalance`,
the formula logged turns go through), `info_sharing_events` (roles ticked as having
shared their evidence; the app logs one share per role per station), `decision_votes`
(roles ticked as having voted; the app's `decision_vote` events), `hints_used` (hints
asked of the teacher; the app-side column also counts vocabulary taps, which paper
has no equivalent for), `consensus_reached`, `word_count` (words in the report,
counted after the lesson); then the raw `turns_*`, `shared_*`, `voted_*` per role,
`scenario_id`, `coded_at` (UTC), `scenario_kind` and `study_type`. A code not coded is empty, never 0, and a malformed
document is skipped. The rows are construct-equivalent to the app's, not the same
instrument: keep `data_source` in any model that pools them (R16 below).

`_dedupeWave(rows, timepoint)` collapses each wave to one response per
`studentId`, **first wins** by `(timestamp, id)`, attaching
`duplicate_wave_count`. Rows with no `studentId` are never grouped.

**`scenario_kind`** is appended to every table here with a week per row —
`sessions`, `stations` (and `stations_export`), `analysis_longitudinal`,
`manipulation_check`, `observer_codes` and `sessions_export` — by
`scenarioKind(scenarioId)`, the same rule as `data-export.js` (above), pinned to
identical output. `week_number` is unchanged. `exportSpssSyntax('analysis_longitudinal')`
labels the variable and its two string values (`'sequence'`, `'extension'`);
`analysis_main` is one row per student and has no such column — its station
means and attendance count a library run like any other. The paper instruments
(`paper_micro_surveys`, `paper_progress`) carry a week and no scenario and are
unchanged.

`formatExport(tableName, records, format)` derives the CSV header from
`Object.keys(records[0])` — **the key order in the record literal is the column
order** — writes empty strings for missing values, uppercase `TRUE`/`FALSE` for
booleans, numbers as numbers (blank for `NaN` and infinities), and everything
else as text, prefixing any that starts with `=+-@`/tab/CR with `'` as a
formula-injection guard. An empty table serialises to the literal string
`No <table> data`.

`data-export.js` follows the same rule: `escapeCSV` guards and quotes text and
leaves real numbers alone, and every numeric column (scores, durations, location
indices, counts) goes through `csvNumber`, a number or a blank, because those
values come from the pupils' devices and a string stored there must not reach a
spreadsheet as a formula or as a comma that moves the later columns. The
erasure-record CSV guards its text too. All of them write their cells through `MV.csv.cell` (`ar-app/js/shared/mv-core.js`),
with options for the rules each writer has of its own (the words for true and
false, a number written as text, every cell quoted). The
research archive's tables are the one exception: they are rebuilt byte for byte
and checked against the original files' SHA-256, so they are written as stored.

The three files made for teachers are Excel workbooks and not CSV: the grade
file, the leaderboard and the team list of the hub (`MV.xlsx`,
`ar-app/js/shared/mv-xlsx.js`). A Greek Excel shows a comma file in one column,
and Excel reads a grade `10/20` in a CSV as a date and a code `007` as 7. Our own
writer makes a stored ZIP of six small XML parts, with no library: numbers are
number cells, every other value is a text cell as typed (a text cell is never
run as a formula, so it carries no guard), the header row stands out and stays
in view, and each column is as wide as its longest text, up to 60 characters.

`anonymizeId(id)` is the same fail-closed contract as `data-export.js`:
`translate()` then `isExportablePseudonym()`, else `null`. `teamIdOf(row)` asks
for `row.teamId` **before** `row.teamName` — a student-chosen display name is not
in the id map and correctly fails closed to null.

### Seams and the erasure filter

`ar-app/analytics/export-seams.js` is the single home for research seams, and
every page that loads an export module must load it first. It publishes
`window.MARSVET_exportSeams()`, whose blocks are attached to export metadata:

| Seam | What it says |
|---|---|
| `R16-AR-ONLY-PROCESS` (gap) | The process measures come from different instruments — the app for AR arms, self-report micro-surveys for paper arms — and the app-side set is null for paper rows in every app-side table. Neither null is a zero; do not pool or difference them. Paper lessons the teacher or an observer coded also appear in `observer_codes` (`data_source = OBSERVER_CODED`, same column names and keys, construct-equivalent but a different instrument); a lesson nobody coded has no observer row. The columns that *do* support a clean four-cell contrast are named explicitly. |
| `C1-DNT` (gap) | Do Not Track / GPC students contribute no `sessions` or `events` rows, while their work and questionnaires appear normally. |
| `33b-paper-id-namespace` (discontinuity) | Two seams in the paper id space; `howToTell` explains `P_<hex8>` vs `P###` vs `S###` and names `questionnaires.paper_student_id` as the bridge. |
| `O-07` (discontinuity) | One "Mark shared" press logged twice, **AR_ASYMMETRIC only** — a condition-correlated error. Raw `info_sharing_events` is never altered; `info_sharing_events_deduped` and `info_sharing_double_counted` ship beside it. Affected rows are **detected** (same role, same location, timestamps within `DEDUPE_WINDOW_MS = 2000`), not inferred from a date, because the fix reaches each device when that device loads the new bundle. |
| `R14-PAPER-SYM-KIT` (discontinuity) | The printed station kit took no condition and produced the asymmetric layout for every paper class, so `PAPER_SYMMETRIC` rows may be labelled symmetric while receiving the asymmetric treatment. Not detectable from the data — establish it from the teacher's printing record. |
| `PAPER-KIT-LOUPE` (discontinuity) | Both paper arms. The printed kit stopped printing each clue's expected finding (the AR card never shows it) and asks the AR loupe's judgement instead, on a check page per role (a page each on A4, two per A3 sheet): the observed and expected values, the two-option question and the fill-the-gap sentence, with the answers on a fold-back strip; the mat lists number, label and prompt. Asymmetric check pages carry every clue the role sees in the AR arm. In a Greek kit the words and sentences a student copies into the report print in English (owner decision of 3 Dec 2026, 10:30). The slips' text comes from `js/brief-model.js`, as the AR card's and team brief's do (time, who and where, the clue as a list, key detail, job; a symmetric card is the whole team brief, a page each). Known older difference kept: AR shows every Week 0 clue to every role (`PRACTICE_SHARED`); the paper asymmetric kit gates them. The slips, pages and strip are those of the kits printed until 23 Dec 2026; the later sheets ask the same questions (`PAPER-FOUR-SIDES`). Not detectable from the data: the boundary is the teacher's print date. Paper attempts are not recorded; `finding_attempt` stays AR-only. |
| `PAPER-FOUR-SIDES` (discontinuity) | Both paper arms. The printed set of a station fits four sides of A4 for each team, and the teacher has one sheet; before, each part was a sheet of its own and a scenario printed on about 23 pages, most of them almost empty. No authored text changed and nobody reads another role's evidence. What a team holds differs: the points of a built-in station stand on the picture as numbers, where the AR rings are, and their labels with the answers (before, no numbers on the picture and a list with each point's label and prompt; the prompts are not printed); a clue that all four roles see is asked once, on the team's case, with a column of boxes for each role (before, on each role's own page); the answers stand upside down on the other side of the sheet or at the foot of the case (before, on a fold-back strip); a symmetric team shares one evidence sheet (before, a copy for each student with the own piece marked); the station's words stand beside the report for the whole team (before, the scenario's words cut in four, a quarter for each role); the steps have the app's shares of the time (4, 7, 4 and 5 of 20 minutes; before, 5, 8, 4 and 3); the teacher's sheet has the answers and what each option of a decision leads to, to read out (before, none of it); an observer has one sheet for all teams, with the same codes. Not detectable from the data: establish from the printing record which layout each paper class used in each week. |
| `CLASS-INFO-SHARED` (discontinuity) | A class with no research condition can be set to Shared information in the hub. Its `not_assigned` students then get shared station content and the full hotspot set while the hotspot events keep the `AR_ASYM` default tag. Detected per row: `content_type` shared with `condition` not_assigned, and `data.visibility` on the hotspot events. The four arms are untouched. |
| `RECORDER-SEAT` (discontinuity) | From 7 December 2026 the app passes the Recorder's seat by itself (`teamSeats`, `recorder_seat_handover`) where a teammate used to tap "No Recorder in your team?" (`decision_recorder_gate_unlocked`, `writing_recorder_gate_unlocked`); the team's answer to a decision is written once from the same day. Who sent an answer or wrote a report reads differently either side of the date. |
| `GENERIC-JOBS-GONE` (discontinuity) | From 8 December 2026 no role's job repeats its card: the twelve tourism-01 to tourism-06 stations give no role a job (all four had the same three general lines), and 17 jobs elsewhere lost a last step that only said to tell the team. All arms; in the AR arms `reading: 'cut3'` dates it, in the paper arms only the teacher's printing record. |
| `AR-VOCAB-GONE` (discontinuity) | From 8 December 2026 the AR view has no Vocabulary panel; the station page's Words list and the writing page's word bank are unchanged. AR arms; dated by `reading: 'cut3'`. |
| `ONE-LAYER` (discontinuity) | From 8 December 2026 the AR view shows one thing at a time under its scene and nothing over it: a panel hides the guide's slot and any nudge, the guide's line opens in the flow, More's menu sits over an empty space, the overlay's collaboration note moved into the all-done line, and LivingStory's nudge sits in the panel and waits while a panel is open. AR arms; dated by `reading: 'cut4'`. A second sweep the same day moved the station and writing pages' nudge and teacher's hint from over the header to under it, the nudge shown and logged only while that place is in view; dated by its deploy. A third sweep the same day put in the page what still stood over the student app's pages: the writing page's Submit bar comes right after the form, the "Response sent, undo" strip stands after it (under the header on any other page, so a teammate further down misses it and `writing_submission_undone_by_team` can fall), the phase notices stand under the header, and the language switch, the profile button on Team Setup, the class banner and the progress page's tabs no longer float or stick; dated by its deploy. A fourth sweep (the owner's phone test of 10 December 2026) made the AR view's findings panel scroll as one, in whole pieces, so the fill-the-gap card no longer goes up under the guide's chip or its opened line, and a short panel drops the Finding Builder's heading from sight, and a line arriving flashes its chip from inside the chip's edge, no longer over the card; dated by its deploy, every event logged as before. |
| `JUSTIFIED-TEXT` (discontinuity) | From 8 December 2026 running text on the student's pages is fully justified (Greek may break at syllables, English never). Every arm; `reading: 'cut4'` in the AR arms, the deploy date elsewhere. A second sweep the same day reached the rest (key information, writing supports, review and result, progress page, research questionnaire and paper kiosk, wording unchanged), dated by its deploy. |
| `PRESCENE-TEXT-V2` (discontinuity) | From 9 December 2026 the station texts of the fifteen built-in scenarios are cut to the owner's limits, in English and Greek: a piece in the two frames "My record shows" and "It does not show", at most two numbers, no sentence past 15 words, at most 90 words before the scene and 150 in the shared brief, no key information block, short Station Info, options and finding explanations. The characters, scenes, readings, decisions' prompts and feedback, vocabulary and writing task are unchanged; many facts of the old pieces are gone. Every arm; `text: 2` on `station_content_delivered` in the AR arms, the teacher's printing record in the paper arms. A teacher's own copy saved before the change keeps the old texts and logs no `text`. |
| `ROOM-DRAWN` (discontinuity) | From 10 December 2026 the camera view's 3D room is drawn from the card's art at every station, also while the camera sees the card; before, it was cut from the camera's own picture of the card (`DEPTH-ALL`), which flickered and shook on an iPhone. Without the phone's motion sensors (an iPhone before "Tap to see in 3D") the room holds its rest view, where it used to turn with the tracker's angle. From the next deploy the same day, the camera image round the pinned card is covered (`PIN_SHADE` 1, was 0.5), since it flickered round the still room. AR arms; `picture_s` above 0 dates a visit before it, the deploy date the rest. |
| `MODELS-3D` (discontinuity) | From 10 December 2026 the camera view's 3D room draws each station part that has a 3D model as that model, once the student taps "Tap to see in 3D" (one tap holds for the page; on an iPhone it also asks for motion access, with which the room turns with the phone). The data said nothing of it until a later deploy the same day, from which `ar_camera_time` carries `models_s`, `tilt_s` and `tapped_3d` (the stations table's `ar_camera_models_sec`, `ar_camera_tilt_sec` and `ar_camera_tapped_3d`). AR arms; `models_s` above 0 marks a visit that saw the models, a room with no `tilt_s` one held still; visits of 10 December 2026 without the fields may have seen them. |
| `SCENE-3D` (discontinuity) | From 10 December 2026 a station whose picture is a teacher's scene with objects placed on it offers "See in 3D" in the screen view: the objects stand out of the picture, each drawn as its stock 3D model where the object pool has one (61 objects), and the view turns with the phone's tilt (with the mouse on a computer). The same build logs `ar_scene_3d_time` for each visit at which the view was offered (the stations table's `ar_scene_3d_sec`, `ar_scene_3d_models_sec`, `ar_scene_3d_turn_sec` and `ar_scene_3d_tapped`): `0` seconds where the student did not use it, no report where it was not offered. AR arms; library scenes, the camera view and paper rows are untouched. |
| `CARD-PICTURES` (discontinuity) | From 11 December 2026 the class station cards the hub prints carry no QR code (the student app opens each station and the camera finds its card; cards printed before keep theirs, which opens its station straight in the scene viewer), and the camera knows the cards of the scenario's other stations: one in view is named ("The card in the camera is for Station 2. Your team is at Station 1."), never drawn on, and the 10-second rule that falls back to the screen view (`no_lock`) waits while it is in view. The same build logs `ar_camera_other_card` for each sighting (the stations table's `ar_camera_other_cards` and `ar_camera_other_card_stations`). AR arms; the screen view and paper rows are untouched. |
| `INFO-PAGES` (discontinuity) | From 11 December 2026 (owner's phone test) Station Info, Characters and a character's line open as pages under the header that cover the scene, the findings panel and the bar, as Decide does (`DECIDE-PAGE`); the header's Back or the page's × closes them. Before, they opened in the findings panel's place under the scene (`ONE-LAYER`), with the scene and the bar in view. What they say is unchanged, and the collaboration nudge still waits while one is open. No event of its own: date AR rows by the deploy; `character_line_opened` is logged as before. AR arms; paper rows are untouched. |
| `DECIDE-CLOSES` (discontinuity) | From 12 December 2026 (owner's test) a teammate's tap on an option closes the Decide page; a line over the station's name says what they suggested and to whom, and the Decide button reopens the page, where another tap changes it. The team's answer, when it comes in with the page closed, is said on the same line, and the button reads "See answer" until the page is opened. Before, the page stayed open until the header's Back, and nothing on the scene said that the answer had come. The sender's page, the discussion window and the logged events are unchanged. No event of its own: date AR rows by the deploy. AR arms; paper rows are untouched. |
| `STRUCTURED-TYPING-TURNS` (discontinuity) | From 18 December 2026 (owner's decision) typing in the structured template counts as typing turns, as typing in the free-writing box always has: one `cases_collaborative_contribution` per 5 s turn, with the role and the words typed into the blanks, never the template's printed labels. The template is the writing surface of the full-support weeks and of a station whose support a teacher raised; before, a team writing there logged no typing turns and its `turn_balance` rested on shares and votes alone. No event of its own: date AR rows by the deploy (only pilot records precede it); the station's support level says which stations were written in the template. |
| `REPORT-CREDIT-RECORDER` (discontinuity) | From 18 December 2026 (owner's decision) the research exports credit each team report to the session of the student who submitted it (`data.recorderStudentId`), not of the teammate whose device committed it, so per-student and per-session writing columns move to the Recorder. Done at export time over unchanged events, so every export made after the deploy credits every report, pilot records included; files exported before are not comparable on those columns. From the same day a withdrawn device does not commit a report. |
| `STORY-FACTS` (discontinuity) | From 23 December 2026 the texts, finding cards and pictures of one built-in story say the same thing, in both languages: the service of hvac-refrigeration-01 is 5 months overdue and that of 02 is 8 (the cards gave the months since the last one), the plan of 06 has to fit 4 days, the coffee of tourism-02 is behind schedule, the sponsor of tourism-06 is OLIO HELLAS everywhere, and more of the kind, listed in the register. Every arm. Nine report blanks accept other words: "depleted" and "depletion", 10:45 in place of 09:45, "olio" next to "naxos", and 15 October. Tasks, clues, roles and options are the same. No event of its own: dated by the deployment, and on paper by the teacher's print date; a teacher's own copy saved before keeps its texts. |
| `INTERDEP-SHARE-BUTTON` (discontinuity) | `collaboration_score` counts its sharing component where the student had the share button, no longer by arm. Two groups were rescored: `not_assigned` students in role-divided classes (the component was skipped although they could share) and `AR_ASYMMETRIC` students on the training scenario (the component was kept although no arm has the button there, capping a perfect team at 50, or 67 with turn data). The affected rows are detectable, which scoring a row had only partly (`collaboration_score_components`, else the session date). Regular stations of the four arms are untouched. |
| `REPORT-DECIMAL-TOLERANCE` (discontinuity) | Decimal tolerances include their endpoints. On the pipe run, 27.2 and 27.8 bar count, as does 4.1 kg at the condensing unit. Subtraction could put these readings just outside the accepted band. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-READINGS` (discontinuity) | Numeric report blanks check the signed reading, both ends of a range and any recognised unit or denominator. A labelled quantity takes precedence over an incidental number such as a room or time. A bare number still works. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-NUMERIC-TOKENS` (discontinuity) | A numeric keyword matches a complete number. For example, 09:45 no longer supplies the 45-minute delay in tourism-02. Clock and date spellings with leading zeroes are accepted, including 19/05 for the review deadline. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-WRITTEN-COUNTS` (discontinuity) | A count spelt out in English or Greek can earn the same mark as its digits on the form. This affects blanks such as the number of nights, service interval and rolls of insulation. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-KEYBOARDS` (discontinuity) | An exact alternative can also be entered with Greek capitals that look Latin, a nonbreaking hyphen or a subscript 2. This only adds matches after the ordinary bilingual check fails. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-EQUIVALENT-WORDING` (discontinuity) | The key accepts lower edge as the bottom of the gasket and 3ος όροφος as Floor 3. Other wordings keep the same marks. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `CLASS-RANK-TIES` (discontinuity) | Teams with equal scores on the same basis share a rank. The following rank counts all teams ahead of it. Provisional paper teams stay below graded teams. Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result. |
| `CLASS-PENDING-TEAMS` (discontinuity) | Teams with no scored run have no place or percentage. When all teams are pending there is no class average or top score. Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result. |
| `CLASS-FIRST-RESULT` (discontinuity) | A first result has no trend. A previous zero is retained, and a zero change requires two real results. Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result. |
| `CLASS-SHARED-WEIGHTS` (discontinuity) | For a shared brief the breakdown and CSV omit the unavailable sharing score and give the effective weights, rounded to two decimal places. The composite is unchanged. Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result. |
| `CLASS-FIRST-INPUT` (discontinuity) | The result card now shows the mean recorded latency in seconds across team inputs, excluding missing times. Older pooled team cards showed a dash even when timed events existed. Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result. |
| `PAPER-GRADE-SCALE` (discontinuity) | A grade with a denominator contributes its percentage to the team mean. For example, 8/10 contributes 80. A bare number remains a mark out of 100. Invalid marks do not count as grades. Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result. |
| `CLASS-PAPER-PARTICIPATION` (discontinuity) | An ungraded paper team has a participation percentage. It ranks below grades and stays out of the class mean and maximum. Paper teams have no app-only metrics or health assessment. Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result. |
| `CLASS-CSV-SCORES` (discontinuity) | The three component score headers now say Score (%). The mean professional vocabulary column is a percentage. Column positions and units stay the same. Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result. |
| `CLASS-VOCAB-COVERAGE` (discontinuity) | The mean includes final reports with a recorded ratio, including zero. A completed run with no writing event now has an empty vocabulary cell. Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result. |
| `CLASS-LOCAL-STANDINGS` (discontinuity) | The weekly view and locally completed results follow the current team and class when a student changes teams and keeps the same display name. Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result. |
| `MATCH-ONLY-UNIQUE-RENAMED-CLASS` (discontinuity) | If the linked name is absent and several classes contain the same team name, no class rank is inferred. The first matching class used to win. Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result. |
| `CLASS-GRADEBOOK-TEAMS` (discontinuity) | Teams with the same display name have separate rows. Manual grades follow the roster id. A name alone needs a unique match. Applies when the dashboard reloads and the teacher exports again. |
| `TEAM-PROGRESS-STORIES` (discontinuity) | Count a station once in each story on the row. A completed story no longer fills a new one. Applies when the dashboard reloads and the teacher exports again. |
| `LIVE-TEAM-MEMBER` (discontinuity) | Count a team when the same member session is both open and recent. A closed phone cannot keep an abandoned run online. Applies when the dashboard reloads and the teacher exports again. |
| `TEAM-STORY-RESOLUTION` (discontinuity) | Each team contributes one finish per story regardless of how many phones record completion. The station bars already count team reports. Applies when the dashboard reloads and the teacher exports again. |
| `LAST-REPORT-VOCAB` (discontinuity) | The dashboard uses the last hand-in of each team report. A continuation replaces the terms and ratios of the earlier copy. Applies when the dashboard reloads and the teacher exports again. |
| `GRADE-REPLAY-COPIES` (discontinuity) | A grade attached to any stored copy of a replayed event is shown against the single hand-in. An ungraded copy used to hide it. Applies when the dashboard reloads and the teacher exports again. |
| `UNREAD-GRADEBOOK` (discontinuity) | A team with unread activity shows incomplete data in place of a progress figure and calculated grade. The teacher grade remains visible in the CSV. Applies when the dashboard reloads and the teacher exports again. |
| `UNMEASURED-DASHBOARD` (discontinuity) | An average or share without observations displays a dash or a chart gap. A report without a writing time leaves the time denominator alone. Measured zeros count. Applies when the dashboard reloads and the teacher exports again. |
| `FIRST-INPUT-ZERO` (discontinuity) | A first input rounded to zero seconds exports as 0. With only milliseconds recorded, the station uses tenths of a second as in learning_analytics. The change applies to new exports, including rows from earlier lessons. |
| `STATION-RETURN-TIME` (discontinuity) | The duration covers all timed visits to the station within its session, without counting overlapping intervals twice. The last timed exit supplies the end. A zero-second span has an end. The change applies to new exports, including rows from earlier lessons. |
| `UNMEASURED-LONGITUDINAL` (discontinuity) | An entry with no AR station has null AR counts and flags. Zero and false require an observed AR station. The change applies to new exports, including rows from earlier lessons. |
| `PAPER-WEEK-ARM` (discontinuity) | A kiosk week can recover its assigned paper arm through the explicit questionnaire link in any wave. The kiosk code stays in the row. The change applies to new exports, including rows from earlier lessons. |
| `ATTENDANCE-CLASS-WEEKS` (discontinuity) | Session attendance counts distinct weeks for the class on the latest session in both counts. With no class ID the teacher fallback applies even when the lesson has a join code. The change applies to new exports, including rows from earlier lessons. |
| `ATHENS-STUDY-DAYS` (discontinuity) | Study boundaries, overlap days and lesson dates follow Europe/Athens, including the summer offset. The change applies to new exports, including rows from earlier lessons. |
| `SURVEY-INSTANT` (discontinuity) | Survey timestamps retain the submission time and milliseconds for all three waves and paper stations. The change applies to new exports, including rows from earlier lessons. |
| `SESSION-ISSUE-STATUS` (discontinuity) | Without a recorded observation the technical_issues cell is empty. Explicit true and false responses remain distinct. The change applies to new exports, including rows from earlier lessons. |
| `DASHBOARD-EMPTY-STUDY` (discontinuity) | Dashboard downloads filter local rows for demo data and study days before exporting, even when no real remote rows exist. The change applies to new exports, including rows from earlier lessons. |
| `EVENT-ORDER-STATION` (discontinuity) | Session tables use event time within a session to select the first input and the last report when a station reopens. The change applies to new exports, including rows from earlier lessons. |
| `REPORT-CREDIT-LESSON` (discontinuity) | A session with a conflicting team, class or live lesson code cannot receive credit for the report. Without a matching session the existing fallback keeps it on the committing device. The change applies to new exports, including rows from earlier lessons. |
| `STATION-TEAM-DECISION` (discontinuity) | A measured team decision reaches each observed member at the same live station, including the writer. A report alone no longer overrides a recorded split on a different phone. The change applies to new exports, including rows from earlier lessons. |
| `STATION-TEAM-BALANCE` (discontinuity) | The four-role turn balance at an identified live station includes contributions across the team phones. A team value repeats on the participating station rows. The change applies to new exports, including rows from earlier lessons. |
| `UNREAD-ATTENDANCE` (discontinuity) | A session with no loaded events and an incomplete dashboard read has blank attendance. An observed event still establishes attendance. The change applies to new exports, including rows from earlier lessons. |
| `SIMULTANEOUS-TEAM-SHARES` (discontinuity) | A share by another team with the same role, station and millisecond retains its own row. Replay copies still count once. The change applies to new exports, including rows from earlier lessons. |
| `DASHBOARD-ROLE-VIEWS` (discontinuity) | The chart shows the share of role card views. A share press no longer adds two more views. Applies when the dashboard reloads and the teacher exports again. |
| `BOARD-VOCABULARY-HELP` (discontinuity) | The board includes requests for vocabulary help in Hints Used, with the same four actions as the station export. This does not affect scores. Applies when the board is recomputed. A cached weekly snapshot can still show the earlier result. |
| `REPORT-CALENDAR-DATE` (discontinuity) | The same day and month on a service record or deadline count with an optional year, including a dotted date such as 15.3.2025. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-CLOCK-NOTATION` (discontinuity) | Clock blanks recognise the hour and minute in 23h15, 23 15 and 09.00.00 as well as a colon-separated time. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-NUMBER-GROUPS` (discontinuity) | Amounts with a space as the thousands separator count alongside the listed comma form. Room labels, 24/7 service and slash-separated Celsius readings keep their meaning. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-MIXED-MASS` (discontinuity) | The refrigerant blank recognises a charge written as kilograms plus grams, including Greek and English words for the units. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-TIME-LABELS` (discontinuity) | Both pressure readings can be given together with the time before or after each value. The requested clock label selects the pressure. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-READING-DIFFERENCE` (discontinuity) | A temperature or pressure can be accompanied by how far it is above or below normal. The difference no longer substitutes for the measured reading. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `TRAINING-WEEK-ZERO` (discontinuity) | A training mission started after the class advances exports as week 0 with high support. Its telemetry stays separate from a later lesson in the same class week. The change applies to new exports, including rows from earlier lessons. |
| `SESSION-DECISION-FIRST` (discontinuity) | A hand-in at a station without a vote cannot override measured disagreement elsewhere in that session. The report fallback applies when there are no measured decisions. The change applies to new exports, including rows from earlier lessons. |
| `REPORT-STAFFING-PERCENT` (discontinuity) | The two Tourism 02 staffing answers accept the thirty percent cut written in words or as a negative change. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-MEASUREMENT-AM-PM` (discontinuity) | A clock such as 6 pm no longer supplies the temperature or pressure. The log can distinguish its two measurements in twelve-hour notation. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-REFERENCE-NUMBERS` (discontinuity) | The reading can follow the test or booking reference, a numbered room, a device label or a date. An alarm code alone cannot supply the temperature. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-TARGET-READING` (discontinuity) | A labelled target before an actual reading does not supply the measured value. An explicit wrong unit before the comparison remains wrong. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-MEASUREMENT-SCALE` (discontinuity) | Measurements on the form also accept equivalent metric scales for pipe length and pressure. The vacuum reading distinguishes Torr and millitorr. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-DEGREE-KEYBOARDS` (discontinuity) | A letter o or ο or a small ring between a digit and F or C carries the same scale as a degree sign. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-WRITTEN-SCALES` (discontinuity) | The room counts out of eight and the rating out of ten read both parts in words or digits. An explicit wrong denominator after the word rooms no longer earns credit. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-NUMBER-SEPARATORS` (discontinuity) | A minus directly after a word keeps its sign. A dash after a room label or between two clock times can introduce the room number or final time. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-ELAPSED-MINUTES` (discontinuity) | The shift report and four fact blanks accept the delay of forty-five minutes in words. A stated delay such as 00:45 can supply elapsed minutes. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-EVERYDAY-ANSWERS` (discontinuity) | Forms of a right answer that students write every day now count: an article inside a phrase ("reject the heat" for "reject heat", in both languages); an amount without its separator (22000 for 22,000); days for nights where a blank asks for the length of a stay; several numbers of the key written side by side (rooms 301/302); a reading that starts a list with a dash ("- 22 bar" is 22 bar, only a temperature can be below zero); and a word after a reading that begins like "to". No wrong answer of the comparison with the check before became right. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-KEYS-REVIEWED` (discontinuity) | The key of every blank was compared with what the station's texts, finding cards and pictures say, in both languages. More than a hundred blanks accept more words for the same right answer. Some answers that the evidence does not support no longer count (station, then the number of the blank): hvac-refrigeration-01 st. 2 blank 12: 3 months, not 3 to 4. 02 st. 1: blank 4, 8 °C and no longer 7 to 9; blank 11, a bare 17. 03 st. 1 blank 12: 24 °C, not 18. 04 st. 1: blank 4, 8:00, not 9:30 or 10; blank 10, not 40 or full. 04 st. 2 blank 23: rooms 304 to 308 or the third floor, not 301 to 303; blanks 4 and 7 show "/8" after the gap. x1 st. 1: blanks 3 and 4, exactly 30 bar at 08:00 and 27.5 bar at 09:00; blank 7, dark or flaking scale left by brazing without nitrogen, for which oxide stays right. x1 st. 2 blank 1: exactly 920 microns. tourism-01 st. 1 blank 14: not breakfast. 03 st. 2 blank 11: theft counts only where the answer says that there was none. 04 st. 1 blank 7: the airport transfer invoice of 4,700, not the other amounts of the page; st. 2 blank 5: not 205. 05 st. 1 blank 12: 22,000, not 1,000. x1 st. 1 blank 7: not 350. Each device changes when it loads the new catalogue. The grading pane checks earlier reports again. A teacher's own copy of a scenario saved before the change keeps the key it was saved with. |
| `STORY-WORDS-REVIEWED` (discontinuity) | A second reading of the built-in scenarios, after STORY-FACTS. Tasks, stations, clues, roles, the number of options and the right choice of every decision are the same. A prompt names the place where the picture shows the thing (hvac-refrigeration-02: the puddle is on the floor; 03: the blank fields are on the checklist on the wall), a hint asks for what the station shows (tourism-01: the cost difference and who pays it), and a text no longer says more than the evidence does. Facts that changed: hvac-refrigeration-01, the condenser is identified as dirty, not cleaned; 03, Sofia never saw the limits in writing, where she said that nobody gave her anything in writing although the email is; 04, ODU-3 has its power but not its communication wiring; 05, the smaller valve is a risk of hunting and bearing damage, not a certainty; x1, the span without clips is 4.5 m, not 3. tourism-02, the guest Wi-Fi card. 04, the invoice becomes harder to verify after 3 October, not impossible; the lift part is ordered by the end of October; the contracts are for meat, wine and HVAC. 05, six parties, not six guests. 06, the chefs beyond the kitchen's capacity cook at partner restaurants, without a number that did not add up. x1, the breakfast attendant was moved, and the guest is still owed €46.00. The names of two stations and several Greek sentences read better. In the AR arms each device changes when it loads the new bundle after deployment; in the paper arms the boundary is the teacher's print date. A teacher's own copy of a scenario saved before the change keeps its texts. |
| `SCENE-PICTURES-REVIEWED` (discontinuity) | Pictures and tap points were compared with the clue that they carry. Redrawn in part: Week 0, the office (a window beside the plant) and the counter (a velvet cushion under the stamp), as their prompts say; hvac-refrigeration-01, the cooler (the water is at the door) and the condenser (the dial reads 22 bar); 02, the freezer (its door, and round tubs for the ice cream); 03, the technician's view (the call's transcript is on the tablet, where a phone had it) and the customer's view (the email is on the phone, the law on the desk and the call log on the wall; before, the log was on the phone, the law on the wall and the email on the laptop, so that prompt and picture disagreed; the neighbour's point is at the statement, no longer a heat map on the window); 05, the restaurant cooler (the needle stands at 0.5 bar); 06, the electrical room (the bars of the schedule show 3½ days); tourism-x1, the office (the whiteboard no longer shows "Refund today · voucher to the GM", the right choice of the decision that follows). Only points and labels moved, off the readings that they covered: 02 compressor (the oil point is at the glass on the crankcase), 04 outdoor and indoor units, 05 repair, 06 server room. In hvac-refrigeration-x1 an open point draws what its words name (the foam on tee J4 and on the flare nut, the dark scale on joint J7, the gap in sleeve W2); before, the screen showed a red drop, bright copper and a filled sleeve. The clues, their order, their calls and their words are the same. In the AR arms each device changes when it loads the new bundle after deployment; in the paper arms the boundary is the teacher's print date. A camera finds a station card printed before the change less surely where the picture was redrawn: print those cards again. |
| `EDIT-LENGTH-RESTORED` (discontinuity) | An edit of the free answer is measured from the text that is already in the box. Before, the length started at 0 each time the writing page opened, so the first key in a saved or inherited answer of more than 50 characters was logged as a rapid addition of the whole text, with possiblePaste, and a first deletion was missed. Each device changes when it loads the new bundle after deployment. |
| `PAUSE-ONE-VISIT` (discontinuity) | A teacher's pause no longer splits a visit. Before, Unlock opened the same station again: a location_duration up to that moment and a second location_visit were logged. Now there is one visit and one duration, which includes the pause, as the two did together. In the role-divided arm the team's collaboration score stops at the pause and goes on afterwards from where it was, and the pause is not idle time; before, it started again at its first value. A lesson that closes unfinished, a change of team and a new lesson end the score and the clock of the one before. From 25 December 2026 the score also starts from its first value at each station, and a share ends its idle time at once: the trend of the first `living_story_health` after a new station or a share compares with that station's own figure. Each device changes when it loads the new bundle after deployment. |
| `REPORT-LESSON-KEPT` (discontinuity) | A report that becomes final after its lesson is logged in the session in which it was sent, where it went to whichever session was open by then. When a teammate's device makes the report final, the event carries the time of Send on the writer's phone, recorderSubmittedAtMs, and the credit goes by that time and not by the teammate's clock. A report sent offline is made final on the writer's phone once the server has it. When the seat may have passed to a teammate during a long silence, the report is recorded only if the server accepts it. Each device changes when it loads the new bundle after deployment. |
| `DECISION-SENDER-SEATS` (discontinuity) | While teammates were still joining, a phone could take the team for smaller than it is and give the sending of the decision to another role. The sender now follows the seats that the teacher assigned. Agreement is measured from the suggestions that the Recorder saw at Confirm; before, one that arrived while the answer was on its way counted too. Every answer confirmed without a connection is kept until it is sent; before, only the last one was. The first vote of a student is stored with previousVote null; before, the missing value could keep the event off the server until the page was loaded again. Each device changes when it loads the new bundle after deployment. |
| `SESSION-ONE-TEAM` (discontinuity) | An analytics session closes when its student enters another lesson, moves to another team or finds the role taken on another device, and a session of one team is never resumed for another. Before, a moved student could go on in the old session, and the earlier reports in it then counted for the new team. Events that wait for a connection stay on the device while uploads are paused or fail; before, a reconnect could drop some. Each device changes when it loads the new bundle after deployment. |
| `SHARES-PER-WEEK` (discontinuity) | What a team has shared at a station belongs to that team, story and week. Before, a phone that changed team or played the same story in another week showed the earlier shares as done: "Mark shared with my team" was already ticked and nothing was logged. A story that runs outside its own week has a sharing record of its own, whose name ends in _w and the week. Each device changes when it loads the new bundle after deployment. |
| `SHARE-OF-TWO-ROLES` (discontinuity) | A student who holds two roles marks both as shared, also when one of the two is already recorded. Before, when a team lost its Navigator or Narrator for good in the middle of a station, the record refused the second share, and teammates' phones went on without it. Each device changes when it loads the new bundle after deployment. |
| `ARM-OF-OWN-TEAM` (discontinuity) | The study condition that a phone keeps belongs to the team it came from and goes with it. Before, a student moved from a team in a study condition to a class without one kept the old condition: the sessions and events of the new team carried it, and after a paper class the phone went on opening the paper page. A phone whose paper class was corrected to the app now returns to the app by itself. Each device changes when it loads the new bundle after deployment. |
| `DECISION-LOST-REPLY` (discontinuity) | A team answer that was saved, but whose reply was lost on the way, is recognised by the sending phone as its own and logged like any other. Before, the phone took it for a teammate's: teamDecisions held the answer and no decision_made was logged for it. Each device changes when it loads the new bundle after deployment. |
| `REPORT-DATES-TIMES-WORDS` (discontinuity) | The check reads a date, a clock time and a short form in the usual ways of writing it. For 15 March: 15th March, the 15th of March, March the 15th, March 15, 15-March, Mar 15. For 15:00: 3 pm, three p.m., 3:00, three o'clock, at 3, 3 in the afternoon; for 23:15 also quarter past eleven. An hour up to 11 without a.m. or p.m. can name the afternoon; 3 am and 3 at night are still wrong for 15:00. A span such as 2 to 3 pm is read as typed, so it counts only where the key itself has 3 pm (tourism-x1 st. 1 blank 4). For "was not": wasn't, also with the apostrophe that a phone types. Minus 17 is −17, and a count in words can be followed by ago, late or left (fourteen months ago). A hyphen between two letters reads as a space, in the key and in the answer (wake-up call, wake up call), and a key with the hyphen also takes the words joined (wakeup). A hyphen beside a digit stays a range, a minus sign or part of a code. A wording that ends in a digit ends the number too (joint 4 is not joint 40). "I do not know", "I am not sure" or "no idea" in the present tense, in either language and in every kind of blank, is left out before the check, and with it a clause that it opens with if, about, what, who, the and similar words, up to a full stop, a dash, a "but" or a comma that no if follows. Before, a word of the key inside such a clause counted in every blank ("I do not know if it is dirty"), and the phrase alone counted in tourism-x1 st. 1 blanks 5 and 6, whose keys take the bare "not" and "δεν", in tourism-02 st. 1 blank 14 ("δεν γνωρίζω") and in tourism-03 st. 2 blank 10 ("no idea"). What stands after "why" or after the dash still counts. At tourism-02 st. 1 blank 14, which asks for the claims not yet explained, only the phrase goes. Each device changes when it loads the new matcher. The grading pane checks earlier reports again. |
| `REPORT-KEYS-EVERYDAY-ENGLISH` (discontinuity) | 211 of the 273 keyed blanks also take plain wordings of the right answer that their key lacked, as a learner writes them: Sofia said that she "was not told", at breakfast there was "no food", the hidden cost is "the contract". They stand in a list of their own (accept.also), which the teacher's key, the printed key and the editor of the hub leave out. A wording that also fits the opposite or another fact of the station carries the words that tell them apart, or counts only where it opens or closes a clause ("it works", not "it works badly"). A denial can still slip through ("not lost" holds "lost"), as with every key. Two keys ask for something else than before: hvac-refrigeration-04 st. 1 blank 15 also takes the unions, which the station's own finding says are low; 03 st. 1 blank 1 no longer takes the month alone in Greek, which let 29 March stand for the day of the installation. One more wording came on 25 December 2026: the lower corner, for the place of the worn seal (hvac-refrigeration-01 st. 1 blank 7). From the same day the last blank of that form, the words of "[ ] Other", counts among the open answers (`openTotal`) only when its box is ticked or it is filled in: a complete report there could not reach full marks. Each device changes when it loads the new catalogue. The grading pane checks earlier reports again. A teacher's own copy of a scenario saved before the change keeps the key it was saved with. |
| `CARD-UNIONS` (discontinuity) | At hvac-refrigeration-04 st. 1 the finding card on low materials asks about the stock of 3/8" unions and has the student write that the unions must be replenished. Before, it said 3/8" pipe, of which the station has 18 m: the clue and the writing tip name the unions. The calls, their order and the right choice are the same. In the AR arms each device changes when it loads the new bundle after deployment; in the paper arms the boundary is the teacher's print date. |
| `CARD-BRAZING-LOG` (discontinuity) | At hvac-refrigeration-x1 st. 1 the Critic's record has joint J7 brazed without nitrogen and J9 with it. Before, it had J7 to J9 without nitrogen, while the picture, the clue and the report give J7 as the only dark joint and the ones beside it as clean. The terms that show a shared card are still J7 and J9. In the AR arms each device changes when it loads the new bundle after deployment; in the paper arms the boundary is the teacher's print date. |
| `STORY-WORDS-FEEDBACK` (discontinuity) | hvac-refrigeration-03: the outcome of blaming the technician alone says that the next customer gets a unit that is too small, as in the rest of the story; before, it said oversized. tourism-x1: the Critic's guide line at st. 1 asks what the hotel must do about the €46, and the Recorder's at st. 2 what was booked, how early and what nobody planned; before, they asked for reasons and a name that the two cards do not hold. The options, their order and the right choice are the same. In the AR arms each device changes when it loads the new bundle after deployment; in the paper arms the boundary is the teacher's print date. A teacher's own copy of a scenario saved before the change keeps its texts. |
| `STORY-WORDS-TRADE` (discontinuity) | hvac-refrigeration-04 st. 2: the Critic's record has rooms 201 to 204 star-wired, not chained, and the star wiring loses communication. Before, it had them the other way round, while the makers of these units ask for a chain. 04 st. 1: ODU-2 cannot start up before the electrical work is complete; before, it could not be pressure-tested. 03 st. 2: Article 534 is of the Civil Code; before, of the Consumer Protection Law. 06 st. 2: the main power feeds stay overhead; before, the high-voltage feeds. tourism-05, the last decision: the right answer gives the journalist the interview she asked for, and the cheapest one moves her with no interview and no care; before, any move of hers was said to bring a bad article, although the right answer moves her too. At st. 2 more complaints, not one, can take the rating below 4.5. The terms that showed a shared card still show it. The questions, the options and the right choices are the same. The other changes are of spelling and of names in Greek. In the AR arms each device changes when it loads the new bundle after deployment; in the paper arms the boundary is the teacher's print date. A teacher's own copy of a scenario saved before the change keeps its texts. |
| `NEW-WEEK-ROLE` (discontinuity) | A phone opened in a running lesson with the role of an earlier week is asked for the week's own role before the lesson opens. Before, it entered on the old role and lost it a moment later: the student worked with no role, any teammate could send the report, and the week had no role record. A class moved to the next week before the bell also took the role from a student who came back from the AR view. Each device changes when it loads the new bundle after deployment. |
| `RELOAD-KEEPS-STATION` (discontinuity) | A reload opens the station the student is at. Before, on a phone that had come back from the AR view, it opened the station of that return again: one visit more to the earlier station, and its time and events on the wrong station until the student moved on. Each device changes when it loads the new bundle after deployment. |
| `STORY-TOTAL-TIME` (discontinuity) | `totalTimeSeconds` of `scenario_completion`. No export column reads the field; the event keeps it. The time counts from the opening of the story in the lesson to its end, across the pages the phone loads on the way. Before, every return from the AR view and every reload started it again, so it held only the time since the last one. Each device changes when it loads the new bundle after deployment. |
| `TILT-CHROME-152` (discontinuity) | On an Android phone with Chrome 152 or later, the 3D room of the camera view turns with the phone's tilt from the start. Before, the page took such a phone for an iPhone: the room stood still, with no hint to tilt the phone, until the student tapped "Tap to see in 3D", so a visit without the tap has room time and no tilt time (`tilt_s`). Each device changes when it loads the new bundle after deployment. |
| `DEMO-EXIT-TAB` (discontinuity) | The demo's Exit takes the demo's own records out of the tab. Before, when Exit was pressed in the AR view, the tab kept the demo's phase clock and session record, so a real lesson that opened the same station of the same story in that tab soon after went on from the demo's clock (`phase_complete`, `location_phase_summary`). Each device changes when it loads the new bundle after deployment. |
| `ARM-AFTER-END` (discontinuity) | A finished session keeps the arm it was played in. Before, a change of the class's arm between two lessons also put the new arm on the last session of every phone whose page was still open. Such a session has a `conditionSetAt` later than its `endTime`, and its events carry the arm it was played in. Each device changes when it loads the new bundle after deployment. |
| `ARM-ON-REOPEN` (discontinuity) | A scene that opens again, after the AR view or a reload, opens with the arm of its team. Before, it mostly opened without one: an `AR_SYMMETRIC` student saw the role-divided page with the share button, `station_content_delivered` said `not_assigned`, and the session record took no more updates until the next AR view, so its `endTime` and `lastActivityAt` are too early. Such rows are the `not_assigned` ones after an earlier `station_content_delivered` of the same session that carries an arm; the end of such a session is its last event. Each device changes when it loads the new bundle after deployment. |
| `REPORT-KEYS-CARD-WORDS` (discontinuity) | 23 keyed blanks of seven built-in scenarios also take an answer that the station itself states, in the words of its role cards, its word list or its points, and that their key lacked: the shift handover paper that "went to the wrong mailbox" (tourism-02 st. 2), the "Junior Suite" beside 601 (tourism-01 st. 2), "too much current" for the overload code (hvac-refrigeration-02 st. 2). One answer lost its mark: "clearance" alone for the installation records (hvac-refrigeration-03 st. 2), which also took the 20 cm left after the wall was built. Each device changes when it loads the new catalogue. The grading pane checks earlier reports again. A teacher's own copy of a scenario saved before the change keeps the key it was saved with. |
| `CONSENT-CLOCKS` (discontinuity) | For a student who gave consent in the middle of a lesson, the clocks of the story, the station and its phases start at the consent. Before, they went on from the time when the student was not in the research, so the first `phase_complete`, `location_phase_summary`, `task_phase_time` and `location_duration` after the consent, and `scenario_completion`, held the minutes from before it. Each device changes when it loads the new bundle; stored records are not corrected. |
| `REPORT-USES-CARDS` (discontinuity) | The check whether a report uses the information of each role card reads the card's fact in every form in which students write it: "8 minutes" for 8-minute, "6 °C" for 6°C, "9:15 am" for 09:15, "4700" for €4,700, "TES 12" for TES-12, and a right 6 in a blank that prints °C. Before, the fact had to stand letter for letter, and 175 of 258 sample sentences counted (now 251), so the figure was too low. What no longer counts is a piece of a number or of a time (the 000 of €15,000 for €168,000), the date and the names at the head and foot of a form, and a name in the card's sentence on what it does not show. It moves `integrationMatched`, `openEarned` and the score of the structured reports, the whole score of the free-text reports of hvac-refrigeration-05 and hvac-refrigeration-06, and the collaboration score that takes them in. The sign is `answerMatchVersion` 25 or higher, which the free-text reports did not carry before. Each device changes when it loads the new bundle; stored scores are not corrected. |
| `SEAT-TEAM-OFFLINE` (discontinuity) | A team that was without internet for 90 seconds or longer, or at the database's daily limit, keeps its Recorder. Before, the first teammate back took the seat at once, while the Recorder's check-ins were still on the way (`recorder_seat_handover`): the Recorder, who had been there all the time, watched for the rest of the station, and an answer they had confirmed meanwhile was dropped. Such a handover has events of the Recorder with a `timestamp` inside its `quiet_seconds`, more than 30 seconds after they began. A phone whose language was changed on the report's page also goes on watching the seat; before, its student never took it, and the next teammate in the order did 15 seconds later. Each device changes when it loads the new bundle after deployment. |
| `SEAT-CHECK-IN-40` (discontinuity) | The Recorder's phone checks in with the database every 40 seconds, before every 30, because each check-in counts against the daily limit. The seat passes as before 90 seconds after the last check-in (`recorder_seat_handover`), so after a phone has died it passes up to 10 seconds sooner, and about 5 on average; `quiet_seconds` reads as before. A teammate's phone that was out of touch for 20 seconds, before for 30, counts the 90 seconds from its return. Each device changes when it loads the new bundle after deployment. |
| `DECISION-PAGE-LEFT` (discontinuity) | A Recorder who pressed Confirm on a slow connection and left the page, or loaded it again, before the reply came: the team's answer was saved in teamDecisions and no decision_made was logged, as the next page took the answer for a teammate's. Now the next page knows it by the time of the Confirm (`updatedAt`) and logs it with the measures as of the Confirm. Each device changes when it loads the new bundle after deployment. |
| `ARM-CHANGE-REDRAWS` (discontinuity) | A station that is open when the teacher changes the arm of the class is drawn again in the new arm and logs one more `station_content_delivered`. The same when the Information setting of a class with no arm changes. Before, it stayed as it was until the next station, while the records already carried the new arm: after a change to `AR_SYMMETRIC` the student went on with the role-divided page. A phone in the AR view goes back to the station; before, it kept the clues of the old arm there, and its events carried that arm. Each device changes when it loads the new bundle; stored records are not corrected. |
| `CRITIC-KEEPS-ROLE` (discontinuity) | The Critic of a team of three keeps the role when the teacher takes a teammate off the team in the middle of a lesson. Before, the Critic at a station had no role until the page was opened again: the next station showed no role card and logged no `station_content_delivered`, and the form of the team's report was open for the Critic beside the Recorder's. Each device changes when it loads the new bundle; stored records are not corrected. |
| `ANSWER-OUTSIDE-LESSON` (discontinuity) | A signed-in student's questionnaire answered outside a live lesson names no teacher: every student on paper, and a pre-test before the first lesson. It now joins the one teacher whose answers, sessions, teams or paper log hold the `S###`, and a class left blank or typed in words takes the one class that lists it, so the admin's `analysis_main` has one row for the student. Before, the scores stood in a second row with no teacher and `never_joined_class` `TRUE`. The hub's `questionnaires.csv` keeps every answer as given, its class included, and now counts such an answer with the student's other answers of the wave in `duplicate_wave_count` and `duplicate_wave_rank`. The change applies to new exports, including answers from earlier weeks. |
| `TRAINING-OUTSIDE-LESSON` (discontinuity) | A device that has joined no lesson yet writes the training mission of the waiting room with no teacher. That session now joins the one teacher whose answers, sessions, teams or paper log hold the `S###`; it adds nothing to the student's averages, attendance or arm, and no row to `manipulation_check`. Before, the admin's `analysis_main` held a second row for the student, with no teacher and `never_joined_class` `TRUE`, and `manipulation_check` one more row for the team, for week 0. The session, station and longitudinal tables keep its rows. The change applies to new exports, including earlier weeks. |
| `ARM-CHECK-TWO-ARMS` (discontinuity) | A student whose lessons were played in more than one of the four arms, as when the teacher changes the arm of the class between two lessons, reads `mismatch` in `arm_check`. Before, `analysis_main` compared only the newest arm with the pin of the class: such a row read `match`, though its averages take in the lessons of both arms. No row is dropped and no other column changes. The change applies to new exports, including earlier weeks. |
| `CHANGE-SCORE-DECIMALS` (discontinuity) | The four change scores of `analysis_main` have the three decimals of the means they are taken from. Before, they were rounded to two, and the mean of the eight anxiety items moves in steps of 0.125: a rise of 0.125 read 0.13 and a fall of 0.125 read -0.12, so every second possible anxiety change stood 0.005 too high. The means and the WTC changes were right. The change applies to new exports, including earlier answers. |
| `EARLY-SEAT-JOINED` (discontinuity) | A student who took a seat before the `S###` was reserved (consent given later in the lesson, or a slow network) stays in the team record under a provisional code, and `never_joined_class` read `TRUE`. The export follows the reservation to the `S###`, and the flag reads `FALSE`. The change applies to new exports, including earlier weeks. |
| `SEATS-FOLLOW-LIST` (discontinuity) | In a team that has lost a student for good, the holder of a pair of roles sees both pieces of the story and the clues of both, and "Mark shared" shares both. Before, the card, the clues and the shares counted the size the team was formed with: one piece was out of the team's reach and its share was missing, while the role history credited both roles. Each device changes when it loads the new bundle; stored shares are not corrected. |
| `KIOSK-NAME-ACCENTS` (discontinuity) | Both paper arms. The `P_` code a kiosk makes from the typed class and name ignores accents, as it ignores capitals and spaces. Before, a Greek student who typed the name in capitals (which carry no accent) at one station and in small letters at the next got two codes and stood in the data as two participants. Of the class only letters and digits count, and the Greek and Latin capitals that look the same are one letter: `P 7` and `P7` gave two codes. The exports find the class of a typed name in the same way; before, a class whose name holds a space was never found, and its stations had the id `paper_W#_S#` of an unmapped class. A device keeps a code it has given. |
| `REVISION-NOT-RECORDED` (discontinuity) | A story opened in review mode, after a student's last week, starts no learning session, as the mode's banner says. Before, the training and the library stories opened there wrote a session and its station, scene and writing events. Applies when a device loads the new bundle. Earlier sessions stay stored: they start after the class's last lesson. |
| `OWN-CLOCK-AFTER-AR` (discontinuity) | A phone that plays with no lesson open (the training mission before the teacher's Start) counts its own 45 minutes. That clock goes on after the AR view. Before, it began again at every return and logged `session_timer_started` each time. Applies when a device loads the new bundle. Earlier events stay stored. A lesson that a teacher started keeps the class clock, as before. |
| `LESSON-END-RIGHT-CLOCK` (discontinuity) | A wrong clock no longer ends a running lesson. Before, a second computer of the teacher whose clock was ahead by more than the time left locked the lesson as over when its hub or live page opened, and every phone handed in its report as it stood; a phone whose clock was behind and was put right in the lesson did the same for its team. Applies when a device loads the new bundle. Stored reports and events stay as recorded: read such a lesson as cut short. |
| `SHARED-DEVICE-ACCOUNT` (discontinuity) | On a shared device a student who signs in after a guest is asked for their own consent (before, the guest's refusal was written to their account and nothing of theirs was collected), the stage and seat clocks of a tab start anew at a log out (before, the next student's first stage counted time from before they signed in), and a student page left open closes when another account signs in (before, it went on logging under that account, a teacher's included). Each device changes when it loads the new bundle; stored rows are not corrected. |
| `LESSON-SAYS-WEEK` (discontinuity) | A lesson's record (`classSessions.week`) says the class week at Start, and every phone takes the lesson's roles from that week. Before, each phone went by the class week it knew: one that joined after the teacher had moved the class on, or had the lesson before the new week, held its role in another week's `roleRotationHistory` record than its teammates, and a team could have the same role twice. The week also holds through a pause: before, a class moved on in a pause took the role from every phone, and an End there handed the reports in with no role. A lesson has the week once the teacher's page and the devices have loaded the new bundle; stored records are not corrected. |
| `SURVEY-REFUSAL-DEVICE` (discontinuity) | On the phone of a student who declined or withdrew in the app the paper survey starts nothing, and answers kept there offline are not sent after a withdrawal; before, it recorded both. The questionnaire kiosk of a signed-in teacher stays open when a guest or another student left a refusal on the computer; before, it was closed to the whole class. Each device changes when it loads the new bundle; stored rows are not corrected. |
| `STATION-TIME-NEW-TEAM` (discontinuity) | When the teacher moves a student to another team in a lesson, the station's clock starts anew. Before, the first station with the new team also held the minutes with the old one, or the new team's session got a `location_duration` row for the station at which the student had left the old team. Applies when a device loads the new bundle; stored events are not corrected. |
| `OWN-STORY-REPORTS` (discontinuity) | On the dashboard and in the gradebook CSV a story counts the reports that it asks for. A story from the hub's wizard has one, at its last station; before, two were expected, so a team that had sent everything stood at 50% and lost 4 of the 20 points of the calculated grade. The ready stories read as before. A story that the teacher has deleted, and the dashboard opened outside the hub, still count two (until `STORY-REPORTS-RECORDED`). Applies when the hub reloads and the teacher exports again. |
| `RESEARCH-COLUMNS-FILLED` (discontinuity) | Three columns of the research tables hold what was empty or missing: `rashomon_sharing.session_number` takes the session's week when the share was logged without one, `analysis_longitudinal.class_id` on a paper-only row is the C## of the class in the station id, and the researcher's `paper_progress` ends with `writing_grade`. A week read from a scenario id counts only from 1 to 52. Applies to new exports, earlier weeks included; stored rows stay as recorded. |
| `STORY-FACTS-LAW` (discontinuity) | The built-in stories tell the facts of the trade and of the law as they are, and their numbers agree inside each story. hvac-refrigeration-01: the gasket and the defrost timer both let the ice come back; before, only the gasket. hvac-refrigeration-02: everything thawed in one long failure; before, it had partly frozen again. hvac-refrigeration-03: the articles of the Civil Code are 535A and 542; before, 534 and 540; the company corrects the refrigerant charge for free. hvac-refrigeration-04: the nitrogen pressure test is 38 bar for 24 hours, with the open branches capped; before, 28 bar; the kinked pipe is cut out, the water in the tray comes from a drain test, and the temporary breaker is removed. hvac-refrigeration-05: a valve that is too small cools too little; before, it made the system hunt; the compressor is off during the repair, the fish is at +8 °C and not +12 °C, and the option to wait for the correct valve no longer names Monday; +7 °C is the limit of the restaurant's own food-safety plan, €5,000 for a false report is a term of the contract, and after a second serious violation the restaurant may close until it is put right; before, all three were told as fixed rules, with 12 months and 3 to 5 days. hvac-refrigeration-06: the route without water near the switchboard is called the safest, and the protected crossing has its conditions. tourism-01: a room under repair cannot be freed by an override, and the Greek names both allergens, crustaceans and molluscs. tourism-02: the 30% is a cut in the staffing budget. tourism-03: no camera films the bedroom corridor or the pool. tourism-04: the power goes off at once under the leak, and no law sets two weeks' notice or an operating licence. tourism-05: the law asks for accommodation of the same category in the same area, the transfer and any price difference paid, with a fine of up to €5,000, and the limit of 1 km is a term of the journalist's booking; before, the story had 12 and 14 hours of legal notice, €5,000 for each guest, €15,000 for a late notice and the policy of a real booking site. tourism-06: the private dining room is for a food journalist and not a guide's inspector, the municipality gives the sound permit, and the plan has five gas stations; before, six. tourism-x1: four attendants cleaned 18 rooms each instead of 12; before, 17 instead of 13. week0-ministry-01: the Greek word for the clipboard. Word lists: hunting, superheat, airflow, escalation and night auditor have new definitions, liquid slugging and two terms of hvac-refrigeration-06 a new Greek word, and the words of the Tourism stories real examples. The keys follow: hvac-refrigeration-02 st. 1 blank 8 also takes the alarm, and blank 20 no second freezing; hvac-refrigeration-04 st. 1 blank 2 takes 38 bar and not 28; tourism-01 st. 1 blanks 6 and 17 also take the names of the two allergens, st. 2 blank 8 takes no room 504, and blank 10 also the honest reason; tourism-03 st. 1 blanks 6 to 9 take no 08:00 and no 17:00, and st. 2 blanks 3 to 6 the new camera's time; tourism-04 st. 2 blank 6 also takes the certificate, and blank 8 only the witness statement; tourism-05 st. 1 blank 9, now "What the law asks the hotel to do", takes the category, the area, the transfer, the price difference and the fine, and no notice in hours; st. 2 blank 7, now "Fact about insurance or booking terms", takes no notice; blank 5 also takes the booking terms in Greek; tourism-06 st. 1 blank 5 also takes the two allergens and blank 7 only the ten chefs or the €25,000, st. 2 blanks 3 to 6 no name of a guest of honour, blanks 8 to 11 the municipality, blank 12 no six stations and blank 13 only the insurance or its cost; tourism-x1 st. 2 blank 5 takes 18 and not 17. Where a role's card changed, the terms that show the card in a report changed with it. The right choices are the same; the wording of one option changed in hvac-refrigeration-05 and in tourism-06. `answerMatchVersion` of 26 or higher marks the reports checked with the new keys; in the paper arms the boundary is the teacher's print date. Stored scores stay as recorded, and a teacher's own copy saved before the change keeps its texts and keys. |
| `TEAM-REPORT-STAYS` (discontinuity) | A report that a team handed in stays with the team when the student whose phone sent it has their data deleted, from the request on: in Grading, in the gradebook CSV and, in the research tables, in the row of the teammate who wrote it. Before, it left all of them and the marks of the teammates fell. The report of a student whose own data was deleted is in no row of the research tables, as before. |
| `PAPER-ANSWERS-ERASED` (discontinuity) | Both paper arms. What a student answered at the shared computer can be deleted: with the request of a student who also signed in and typed the same name and class there, or at the teacher's request in the Grading tab. The rows leave `paper_micro_surveys`, `questionnaires` and `analysis_main` from the day after the request. Before, they stayed. A signed-in student of a paper class can also withdraw in the app, on their profile. |
| `STANDINGS-WHOLE-CLASS` (discontinuity) | The class standings count every lesson of the class. Before, those that students see counted the newest 500 sessions of all the teacher's classes, so with three classes of 28 the first weeks fell out after six, and the hub's Team Leaderboard counted only the lessons since the class was last renamed. A new class with the name of a deleted one no longer has that one's teams among its own, and the standings of a deleted class are removed. Applies when the teacher's dashboard loads the new bundle and publishes the standings again; the research tables are unchanged. |
| `GRADEBOOK-WHOLE-CLASS` (discontinuity) | The grade file holds every team of the teacher with all its lessons, and the Grades table counts the same ones once its tab has been opened. Before, both came from the newest 500 sessions of the account: a team with none among them was missing, with the grade its teacher had given by hand, and the others were graded on their latest lessons only. When the lessons or the teacher's own grades cannot be read, no file is made. Before, it was made without them. In an administrator's file the teams of other teachers still come from the newest 500. Applies when the dashboard reloads and the teacher exports again; the research tables are unchanged. |
| `TEACHER-FILES-EXCEL` (discontinuity) | The files made for teachers (the grade file, the leaderboard, the team list) are Excel workbooks and no longer CSV, with the same columns in the same order. Excel changed some text of the CSV on opening: a teacher's grade 10/20 could become a date, a code 007 became 7, and a name that starts with = + - or @ carried a leading apostrophe. In the workbook each is as typed. Applies when the hub reloads and the teacher exports again; the research exports stay CSV and JSON. |
| `STORY-REPORTS-RECORDED` (discontinuity) | `session_start` and `session_resume` hold `storyReports`, how many reports the story asks for as the student plays it, and completion, Team Progress and the calculated grade count by it. Before, a colleague's own story in an administrator's Analytics and a story deleted since the lesson were expected to have two reports, also when they ask for one or three. An edited story counts for each lesson as it was played. The ready stories read as before. A session without the number counts as in `OWN-STORY-REPORTS`. Each device changes when it loads the new bundle |
| `PAPER-CLASS-CHOSEN` (discontinuity) | Both paper arms. On a device where a teacher is signed in to the hub, the station survey and the questionnaire offer that teacher's paper classes, and the class's own name goes in the student's `P_` code and in the station id. Before, the class was typed at every station and wave, a class that uses the app was taken too, and two spellings gave one student two codes. For a paper student signed in on their own phone, `paperStudentId` is made from the name of the class their team is in; before, from what they typed. The class is still typed where the device holds no paper class of a signed-in teacher, and on a phone with no connection or no team. Each device changes when it loads the new bundle; stored rows stay as recorded. |
| `SURVEY-Q1-ONE-ARM` (discontinuity) | The station survey asks a `PAPER_SYMMETRIC` class two questions and leaves out "I shared my unique information with my team": where everybody holds the same pages nobody has information of their own to share, and the app's counterpart, the "I shared it" button, exists in the asymmetric arm alone too. Such a row of `paper_micro_surveys` has no `selfSharedInfo`, and `self_shared_info` is empty: not asked in this arm, never a "no". Before, every paper class was asked all three. A class whose arm the device does not know is still asked all three, so read the column for `PAPER_ASYMMETRIC` classes only. Each device changes when it loads the new bundle; stored rows stay as recorded. |
| `LEFT-CODE-NOT-USED` (discontinuity) | Where a teacher is signed in to the hub, the questionnaire asks for the class and the name and no longer takes the S### that a student left on the computer. Before, the first answer of a whole class was filed under that student, and everybody after them read "already submitted". With a refusal left beside the code, each student is asked first whether they chose to stay outside the research; whoever says yes, or gives the name the teacher's teams hold for that code, answers nothing, the station survey included. Waiting answers go under the code they were given, but those of the student who refused. Each device changes when it loads the new bundle; stored rows stay as recorded. |
| `WAVE-SENT-SAID-FIRST` (discontinuity) | A signed-in student who opens a questionnaire wave that was sent before reads so at once, on any phone and after signing in again. Before, the whole wave could be filled in once more: it was refused at Submit, or, sent once within a class session and once outside it, stored twice (`duplicate_wave_count`). A phone with no connection cannot ask, and takes the answers as before. Each device changes when it loads the new bundle; stored rows stay as recorded. |
| `PAPER-WEB-PICTURES` (discontinuity) | Both paper arms, a teacher's own story alone: a picture or diagram that the teacher gave a station by its web address prints on the case side of the set, with its caption. Before, it stood in the app alone, under Station Info, and a paper team worked without it. A picture whose server does not give it is still not printed, and the teacher reads its name over the pages. No value in the files changes, no built-in story has such a picture, and the printed set leaves no trace in the data. |
| `PAPER-LOG-EVERY-TEACHER` (discontinuity) | An administrator's export holds the paper progress logs of every teacher; before, only those of the administrator's own account, so the paper students of every other teacher had no row in `paper_progress`, no attendance in `analysis_main`, and `never_joined_class` `TRUE` when only the log lists them. `paper_progress` ends with `teacher_id` (TCH#), because every teacher has a C01. Applies to new exports, earlier weeks included, once the database rules let an administrator list the logs; until then the export says that it holds the logs of one account. |
| `NO-ACCOUNT-IDS` (discontinuity) | No research file holds the account id of a teacher; `response_id` and the `id` column of `teachers` did. Eight digits made from it stand in its place (`PseudonymisedIds.accountCodeForExport`, `responseIdForExport`), the same in every file and every export, so a `response_id` stays unique, the hub's and the dashboard's tables still join on it, and `teachers` shows whose digits they are (`id` beside `teacher_id`). Applies to new exports, earlier weeks included; the stored answers keep their ids. |
| `CHECKLIST-OWN-PARTS` (discontinuity) | From 31 December 2026 the list "What to include" (a report without a form, weeks 4 to 6) names only the parts that the team writes. Before, it began with the report's own title and named lines that come filled in ("Location: Guest Arrival and Welcome"), each with a tick box. Every other line keeps its `itemIndex`, so a `checklist_tick` with `itemIndex` 0 in a built-in story comes from before. Ticks never counted toward `hints_used`. |
| `SENT-REPORT-STAYS` (discontinuity) | From 31 December 2026 a report that the Recorder sent with no connection is the team's when it comes in, though a teammate has taken the seat, as long as no teammate has sent one. Before, it was refused and the teammate's older draft was handed in. Where the lesson ended first, the station has two `writing_submission` events: the draft handed in by the end, and the sent report, which has a `pendingSubmissionId` and is the one to analyse. Reports refused before are not brought back. |
| `ROOM-BUTTON-BAR` (discontinuity) | From 31 December 2026 the camera view's button for the 3D models stands in the bottom bar, before Decide, and reads "See in 3D". Before, it lay on the picture as "Tap to see in 3D" and could cover a sign of the scene or a clue's reading until it was tapped. What a tap does, and `ar_camera_time`, are unchanged; how often it is tapped (`tapped_3d`) may differ. No mark in the data: date AR rows by the deploy. |
| `SFLCAS-PUBLISHED-ITEMS` (discontinuity) | From 1 January 2027 `sflcas_1` to `sflcas_8` are the published short form, the S-FLCAS (Botes et al., 2022), in its own order and in a Greek translation made for this study. Items 4 and 5 are positive: an answer x counts as 6 - x in the means, and the item columns hold the answers as given. Before, eight other items of the long FLCAS (Horwitz, Horwitz and Cope, 1986) stood under the same names and none was reversed. A new export scores every stored answer as the S-FLCAS, so leave out answers from before the change. No mark in the data: date an answer by its `timestamp` and the deploy. |
| `SAME-TOOL-STUDY` (discontinuity) | From 1 January 2027 a class can take part in one of two studies, and `study_type` says which. `AR_VS_PAPER` is the 2×2, unchanged. In `SAME_TOOL` both groups use the AR stories with role-divided cards, and the condition decides the writing help in every week: `AR_SCAFFOLDED` has all of it (`scaffolding_level` `HIGH`), `AR_UNSCAFFOLDED` the task and an empty page (`NONE`). The training scenario is the same in both, with help. Both read medium `AR` and mechanism `ASYMMETRIC`, so a model of the 2×2 keeps the rows with `study_type` `AR_VS_PAPER`. Compare the two groups by grades and questionnaires: word counts, the vocabulary ratio and the automatic score come from filled blanks in the one and from free prose in the other. After sending, the team with scaffolding reads how many of its checked answers match, and the other reads that the report was sent and that the teacher will assess it: a free text has no answer key. |
| `HVAC-LATE-FORMS` (discontinuity) | From 1 January 2027 `hvac-refrigeration-05` and `hvac-refrigeration-06` have a form with an answer key, as every other story. In the weeks of light help the form is not shown, and the list "What to include" names its parts; before, the two stories had no list, and "Add writing support" had no form to open. A `checklist_tick` in one of the two comes from after the change. Ticks never counted toward `hints_used`. |
| `BEGUN-FORM-STAYS` (discontinuity) | From 1 January 2027 a form that a team has begun stays on the page, with its answers, when the teacher takes the added help back in a week of light help. Before, the page went back to the empty box, and the report held only what the team wrote there. No mark in the data: such a team has a `scaffolding_selection` with `level` `high` and then `low` at the same station. |
| `SUGGESTED-GRADE-KEY-ONLY` (discontinuity) | From 1 January 2027 Grading suggests a grade only for a report whose answers were compared with an answer key, and 0 for an empty one. Before, a free text had one too, marked "estimate — no answer key": the share of the role cards' information found in it, up to 100, which stood in the grade box, so that one tap recorded it. A grade of a free text from before may be that number. Applies when the teacher's browser loads the new bundle; stored grades stay as saved. |
| `WORD-BANK-SIX-WORDS` (discontinuity) | From 1 January 2027 everyday words of the station fill the writing page's word bank up to six words for a class at any level, each with its Greek on a Greek page, and the printed report sheet has them on one line. Terms, their levels and the measures of vocabulary use are unchanged. All arms; `wordBankTermsCount` is 6 or more from then on. |
| `WORDS-AT-THE-BLANK` (discontinuity) | From 2 January 2027 the word bank's words open under the blank in use as well, with the button "Words". Before, they stood only in "Help me write" below the form, on a phone two to three screens from the first blank, so they may be used more often from then on. AR arms with help; `writing_support_toggled` carries `place` from then on. |

If the seam module did not load, each export module's local
`marsvetExportSeams()` fallback emits an explicit `SEAMS-UNAVAILABLE` marker
rather than `{}`: an absent `knownDiscontinuities` key would read as a confident
claim of continuity.

**CSV downloads ship the register as a file.** A CSV has no metadata block, so
every download of a data file calls one helper, `marsvetDownloadDiscontinuityRegister`
in `data-export.js` (on `window` as `MARSVET_downloadDiscontinuityRegister`),
which saves `known_discontinuities_<date>.json` — `{register, exportedAt,
appliesTo: [the CSV files], knownGaps, knownDiscontinuities}` — after the
tables: the hub's seven-file Admin export (once, for all seven; it passes
`{register: false}` to `exportAllTables`), `exportAllTables('csv')`, the
dashboard's per-table CSVs and grade file, the leaderboard file,
`interaction_logs.csv`, and `ResearchAnalyticsExport.downloadAllExports` /
`downloadResearchExports`. When the files are cut to a study, the register also
carries `study: {id, label, from, to, cut}`, `cut` saying which tables are cut
and which hold every date. The analysis pair keeps its own register,
`analysis_seams_<date>.json`. Outside it by design: the research archive's
tables (records collected outside the platform) and the Teams tab's roster CSV
(class management, not the event stream).
`tests/unit/csv-exports-ship-register.test.mjs` sweeps the code for CSV download
sites.

`ar-app/analytics/erasure-filter.js` defines `window.MarsErasure.keep(docs)`,
dropping docs whose `_erasurePending === true`. It must stay a **post-fetch**
filter: `where('_erasurePending','!=',true)` matches only documents where the
field exists, so it would return an empty export. `scripts/process-deletion-requests.mjs`
marks docs (grace window, default 7 days, `ERASURE_GRACE_DAYS`). `purgeExpired`
repeats `markRequest` before deletion to catch late records. A `P_` code
spanning different `teacherUid` values returns to review, with missing teachers
counted separately. The codes that a leaving student's questionnaires name go the same way
(`followPaperCodes`). The cascade is keyed per collection —
`events.participantId`, `sessions.participantId`, `questionnaires.studentId`,
`paper_micro_surveys.studentId`, `pseudonymised_ids.pseudoId`, and others.

---

### Cutting an export to one study

No learner takes part in two studies, and no platform record carries a study
id: on the platform a study is its days (owner's decision of 18 December 2026).
The designated admin sets each platform study's first and last days in the
hub's Research programme (Arrange studies, `researchStages`). Both research
export panels, the hub's Admin **Data Export** and the LA dashboard's Research
Export panel, offer a **Study** selector: **All dates** (the default, which
cuts nothing) or each platform study with a day set, in the admin's
order (`ar-app/analytics/study-windows.js`: `readWindows`, `load`,
`fillSelect`, `scopeOf`). Only the designated admin may read `researchStages`,
so for anyone else the selector holds All dates alone. `researchStages` holds no
teacher set, so a study cuts by days alone.

A chosen study keeps only the records dated on its days, both days included,
each date read as a calendar day in `Europe/Athens`; a study
with one day set is that day, as its card reads. Cut: `sessions` by
`startTime`, `events` by `timestamp`, the questionnaire waves and the paper
micro-surveys by `timestamp`, and every table built from them (stations,
sessions, the survey tables, the manipulation check, `analysis_main`,
`analysis_longitudinal`; the hub's and dashboard's `learning_analytics`,
`rashomon_sharing`, `session_log` through `cutRecords`, which keeps a session
started on the days, with its events dated on them). The waves and
micro-surveys are cut before `_dedupeWave`, so a learner's answer from another
study's days cannot be the "first" one kept. Not cut, having no date of their
own: `schools`, `teachers`, `classes`, `teams`, `paper_progress`,
`observer_codes` and `id_crosswalk`. In `ResearchAnalyticsExport` the page sets
the scope with `setStudyScope({study, studies})` (the dashboard does it when its
selector changes); the getters cut with `_cutToStudy`.

With two or more studies the export also lists every participant key (teacher
and pseudonym) seen in two studies' windows, `study_overlap`
(`MARSVET_StudyWindows.overlaps`; `ResearchAnalyticsExport.getStudyOverlap`,
in **Download all tables** and beside the analysis pair; the hub's
`studyOverlapForExport`, an eighth CSV and `study_overlap` in the JSON bundle),
built from every date's sessions, questionnaires and micro-surveys whatever
study is chosen, so an analyst can leave those learners out. A key is listed
when it has a record on a day of one study that is not a day of the other and
a record on a day of the other that is not a day of the first: two studies set
to the same days are one data collection, and a learner seen only on shared
days cannot be told apart by date. No write and no rules change.

## The LA dashboard (`ar-app/analytics/teacher-dashboard.html`)

A single page, loaded standalone and also embedded as an iframe in
`ar-app/hub.html` (`#dashboard-frame`). Five tabs: **Overview**, **Teams**,
**Collaboration**, **Language Learning**, **Grades & Submissions**.

**Data flow.** `loadData()` reads the local `la_sessions` synchronously
(without a session that names another teacher, unless the admin is signed in:
`visibleLocalSessionIds`) and renders the richer of (cached merge, local, empty), then
`loadDataFromFirestore()` calls `FirebaseService.getAllSessionsWithEvents(500)`.
`mergeLocalAndRemote()` is the one merge: Firestore wins for session metadata,
`mergeEventArrays()` unions events by `timestamp|eventType`, and a session that
the device has fully synced (`la_synced_sessions`) but that the
erasure-filtered remote no longer returns is dropped **and** removed from
localStorage. The result is held in `_lastMergedData` and passed to
`renderAllPanels()`, which calls each panel inside its own try/catch so one
failure (a blocked Chart.js CDN, say) cannot blank the rest. The panels that
score (charts, collaboration, storytelling, language learning, grades), the
KPI row's words / time / completion figures and the gradebook export read
`scoredSessions()`, which drops the Week-0 training scenario
(`LeaderboardSystem.isPracticeScenario`); the live panels still show a
training lesson, and the research export keeps its rows as week 0. The merged set is
also handed to `LeaderboardSystem.publishClassSnapshots()` unless demo mode is on.

The leaderboard's composite score appears in no research export, event or
analytics module (it lives only in the published `classLeaderboards` standings
and the hub's leaderboard CSV), so the per-class **Leaderboard scoring** preset
(`teacherClasses.classes[i].leaderboardWeights`, see
`04-collab-realtime.md` § Scoring) rescales nothing a researcher exports, and
no event records the setting or a change to it. Every team whose sessions
carry a research arm scores with the study's default weights whatever its
class chose, and the publish forces the default for a class with a research
pin. What is added is additive: each AR entry of
`classLeaderboards/{uid}__{class}.teams[]` carries `weights: {preset,
wordCount, turnBalance, infoSharing, consensusBonus}`, and the leaderboard CSV
appends the same as its last five columns, so a standings snapshot says which
weights its scores used. Older snapshots and paper entries have no `weights`.

Teams are grouped by roster id, falling back to teacher, class and team name
when the id is missing. The gradebook names the class and adds the team id
when two labels match. It matches manual grades by team id. A grade carrying
only a name needs a single team of that name in the export.

**Panels and their arithmetic.**

- KPI row (`updateStats`): active teams = teams with a live/recent session;
  total sessions, words written, avg time and completion rate all read
  `realSessions(allData)` — one exclusion set for the whole row. Completion rate
  is per **team**: `round(teamsCompleted/teamsSeen·100)` where completed means a
  `scenario_completion` event exists, or one of its stories has a report from
  every station: a lesson that the teacher or the clock ends logs no
  `scenario_completion`. Average time uses one measured duration
  per session and station, in minutes. Time on a return visit counts, with
  overlapping `location_duration` intervals counted once. The station table
  uses the same elapsed time and the timestamp of the last recorded exit.
- Collaboration (`updateCollaborativeMetrics`): dedupes by `eventId` first.
  "How often each role opened its information" (earlier title: Role-Specific
  Info Access) is the per-role share of
  `cases_exclusive_info_viewed` events carrying a known role. Sharing a card
  adds no views. Info Share Events counts `cases_info_sharing`. Decision
  Points counts **distinct** `team::decisionId` pairs from `decision_made`.
- Language Learning (`updateLanguageLearningMetrics`): `vocabulary_interaction`
  splits on `data.action` — `audio_play` counts as Audio Plays, everything else
  as a view, with a repeat counted the second time a term appears. Professional
  vocabulary tiles average `professionalVocabRatio` and `typeTokenRatio` over
  the newest `writing_submission` per team, story and station plus any separate
  `professional_vocabulary` events and collect the union
  of `professionalTermsUsed` into an escaped word cloud.
- Storytelling: narrative-arc bars beyond the scenario's real station count are
  hidden rather than drawn empty. The Character Views / Discoveries / Stakes
  Viewed tiles were removed: they counted `content_interaction` by
  `contentType`, which the live app never logs (`togglePanel`, its one caller,
  is unreachable), so they read 0 outside demo data. Story Refs and
  the vocabulary's "In Writing" are gone too: nothing ever filled them.
- Grades: while a team has a session with `eventsComplete: false`, its calculated
  grade and progress are unavailable. The grade file leaves the calculated fields
  blank and keeps the teacher grade. The gradebook on the Greek 1–20 scale, exported by `exportGrades()` —
  explicitly *not* the research export. `computeTeamGradeMetrics()` weighs
  completion 40%, writing 35% (100% at 150 words a report) and engagement 25%
  (100% at 10 actions for each student in each scenario). An action is what
  `isStudentAction()` accepts: a point opened, a word looked up, information
  shared, a vote (seam `GRADE-REAL-ACTIONS`). The Teams tab reads the same
  function: a team with one of them, or with the AR view opened, is "Exploring"
  rather than "Just Entered".

**Demo mode** (`toggleLADemoMode`) seeds fabricated sessions with `demo_`-prefixed
ids into the same localStorage the exporters read, tracked in
`la_demo_session_ids`. Both export entry points strip them
(`stripDemoSessions()` here, `_isDemoSessionId()` in
`research-analytics-export.js`). `syncLocalStorageToFirebase()` passes them
over, so they never leave the device.

**Export controls.** The header has `Export Raw` (`exportData()`, a single JSON
dump of every session + event) and a `Research Export` panel offering, per table,
JSON and CSV:

| Button | Calls |
|---|---|
| Learning Analytics / Rashomon Sharing / Session Log | `DataExport.exportTable*` over `getExportSessions()` (the demo-stripped `_lastMergedData`, or `null` to fall back to localStorage) |
| Export all (JSON / CSV) | `DataExport.exportAllTables` |
| Analysis dataset | `ResearchAnalyticsExport.exportAnalysisMain()` + `exportAnalysisLongitudinal()` + `exportSeams()` — three files, staggered 0/600/1200 ms, and with two or more studies `exportStudyOverlap()` at 1500 ms |
| Manipulation check (JSON / CSV) | `exportManipulationCheckDataset` → `ResearchAnalyticsExport.exportManipulationCheck()`, plus `known_discontinuities_<date>.json` |
| Observer coding (JSON / CSV) | `exportObserverCodingDataset` → `ResearchAnalyticsExport.exportObserverCodes()`, plus `known_discontinuities_<date>.json`; an empty result is reported, pointing to the Grading pane where the codes are typed in |
| All research tables — **Download all tables** | `downloadAllResearchTables` → `ResearchAnalyticsExport.downloadAllExports({format: 'csv'})`: every table of `exportAllTables()` (schools, teachers, classes, teams, sessions, stations, the three survey waves, the paper tables, the manipulation check, the observer coding, the analysis views, and with two or more studies the study overlap list), then the register |

Every export of the panel is cut to the study its **Study** selector names
(All dates by default; see "Cutting an export to one study").

The panel also opens on arrival when the page is loaded with `#research-export`
(`openResearchExportFromHash`, on `DOMContentLoaded` and `hashchange`). The live
orchestration dashboard (`teacher-dashboard/index.html`) links there from its header
(**Research export**, `#research-export-link`, a new tab), so the research exports and
the observer-coding export are reachable from both dashboards — Paper 3's "research
exports and observer-coding entry points sit in a dedicated research-export panel of
the same dashboard".

The analysis pair reads Firestore directly rather than the dashboard's merge,
because it joins the questionnaire waves and the paper attendance log. It needs a
signed-in teacher, and an empty result is reported to the user rather than
downloaded — an empty CSV is indistinguishable from "the study has no
participants".

---

## Instruments

### `ar-app/research-questionnaire.html` — T1 / T2 / T3

One page, bilingual EL/EN, used by **both** media. The only page that links to
it is `ar-app/student-progress.html` (Research tab: `?t=1`, `?t=2`, `?t=3`); a
`?t=` link pins the wave and disables the selector, and the disabled select is
still read by `.value` so the pinned wave reaches the row.

Instruments and waves (`SECTIONS` in the page):

| Construct | Codes | Waves | Scale |
|---|---|---|---|
| Foreign language anxiety (S-FLCAS) | `sflcas_1..8` | T1, T2, T3 | 5-point agreement |
| WTC | `wtc_meaning_1..5`, `wtc_form_1..5` | T1, T2, T3 | 5-point |
| Cognitive load | `icl_1..2`, `ecl_1..3`, `gcl_1..2` | T2 only | 7-point |
| Condition checks | `manip_asymmetry`, `manip_sharing`, `manip_role_clarity` | T2, T3 | 5-point agreement |
| Demographics | `age, gender, l1, years_english, prior_ar_experience, prior_vr_experience` | T1 only | — |

Scoring lives in the export, not the page: `research-analytics-export._scoreWave()`
takes **per-item means** — `sflcas_total` (with **anxiety items 4 and 5
reversed**), `wtc_meaning_total`, `wtc_form_total`, `wtc_total` (all ten WTC
items), `icl_mean`, `ecl_mean`, `gcl_mean`.

The anxiety items are the published short form of the Foreign Language Classroom
Anxiety Scale, the S-FLCAS (Botes et al., 2022, doi 10.1093/applin/amac018,
CC BY 4.0), in its own order and with "English" for "FL". The Greek was
translated for this study and translated back, as no published Greek version was
found, so the reliability must be reported from the study's own data. Items 4
(not worried about mistakes) and 5 (confident when speaking) are positive: an
answer x counts as 6 - x in `sflcas_total`, and the columns `sflcas_4` and
`sflcas_5` hold it as given (register note `SFLCAS-PUBLISHED-ITEMS`).

Identity has two branches:

- **Signed in** (`AUTO_ID`, a value in `marsvet-participant-id` or
  `marsvet-student-id` matching `/^S\d{3}(-[a-z0-9]{4,})?$/`): `studentId =
  AUTO_ID`; `classId` falls back to `marsvet-team`'s `classId` when no class was
  typed, and `condition` is stamped from `marsvet-condition`. The name/class
  boxes are hidden **unless** the device's stored condition is `PAPER_*`, in
  which case they stay visible on purpose: with both name and class filled in,
  `PseudonymisedIds.resolveFreeTextStudentId(cls, name)` also fills
  `paperStudentId` — the bridge to that child's kiosk micro-survey rows. The
  class is then the one the account holds and not the student's typing: the
  stored team's `createdBy` and `classId` name one class of
  `teacherClasses/{createdBy}` (`accountClassName()`, one read for each opened
  questionnaire). Offline, or with no team on the phone, it is typed.
- **Kiosk** (no `AUTO_ID`): both class and name are required. On the device of a
  teacher signed in to the hub the class is chosen from their paper classes
  (`ar-app/js/paper-classes.js`: `marsvet-classes` of the owner in
  `marsvet-classes-owner-uid`, with a `PAPER_*` arm in
  `marsvet-condition-assignments`), and typed anywhere else;
  `studentId = resolveFreeTextStudentId(class, name)`. No `condition` is stamped,
  which is why kiosk rows resolve to `UNKNOWN` in the exports.

A code on the device says who used the app there, not who answers now. On a
teacher's device (`hubTeacher()`, the owner marker) the page is therefore always
the kiosk and leaves the code (`STORED_ID`) alone; only when Firebase says that
the account signed in is the one the code belongs to (`marsvet-owner-uid`) does
it take the first branch. When the marker arrives while the page is open under a
code, the page opens again. What the student left there stays theirs:

- **A refusal** (`marsvet_guest_mode`, `marsvet_research_consent`) holds no name.
  With it and a code on the device, each student is asked before the questions
  whether they chose to stay outside the research (`kioskRefusal()`). A yes, or
  the name and class that the hub's teams hold for that code
  (`MARSVET_PaperClasses.isAppStudent()`), closes the questionnaire to that
  student and to nobody else; the station survey does the same by the name. A
  refusal with no code beside it (a guest's) closes nothing on a teacher's device.
- **Waiting answers** go under the code they were given. With the refusal on the
  device, those of its own student stay, and any that cannot be told from theirs.
- **A draft** (`marsvet_questionnaire_draft`, in the tab) belongs to the code, or
  to the class and name, it was given under. Another student's waits in `kept`
  until the same student is back, and is offered to nobody. A changed class or
  name at the kiosk is another student: the answers leave the page
  (`studentChanged()`), and are offered once, for a slip in the name put right.
  Only answers given before any name was typed are offered to whoever comes next.

Doc id is `q_<wave>_<teacherUid or none>_<pseudo>` (the research files put a code
in place of the `teacherUid`, seam `NO-ACCOUNT-IDS`), written with `.set()` to
`questionnaires` (`firestore.rules` allows an anonymous, schema-checked create,
and an identity-pinned update so a retry rewrites its own row).

Offline: `saveDoc()` races a 10 s timeout (a Firestore write promise settles on
server ack, or offline never settles at all); a timeout queues the doc in
`localStorage['marsvet_questionnaire_queue']` and the submit path only claims
success when the queue write itself succeeded. `flushQueue()` runs on load, stops
at the first timeout, re-reads the queue before writing it back (a submission
made mid-flush must not be erased), and refuses to run at all when consent has
been withdrawn.

The one-wave-one-answer lock (`marsvet_questionnaire_done`) applies **only** to
signed-in students, and only once the server has acknowledged — a queued response
locks its wave in `flushQueue()`, not at submit time. Signing out takes the lock
off the device, so a signed-in student who opens a wave without it has the server
asked once (`askWhetherSent()`): the no-op update that `saveDoc()` confirms an
answer with succeeds only on an existing one and reads nothing. It is tried for
the class session's teacher, the team's teacher and `none`, the owners the id can
hold: at most three refused or unchanged writes for each opened wave. An answer
found locks the wave again, with `sent` in place of the unknown date. The kiosk
deliberately does not lock, because many students share the device; that is why
the exports carry `duplicate_wave_count`.

### `ar-app/paper-survey.html` + `ar-app/components/paper-micro-survey.js`

The paper arm's per-station instrument. The teacher opens the page on one device,
sets **class**, **week** (0–6) and **station** (1–2), then passes it round; each
student types a name, answers the questions (three, or two in a
`PAPER_SYMMETRIC` class), hands it on.

The three items. `ResearchConfig.PAPER_MICRO_SURVEY_ITEMS` names them in
snake_case (`self_shared_info`, `speaking_amount`, `team_discussed`); the
document the component writes uses camelCase:

| Stored field | Type | Role |
|---|---|---|
| `selfSharedInfo` | boolean, or absent | manipulation check, `PAPER_ASYMMETRIC` alone |
| `speakingAmount` | 1–5 | turn-balance proxy |
| `teamDiscussed` | boolean | collaboration proxy |

"I shared my unique information with my team" has an answer only where each
student holds other information. The page knows the arm of a class chosen from
the teacher's list (`MARSVET_PaperKioskSetup.asksTwo()`): a `PAPER_SYMMETRIC`
class is asked the two other questions, the page speaks of two, and the record
has no `selfSharedInfo`. In the exports `self_shared_info` is then empty, which
means "not asked in this arm" and never "no". A class whose arm is not known, a
typed one, is asked all three.

`components/paper-micro-survey.js` documents that the EL and EN 1–5 anchors had
diverged (no true midpoint in Greek, two near-synonymous tops) and that Q2 had
been phrased in the second-person plural, so it was being answered at group level
by some students; both were corrected before any data was collected.

Station id is `paper_${cls}_W${week}_S${station}` (week 0–6, station 1–2, both
from selects) where `cls` is the class, chosen from the signed-in teacher's paper
classes (`js/paper-classes.js`, as on the questionnaire) or typed where the
device holds none, with every run of characters
outside `\p{L}\p{N}_-` replaced by `_` and truncated to 40 chars — note the rule
keeps existing underscores and hyphens, unlike `freeTextIdentityKey`'s stricter
class rule below. Both
class and name are **required** — class is half the research code and half the
station id. `studentId = PseudonymisedIds.resolveFreeTextStudentId(rawCls, name)`;
if the module is missing the id is empty rather than the raw name.

Storage is two-tier and the distinction is deliberate:

- **localStorage `marsvet-paper-micro-surveys` is the record.** If that write
  fails, `saveResponse()` returns `false`, the student sees the failure, and no
  `paper-micro-survey-complete` event fires — the kiosk does not move on.
- **Firestore `paper_micro_surveys` is the research sink**, written in the
  background with `.doc(id).set()` (not `.add()`, so a retry rewrites the same
  document), raced against a 10 s timeout, retried at most 5 times
  (`PMS_MAX_SYNC_TRIES` — the rules allow `create` but not `update`, so a create
  that landed without an ack is permanently denied on retry). `flushUnsynced()`
  runs at the top of each survey and on the `online` event, stopping at the first
  timeout; a rejected (e.g. permission-denied) document is skipped and the rest
  are still attempted.

The document written to Firestore is at most the seven allowlisted keys
(`id, stationId, studentId, timestamp, selfSharedInfo, speakingAmount,
teamDiscussed`); the local `_synced`/`_tries` bookkeeping is stripped, because
`firestore.rules` pins the collection with `hasOnly` and would reject the whole
document over one extra field.

`window.PaperMicroSurvey.show()` is called from `paper-survey.html` and nowhere
else. The `LA.logEvent('paper_micro_survey', …)` call inside `saveResponse()` is
guarded on `window.LA && LA.isActive`, and the kiosk page does not load
`la-module.js` — so no `paper_micro_survey` event reaches the event stream from
the kiosk.

The teacher's own paper register is the Paper Mode grid in `ar-app/hub.html`,
writing `paperProgress/{uid}__{classId}` with `weeks[week][studentCode] =
{att, s1, s2, grade, note}`, keyed by the student's `S###`/`P_` account code.

---

## The id crosswalk (`ar-app/js/pseudonymised-ids.js`)

`window.PseudonymisedIds`. Local map in
`localStorage['marsvet_pseudonymised_ids']`; shared allocation in Firestore
`pseudonymised_ids` + `pseudonymised_ids_meta`.

### Id spaces

| Space | Format | Regex | Minted by |
|---|---|---|---|
| AR student (final) | `S001`… | `/^S\d{3}$/` | central Firestore transaction, `reserveStudentId()` |
| AR student (provisional) | `S001-k3f9x2q` | `/^S\d{3}-[a-z0-9]{4,}$/` | `mintStudentId()` offline; device-suffixed, cannot collide |
| Paper student (current) | `P_1f4a9c22` | `/^P_[0-9a-f]{8}$/` | derived from the identity key: `'P_' + k_key.slice(2)` |
| Paper student (legacy) | `P001`… | — | retired device-local `nextPaperNum` counter |
| Identity key (kiosk) | `k_1f4a9c22` | `/^k_[0-9a-f]{8}$/` | `opaqueLocalKey()` |
| Team | `T001`… | `/^T\d{3}$/` | `assignTeamId` / `mintTeamId` |
| Classroom | `C01`… | `/^C\d{2}$/` | `assignClassroomId` / `mintClassroomId`; `C00` is reserved for the "Default Class" sandbox and is never auto-allocated |
| School | `SCH1`–`SCH9` | `/^SCH\d$/` | `assignSchoolId` |
| Teacher | `TCH1`–`TCH9` | `/^TCH\d$/` | `assignTeacherId` |

Caps: `MAX_STUDENTS 500`, `MAX_TEAMS 150`, `MAX_CLASSROOMS 30`, `MAX_SCHOOLS 2`,
`MAX_TEACHERS 2` (the last two because `SCH#`/`TCH#` are one digit).

Three predicates, and they are not interchangeable:

- `isSpecFormat(id)` — strict: a *final* id in any space. Ten call sites in
  `app.js`, `hub.html` and the team manager rely on that strictness to tell a
  class id from a class name.
- `isProvisionalStudentId(id)` — the device-suffixed form.
- `isExportablePseudonym(id)` — `isSpecFormat || isProvisional || P_<hex8>`.
  **The predicate is the export boundary.** Every export module delegates to
  it; each private re-implementation that existed dropped one shape and blanked
  a column.

### How they map

**AR arm.** `mintStudentId()` is synchronous and returns, in order: the
centrally reserved `S###` if one has landed for the device; otherwise the
device's existing provisional (one device = one identity), scheduling a
background upgrade; otherwise a fresh provisional
`'S' + pad(nextStudentNum) + '-' + <ms base36 tail><random>`. The numeric part of
a provisional is cosmetic — the random suffix is what makes it collision-free.
`ensureReservedStudentId()` is the async preferred path and must be awaited on
anything that publishes the id into shared state (team joins, role claims); it
coalesces, so one device never runs two reservations.

`reserveStudentId()` runs a Firestore transaction that reads
`pseudonymised_ids_meta/studentCounter.next`, probes past
`pseudonymised_ids/student_S###` docs (up to `RESERVE_PROBES = 40`), and creates
the mapping doc in the same transaction — the first device to commit owns the
number. Up to `RESERVE_ATTEMPTS = 6` tries with backoff
(`RESERVE_BACKOFF_MS 120` → `RESERVE_BACKOFF_MAX_MS 2000`), then it gives up and
the caller keeps the provisional. `firestore.rules` clamps `next` to `1..501` and
allows only forward movement (plus one healing rewind from a value past 500).

`_adoptReservedStudentId(finalId, provisional)` rewrites the local map so
`students[provisional] = finalId` and `reverseStudents[finalId] = provisional`,
which is what makes `translate(provisional)` resolve forward.
`adoptStudentId(id)` does the same for an id found on the team roster (a student
on a new phone), and records the supersession before overwriting; a final id
outranks a provisional, never the reverse. **The rewrites are local only** —
rules let a non-teacher update only `assignedAt`/`updatedAt`, so a student cannot
record the link centrally. The link reaches an analyst through
`data-export.idCrosswalkToCSV()` instead.

**Paper arm.** `freeTextIdentityKey(className, name)` builds the one canonical
raw identity: name trimmed, lowercased, whitespace collapsed; class by its letters
and digits alone, lowercased, with one letter for the Greek and the Latin capital
that look the same, truncated to 40 chars (`typedClassKey`); joined `class::name`,
both without accents (Greek capitals carry none; seam `KIOSK-NAME-ACCENTS`). The
class is normalised hard (`Β2 - Τουρισμός`, `Β2 Τουρισμός` and `β2 τουρισμός` do not
name three classes), and `classroomIdForTyped` finds its `C##` in the same way for
the exports; the **name** is normalised only for case, accents and whitespace,
because splitting one participant is bad but merging two is worse.

`opaqueLocalKey(raw)` folds that to `k_<hex8>`: FNV-1a 32-bit over
`ID_SALT + '\u0000' + lowercased-trimmed-input`. `assignStudentId()` promotes a
`k_` key straight to `P_` + the same eight hex digits, so the same identity
yields the same code on every kiosk and in every wave.
`resolveFreeTextStudentId(className, name)` is the only entry point both kiosk
pages use, and it adopts whichever code either page had already assigned via the
historical derivations (`name` alone; `class + '::' + name.toLowerCase()`; the
canonical identity with its accents).

The salt matters and its properties are stated in the file: it defeats the
realistic disclosure path (an exported dataset shared without the source), it
hides nothing from anyone holding the static-site file, it is not a
cryptographic control, and **rotating it re-keys every paper participant** —
set it once, before the first data-collection day, never again.

**`translate(internalId)`** is the firewall and it **fails closed**. Resolution
order: already a final pseudonym → itself; `student_`/`p_` prefix → student map;
`team_` prefix → team map; any forward map entry (students, teams, classrooms,
schools, teachers); provisional → itself; `P_<hex8>` → itself; otherwise
**`null`**. The provisional and `P_` checks are deliberately **after** the map
lookups, so a later forward map can supersede them. Returning the input for an
unmapped value is what previously let raw uids, emails and typed names through.

`getDeviceStudentIds(extra)` returns only the ids unambiguously belonging to the
device — the reserved id, the provisional it upgraded from, forward-map keys
whose value is the reserved id, and caller-supplied seeds — each shape-guarded.
It deliberately does **not** walk the whole `students` map, which on a shared
kiosk holds other students' codes. `ConsentManager._deviceResearchIds()` in
`app.js` builds on it and adds the forward hop, because the questionnaire writes
`marsvet-participant-id` directly while the micro-survey writes
`getStudentPseudoId(participantId)` — two codes for one child.

**What Firestore holds.** `_syncToFirebase(entityType, internalId, pseudoId)`
writes `pseudonymised_ids/{entityType}_{pseudoId}` with
`{entityType, internalId, pseudoId, assignedAt}` and passes `internalId` through
`_safeInternalId()`, which keeps only a pseudonym, a provisional, a `P_` code or
a `k_` key and collapses anything else to the pseudonym itself. `firestore.rules`
enforces the same shape server-side (`pseudonymMapValueIsOpaque` +
`isOpaqueToken`), allows `get` to any signed-in client but `list` only to
teachers, and permits a non-teacher update only of `assignedAt`/`updatedAt`.
Provisional ids are never synced as mapping docs — the central reservation writes
the real `student_S###` doc with the provisional recorded as `internalId`.
A `team_T###` doc also gains `{retired: true, retiredAt}` (`retireTeamId`, a
teacher's update) when the hub deletes a team that had members, or takes a
joined student off a team: the team's events, sessions and drafts keep its id,
so the hub's mint census never goes below the highest retired number and no
later team can share it in an export.
`loadFromFirebase()` was deleted rather than left unused: it rebuilt a
pseudonym → internalId reverse map on the device, which is exactly what the
server-side restriction exists to prevent.

### What must never cross

- **A raw identifier must never reach an `*_id` export column.** Emails, names,
  Firebase uids, team display names and class names are all unmappable;
  `translate()`, `pseudonymiseId()`, `pseudonymiseTeamId()` and `anonymizeId()`
  all return `null` for them. A null column is a visible gap; a reversible token
  is an invisible one. There is no hash fallback anywhere in the export path.
- **The name → pseudonym map must never leave the device.** It lives only in
  `localStorage['marsvet_pseudonymised_ids']`. `list` on `pseudonymised_ids` is
  teacher-only, `_safeInternalId` strips anything identifying from what is
  written, and the loader that rebuilt the reverse map is gone.
- **`P###` and `S###` must never be treated as one namespace.** They were, and
  two children in different arms could share a code. `P###` is unique only within
  one kiosk device; `P_<hex8>` is device-independent; an `S`-prefixed code is
  either an AR student or a pre-seam paper student and the two cannot be told
  apart from the id alone — use the row's condition. The ambiguity is the
  `33b-paper-id-namespace` seam.
- **`la-module`'s `sessionId` (`sess_*`) and the class session id
  (`session_<ms>` in `classSessions`) are different id spaces.** Every event
  carries both (`sessionId` and `classSessionId`) precisely so a class-scoped
  query never has to guess across them.
- **A class *name* is not a class id.** `C##` ids are allocated from a
  device-local counter, so `C01` on two devices can be two different classes.
  Never scope a query by `classId` alone — scope by `teacherUid` (OPERATIONS.md
  says the same for class spec ids). Hence `setClassCondition()` uses
  `lookupClassroomPseudoId` (lookup only, never allocating).
- **`ID_SALT` must never be rotated after collection starts.** Every already-
  surveyed paper student would get a new `P_` code and their earlier waves would
  orphan.
- **`_synced` and `_erasurePending` must never reach research data.**
  `_eventDoc()` strips `_synced`; `MarsErasure.keep()` removes
  `_erasurePending` docs from every read.

---

## Dead or unwired code in the research subsystem

Documented because the names look live and a reader will otherwise assume the
data exists.

- Nothing in `ar-app/` writes the `aggregates` collection. Its only reader is
  `analytics/data-export.js` (`aggregates/realtime`).
- `la-module` declares but never emits: `week_number_assigned`,
  `scaffolding_level_per_session`, `consensus_reached`, `audio_event`,
  `collaborative_action`, `professional_vocabulary`, and eleven of the twelve
  `cefr_*` types besides `cefr_level_per_session` (the per-learner model's
  events; that one is emitted, see above). Their tracker methods have no callers
  outside `la-module.js`.
- `cases-framework.js` declares but never emits `cases_negotiation_event`,
  `cases_decision_voting`, `cases_narrative_branch`, `cases_spatial_movement`,
  `cases_marker_interaction`, `cases_location_dwell_time`. Hence the negotiation
  component of the collaboration score is skipped.
- `DataExport.setSessionFlags()` has no caller, so `ar_technical_issue` and
  `used_backup_paper` are empty in every `session_log`.
- `ResearchAnalyticsExport.exportResearchData()` is not wired to any UI.
  `exportAllTables()` / `downloadAllExports()` are, through the Research Export
  panel's **Download all tables** button.
- `CASES.initializeScenario()` in `js/cases-framework.js` passes `'cases_session_start'` into a helper that
  prepends `cases_`, so the emitted type is `cases_cases_session_start`.
- The erasure cascade lists a `consents` collection, but no client code writes
  `collection('consents')`. Consent lives in localStorage and, for a signed-in
  student, in `consentRecords/{uid}` (`js/consent-record.js`), which is not an
  event and not in the cascade.

---

## Known unknowns

The questions the research subsystem leaves open — whether the live project
holds any legacy `classes` documents; whether anything populates the `students` fields `getStudents()`
reads; whether the WTC item set is a complete instrument or a short
form; and the `story_completeness` denominator — are collected under
*Research and analytics* in [known-unknowns.md](known-unknowns.md).

---

[← Architecture index](../ARCHITECTURE.md) · [Firestore data model](../DATA_MODEL.md)
