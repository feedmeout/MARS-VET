# MARS-VET architecture

MARS-VET is a mobile augmented-reality storytelling app for collaborative
language learning in Greek vocational education. Small teams of students work
through a scenario together on their own phones, each holding a different
piece of the story, and write a joint report; their teacher runs the lesson
live from a browser; the study behind it collects the research data.

Everything is bilingual EN/EL, and there are two specialisations —
HVAC & Refrigeration, and Tourism & Hospitality.

`ARCHITECTURE.md` is the map. Each section below is its own file, because the
whole reference is roughly half a megabyte and no one reads that in one page.

## Orientation

**No build step.** `ar-app/` is served as static files by Firebase Hosting;
what is in it is what runs in the browser. The one generated artefact is the scenario
catalogue (below). The large single files — `ar-app/hub.html`, `ar-app/app.js`
and `ar-app/analytics/teacher-dashboard.html` — are deliberately kept as one
file each rather than split into modules, so that each page is readable and
debuggable exactly as it is served, with no bundler or build step in between.

**Three audiences, three front doors.**

| Who | Enters at | Then lives in |
|---|---|---|
| Students | `ar-app/student-login.html` | `ar-app/index.html` + `ar-app/app.js`, `ar-app/scene-viewer.html` for the AR scene, `ar-app/student-progress.html` for their own results |
| Teachers | `ar-app/teacher-login.html` | `ar-app/hub.html` (classes, rosters, sessions, grading, authoring) and `ar-app/teacher-dashboard/` (live lesson monitoring) |
| Researchers | `ar-app/analytics/` | the learning-analytics dashboard and the export modules; instruments live in `ar-app/research-questionnaire.html` and `ar-app/paper-survey.html` |

**The backend is Firebase, and the client is not trusted.** Firestore holds
everything; students sign in anonymously; `firestore.rules` is where
authorisation actually lives. There are no Cloud Functions (the Spark plan
runs none): the server-side work is the scripts in `scripts/`, notably
`scripts/process-deletion-requests.mjs` for erasure.

**The scenario catalogue is generated.** `ar-app/scenarios-data.js` is
canonical. `scenarios-shared.js`, `scenarios-hvac.js` and
`scenarios-tourism.js` are build outputs produced by
`node scripts/build-scenarios.mjs`; every page that needs scenario data loads
all three. Editing an output instead of the canonical file is the most common
way to lose work — CI's `--check` step catches it.

**Behaviour is pinned by tests, and the pins carry the reasoning.** There are
several thousand unit tests in `tests/unit/` (see
[`architecture/09-testing-ops.md`](architecture/09-testing-ops.md)), plus a
Firestore-rules suite that runs against the emulator. Before changing a
behaviour, grep for the pin: its header explains why the behaviour is what it
is. See [`OPERATIONS.md`](OPERATIONS.md) for the conventions the repository
holds itself to.

## The sections

