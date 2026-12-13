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
- No page holds inline script: the Content-Security-Policy in `firebase.json`
  refuses it. Each page's own code is in `js/pages/<page>/`, one file per block
  it used to hold, loaded by a tag where the block stood; the large ones are
  the page's controller (`hub.html`, `scene-viewer.html`). The one exception
  is an import map (`scene-viewer.html`, `test-3d-cooler.html`), which a
  browser takes only inline; the policy lets each in by its hash.
- Right after the watchdog (or first, on a page without it) come
  `js/csp-report.js`, which reports the page's policy violations through
  `js/error-reporting.js`, then `js/event-actions.js` and the page's
  `js/actions/<page>.js`. Markup names its handlers in `data-on-<event>`
  attributes, never `on<event>`: the attribute's text is the key of a function
  with that same body, registered in the page's actions file (or, for markup a
  module writes, at the end of that module). `event-actions.js` comes before
  any element with a `data-on-load` handler.
  `tests/unit/csp-no-inline-code.test.mjs` checks all of it.

What the table columns mean: *Puts on window* is what other files may rely on
(the file's own helpers are left out); *Uses from earlier tags* is what the
file mentions from tags above it, so moving the tag above those is the change
that breaks it. File paths are relative to `ar-app/`.

### `index.html` (the student shell)

| # | Tag | Puts on window | Uses from earlier tags |
|---|---|---|---|
| 1 | `js/boot-watchdog.js` | `MVBootWatchdog` | nothing |
| 2 | `js/csp-report.js` | `MarsvetCspReport`; reports the page's Content-Security-Policy violations | `MarsvetErrorReporting` when it comes (later) |
| 3 | `js/event-actions.js` | `MVActions`; runs the markup's `data-on-<event>` handlers | nothing |
| 4 | `js/actions/index.js` | nothing; registers the handlers of the page's markup | `MVActions` |
| 5 | `js/pages/index/camera-demo-report.js` | nothing; sends a camera-demo tab on to `camera-demo.html`, except one marked for a station's report, for which it writes the demo's consent record and the language | the demo flag in session storage |
| 6 | `js/pages/index/consent-decided.js` | `MARSVET_hasDecidedConsent`; marks the page when consent was already decided | nothing |
| 7 | `js/lang-switch.js` | `MarsvetLangSwitch` | nothing |
| 8-10 | `js/pages/index/me-panel.js`, `js/pages/index/help-request.js`, `js/pages/index/font-scale.js` | the "me" panel (`openMePanel`, `closeMePanel`, `renderMePanel`, `logoutStudent`), `studentRequestHelp`, `setFontScale` | `window.app` and `LoginI18n`, when they exist |
| 11-14 | Firebase SDK (app, app-check, auth, firestore), version 9.22.0 compat | `firebase` | nothing |
| 15 | `firebase-config.js` | `FIREBASE_CONFIG`, `IS_FIREBASE_CONFIGURED`, `MARSVET_initAppCheck`, `MARSVET_doNotTrack`, `MARSVET_isDesignatedAdmin`, `MARSVET_clearStudentState`, `MARSVET_claimDeviceFor`, `MARSVET_clearDemoResidue`; in a demo tab it also writes the tags for `js/demo-storage.js` and `js/demo-mode.js` | `firebase` (**at load**) |
| 16 | `js/pages/index/login-gate.js` (the sign-in gate) | nothing; sends a student with no consent decision to `student-login.html` | `MARSVET_hasDecidedConsent`, `FIREBASE_CONFIG` |
| 17 | `js/error-reporting.js` | `MarsvetErrorReporting` | `MARSVET_doNotTrack` |
| 18 | `js/guest-mode.js` | `MARSVET_isGuestMode` | nothing |
| 19 | `analytics/erasure-filter.js` | `MarsErasure` | nothing |
| 20 | `analytics/firebase-service.js` | `FirebaseService` | `FIREBASE_CONFIG`, `MARSVET_initAppCheck`, `MARSVET_doNotTrack`, `MARSVET_isGuestMode`, `MarsErasure` |
| 21 | `js/pseudonymised-ids.js` | `PseudonymisedIds` | `FirebaseService` |
| 22 | `js/contribution-types.js` | `MARSVET_ContributionTypes` | nothing |
| 23 | `analytics/la-module.js` | `LA`, `LearningAnalytics` | `MARSVET_isGuestMode`, `FirebaseService`, `PseudonymisedIds`, `MARSVET_ContributionTypes` |
| 24 | `js/research-config.js` | `ResearchConfig` | nothing |
| 25-27 | `scenarios-shared.js`, `scenarios-hvac.js`, `scenarios-tourism.js` | `SCENARIOS_DATA`, `CEFR_LEVELS`, `getCEFRVariant`, `getCEFRWordBankTerms`, `isExtensionScenario`, `getScaffoldingWeekForScenario` | the second and third need `SCENARIOS_DATA` from the first (**at load**) |
| 28 | `js/scenario-normalize.js` | `MARSVET_normalizeScenarioShape` | nothing |
| 29 | `js/subjects-registry.js` | `SubjectsRegistry` | nothing |
| 30 | `js/ar-hotspots.js` | `ARHotspots` | `SCENARIOS_DATA` |
| 31 | `js/custom-scenes.js` | `CustomScenes` | nothing |
| 32 | `js/role-marker.js` | `MARSVET_RoleMarker` | nothing |
| 33 | `js/brief-model.js` | `MARSVET_BriefModel` | `MARSVET_RoleMarker` (when present) |
| 34 | `js/briefing-v3.js` | `MarsBriefingV3` | `MARSVET_BriefModel`, `LA` |
| 35 | `js/condition-system.js` | `ConditionSystem` | `FirebaseService`, `LA`, `SCENARIOS_DATA` |
| 36 | `js/answer-match.js` | `MARSVET_AnswerMatch` | nothing |
| 37 | `js/answer-key.js` | `AnswerKey` | `MARSVET_AnswerMatch` |
| 38 | `js/cases-framework.js` | `CASES`, `MARSVETFramework` | `LA`, `ConditionSystem`, `MARSVET_AnswerMatch` |
| 39 | `js/collaboration-ui.js` | `CollabUI` | `ConditionSystem`, `CASES` |
| 40 | `js/narrative-branching.js` | `NarrativeBranch` | `MARSVET_isGuestMode` |
| 41 | `js/decision-text.js` | `MARSVET_DecisionText` | nothing |
| 42 | `js/recorder-seat.js` | `MARSVET_RecorderSeat` | `LA` |
| 43 | `js/decision-system.js` | `decisionSystem`, `DecisionSystem` | `FIREBASE_CONFIG`, `LA`, `ConditionSystem`, `MARSVET_DecisionText`, `MARSVET_RecorderSeat` |
| 44 | `js/rashomon-narrative.js` | `RashomonNarrative` | `MARSVET_isGuestMode`, `PseudonymisedIds`, `LA`, `CASES` |
| 45 | `js/living-story.js` | `LivingStory` | `MARSVET_isGuestMode`, `LA`, `ConditionSystem`, `RashomonNarrative` |
| 46-48 | `js/session-timer.js`, `js/session-lock.js`, `js/phase-timer.js` | `SessionTimer`, `SessionLock`, `PhaseTimer` | `LA`; the lock also uses `FIREBASE_CONFIG` and `MARSVET_initAppCheck` |
| 49-53 | `js/team-composition.js`, `js/team-size.js`, `js/role-rotation.js`, `js/role-compliance.js`, `js/writing-task-timer.js` | `TeamComposition`, `TeamSize`, `RoleRotation`, `RoleCompliance`, `WritingTaskTimer` | `LA` (all but `TeamSize` and `RoleRotation`) |
| 54 | `js/offline-manager.js` | `OfflineManager` | `FirebaseService`, `LA`; `MarsStates` (loaded later, checked when used) |
| 55 | `js/team-manager.js` | `TeamManager` | `FirebaseService`, `PseudonymisedIds` |
| 56-57 | `js/data-erasure.js`, `js/session-join.js` | `DataErasure`, `SessionJoin` | nothing at load |
| 58 | `js/login-i18n.js` | `LoginI18n` | `MarsvetLangSwitch` |
| 59 | `js/camera-ar-config.js` | `CameraARConfig` | nothing |
| 60-61 | `js/session-resume.js`, `js/ms-states.js` | `SessionResume`, `MarsStates` | `LoginI18n` |
| 62-63 | `js/vocab-popup.js`, `js/vocab.js` | `VocabPopup`, `MarsVocab` | `LA` |
| 64-65 | `js/tour.js`, `js/tour-steps.js` | `MarsTour`, `TOUR_STEPS` | nothing at load |
| 66 | `js/ui-dialogs.js` | `mvConfirm`, `mvAlert`, `mvPrompt`, `mvToast`, `mvKeepView` | nothing |
| 67 | `app.js` | `app` (the `MARSVETApp` instance), `ConsentManager`, `i18nT`, `marsvetTeamChannelKey`; sets `window.__marsvetAlive` | everything above; it builds the app when the document is ready |
| 68 | `js/pages/index/loading-notice.js` (loading-too-long bar) | nothing | `window.__marsvetAlive` (set by `app.js`, read later by a timer) |

`app.js` is last on purpose: its constructor starts the shell and reaches for
nearly every global above, each behind a guard, so a module that failed to load
disables its feature and nothing else.

### `hub.html` (the teacher hub)

| # | Tag | Puts on window | Uses from earlier tags |
|---|---|---|---|
| 1 | `js/boot-watchdog.js` | `MVBootWatchdog` | nothing |
| 2 | `js/csp-report.js` | `MarsvetCspReport`; reports the page's Content-Security-Policy violations | `MarsvetErrorReporting` when it comes (later) |
| 3 | `js/event-actions.js` | `MVActions`; runs the markup's `data-on-<event>` handlers | nothing |
| 4 | `js/actions/hub.js` | nothing; registers the handlers of the page's markup | `MVActions` |
| 5 | `vendor/qrcode.min.js` | `QRCode` | nothing |
| 6-9 | Firebase SDK (app, app-check, auth, firestore), 9.22.0 compat | `firebase` | nothing |
| 10 | `firebase-config.js` | the same set as on `index.html` | `firebase` (**at load**) |
| 11 | `js/error-reporting.js` | `MarsvetErrorReporting` | `MARSVET_doNotTrack` |
| 12-13 | `js/lang-switch.js`, `js/i18n-core.js` | `MarsvetLangSwitch`, `MarsI18n` | nothing |
| 14 | `js/hub-i18n.js` | `HubI18n`, `i18nT` | `MarsI18n` |
| 15-16 | `js/camera-ar-config.js`, `js/station-cards.js` | `CameraARConfig`, `StationCards` | nothing |
| 17 | `js/ui-dialogs.js` | `mvConfirm`, `mvAlert`, `mvPrompt`, `mvToast`, `mvKeepView` | nothing |
| 18-19 | `js/subjects-registry.js`, `js/template-block-editor.js` | `SubjectsRegistry`, `TemplateBlockEditor` | `i18nT` |
| 20-23 | `js/ar-hotspots.js`, `js/custom-scenes.js`, `js/scene-library.js`, `js/object-pool.js` | `ARHotspots`, `CustomScenes`, `SceneLibrary`, `ObjectPool` | nothing at load |
| 24 | `js/pages/hub/boot.js` (teacher gate and session bootstrap) | `currentTeacher`, `currentTeacherIsDualRole`, `MARSVET_TEACHER_SCOPE` | `FIREBASE_CONFIG`, `MARSVET_initAppCheck`, `MARSVET_isDesignatedAdmin` |
| 25-26 | `js/pages/hub/research-mode-body.js`, `js/pages/hub/research-mode-help.js` (one line each) | nothing; restore the research-mode switch from local storage | nothing |
| 27-29 | `scenarios-shared.js`, `scenarios-hvac.js`, `scenarios-tourism.js` | as on `index.html` | as on `index.html` |
| 30 | `js/scenario-normalize.js` | `MARSVET_normalizeScenarioShape` | nothing |
| 31-32 | `js/answer-match.js`, `js/answer-key.js` | `MARSVET_AnswerMatch`, `AnswerKey` | `MARSVET_AnswerMatch` |
| 33-34 | `js/decision-text.js`, `js/role-marker.js` | `MARSVET_DecisionText`, `MARSVET_RoleMarker` | nothing |
| 35 | `js/pages/hub/controller.js` (the hub controller, about fifteen thousand lines) | `hubT`, `gotoTab`, `mcV2ShowTab`, `MCStudentRoster`, the print and kit generators (`generatePrintKit`, `generateCaseMats`) and the class, session and grading functions the panels call from their markup | `QRCode`, `firebase` and `FIREBASE_CONFIG`, `currentTeacher`, `i18nT`, `SCENARIOS_DATA`, `SubjectsRegistry`, `CustomScenes`, `mvConfirm` and the other dialogs |
| 36-39 | `js/research-config.js`, `js/pseudonymised-ids.js`, `js/guest-mode.js`, `analytics/erasure-filter.js` | `ResearchConfig`, `PseudonymisedIds`, `MARSVET_isGuestMode`, `MarsErasure` | nothing at load |
| 40-41 | `analytics/export-seams.js`, `js/contribution-types.js` | `MARSVET_exportSeams`, `MARSVET_ContributionTypes` | nothing |
| 42-43 | `js/collab-trend.js`, `js/observer-codes.js` | `MARSVET_CollabTrend`, `MARSVET_ObserverCodes` | nothing |
| 44 | `analytics/data-export.js` | `DataExport`, `DataExportManager`, `MARSVET_downloadDiscontinuityRegister` | `IS_FIREBASE_CONFIGURED`, `currentTeacher`, `MARSVET_exportSeams`, `MarsErasure` |
| 45 | `js/app-state.js` | `AppState` | `PseudonymisedIds` |
| 46 | `analytics/firebase-service.js` | `FirebaseService` | `FIREBASE_CONFIG`, `MARSVET_initAppCheck`, `MARSVET_doNotTrack`, `MARSVET_isGuestMode`, `MarsErasure` |
| 47-48 | `js/leaderboard-system.js`, `js/leaderboard-ui.js` | `LeaderboardSystem`, `LeaderboardUI` | `SCENARIOS_DATA`, `MarsErasure`, `MARSVET_ContributionTypes`, `FirebaseService`; the UI needs `LeaderboardSystem` and `i18nT` |
| 49-50 | `js/team-manager.js`, `js/team-manager-ui.js` | `TeamManager`, `TeamManagerUI` | `i18nT`, `PseudonymisedIds`, `AppState`, `FirebaseService`; the UI also `TeamManager` and `MCStudentRoster` |
| 51 | `js/research-archive.js` | `MARSVET_ResearchArchive` | nothing at load |
| 52-53 | `vendor/lucide.min.js`, then `js/pages/hub/lucide-fallback.js` | `lucide`; the second writes the CDN fallback tag if the vendored copy did not load | nothing |
| 54 | `teacher-dashboard/attention-queue.js` | `AttentionQueue` | `HubI18n`, `currentTeacher`, `MARSVET_TEACHER_SCOPE`, `gotoTab`, `AppState`, `TeamManager`, `MarsErasure`, `MARSVET_CollabTrend` |
| 55 | `js/erasure-requests.js` | `MARSVET_ErasureRequests` | nothing at load |
| 56 | `js/pages/hub/update-notice.js` (update notice) | `dismissUpdate` | nothing |

The hub controller (tag 35) sits before the analytics and team modules
(tags 36-51) and still uses them: it only touches them from event handlers
that run after the page has loaded, so their position after it is safe. Do not
move anything the controller calls **at load** below it.

### Other pages

Pages with only a handful of tags follow the same pattern: watchdog,
`js/csp-report.js`, `js/event-actions.js` and the page's `js/actions/` file,
Firebase SDK, `firebase-config.js`, then their own modules.

| Page | Tags in order (after the watchdog, the CSP reporter, the handlers and the Firebase SDK) |
|---|---|
| `student-login.html` | `js/lang-switch.js`, `firebase-config.js`, `js/error-reporting.js`, `js/login-i18n.js`, `js/session-join.js`, `js/ms-states.js`, then `js/pages/student-login/login.js`, which sets `__marsvetIsNewUser` and drives the sign-in form |
| `teacher-login.html` | `firebase-config.js`, `js/error-reporting.js`, `js/lang-switch.js`, `js/i18n-core.js`, `js/login-i18n.js`, then `js/pages/teacher-login/login.js`, with the sign-in, registration and activation flow |
| `research-questionnaire.html`, `paper-survey.html` | `js/lang-switch.js`, `firebase-config.js`, `js/kiosk-auth.js` (`MARSVET_ensureKioskAuth`), `js/pseudonymised-ids.js`, then the page's own file (`js/pages/<page>/`) or, for the paper survey, `js/paper-kiosk-setup.js` before the SDK and `components/paper-micro-survey.js` after it; the questionnaire ends with `js/offline-manager.js` |
| `camera-demo.html` | `vendor/qrcode.min.js`, the three scenario tags, `js/camera-ar-config.js`, `js/station-cards.js`, `js/camera-demo.js` (no Firebase) |

`student-progress.html` loads, after `firebase-config.js`, the three scenario
tags, `js/ui-dialogs.js`, `analytics/erasure-filter.js`, `js/team-size.js`,
`js/leaderboard-system.js` (needs `SCENARIOS_DATA`, `MarsErasure`, `TeamSize`),
`js/leaderboard-ui.js`, `js/login-i18n.js`, `js/ms-states.js` and, last,
`js/offline-manager.js`, with the page's tab and leaderboard code
(`js/pages/student-progress/`) in between.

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
`MARSVET_TEACHER_SCOPE`) and, last, `js/pages/live-dashboard/start.js`, which
starts `Dashboard`. (The page's code is in `js/pages/live-dashboard/`.)
The `defer` tags run after parsing and keep their order, so `dashboard.js`
reads the scenario catalogue only once the document is ready.

`analytics/teacher-dashboard.html` (the learning-analytics dashboard) loads:
`js/boot-watchdog.js`, `vendor/chart.umd.min.js`, the Firebase SDK,
`firebase-config.js`, `js/pages/analytics-dashboard/gate.js`, which sets `__LA_PUBLIC_DEMO`,
`js/ui-dialogs.js`, `js/lang-switch.js`, `js/i18n-core.js`,
`js/research-config.js`, `js/pseudonymised-ids.js`, `js/guest-mode.js`,
`analytics/erasure-filter.js`, `analytics/firebase-service.js`,
`js/contribution-types.js`, `js/leaderboard-system.js`,
`analytics/export-seams.js`, `analytics/data-export.js`,
`js/observer-codes.js`, `analytics/research-analytics-export.js`
(needs `ResearchConfig`, `PseudonymisedIds`, `MarsErasure`, `FirebaseService`,
`MARSVET_ContributionTypes`, `MARSVET_exportSeams`) and the page controller,
`js/pages/analytics-dashboard/controller.js`, which uses all of them.

`scene-viewer.html` (the AR scene) loads, in order: `js/boot-watchdog.js`,
`js/csp-report.js`, `js/event-actions.js`, `js/actions/scene-viewer.js`, the
import map, `js/pages/scene-viewer/font-scale.js`, `js/lang-switch.js`, the three scenario tags, the Firebase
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
page controller `js/pages/scene-viewer/controller.js` (`goToReport`, `nextLocation`, `backToApp` and the
scene functions) and, last, `js/offline-manager.js`. The runtime is described
in [AR runtime](architecture/05-ar-runtime.md).

Adding a script to a page: put the tag after everything it uses **at load**
(never inline code: the policy refuses it),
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