| Section | What it covers |
|---|---|
| [Student flow](architecture/01-student-flow.md) | Sign-in, consent and the research pseudonym, boot, the landing screen, the live-session gate, a scenario end to end, the AR handoff, writing and submission, completion — and where each piece of state lives |
| [Teacher flow](architecture/02-teacher-flow.md) | The hub gate and bootstrap, the live class-session model, every hub panel with the reads and writes it performs, the orchestration dashboard and the attention queue |
| [Collaboration and realtime](architecture/04-collab-realtime.md) | Team formation and healing, the shared clock, the realtime channels, the Rashomon and Living Story engines, the NPC dialogue system, and the listener topology behind them |
| [AR runtime and the scenario catalogue](architecture/05-ar-runtime.md) | `scene-viewer.html` and its boot, the overlay and hotspot engines, camera and permission failure paths, and the shape of a scenario object as the runtime actually reads it |
| [Research instrumentation and learning analytics](architecture/06-research-analytics.md) | What events are logged and with what payloads, every computed metric and its formula, the export modules and their columns, the instruments, and the study-arm machinery |
| [Security, privacy and the erasure pipeline](architecture/07-security-privacy.md) | The auth model, `firestore.rules` block by block, App Check's current posture, the consent model, and GDPR erasure end to end — with the trust boundaries stated explicitly |
| [PWA shell, caching and offline behavior](architecture/08-pwa-offline.md) | The service worker's caches and update flow, the offline write paths, the boot watchdog, third-party outage behaviour, and what a version bump must reach |
| [Testing, deployment and operations](architecture/09-testing-ops.md) | Every test layer and what it proves, the standalone audits, the deploy pipeline, and each script in `scripts/` with its safety gates |
| [Bilingual content and authoring](architecture/10-i18n-content.md) | How EN/EL works on each surface, the i18n invariants the suite enforces, and what an author must write to add a scenario |
| [Firestore data model](DATA_MODEL.md) | Every collection and subcollection: path, id scheme, fields, who writes it, who reads it, and the governing rules clause — plus the id crosswalk and the local-storage inventory |
| [Known unknowns](architecture/known-unknowns.md) | Behaviour that depends on live-project state the repository cannot show |

## Script load order and main globals

There is no module system and no bundler: every page is a list of classic
`<script>` tags, and the order of the tags is the dependency graph. Each file
publishes what it offers on `window` (or as a top-level function of the page),
and later files reach for it by name. Almost all of those reaches happen when a
function runs, behind a check such as `window.LA && …` or
`typeof window.i18nT === 'function'`, so a missing optional script costs a
feature, not the page. The exceptions are called out as **at load**: the file
reads the earlier global while it is being evaluated, so the tag must stay
after its dependency.

Rules that hold on every page:

- The Firebase compat SDK tags (app, app-check, auth, firestore, in that
  order or close to it) come before `firebase-config.js`, which wraps
  `firebase.initializeApp` **at load** and builds `window.FIREBASE_CONFIG`.
  Every file that talks to Firebase comes after it.
- `js/boot-watchdog.js` is the first tag wherever it appears, so its recovery
  bar works even when a later third-party script never arrives.
- The scenario catalogue is always the three tags
  `scenarios-shared.js`, `scenarios-hvac.js`, `scenarios-tourism.js`, in that
  order: the first creates `window.SCENARIOS_DATA` and the helpers
  `getCEFRVariant`, `getCEFRWordBankTerms` and `isExtensionScenario`; the
  other two add their subject's key to it **at load**. All three are build
  outputs (see Orientation).
- Inline blocks are listed where they sit in the order; the large ones are the
  page's own controller (`hub.html`, `scene-viewer.html`).

What the table columns mean: *Puts on window* is what other files may rely on
(the file's own helpers are left out); *Uses from earlier tags* is what the
file mentions from tags above it, so moving the tag above those is the change
that breaks it. File paths are relative to `ar-app/`.

### `index.html` (the student shell)

| # | Tag | Puts on window | Uses from earlier tags |
|---|---|---|---|
| 1 | `js/boot-watchdog.js` | `MVBootWatchdog` | nothing |
| 2 | inline | nothing; sends a camera-demo tab on to `camera-demo.html`, except one marked for a station's report, for which it writes the demo's consent record and the language | the demo flag in session storage |
| 3 | inline | `MARSVET_hasDecidedConsent`; marks the page when consent was already decided | nothing |
| 4 | `js/lang-switch.js` | `MarsvetLangSwitch` | nothing |
| 5-7 | inline (three) | the "me" panel (`openMePanel`, `closeMePanel`, `renderMePanel`, `logoutStudent`), `studentRequestHelp`, `setFontScale` | `window.app` and `LoginI18n`, when they exist |
| 8-11 | Firebase SDK (app, app-check, auth, firestore), version 9.22.0 compat | `firebase` | nothing |
| 12 | `firebase-config.js` | `FIREBASE_CONFIG`, `IS_FIREBASE_CONFIGURED`, `MARSVET_initAppCheck`, `MARSVET_doNotTrack`, `MARSVET_isDesignatedAdmin`, `MARSVET_clearStudentState`, `MARSVET_claimDeviceFor`, `MARSVET_clearDemoResidue`; in a demo tab it also writes the tags for `js/demo-storage.js` and `js/demo-mode.js` | `firebase` (**at load**) |
| 13 | inline (the sign-in gate) | nothing; sends a student with no consent decision to `student-login.html` | `MARSVET_hasDecidedConsent`, `FIREBASE_CONFIG` |
| 14 | `js/error-reporting.js` | `MarsvetErrorReporting` | `MARSVET_doNotTrack` |
| 15 | `js/guest-mode.js` | `MARSVET_isGuestMode` | nothing |
| 16 | `analytics/erasure-filter.js` | `MarsErasure` | nothing |
| 17 | `analytics/firebase-service.js` | `FirebaseService` | `FIREBASE_CONFIG`, `MARSVET_initAppCheck`, `MARSVET_doNotTrack`, `MARSVET_isGuestMode`, `MarsErasure` |
| 18 | `js/pseudonymised-ids.js` | `PseudonymisedIds` | `FirebaseService` |
| 19 | `js/contribution-types.js` | `MARSVET_ContributionTypes` | nothing |
| 20 | `analytics/la-module.js` | `LA`, `LearningAnalytics` | `MARSVET_isGuestMode`, `FirebaseService`, `PseudonymisedIds`, `MARSVET_ContributionTypes` |
| 21 | `js/research-config.js` | `ResearchConfig` | nothing |
| 22-24 | `scenarios-shared.js`, `scenarios-hvac.js`, `scenarios-tourism.js` | `SCENARIOS_DATA`, `CEFR_LEVELS`, `getCEFRVariant`, `getCEFRWordBankTerms`, `isExtensionScenario`, `getScaffoldingWeekForScenario` | the second and third need `SCENARIOS_DATA` from the first (**at load**) |
| 25 | `js/scenario-normalize.js` | `MARSVET_normalizeScenarioShape` | nothing |
| 26 | `js/subjects-registry.js` | `SubjectsRegistry` | nothing |
| 27 | `js/ar-hotspots.js` | `ARHotspots` | `SCENARIOS_DATA` |
| 28 | `js/custom-scenes.js` | `CustomScenes` | nothing |
| 29 | `js/role-marker.js` | `MARSVET_RoleMarker` | nothing |
| 30 | `js/brief-model.js` | `MARSVET_BriefModel` | `MARSVET_RoleMarker` (when present) |
| 31 | `js/briefing-v3.js` | `MarsBriefingV3` | `MARSVET_BriefModel`, `LA` |
| 32 | `js/condition-system.js` | `ConditionSystem` | `FirebaseService`, `LA`, `SCENARIOS_DATA` |
| 33 | `js/answer-match.js` | `MARSVET_AnswerMatch` | nothing |
| 34 | `js/answer-key.js` | `AnswerKey` | `MARSVET_AnswerMatch` |
| 35 | `js/cases-framework.js` | `CASES`, `MARSVETFramework` | `LA`, `ConditionSystem`, `MARSVET_AnswerMatch` |
| 36 | `js/collaboration-ui.js` | `CollabUI` | `ConditionSystem`, `CASES` |
| 37 | `js/narrative-branching.js` | `NarrativeBranch` | `MARSVET_isGuestMode` |
| 38 | `js/decision-text.js` | `MARSVET_DecisionText` | nothing |
| 39 | `js/recorder-seat.js` | `MARSVET_RecorderSeat` | `LA` |
| 40 | `js/decision-system.js` | `decisionSystem`, `DecisionSystem` | `FIREBASE_CONFIG`, `LA`, `ConditionSystem`, `MARSVET_DecisionText`, `MARSVET_RecorderSeat` |
| 41 | `js/rashomon-narrative.js` | `RashomonNarrative` | `MARSVET_isGuestMode`, `PseudonymisedIds`, `LA`, `CASES` |
| 42 | `js/living-story.js` | `LivingStory` | `MARSVET_isGuestMode`, `LA`, `ConditionSystem`, `RashomonNarrative` |
| 43-45 | `js/session-timer.js`, `js/session-lock.js`, `js/phase-timer.js` | `SessionTimer`, `SessionLock`, `PhaseTimer` | `LA`; the lock also uses `FIREBASE_CONFIG` and `MARSVET_initAppCheck` |
| 46-50 | `js/team-composition.js`, `js/team-size.js`, `js/role-rotation.js`, `js/role-compliance.js`, `js/writing-task-timer.js` | `TeamComposition`, `TeamSize`, `RoleRotation`, `RoleCompliance`, `WritingTaskTimer` | `LA` (all but `TeamSize` and `RoleRotation`) |
| 51 | `js/offline-manager.js` | `OfflineManager` | `FirebaseService`, `LA`; `MarsStates` (loaded later, checked when used) |
| 52 | `js/team-manager.js` | `TeamManager` | `FirebaseService`, `PseudonymisedIds` |
| 53-54 | `js/data-erasure.js`, `js/session-join.js` | `DataErasure`, `SessionJoin` | nothing at load |
| 55 | `js/login-i18n.js` | `LoginI18n` | `MarsvetLangSwitch` |
| 56 | `js/camera-ar-config.js` | `CameraARConfig` | nothing |
| 57-58 | `js/session-resume.js`, `js/ms-states.js` | `SessionResume`, `MarsStates` | `LoginI18n` |
| 59-60 | `js/vocab-popup.js`, `js/vocab.js` | `VocabPopup`, `MarsVocab` | `LA` |
| 61-62 | `js/tour.js`, `js/tour-steps.js` | `MarsTour`, `TOUR_STEPS` | nothing at load |
| 63 | `js/ui-dialogs.js` | `mvConfirm`, `mvAlert`, `mvPrompt`, `mvToast`, `mvKeepView` | nothing |
| 64 | `app.js` | `app` (the `MARSVETApp` instance), `ConsentManager`, `i18nT`, `marsvetTeamChannelKey`; sets `window.__marsvetAlive` | everything above; it builds the app when the document is ready |
| 65 | inline (loading-too-long bar) | nothing | `window.__marsvetAlive` (set by `app.js`, read later by a timer) |

`app.js` is last on purpose: its constructor starts the shell and reaches for
nearly every global above, each behind a guard, so a module that failed to load
disables its feature and nothing else.

### `hub.html` (the teacher hub)

| # | Tag | Puts on window | Uses from earlier tags |
|---|---|---|---|
| 1 | `js/boot-watchdog.js` | `MVBootWatchdog` | nothing |
| 2 | `vendor/qrcode.min.js` | `QRCode` | nothing |
| 3-6 | Firebase SDK (app, app-check, auth, firestore), 9.22.0 compat | `firebase` | nothing |
| 7 | `firebase-config.js` | the same set as on `index.html` | `firebase` (**at load**) |
| 8 | `js/error-reporting.js` | `MarsvetErrorReporting` | `MARSVET_doNotTrack` |
| 9-10 | `js/lang-switch.js`, `js/i18n-core.js` | `MarsvetLangSwitch`, `MarsI18n` | nothing |
| 11 | `js/hub-i18n.js` | `HubI18n`, `i18nT` | `MarsI18n` |
| 12-13 | `js/camera-ar-config.js`, `js/station-cards.js` | `CameraARConfig`, `StationCards` | nothing |
| 14 | `js/ui-dialogs.js` | `mvConfirm`, `mvAlert`, `mvPrompt`, `mvToast`, `mvKeepView` | nothing |
| 15-16 | `js/subjects-registry.js`, `js/template-block-editor.js` | `SubjectsRegistry`, `TemplateBlockEditor` | `i18nT` |
| 17-20 | `js/ar-hotspots.js`, `js/custom-scenes.js`, `js/scene-library.js`, `js/object-pool.js` | `ARHotspots`, `CustomScenes`, `SceneLibrary`, `ObjectPool` | nothing at load |
| 21 | inline (teacher gate and session bootstrap) | `currentTeacher`, `currentTeacherIsDualRole`, `MARSVET_TEACHER_SCOPE` | `FIREBASE_CONFIG`, `MARSVET_initAppCheck`, `MARSVET_isDesignatedAdmin` |
| 22-23 | inline (one line each) | nothing; restore the research-mode switch from local storage | nothing |
| 24-26 | `scenarios-shared.js`, `scenarios-hvac.js`, `scenarios-tourism.js` | as on `index.html` | as on `index.html` |
| 27 | `js/scenario-normalize.js` | `MARSVET_normalizeScenarioShape` | nothing |
| 28-29 | `js/answer-match.js`, `js/answer-key.js` | `MARSVET_AnswerMatch`, `AnswerKey` | `MARSVET_AnswerMatch` |
| 30-31 | `js/decision-text.js`, `js/role-marker.js` | `MARSVET_DecisionText`, `MARSVET_RoleMarker` | nothing |
| 32 | inline (the hub controller, about fifteen thousand lines) | `hubT`, `gotoTab`, `mcV2ShowTab`, `MCStudentRoster`, the print and kit generators (`generatePrintKit`, `generateCaseMats`) and the class, session and grading functions the panels call from their markup | `QRCode`, `firebase` and `FIREBASE_CONFIG`, `currentTeacher`, `i18nT`, `SCENARIOS_DATA`, `SubjectsRegistry`, `CustomScenes`, `mvConfirm` and the other dialogs |
| 33-36 | `js/research-config.js`, `js/pseudonymised-ids.js`, `js/guest-mode.js`, `analytics/erasure-filter.js` | `ResearchConfig`, `PseudonymisedIds`, `MARSVET_isGuestMode`, `MarsErasure` | nothing at load |
| 37-38 | `analytics/export-seams.js`, `js/contribution-types.js` | `MARSVET_exportSeams`, `MARSVET_ContributionTypes` | nothing |
| 39-40 | `js/collab-trend.js`, `js/observer-codes.js` | `MARSVET_CollabTrend`, `MARSVET_ObserverCodes` | nothing |
| 41 | `analytics/data-export.js` | `DataExport`, `DataExportManager`, `MARSVET_downloadDiscontinuityRegister` | `IS_FIREBASE_CONFIGURED`, `currentTeacher`, `MARSVET_exportSeams`, `MarsErasure` |
| 42 | `js/app-state.js` | `AppState` | `PseudonymisedIds` |
| 43 | `analytics/firebase-service.js` | `FirebaseService` | `FIREBASE_CONFIG`, `MARSVET_initAppCheck`, `MARSVET_doNotTrack`, `MARSVET_isGuestMode`, `MarsErasure` |
| 44-45 | `js/leaderboard-system.js`, `js/leaderboard-ui.js` | `LeaderboardSystem`, `LeaderboardUI` | `SCENARIOS_DATA`, `MarsErasure`, `MARSVET_ContributionTypes`, `FirebaseService`; the UI needs `LeaderboardSystem` and `i18nT` |
| 46-47 | `js/team-manager.js`, `js/team-manager-ui.js` | `TeamManager`, `TeamManagerUI` | `i18nT`, `PseudonymisedIds`, `AppState`, `FirebaseService`; the UI also `TeamManager` and `MCStudentRoster` |
| 48 | `js/research-archive.js` | `MARSVET_ResearchArchive` | nothing at load |
| 49-50 | `vendor/lucide.min.js`, then an inline block | `lucide`; the inline block writes the CDN fallback tag if the vendored copy did not load | nothing |
| 51 | `teacher-dashboard/attention-queue.js` | `AttentionQueue` | `HubI18n`, `currentTeacher`, `MARSVET_TEACHER_SCOPE`, `gotoTab`, `AppState`, `TeamManager`, `MarsErasure`, `MARSVET_CollabTrend` |
| 52 | `js/erasure-requests.js` | `MARSVET_ErasureRequests` | nothing at load |
| 53 | inline (update notice) | `dismissUpdate` | nothing |

The hub controller (tag 32) sits before the analytics and team modules
(tags 33-48) and still uses them: it only touches them from event handlers
that run after the page has loaded, so their position after it is safe. Do not
move anything the controller calls **at load** below it.

### Other pages

Pages with only a handful of tags follow the same pattern: watchdog, Firebase
SDK, `firebase-config.js`, then their own modules.

| Page | Tags in order (after the watchdog and the Firebase SDK) |
|---|---|
| `student-login.html` | `js/lang-switch.js`, `firebase-config.js`, `js/error-reporting.js`, `js/login-i18n.js`, `js/session-join.js`, `js/ms-states.js`, then an inline block that sets `__marsvetIsNewUser` and drives the sign-in form |
| `teacher-login.html` | `firebase-config.js`, `js/error-reporting.js`, `js/lang-switch.js`, `js/i18n-core.js`, `js/login-i18n.js`, then an inline block with the sign-in, registration and activation flow |
| `research-questionnaire.html`, `paper-survey.html` | `js/lang-switch.js`, `firebase-config.js`, `js/kiosk-auth.js` (`MARSVET_ensureKioskAuth`), `js/pseudonymised-ids.js`, then the page's own block or, for the paper survey, `js/paper-kiosk-setup.js` before the SDK and `components/paper-micro-survey.js` after it; the questionnaire ends with `js/offline-manager.js` |
| `camera-demo.html` | `vendor/qrcode.min.js`, the three scenario tags, `js/camera-ar-config.js`, `js/station-cards.js`, `js/camera-demo.js` (no Firebase) |

`student-progress.html` loads, after `firebase-config.js`, the three scenario
tags, `js/ui-dialogs.js`, `analytics/erasure-filter.js`, `js/team-size.js`,
`js/leaderboard-system.js` (needs `SCENARIOS_DATA`, `MarsErasure`, `TeamSize`),
`js/leaderboard-ui.js`, `js/login-i18n.js`, `js/ms-states.js` and, last,
`js/offline-manager.js`, with the page's tab and leaderboard code inline in
between.

`teacher-dashboard/index.html` (live lesson monitoring) loads, in order:
`js/boot-watchdog.js`, the Firebase SDK, `vendor/chart.umd.min.js`
(`Chart`), `firebase-config.js`, `js/ui-dialogs.js`, `js/error-reporting.js`,
`js/research-config.js`, `js/contribution-types.js`, `js/collab-trend.js`,
`js/pseudonymised-ids.js`, `js/app-state.js`, `js/team-manager.js`, the three
scenario tags (with `defer`), `analytics/erasure-filter.js`,
`js/lang-switch.js`, `js/i18n-core.js`, `teacher-dashboard/dashboard-i18n.js`
(`DashboardI18n`), `teacher-dashboard/dashboard.js` (`Dashboard`,
`MARSVET_TEACHER_SCOPE`; needs `Chart`, `FIREBASE_CONFIG`, `ResearchConfig`,
`MARSVET_ContributionTypes`, `MARSVET_CollabTrend`, `PseudonymisedIds`,
`AppState`), `vendor/lucide.min.js`, `teacher-dashboard/attention-queue.js`
(`defer`; needs `AppState`, `TeamManager`, `MarsErasure`,
`MARSVET_TEACHER_SCOPE`) and a final inline block that starts `Dashboard`.
The `defer` tags run after parsing and keep their order, so `dashboard.js`
reads the scenario catalogue only once the document is ready.

`analytics/teacher-dashboard.html` (the learning-analytics dashboard) loads:
`js/boot-watchdog.js`, `vendor/chart.umd.min.js`, the Firebase SDK,
`firebase-config.js`, an inline block that sets `__LA_PUBLIC_DEMO`,
`js/ui-dialogs.js`, `js/lang-switch.js`, `js/i18n-core.js`,
`js/research-config.js`, `js/pseudonymised-ids.js`, `js/guest-mode.js`,
`analytics/erasure-filter.js`, `analytics/firebase-service.js`,
`js/contribution-types.js`, `js/leaderboard-system.js`,
`analytics/export-seams.js`, `analytics/data-export.js`,
`js/observer-codes.js`, `analytics/research-analytics-export.js`
(needs `ResearchConfig`, `PseudonymisedIds`, `MarsErasure`, `FirebaseService`,
`MARSVET_ContributionTypes`, `MARSVET_exportSeams`) and the page controller
inline, which uses all of them.

`scene-viewer.html` (the AR scene) loads, in order: `js/boot-watchdog.js`, an
inline early block, `js/lang-switch.js`, the three scenario tags, the Firebase
SDK, `firebase-config.js`, `js/ar-session-guard.js`, `js/error-reporting.js`,
`js/ui-dialogs.js`, `js/subjects-registry.js`, `js/custom-scenes.js`,
`js/vocab-popup.js`, `js/vocab.js`, `js/ar-hotspots.js`,
`js/ar-overlay-spec.js` (`AR_SLICE_SPEC`), `js/ar-overlay.js` (`AR_SCENES`,
`AROverlay`), `js/ar-lively.js`, `js/ar-depth.js`, `js/object-pool.js`,
`js/scene-3d.js` (`Scene3D`), `js/option-order.js` (`async`), one `js/ar-scenes/<scene>.js` file per scene (each adds its scene
to `AR_SCENES`, so all of them must come after `js/ar-overlay.js`),
`js/camera-ar-config.js`, `js/camera-mode.js` (`CameraAR`), the analytics
stack in the same order as `index.html` (`js/guest-mode.js`,
`analytics/erasure-filter.js`, `analytics/firebase-service.js`,
`js/pseudonymised-ids.js`, `js/contribution-types.js`,
`analytics/la-module.js`), `js/role-marker.js`, `js/condition-system.js`,
`js/guide-lines.js`, `js/dialogue-system.js`, `js/team-size.js`,
`js/team-composition.js`, `js/decision-text.js`, `js/recorder-seat.js`,
`js/decision-system.js`, `js/narrative-branching.js`,
`js/rashomon-narrative.js`, `js/living-story.js`, `js/collab-scene.js`, the
page controller inline (`goToReport`, `nextLocation`, `backToApp` and the
scene functions) and, last, `js/offline-manager.js`. The runtime is described
in [AR runtime](architecture/05-ar-runtime.md).

Adding a script to a page: put the tag after everything it uses **at load**,
check that the file is in the service worker's precache list
([PWA shell](architecture/08-pwa-offline.md)), and add it to the tables above.

## Related documents

- [`OPERATIONS.md`](OPERATIONS.md) — how to run, test and change the app without breaking the classroom; the engineering conventions and the deliberate product decisions
- [`DEPLOY.md`](DEPLOY.md) — deployment, database resets, account administration
- [`APPCHECK.md`](APPCHECK.md) — App Check setup and its current parked state
- [`AR_SCENE_PLAYBOOK.md`](AR_SCENE_PLAYBOOK.md) — authoring AR scenes
- [`GETTING_STARTED.md`](GETTING_STARTED.md) — install, run the test suites and run the app locally without touching the live project
- [`../CONTRIBUTING.md`](../CONTRIBUTING.md) — maintainer handover: working rules while a study is live, test strategy, erasure pipeline and pull request checklist

## Keeping the document accurate

File paths are cited inline throughout so any statement can be checked
against its source. Where a question depends on live-project state the
repository cannot show — a Firebase Console setting, whether a collection
holds documents in production — it is recorded in
[Known unknowns](architecture/known-unknowns.md) rather than stated as fact.

It is a snapshot, not a live view. When it disagrees with the code, the code
is right; fix the document.
