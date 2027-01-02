# AR runtime and the scenario catalogue

The AR surface is one page: `ar-app/scene-viewer.html`. Everything below is
about how a student gets there, what it draws, where the tap data goes, and
where the content it draws comes from.

## What "AR" means in the codebase

The camera switch is **on** from 27 November 2026 (owner decision, for the
pilots): a student in an AR class sees each station that has a printed card
through the phone camera, with the overlay laid on the card, and the screen
view below as its automatic fallback; see
[Camera AR mode](#camera-ar-mode-behind-its-switch) below. With the switch off
(as it shipped until then, and as it can be set again) there is no camera, no
marker tracking and no 3D scene graph. The screen view is a **flat SVG
illustration with an animated SVG/DOM overlay on top**, pinch-zoomable, with
numbered tap rings anchored to fixed points of the artwork.

Evidence (switch off):

- `ar-app/vendor/` holds `qrcode.min.js`, the versioned folders of the
  teacher pages' libraries (`chart.js/4.4.1/`, `lucide/0.469.0/`), the Firebase
  SDK, `three/0.160.1/` (the 3D models and the 3D test page) and, for the camera
  mode only, `mindar/1.2.5/` (MindAR image tracking). No A-Frame, AR.js or
  WebXR shim is vendored, nothing is loaded from a CDN (the
  Content-Security-Policy lets none in), and MindAR is never a script tag:
  `js/camera-mode.js` imports it when a station starts the camera, which the
  switch prevents.
- `getUserMedia` appears in one file, `ar-app/js/camera-mode.js`, and only on a
  path the switch gates (`CameraAR.forStation` returns null for every station
  while it is off). `tests/unit/camera-ar-switch.test.mjs` pins both.
- `ar-app/js/ar-overlay.js` opens by saying it opens no camera itself and draws
  on the scene illustration, with `document.createElementNS(SVG)` plus CSS
  transforms; the camera mode passes it a camera frame (`ctx.camera`).
- `ar-app/js/ar-overlay-spec.js` still carries a `meta.buildTarget` of
  "Lightweight web AR (MindAR image tracking + A-Frame)" — that is a
  **design-time aspiration recorded in data, not a description of the runtime**.
  The same file's header explains that the design source it claims to be
  generated from (`design/ar-slice/build-spec.json`) has never existed in the
  repository.

Two vestigial marker code paths survive and are inert on the shipped pages:

- `ar-app/js/ar-hotspots.js` `bindClickHandlers()` / `applyRoleVisibility()` /
  `hideAllHotspotEntities()` query `.hotspot[data-hotspot-id]` and set A-Frame's
  `visible` attribute; `markNodeVisual()` creates `<a-text>` checkmarks. No page
  in `ar-app/` renders `.hotspot` elements or `<a-entity>`, so the functions run
  over an empty NodeList. The live path is `bindDOMClickHandlers()` /
  `applyDOMRoleVisibility()` against `.scene-hotspot[data-hotspot-id]` divs.
- `ar-app/js/dialogue-system.js` `onMarkerDetected(detail)` maps
  `detail.markerId` values `'marker-cooler'` / `'marker-condenser'` to location
  ids. Nothing dispatches a marker-detected event.

The scenario data does carry a `markerId` per location (e.g.
`"markerId": "marker_cooler_01"`), and 4 of 28 location entries carry a `marker`
field. **No runtime code reads either.** The two `markerId` hits outside the
data files are `cases-framework.js trackMarkerInteraction(markerId, ...)` (a
parameter; it has no caller in `ar-app/`) and the dialogue mapping above.

`firebase.json` sends `Permissions-Policy: camera=(), microphone=(), ...`, so
the camera is refused at the header level on every page but the AR page and the
3D test page (`camera=(self)`).

## Entering the AR view

Both entry points live in `ar-app/app.js` and both are plain navigations —
neither opens a camera:

| Function | Bound to | Behaviour |
|---|---|---|
| `openARCameraView()` (app.js ~13581) | `#ar-camera-btn` "AR View" in `ar-app/index.html` | Builds a query string, logs `ar_view_opened`, sets `window.location.href` to `scene-viewer.html?...` |
| `launchARMarkerScanner()` (app.js ~13643) | `.ar-markers-btn` "Markers" inside the `#ar-camera-screen` markup | Same, logs `ar_markers_launched` |

Both begin with a paper-arm self-check (`window.app._isPaperStudent()` →
`_routeToPaperLanding()`).

The URL carries, in order:

```
scene-viewer.html?scenario=<id>&location=<index>&lang=<en|el>&role=<role>&condition=<arm>
```

`condition` is appended only when `window.ConditionSystem.getCondition()` is
truthy.

Leftovers around the entry path: `ar-app/index.html` still contains the
full `#ar-camera-screen` markup (`<video id="ar-camera-feed">`, AR info cards,
AR hotspot layer, vocab/image overlays) and `app.js` keeps
`closeARCameraView()` and a module-level `arCameraStream` — but `arCameraStream`
is only ever read and set to `null`; nothing assigns a stream to it. A comment
in `app.js` near `openARCameraView` records that the "Camera blocked" permission card in
`ms-states.js` is now unreachable because "the AR camera path is
openARCameraView, which navigates to scene-viewer.html".

## `scene-viewer.html` — page structure

~5,650 lines. Head loads, in order:

1. `js/boot-watchdog.js` — first script on the page. Registers a timer that
   still fires while a synchronous `<script>` (the Firebase SDK's, on a slow
   or stalled connection) stalls the parser, and
   paints a "cannot reach Google's servers" panel with a retry. See its header
   for the measurement.
   Then a short script (`js/pages/scene-viewer/font-scale.js`) that applies the student's stored text size
   (`marsvet-font-scale`, `'1'|'1.25'|'1.5'`) to `<html data-font-scale>`,
   read-only, the way index.html applies it (`student-progress.html` loads the same script).
2. `scenarios-shared.js`, `scenarios-hvac.js`, `scenarios-tourism.js`.
3. Firebase compat SDKs (app, app-check, firestore, auth) then
   `firebase-config.js`.
4. `js/ar-session-guard.js`, `js/error-reporting.js`, `js/ui-dialogs.js`,
   `js/subjects-registry.js`, `js/custom-scenes.js`, `js/vocab-popup.js`,
   `js/vocab.js`.
5. `js/ar-hotspots.js`, `js/ar-overlay-spec.js`, `js/ar-overlay.js`.
6. The scene configs `js/ar-scenes/*.js`: 26 for the twelve scenarios and
   training, 2 each for the library's extension scenarios `tourism-x1` and
   `hvac-refrigeration-x1` (each self-registers into `window.AR_SCENES`).
7. Analytics: `js/guest-mode.js`, `analytics/erasure-filter.js`,
   `analytics/firebase-service.js`, `js/pseudonymised-ids.js`,
   `js/contribution-types.js`, `analytics/la-module.js`.
8. Story/decision subsystems: `js/role-marker.js`, `js/condition-system.js`,
   `js/guide-lines.js`, `js/dialogue-system.js`, `js/team-size.js`, `js/team-composition.js`,
   `js/decision-text.js`, `js/recorder-seat.js`, `js/decision-system.js`, `js/narrative-branching.js`,
   `js/rashomon-narrative.js`, `js/living-story.js`, `js/collab-scene.js`.

`ar-app/js/offline-manager.js` loads at the foot (last `<script>` tag on the page).

Notably **not** loaded here: `app.js`, `js/cases-framework.js`,
`js/collaboration-ui.js`, `js/session-timer.js`, `js/session-lock.js`,
`login-i18n.js`, `hub-i18n.js`, `app-styles.css`. The page owns its own `t()` /
`UI_STRINGS` table (EN + EL) and its own inline CSS; the only
external stylesheets are `icons.css` and the Google Fonts sheet.
The inline CSS repeats the student app's root, `html { font-size:
calc(clamp(1rem, 0.94rem + 0.3vw, 1.125rem) * var(--font-scale, 1)) }`, and
the Inspection Findings card is sized in rem, small type written
`max(0.75rem, …)` (the 12 px floor; `tests/unit/learner-text-floor.test.mjs`).
The overlay's on-scene labels (`ar-overlay.js` stylesheet) hold an 11 px
floor.

Body regions (ids as rendered):

- `#back-btn`, `#ar-head-mid`, `#lang-toggle` — header. `#ar-head-mid` holds
  the station line (`#location-badge` and `#obs-count`, "Station 1/2 ·
  Findings 0/3"; once every finding is logged the count is green and a tick
  takes the place of the dot, and the count keeps the room of its widest
  number, `data-room`, so the line keeps its length) over
  `#location-title`; a teammate's share shows over it for a few seconds
  (`#sv-share-chip`, see the Rashomon notes below).
- `#scene-container` → `#scene-image-wrapper` → `#scene-image` plus injected
  `.scene-hotspot` divs and the overlay root; `#zoom-ctrl` inside the container,
  `#zoom-indicator` as a sibling below it.
- `#inspection-findings` — the Inspection Findings band (`#fd-*` ids): no
  header row (`#fd-eyebrow` names it for a screen reader), the guide's slot
  `#cam-guide-dock`, the findings `.fd-main` > `.fd-stack` (centred by
  auto margins, never by `justify-content: safe center`, which Safari does not
  honour), `#fd-report-btn` and the `#fd-report-notes` draft. The band is the
  one scroll (since the owner's phone test of 10 December 2026, seam
  `ONE-LAYER`): the guide's slot, a notice, the findings and the report button
  move together, so nothing slides under the slot. Before, `.fd-main` scrolled
  on its own and on an iPhone the fill-the-gap card went up under the guide's
  chip, or under its opened line. `keepActionInView` scrolls the band in
  whole pieces: its top edge rests at the top or just under the slot, a
  notice, the idle line, the card or the draft (in a card taller than the
  panel, under one of its lines), and `#fd-spare` gives the room when the
  findings end too soon for that. A line the student opens goes to the top,
  whole, the card under it (`onDock`). `.fd-tight`, set when the band
  overflows, takes the Finding Builder's heading from sight (a screen reader
  still hears it) and some spacing, so the fill-the-gap step fits under the
  folded chip.
- Panels: `#ar-info-panel` (Station Info), `#dialogue-container` (a
  character's line) and `#agents-panel` (Characters) are pages under the
  header, as Decide is (owner's phone test of 11 December 2026, seam
  `INFO-PAGES`): each covers the scene, the findings panel and the bar to the
  bottom of the screen, from the header's measured edge (`--sv-head-bottom`,
  `placeDecidePage`), and scrolls by itself, its text in a column of at most
  640 px. The header's ← Back closes an open one first (`goBackSmart`,
  `layerOpen`, `closeLayers`), as does its ×. A character's line opened from
  Characters lies over Characters, and Decide, opened by the team's decision,
  over any of them (it comes after them in the page). `MarsArDialogs` marks
  them `page` and `layer`: labelled regions (`role="region"`, no
  `aria-modal`) that take focus themselves, with no focus trap; while one is
  open the body's other children are `inert` as under Decide (`syncCover`),
  and `#inspection-findings` carries `.has-layer`, which keeps the
  collaboration nudge from being delivered (`quiet`). From 8 December 2026
  (seam `ONE-LAYER`) they opened inside `#inspection-findings`, in its place,
  hiding the findings, the report button, the guide's slot, a camera notice
  and a nudge; until 7 December 2026 (owner's test, seam `READING-LOAD`) they
  floated over the scene, and a character's box could sit over a clue's card
  over the scene. The camera's notice (`.cam-notice--inline`,
  `js/camera-mode.js`) sits at the top of the findings panel. A Vocabulary panel (`#vocab-panel`, the
  station's word list) went on 8 December 2026 (owner's request, seam
  `AR-VOCAB-GONE`): the station page's Words list and the writing page's
  word bank carry the same words.
- `#decision-container` is a page of its own under the header (owner's test
  of 7 Dec 2026, second round, seam `DECIDE-PAGE`): it covers the scene, the
  findings panel and the bar to the bottom of the screen, from the header's
  measured edge (`--sv-head-bottom`, `placeDecidePage`), and scrolls by
  itself. The header's ← Back closes it first (`goBackSmart`), then leaves the
  scene as before. `MarsArDialogs` marks it `page`: a labelled region that
  takes focus itself, with no focus trap, and while it is open the body's
  other children except the header, the DEMO bar, live regions and anything
  fixed above it are `inert` (`syncCover`), so focus and taps cannot land on
  what it covers. It was a card in the middle of the scene, 90 % wide, with a
  "−" that left a pulsing "Decision Pending" button over the bar.
- Characters (`#agents-list`, `showAgents`): the scenario's characters whose
  `stations` name the current location, or every character when a character
  has no `stations`; each card shows the name, the job and the type, no
  description. A tap opens the character's `line` in their own words
  (`presentScenarioCharacterGreeting`; a character without a `line`, as a
  teacher-made scenario may have, says its `keyInfo`, else its description)
  and logs `character_line_opened`. The authored dialogue trees of
  `js/dialogue-system.js` still answer for characters without a `line`.
- `.bottom-controls` — More (`#more-btn`; its `#more-menu` opens Station Info
  and Characters, and closes on a row, a tap elsewhere, Escape or
  another panel opening; while it is open `#inspection-findings` carries
  `.has-menu`, which hides its content in place, so the menu sits over an
  empty space, seam `ONE-LAYER`), the camera (`#fd-cam`, only at eligible stations in demos and opted-in local tests)
  and Decide (`#decide-btn`), which carries a dot while a decision is opened
  and left, said by `#decide-state` to a screen reader, and reads "See answer"
  once the team's answer is in and not yet looked at ("Send answer" where the
  Recorder's seat has passed to this student). Every button is 44 px tall.

Until 7 December 2026 (owner's decision; seam `AR-VIEW-TIDY`) a strip under the
header (`#observation-tracker`) held the instruction, a progress bar, "n / m
observed" and Next/Previous; the findings panel had a header row («Inspection
findings», a dot per clue, the camera button); and the bar was Scenario /
Characters / Info / Vocab / Decide. On a 393 x 696 iPhone page the open card
had 120 px of the panel; it has 190 px now and fits without scrolling.

Everything after the `UI_STRINGS` table is one IIFE.

### Boot sequence

Order, as written:

1. **Paper-arm sync gate** (top of the IIFE). Reads
   `localStorage['marsvet-condition'].condition`; if `PAPER_ASYMMETRIC` or
   `PAPER_SYMMETRIC`, `location.replace('student-progress.html?tab=research&paper=1')`
   and returns. Fails open on a missing/unparseable blob.
2. **Paper-arm authoritative cross-check** (async, best-effort). If
   `localStorage['marsvet-team'].teamId` exists and Firebase is configured, waits
   for `onAuthStateChanged` then reads `teams/{teamId}`; a `PAPER_*` condition
   writes the arm back to `marsvet-condition` (`setBy: 'scene_viewer_authoritative'`)
   and ejects mid-render. No team on the device → nothing to enforce.
3. **URL params** parsed into `scenarioId` (default `'hvac-refrigeration-01'`),
   `startLocation`, `currentLang`, `currentRole` (default `'navigator'`),
   `currentCondition` (default `'AR_ASYM'`).
   - `location` is `parseInt(...)`; only `isFinite && > 0` survives, otherwise 0.
     The upper bound is clamped later in `loadLocation` against the real length.
   - `lang` falls back to `localStorage['marsvet_language']`, then `'en'`.
   - **URL params are not authority.** A stored `marsvet-condition.condition`
     beginning `AR_` overrides `?condition=`; a stored `marsvet-team.role`
     overrides `?role=`. The comment states the reason: `?condition=` could
     otherwise be flipped to see every role's exclusive clues.
4. **Vocabulary** — `initVocabForScene()` fetches `js/vocab-spec.json`
   (`cache: 'force-cache'`) and calls `MarsVocab.init({dict, lang})`. Without it
   `MarsVocab` is inert: no dictionary, no `.vocab-word` click delegate, no
   persisted known/seen marks.
5. `DOMContentLoaded` → `boot()` (and an immediate `boot()` if
   `document.readyState !== 'loading'`), which runs:
   `applyChromeLang()` → `loadScenarioData()` → `armLearningAnalytics()` →
   `loadLocation(startLocation)` → `initObservationTracker()` →
   `initSubsystems()` → `setCalloutDock()` → `overlayCustomScenarios()`.

`armLearningAnalytics()` is deliberately hoisted **before** the first
`loadLocation`, because `ARHotspots.loadLocation` logs
`hotspot_location_start` and `AROverlay` logs `ar_overlay_activated`
synchronously inside it; `LA.logEvent` returns early while `LA.isActive` is
false, and `ar-hotspots`' `rearm` guard suppresses a repeat for the same
location+role, so a late arm loses the entry station permanently. It arms only
when `marsvet-team` yields a `teamName` and a role, and never re-arms for a
scenario already running.

`ConditionSystem.init()` also runs on `DOMContentLoaded`; because
`condition-system.js` is a `<script src>` in the head, its listener is
registered — and therefore runs — before `boot()`.

### `loadScenarioData()`

Resets `currentScenario = null`, then walks **every** key of `SCENARIOS_DATA`
and every `category.scenarios[]` looking for `id === scenarioId`. Not found →
`#location-title` shows `t('scenarioNotFound')`, and `#inspection-findings` and
the header's station line (`.ar-meta`) are hidden (a real dead end, not
half-loaded chrome); the header back button is the way out.

Found → `locations` is a flattened projection, and **the projection is the only
location shape the rest of the page sees**:

```js
{ id, nameI18n: loc.name, name: loc.name?.en || loc.name || 'Location N',
  sceneImage: loc.sceneImage || '', customSceneId: loc.customSceneId || '',
  content: loc.content }
```

### `loadLocation(index)`

1. Clamps to `[0, locations.length-1]` (not modulo — a negative deep link used
   to produce `locations[-1]`).
2. `history.replaceState` keeps `?location=` in step, so refresh/bookmark
   reopens the same station.
3. Scene image: `loc.sceneImage` if present; else if `loc.customSceneId` and
   `window.CustomScenes`, show the placeholder and resolve
   `CustomScenes.getForLocation(scenarioId, loc.id)` asynchronously — registering
   `CustomScenes.toEngineScene(doc)` into `AROverlay` **before** the staleness
   guard, then swapping the image and re-activating if the student is still on
   the same location; else `showPlaceholder()`.
4. Removes old `.scene-hotspot` nodes and rebuilds one `<div class="scene-hotspot">`
   per `loc.content.hotspots[]` entry:
   - `data-hotspot-id = h.id`, `data-scene-viewer = 'true'`,
     `data-label` from `h.label` (object → `[lang] || .en`),
   - `style.left = h.sceneX + '%'`, `style.top = h.sceneY + '%'` (defaults 50);
     on a teacher's picture `placeDot()` takes the place from
     `CustomScenes.toStage(doc)`, once the scene is in (the picture sits whole
     in the 3:2 stage, so a share of it is not a share of the stage),
   - `class += 'style-' + h.visualStyle` when present,
   - `.label-above` when the dot stands below 60% of the stage,
   - `data-idx` = a 1-based counter **over visible hotspots only**; hidden ones
     get `data-idx=''` and `display:none`.
   Visibility comes from `ARHotspots.visibleSubset(hotspots, seatRoles, condition)`
   and nothing else (the page keeps no copy of the rule: without the module no
   hotspot is drawn); `seatRoles` is `seatRolesFor(currentRole)`,
   every role the student's seat holds (`TeamComposition.getCombinedRoles` at
   `TeamSize.capacity()`).
5. `ARHotspots.loadLocation(scenarioId, loc.id || 'loc_N', hotspots, role,
   condition, { resetForGuest, visibilityCondition, seatRoles })`. `resetForGuest` is true only on a genuine
   new-scene entry — the key is `scenarioId::locationId::role`, so a language
   flip (which re-runs `loadLocation`) does not reset a guest's taps.
6. Header title and station line, `syncObservationUIFromState()` (the
   header's findings count), `resetZoom()`.
7. `activateOverlayForLocation(loc, currentLocation)`.
8. `Findings.setScene()`.

### Station navigation and exits

- No Next or Previous in the AR view since 7 December 2026 (owner's
  decision): `← Back` leads to the station page, which moves between stations,
  so each station's role card comes before its scene. Next inside the view
  skipped it, and with it the jigsaw's own piece. `window.nextLocation()`
  stays the page's one station change in place (the browser tests use it).
  **There is no observation gate on moving on** — the gate is on the writing
  submit in `app.js`.
- `goToLocation(index)` on an actual change: `enterSeat()` (a check-in to the
  scenario's `teamSeats` record from the new station, so the Recorder's seat is
  read there; it is first entered at load, after `setTeamContext`),
  `RashomonNarrative.advanceLocation()`,
  then `armTeamShareSync()` (the `teamShares` doc is keyed
  `<teamId>_<scenarioId>_loc<index>`, so the listener must be re-keyed), then
  `closeAllPanels()`, then `loadLocation`.
- Every exit goes through `leaveViewer(url)` = `window.location.replace(url)`,
  not `href`, so the viewer does not stay on the history stack:
  - `goBackSmart()` → `index.html?resume=ar&scenario&location&lang&role`
  - `backToApp()` → `index.html`
  - `goToReport()` → `index.html?resume=ar&scenario&location&lang&role&writing=1`

### Session enforcement on the AR page

`ar-app/js/ar-session-guard.js` exists because scene-viewer is a full
navigation away from `app.js`'s timers and locks. It:

- polls every 5 s (`POLL_MS`) the same persisted windows `index.html` reads —
  `marsvet-live-cache.endMs`, `marsvet-local-session-window`
  (`startTime + durationMs`), and `marsvet-live-session-ended` (age-bounded to
  6 h and outranked by a running live clock). On expiry it paints a
  non-dismissable "Session Complete" overlay and sets
  `window.MARSVET_SESSION_OVER = true`, which `decision-system`'s `_canSubmit`
  and `la-module`'s `logEvent` consult. Where the app has not closed the lesson,
  so that its spent live cache is still there (for two hours), the page then goes
  back to `index.html`, as at a teacher's Lock or End, because the app hands in
  the report that was written and not sent.
- when `marsvet-active-class-session.sessionId` exists and Firebase is
  configured, follows `classSessions/{id}`; state `locked`/`ended` **while the
  clock is still running** → `location.replace('index.html')`. The clock bound
  keeps revision mode (which points at a permanently-`ended` doc) from looping.
- waits for `FirebaseService.isInitialized` (bounded to ~10 s) before attaching,
  so it is never the first Firestore call and cannot lose `enablePersistence`.
- on entry, before la-module and the controller load, checks the lesson's
  scenario: when the live clock is running and
  `marsvet-active-class-session.scenarioId` (same session as the live cache)
  names another scenario than the page's `?scenario=`, it paints a
  "Your class is in another scenario" overlay with a link to the app and sets
  `MARSVET_NOT_THIS_LESSON` (la-module's `startSession` starts nothing, the
  controller checks in to no Recorder seat) and `MARSVET_SESSION_OVER` (no
  answer, suggestion or event). The live `classSessions` doc closes the page
  the same way when it names another scenario. An older scene link never
  passes the picker's `LESSON-SCENARIO-ONLY` rule, so the page asks itself.

Everything here fails open.

## Role and condition: one visibility predicate

`ARHotspots.isVisibleTo(item, role, condition)` in `ar-app/js/ar-hotspots.js`
is the single source of truth for "does a seat holding `role` see `item` under
`condition`", and the whole information-asymmetry manipulation lives in it:

```js
if (!isAsymCondition(condition)) return true;      // symmetric: every item
const rv = item && item.roleVisibility;
if (!Array.isArray(rv) || rv.length === 0) return true;   // everyone's
return (Array.isArray(role) ? role : [role]).some(r => rv.indexOf(r) !== -1);
```

`visibleSubset(hotspots, role, condition)` is the list filter built on it,
which the scene markers and `getObservationState()` use. Every surface asks
the same predicate:

| Surface | Call | Condition value it passes |
|---|---|---|
| Scene-viewer markers, observation count | `visibleSubset(hotspots, seatRoles, visibilityCondition)` | the arm, `CLASS_SHARED`, `PRACTICE_SHARED` (scene-viewer.html) |
| Overlay rings | `ar-overlay.js` `visibleToRole` → `isVisibleTo(h, seat, value)` | the overlay's condition; `AR_ASYM` when none is given; `TOUR_SHARED` for a tour role |
| Briefing (role card or shared brief) | `app.js` `_sharedInformation` → `isVisibleTo({ roleVisibility: [r] }, seat, value)` for every role | `app.js` `_visibilityCondition`: the AR arm, `CLASS_SHARED`, `PRACTICE_SHARED`, else `AR_ASYM` |

Moving a class between the asymmetric and the symmetric condition changes the
value and nothing else. `tests/unit/visibility-predicate.test.mjs` compares the
predicate's decisions with the four separate rules it replaced (the old
`visibleSubset`, the overlay's own `visibleToRole`, the scene viewer's inline
fallback and the briefing's `condition === 'AR_SYMMETRIC'`) over every
scenario, location, hotspot, role, condition and team size: they agree.

`isAsymCondition` is `String(condition).indexOf('_ASYM') !== -1`, so it matches
both the short URL form `AR_ASYM` and the canonical `AR_ASYMMETRIC`, and with it
the two arms of the Same tool study, whose cards are role-divided too.
`isARCondition` is `indexOf('AR_') === 0` (plus explicit long forms).

`role` may also be a list: the roles a student's seat holds. Four roles operate
in every team, so in a team of two or three one student holds a pair
(`TeamComposition.seatsFor`) and sees every hotspot visible to either role of
it; the team as a whole still sees every hotspot. `loadLocation`'s
`opts.seatRoles` stores the list for `visibleForRole()`; the hotspot events keep
`role`, the role picked.

`ar-overlay.js` `visibleToRole(h, role, condition, seatRoles)` keeps no rule
of its own: it hands the predicate the seat (a non-empty `seatRoles`, else the
role) and a condition value, where its two inputs of its own become values: a
missing role, or `role === 'observer'` / `'teacher'`, plays the full tour
(`TOUR_SHARED`), and a missing condition keeps the role-filtered default
(`AR_ASYM`). The scene viewer passes `seatRoles` in the overlay context.

Because the scene-viewer's marker rendering, the overlay's ring set and
`getObservationState()`'s denominator all run through the same filter, the
rendered markers and the required count agree by construction in both arms.

Concrete shape of the jigsaw, from the shipped data (`hvac-refrigeration-01`,
location 0, 5 hotspots):

| Role | Visible clues |
|---|---|
| navigator | temp_display_warning, frost_on_evaporator, defrost_timer_fault |
| narrator | temp_display_warning, frost_on_evaporator, door_propping_evidence |
| recorder | temp_display_warning, frost_on_evaporator, worn_door_gasket |
| critic | temp_display_warning, frost_on_evaporator, worn_door_gasket, defrost_timer_fault |

Across all 26 unique locations, `roleVisibility` array lengths are: 41 hotspots
with 1 role, 56 with 2, 27 with all 4. No hotspot omits the field.

`ConditionSystem` (`ar-app/js/condition-system.js`) only defines
`AR_ASYMMETRIC` and `AR_SYMMETRIC` in `CONDITIONS`; `PAPER_ASYMMETRIC` /
`PAPER_SYMMETRIC` are recognised (`isPaperCondition`) but are not app
experiences. `isAsymmetric()` is a strict equality against `AR_ASYMMETRIC`, so
a device holding only the URL's short `AR_ASYM` (no stored blob) has
`ConditionSystem.currentCondition === null` and `LivingStory.isEnabled()` is
false even though scene-viewer's own `currentCondition.indexOf('ASYM')` test
passes.

## `ar-app/js/ar-hotspots.js` — the observation ledger

IIFE on `window.ARHotspots`. Module state:

```js
STATE = { currentLocationKey, hotspots[], tapped: Map, tapOrder,
          condition, role, locationStartedAt, listeners: Set }
```

Public API: `loadLocation`, `reset`, `obsStore`, `isGuest`,
`getObservationState`, `getTapLog`, `isObservationComplete`, `subscribe`,
`markByIdFromPaperForm`, `isVisibleTo`, `visibleSubset`, `bindDOMClickHandlers`,
`renderSceneIllustration`, `getSceneIdForLocation`, `getRealSceneThumbId`,
`loadScenesSpec`, `_state`.

Key behaviours:

- **Re-arm guard.** `loadLocation` computes `rearm = (same locationKey && same
  role)`. On a re-arm it does **not** re-base `locationStartedAt` (time-to-first-tap
  is measured from it) and does **not** log another `hotspot_location_start`.
  A language flip re-runs `loadLocation` and hits the re-arm path.
- **Persistence.** Key `mvet:tapped:<scenarioId>::<locationId>` in
  `localStorage` (chosen deliberately over `sessionStorage` so a teacher's
  "Reset sandbox" and the consent delete-my-data wipe can reach it). A guest
  gets a clean slate through the per-entry `resetForGuest` wipe instead.
  `isGuestIdentity()` returns false only when
  `marsvet_research_consent.dataCollection === true && !declined && !revoked`
  and `marsvet_guest_mode !== 'true'`.
- **Id remapping on restore.** Stored ids are matched on the trailing `__h<n>`
  suffix when the exact id is gone, because owner-keying rewrote custom scene doc
  ids from `cs__<scenario>__<loc>` to `cs__<uid>__<scenario>__<loc>` and hotspot
  ids derive from the doc id. Unmatchable entries are dropped, not carried, and
  their `order` is excluded from the `tapOrder` high-water mark. Until the server
  has answered with the teacher's stories the viewer passes `keepUnplaced`: the
  page still shows the built-in points then, so an unmatched entry is not counted
  but stays in the bucket for the teacher's own points.
- **Tap = toggle.** A second tap on the same hotspot unmarks it. The logged
  `order` for an unmark is the entry's own original order, not the running
  counter.
- **Completion.** `isObservationComplete()` requires **every role-visible**
  clue, not just `required !== false` ones. An empty visible set returns true —
  which is why `getObservationState()` also exposes `loaded: !!currentLocationKey`,
  so recorders can tell "nothing to observe" from "the module never loaded a
  location".
- **Paper parity.** `markByIdFromPaperForm(id)` returns early under an AR
  condition; under paper it toggles, persists, and emits `hotspot_tap` /
  `hotspot_observation_set` with `source: 'paper_form'`.

`getObservationState()` returns:

```js
{ locationKey, loaded, role, condition,
  total, requiredTotal, markedTotal, markedRequired, complete,
  items: [{ id, label, observationPrompt, visualStyle, required,
            marked, markOrder, tapTimestamp, vocabularyLink, reportFieldKey }] }
```

Note what is **absent**: `expectedDiagnosis` never enters the snapshot. It
reaches analytics only through `logHotspotTap`.

### Scene illustrations (separate concern, same file)

`renderSceneIllustration(host, sceneId|inlineScene, opts)` builds a
`.scene-frame` + `.scene-hotspots` + numbered `.scene-hotspot` buttons block,
either from `ar-app/assets/scenes-spec.json` (6 scenes; 3 per specialisation, 4
hotspots each, artwork in `ar-app/assets/scenes/`) or from an inline scene
object. Its header states the split explicitly: illustration dots are decorative + i18n
labels, the AR hotspots are the load-bearing observation tool; they share the
class because the visual language is the same. Hotspot ids are synthesised as
`<sceneId>__h<n>`.

`getSceneIdForLocation(specialisation, week)` wraps `(week-1) % 3` over a
hardcoded 3-scene order per specialisation. `getRealSceneThumbId(scenarioId)`
is a hardcoded 13-entry map to the location-0 illustration under
`images/scenes/`, returning `null` for registry/custom subjects.

Callers of the renderer are `ar-app/app.js` (`_renderLocationScene`, the
location-intro screen) and `ar-app/hub.html` (Scene Builder preview, fed by
`CustomScenes.toSpecScene`). `_renderLocationScene` renders **only**
teacher-authored custom scenes: when `getSceneIdForLocation` returns a built-in
spec scene it deliberately clears the host and returns, because the built-in
intro screens have always been text-only and drawing the illustration now would
change what the live study sees.

The scenario cards do **not** go through the renderer — `ar-app/app.js`
(the scenario-card renderer) uses `getRealSceneThumbId` / `getSceneIdForLocation` to build a plain
`<img>` thumbnail. `ar-app/student-progress.html` inlines its own copy of
the week→scene mapping (`sceneIdForChapterScenario`) rather than depending on
the AR module.

## `ar-app/js/ar-overlay.js` — the augmentation engine

IIFE on `window.AROverlay`. It **returns immediately with a console
warning if `window.AR_SLICE_SPEC` is absent**, so `js/ar-overlay-spec.js` must
load first.

Public API: `maybeActivate(ctx)`, `deactivate()`, `setLang(lang)`,
`isGated(ctx)`, `registerScene(entry)`, `_sceneFor`, `_seek`, `_play`, `_state`.

From `AR_SLICE_SPEC` it reads exactly three things: `scene.coordinateSpace`
(default 1200×800), `motionParams.directionA` (used as `DIR`, e.g.
`DIR.spotlightDepth`) and `meta.chosenDirection` (logged). The spec's own
`faults[]` / `overlays[]` arrays are **not** read by the engine — fault content
comes from the location's hotspots and the scene config.

### Scene registry and activation

```js
sceneFor(ctx) = AR_SCENES[ctx.scenarioId]?.[ctx.locationIndex]
             || AR_SCENES[ctx.scenarioId]?.[ctx.locationId] || null
```

`scene-viewer.html`'s `activateOverlayForLocation()` always calls:

```js
AROverlay.maybeActivate({
  scenarioId, locationIndex, locationId, role, condition,
  hotspots,            // loc.content.hotspots
  wrapperEl, imgEl, lang,
  suppressCallout: true,   // hide the diagnosis card
  deferMark: true,         // a ring tap focuses; the verdict marks
  onInspect: info => Findings.focus(info),
  onReport: goToReport
});
```

`maybeActivate`:

1. No config → `deactivate()` and return (the location falls back to a plain
   photo with visible `.scene-hotspot` dots).
2. Already active on a *different* scenario/location → `deactivate()` first.
3. Adopts `cfg.targetImg`, `cfg.visuals`, `cfg.coils`, `cfg.keepClear`,
   `cfg.coordinateSpace` (falling back to the spec's).
4. Already active on the *same* scene → re-resolve `deferMark`, `ensureTarget`,
   `tagRingDots`, re-render, return.
5. `buildFaults(ctx.hotspots, ctx.role, ctx.condition)` — keeps only hotspots
   that have a `VISUALS[h.id]` entry **and** pass `visibleToRole` (the
   predicate, `ARHotspots.isVisibleTo`), sorts by
   `VISUALS[id].order`, numbers them `1..n`, assigns `t0 = 6 + i*7`, `t1 = t0+7`.
   **Empty result → return with nothing drawn.**
6. `S.deferMark = ctx.deferMark && S.faults.some(f => f.judge)` — the deferred
   marking mode engages only when the scene authors judgments. All 26 built-in
   configs do; `CustomScenes.toEngineScene` emits none, so teacher-authored
   animations use the legacy "first tap marks" path.
7. `ensureTarget(ctx)` swaps `imgEl.src` to `cfg.targetImg` **only if declared**
   (custom scenes pass `targetImg: null` to keep the teacher's photo).
8. Adds `.arov-on` to the wrapper, `tagRingDots(ctx)` marks only the dots that
   got a ring with `data-arov-ring` (CSS hides those and only those), `build()`
   draws the DOM, a background-tap listener goes on **the wrapper** (the overlay
   root is `pointer-events:none`).
9. Seeds `S.logged` from `ARHotspots.getObservationState()` so restored
   observations show as done without re-firing marks, and — in `deferMark` mode
   — subscribes to `ARHotspots` so a ring greens on the logged **verdict**, not
   on the tap.
10. `fit()`, a `ResizeObserver` on the wrapper and on the labels (their web font
    often arrives after the first layout and changes their width), a window
    `resize` listener, then `logEvent('ar_overlay_activated', {scenario, location, role, faults, hasRoot,
    direction, reduced})`.

`deactivate()` removes the root, the body-parented callout, the wrapper class
and the background listener, disconnects the observer, and clears state.

### Timeline, and why it settles

Constants: `INTRO_END = 6.0`, `PER_FAULT = 7.0`, `REPORT = 4.5`;
`duration = INTRO_END + faults*PER_FAULT + REPORT`.

The full auto-tour does **not** play. `loop()` runs the 6-second scan-in
(corner brackets, sweep line, wash) exactly once, then
latches `S.settled = true; S.introDone = true`, parks the clock at
`duration - REPORT + 0.6`, renders that frame and stops the rAF. From then on
the scene is static: numbered rings pulsing via CSS, no spotlight, no
augmentations. `PER_FAULT` and `REPORT` survive as the coordinates of each
fault's settled window, used when a ring is pinned.

Under `prefers-reduced-motion: reduce` (`S.reduced`) there is no loop at all —
the same settled frame is rendered directly.

### Interaction

- Tapping a ring calls `onHotspotTap(f)`: clears any callout dismissal, toggles
  a **pin** on that fault, and calls `ctx.onInspect({ id, nx, ny, reading,
  observed, expected, judge, note })` where `nx/ny` are the anchor normalised
  against the scene coordinate space. Logs `ar_overlay_hotspot_tap`.
- **Pinned ≠ frozen.** `loop()` holds the tour position but parks a live clock
  inside the pinned fault's settled window (`t0+1.5` .. `t1-0.1`, looping) so
  that fault's own motion keeps playing while every other fault is rendered at
  `t0 - 1` (invisible).
- Tapping empty space (`onBackgroundTap`) un-pins.
- `deferMark: true` — the tap only focuses; the Findings band marks the clue by
  synthesising a `.click()` on the hidden `.scene-hotspot`. With `deferMark`
  false the first tap itself delegates that click once, and it cannot be
  un-logged.
- The end-of-scene affordances (`.arov-cta` "Begin inspection report" and the
  `.arov-collab` share nudge) are gated on `allObserved()` — every fault logged
  — not on elapsed time. With `suppressCallout` true the on-scene CTA is
  suppressed entirely (the Findings band owns that button), and so, since
  8 December 2026, is the collaboration nudge (seam `ONE-LAYER`): it is built
  only when the role's set contains no root-cause fault (`!S.hasRoot`) and the
  host has no findings panel, and in the scene viewer the band's all-done line
  carries its sentence (`findShare`) instead.
- `renderCallout` returns immediately under `suppressCallout`, hiding the
  foot-docked diagnosis card with both `opacity: 0` **and** `visibility: hidden`
  so its close button cannot swallow taps. That card is the only thing that
  would have painted `expectedDiagnosis` on screen.

### Layout passes

`fit()` scales the overlay root to `min(w/SCENE.width, h/SCENE.height)`,
top-aligns it (matching the image's `object-position: top`), then runs five
passes in order: `placeCTA()`, `placeNudge()`, `deconflictTags()`,
`deconflictRings()`, `clearTagsOfRings()`. They score candidate positions
against `faultExtents(f)` (per-primitive content boxes) and the scene's authored
`keepClear` rectangles — background art (device panels, memos, signage) the
passes cannot otherwise see. The last pass moves a label that a ring still
covers to the nearest free place; on a phone, with all of a station's clues
shown, the ring pass alone cannot always keep the two apart. `setLang()` runs
the passes again, since the labels change width.

`scene-viewer.html`'s `setCalloutDock()` publishes the bottom bar's real height
as `--arov-dock-bottom` on `:root`, refreshed on `resize`/`orientationchange`,
so a callout docks over the bar at any size.

### Animation primitives

Eleven, implemented in both `buildFaultVisual()` and `renderFault()`:

`gauge`, `ice`, `timer`, `infil`, `gasket`, `mark`, `thermal`, `electrical`,
`leak`, `vibration`, `airflow`.

Usage across the 30 shipped configs: `mark` ×115, `gauge` ×7, `thermal` ×5,
`electrical` ×4, `leak` ×4, `infil` ×2, `airflow` ×2, `gasket` ×2, `timer` ×1,
`ice` ×1, `vibration` ×1 (144 in total, one per hotspot).

`CustomScenes.ANIM_TYPES` (`ar-app/js/custom-scenes.js`) admits only
`mark`, `thermal`, `electrical`, `leak`, `vibration`, `airflow` to teacher
authoring — `gauge`, `ice`, `timer`, `infil` and `gasket` are excluded. Its
comment calls the excluded set Walk-in-Cooler-specific; `ice` and `timer` do
appear only in `js/ar-scenes/hvac-refrigeration-01_walk_in_cooler.js`, but
`gauge`, `infil` and `gasket` are also used by other HVAC configs.

`setLang(lang)` re-resolves bilingual in-world tags in place (`.arov-tag`
`textContent` from a stored `_i18n` object, `.arov-gauge .chip` via `innerHTML`
because they carry `<br>`), refreshes ring `aria-label`s, the collaboration
nudge, and the callout/guide close-button labels. A ring's `aria-label` is its
number in the findings card's words (`ringName`: "Clue 3", "Στοιχείο 3"),
never its label: the label is the answer the student is there to find, and a
screen reader read it out before the student had looked (user test,
2 December 2026).

## Marker, markerless and bare-scene modes

There is no marker mode. What varies is how much augmentation a station gets:

| Mode | Condition | What the student sees |
|---|---|---|
| **Augmented** | `AR_SCENES[scenarioId][locationIndex\|locationId]` exists and the role has ≥1 hotspot with a matching `visuals` entry | `targetImg` (neutral redraw) swapped in, `.arov-on` set, numbered rings, animated overlays, Findings band fed by `onInspect` |
| **Bare scene** | No scene config, or `buildFaults` returns empty for the role | `loc.sceneImage` as-is, plain `.scene-hotspot` dots (never hidden, since `tagRingDots` tagged nothing), tap → `Findings.focus({id})` via `wireBareHotspots()`; the card degrades to the observation prompt — no reading/observed/expected/judge |
| **Placeholder** | No `sceneImage` and no resolvable `customSceneId` | `showPlaceholder()` — camera glyph, localised location name, `t('photoNotAdded')` |

`imgEl` carries an `onerror` that calls `showPlaceholder()`, so a 404 on the
illustration (or on a `_target.svg` when offline) also lands there.

In the shipped catalogue every one of the 26 unique locations has a scene config,
and in all 26 the config's `visuals` keys are exactly that location's
`content.hotspots[]` ids — no extras, none missing. So bare mode is reached in
practice only by teacher-authored scenarios without animations, or by a role
whose visible set is empty.

## Camera permission and failure paths

- **With the switch off, no camera permission is ever requested.** The one
  `getUserMedia` call (`js/camera-mode.js`) is reached only through a station
  that `CameraAR.forStation` gives a camera frame, and it gives none while
  the switch is off. With the switch on, the camera mode's own failures fall
  back to the screen view; see the next section.
- The failure paths that do exist on `scene-viewer.html`:
  - **Third-party stall** — `js/boot-watchdog.js` (see above).
  - **Scenario not found** — dead-end state described under `loadScenarioData`.
  - **Image load failure** — `showPlaceholder()`.
  - **Firebase absent / offline** — the head comment names the page's
    three Firestore uses and states the viewer "stays fully functional without it
    (offline / unconfigured)": the read-only `customScenarios` overlay,
    `decision-system.js`'s shared `teamDecisions` doc, and the scenario's
    `teamSeats` record (`js/recorder-seat.js`, `enterSeat()`; without
    Firestore the Recorder keeps the seat). `overlayCustomScenarios()`
    and the paper-arm authoritative cross-check both guard on
    `typeof firebase === 'undefined' || !window.IS_FIREBASE_CONFIGURED`;
    `armTeamShareSync()`'s `teamShares` listener guards on `firebase.apps.length`
    instead. All of them, and the session-doc watch, fail open.
  - **Vocabulary spec fetch failure** — caught, `console.warn`, scene continues
    ("the AR content itself is the lesson, vocabulary is an affordance").
  - **Custom-scene register/activate failure** — caught and warned per call site.
  - **Session expired / teacher lock** — `ar-session-guard.js` overlay or
    redirect.
  - **Uncaught errors** — `js/error-reporting.js` is loaded early (just
    after `firebase-config.js` and `ar-session-guard.js`), so `window.onerror`
    and `unhandledrejection` are installed before the scene configs run. It is
    consent-gated internally (silent when `marsvet_guest_mode` is set or consent
    is absent).

## Camera AR mode (behind its switch)

Built on 26 November 2026 behind `CAMERA_AR_ENABLED` in
`ar-app/js/camera-ar-config.js`. It shipped `false` until 27 November 2026, and
ships `true` from then (owner decision, for the pilots, after the phone tests of
the steady view): everything below runs for every AR class at once. Setting it
back to `false` is a one-line pull request and restores the screen view
everywhere. A local test server (127.0.0.1 or localhost only) can run its own
tab with the mode on (`window.MARSVET_CAMERA_AR_TEST = true` or
`sessionStorage['camera-ar-test'] = '1'`) or as if the switch were off (the
same flag `false`, or `'0'`); the live host ignores both. The browser tests use
the second for the screen view: `tests/fixtures.mjs` runs every spec's context
switched off unless the spec sets `cameraSwitch: 'shipped'`, and the camera
mode's own specs launch their own browsers with a fake camera. The ordinary
demo (`demo.html`'s entries, a demo tab not entered through `camera-demo.html`)
keeps the screen view with the switch on too.

**What a student gets with it on.** Every station of a built-in scenario opens
in the camera (`CameraAR.forStation`, asked by `cameraFrameFor` on every
`activateOverlayForLocation`). Teacher-authored scenes (no printed card), a
teacher or observer preview, the demo and paper arms keep the screen view.
Before the browser's own prompt the stage shows one line ("The camera finds the
station card. Tap Allow."). MindAR (`vendor/mindar/1.2.5`, dynamic `import()`)
tracks the printed card's art through the station's compiled target
(`assets/mind/<scenarioId>_<locationId>.mind`), and the overlay is the screen
view's own activation with a camera frame added (`ctx.camera`): the same
hotspots, role, seat roles and condition, so role filtering, condition rules,
the share button and the telemetry are unchanged.

**On the card.** `ar-overlay.js` lays the overlay out in a fixed 600 x 400
frame (`fitCameraFrame`: the frame the screen view has in a 600 px window, with
the readout fonts at their 600 px caps and no letterbox bars), so every ring
sits where it sits there; `camera-mode.js` then maps that frame onto the card
with a CSS `matrix3d` homography from MindAR's pose (`cardTransform`). Rings,
readout tags and gauges ride on the card; a ring is scaled up so it never
drops below its 40 px tap target on screen (`--arov-ring-k`). The report
button (the Findings band's) and the collaboration nudge stay fixed on screen.

**Beats.** `ar-overlay-spec.js` marks the `scan` beat `drivenBy: targetLost`
and the `lock` beat `drivenBy: targetFound`. Until the first lock the overlay
is hidden and the stage shows the scan reticle and the scan caption ("Point at
the station card"); the first `cameraFound()` starts the intro at the lock
beat's `start`; a later loss hides the overlay and shows the scan caption again,
keeping revealed items, logged clues and the pin (unless a clue is open: see
the held view below).

**Seeing the clue on a phone** (owner's phone test, 27 November 2026: tracking
held, but the card filled a third of the screen, a clue's augmentation was a
few millimetres across, and the guide's bubble covered the card):

- *The live card* (owner decision of 27 November 2026, after asking what the
  camera view actually augments: with the focused reveal it showed numbered
  rings and nothing else until a tap, and 114 of the 144 clues' augmentations
  are a bracket box). In the camera frame, once the card is found and the
  scan-in has played, every clue's augmentation plays on the card together,
  each on its own clock (`liveCard`, `liveTime`; the loop keeps running while
  the camera view is up), until a clue is opened; the open clue then shows
  alone, as before. A `mark` clue's scan line waits for its clue to be opened.
- *Readings on the card.* Each clue shows its reading on the card
  (`buildDataTags`: the scene config's `reading`, the value the findings
  panel shows as OBSERVED), and once it is open its expected value too
  (`expected`), so the card carries what the paper cannot. The reading takes
  the place of the clue's own label, on the side of the item away from its
  ring; a gauge or the defrost timer keeps its own readout. Readings keep
  11 px type on screen (`--arov-tag-k`); rings keep their 40 px tap target
  but are drawn at 80% of it (`--arov-ring-vk`) and above the readings.
  The screen view keeps the focused reveal and its labels.
- *Zoom to the clue.* The open (pinned) clue zooms the camera view onto itself:
  `ar-overlay.js` measures each clue's region in the frame (`measureFocus`: its
  `faultExtents`, its ring, its readout chips, in `fitCameraFrame` with the
  transforms lifted) and hands the pinned one out through
  `AROverlay.cameraFocus()`; `camera-mode.js` projects it through the card's
  homography and scales the video and the overlay together (the `.cam-zoom`
  wrapper) so the clue fills about 78% of the view, at most 2.5 times
  (`ZOOM_MAX`), eased with a 0.14 s time constant and following the card, the
  video always covering the view (`zoomTarget`, `zoomPan`). The ring's 40 px
  minimum is taken at the zoomed scale, so rings do not balloon. The zoom
  follows the pin: a second tap on the ring, a tap beside it, the view's
  "Whole card" button (`AROverlay.cameraPin(null)`) close the clue and zoom
  out; the panel's "Next clue" opens its clue on the card too
  (`cameraPin(id)`), so the zoom shows the clue the card asks about. Neither
  `cameraPin` call is a ring tap, so nothing new is logged.
- *The held view (the hold).* Once the camera has found the card, the card
  stays on the screen (owner's request of 28 November 2026: keeping the camera
  on the card the whole time was tiring). When the camera loses it for longer
  than `LOSS_GRACE_MS` (0.9 s; a shorter loss keeps the tracker's last frame
  and changes nothing), the card's own picture (its `targetImg`, `.cam-art`
  under the overlay) takes the video's place, in the card's pinned place and at
  the zoom it had, with its clues and, at a station that has one, the 3D room
  still turning with the phone's tilt. The first time at a station the line
  "The card stays on the screen: you can move the phone." shows for 3.5 s.
  Pointing the camera at the card again shows it live; a turned phone keeps it
  held, in its place on the turned screen, until the card is found again. A
  clue open when the card leaves is held at once. `CameraARConfig.hold()`:
  on unless `HOLD_ENABLED` is off or the address has `?hold=off`, and never
  with `?steady=off` (no pinned place to keep the card in); with it off, a
  lost card goes back to the scan state and only an open clue is held, until
  it is closed. `CameraAR.state()` reports `zoom`, `held` and `hold`;
  `ar_overlay_activated` carries `hold` and the seam `CAMERA-HOLD` records the
  change.
- *The first ring's beacon.* Until the first ring tap at a station, the first
  open ring sends out a wide white beacon (`.arov-hotspot.is-beacon`, camera
  frame only), so a first-time student sees where to tap.
- *The guide in the findings panel.* The guide character's lines
  (`dialogue-system.js`) dock in a slot at the top of the findings panel
  (`#cam-guide-dock`; the scene viewer's guide host returns `{ el, dock: true,
  open: false }`), in the camera view and, since R17, in the screen view too.
  Since 7 December 2026 every line arrives as a one-line chip with the
  speaker's face, flashing once (since 11 December 2026 from inside the
  chip's edge: the ring round its outside went over the card under the slot
  and, the slot scrolled away, showed as a bar at the panel's top), and opens
  only on a tap: one that arrived open
  covered the panel's idle line and the card under it (owner's test). A clue's
  card folds an open line (`guideFold`), and an open line folds again when its
  time is up. The chip is 44 px tall; since 8 December 2026 an opened line
  takes the room it needs in the page's flow and pushes the findings down
  (it opened over the panel, and over Characters: owner's test, seam
  `ONE-LAYER`), and the panel refits when a line opens or folds. Station
  Info, Characters and a character's line cover the slot with the rest of the
  panel (seam `INFO-PAGES`). The concerned nudge of
  `js/collab-scene.js` sits right under the slot (`noticeAfter`, class
  `cs-inline`), never over the scene, and is not delivered while one of those
  pages or the More menu is open (`quiet`). These lines log `guide_line` with `delivery:
  'dock'`, and each opening logs `guide_line_opened`. The overlay's own caption
  over the scene ("Inspect the scene.", then the share-with-your-team line) is
  off in both views (`quietGuide` in the overlay context).
- *Sideways.* On a phone held sideways (landscape, height up to 520 px) the
  scene and the findings panel sit side by side (the page is a grid at that
  size), so the camera view keeps the full height: about 490 x 280 on an 844 x
  390 phone, where the stacked layout left a strip about 100 px tall. The
  screen view has the same layout since 7 December 2026: stacked under the
  strip it had then, its scene was 24 px tall.
- *The steady view* (owner's second phone test, 27 November 2026: the view
  "shaking a lot", enough to cause nausea). Two things shook it. The overlay was
  laid on the newest camera image with the pose of an older frame (the tracker
  takes a few hundredths of a second per frame), so it slid against the card at
  the hand's tremor; and the whole picture moved with the hand, magnified by
  the zoom. `camera-mode.js` now:
  1. *shows each pose's own frame.* MindAR draws every camera frame onto its
     input canvas, tracks it and reports before loading the next one; the
     pose's `onUpdate` copies that canvas (`keepFrame`), and the next screen
     frame shows the copy (`.cam-frame`, stage class `is-synced`) together with
     the pose, so the overlay cannot slide against the picture. The live video
     stays under it (the tracker reads it); a pose that comes without its frame,
     or no pose for 750 ms (`STALL_MS`), puts the live video back.
  2. *pins the card* (owner's third phone test, 27 November 2026: the first
     version, a similarity move inside an 8% margin that gave way at the edge,
     made no visible difference in a real hand). Once the card is found, it
     is drawn in one fixed place, `pinQuad`: its 3:2 art, `PIN_FILL` (94%) of
     the stage's width or height, centred. Each frame, the camera image and
     the pose's frame are warped by a homography (perspective included) from
     the card as the camera sees it onto that place (`updatePin`; CSS
     `matrix3d`, through `shift` for the elements' own boxes), so the card
     stays put however the hand moves, turns or tilts the phone. The overlay
     is laid on the same place, so its transform does not change while the
     card is pinned: rings, readings and effects stand still. Round the card,
     a shade (`.cam-shade`, `PIN_SHADE`, 1) covers the camera image, which
     each pose's small error moves there against the still card (0.9 until
     28 November 2026, when the owner asked for more of the real world in
     the view; 0.5 until 10 December 2026, when the owner's iPhone video
     showed the half-shaded camera image flickering round the card). The
     shade's box sits a pixel inside the card's place, so no hairline of the
     camera image shows along the card's edge. The card glides into place
     when found (`PIN_MS`, 350 ms) and back to the camera image when lost
     (`RELEASE_MS`, 250 ms); the zoom aims at the clue on the pinned card, and
     centres the card when it is smaller than the stage (`zoomPan`).
  3. *takes MindAR's poses raw* (`TRACKER_RAW`): the pin lays each frame by
     its own pose, so a pose that fits its frame closely is what matters.

  Measured on a synthetic trembling hand (a 9 Hz tremor, a 1 Hz and a 0.5 Hz
  sway, a small turn; `renderShakyCardY4m`, whose frames carry a barcode of
  their number), the card's shake on the screen (RMS about its half-second
  average) is under 0.15 px both at the whole card and zoomed in, against
  several px in the camera image, and the overlay's ring stays within 2% of
  the card's width of its item in the frame it is drawn on.
  `CameraAR.state().steady` is `synced`, `live` or `off`, and `.pinned` says
  whether the card is pinned; `?steady=off` (the camera demo's "Steady view:
  Off") keeps the view as it was before, to compare.

The screen view is unchanged by all of the above: `cameraFocus`/`cameraPin`
do nothing without a camera frame, the beacon and the docked guide need one,
and `body.cam-active` is set only while the camera stage is up.

**Fallback to the screen view.** With a short notice and a "Try camera again"
button, for four reasons: `unavailable` (no `getUserMedia`), `denied` (the
permission is refused: `NotAllowedError`, `SecurityError`), `error` (the camera
or MindAR fails to start within 20 s, no WebGL, the target does not load, or
the camera stops; while the browser's own question is on the screen the 20 s
wait for its answer, for two minutes at most), and `no_lock` (the card not found within 10 s of the camera going
live, which here means tracking running on the camera image; only before the
first lock at a station). Every new station entry starts with the camera again.
Each fallback logs `ar_camera_fallback` {scenario, location, role, reason}.

**The cards the camera knows** (owner's request of 11 December 2026). Besides
the station's own card, the camera knows the cards of the scenario's other
stations, and in the camera demo every station's card
(`assets/mind/manifest.json`). The tracker starts on the station's own card
alone, so it locks as fast as before. The other cards load meanwhile and are
joined to it in one MindAR target list, the station's own first: each compiled
file is one MessagePack map holding a list of one card, so the cards' bytes
are put under one list as they are, with nothing decoded (`mergeTargets`).
The tracker then starts again on all of them, on the same video, the next
time the card is not live in the camera (searching, or held on the screen),
and a restart after a turn starts on all of them at once. MindAR tries every
card it knows in each frame of its search until one matches (28 ms for a
frame with one card, 0.79 s with all 30, in a desktop browser), so each frame
tries the station's own card and three of the others in turn
(`SEARCH_OTHERS`, `searchInTurn`). Another station's card is never drawn on:

- in class (and the ordinary demo) the caption names it, "The card in the
  camera is for Station 2. Your team is at Station 1." (`otherCard`), until it leaves the
  view, and the 10-s rule waits while it is in view, then starts again: the
  camera works, the student holds the wrong card;
- in the camera demo, a card seen for 700 ms (`OTHER_DWELL_MS`) opens its
  station ("Opening the station on the card in the camera…", `openingCard`): one of the
  scenario's in the page (`goToLocation`), another scenario's as a new page
  with the address's other settings (`openCardStation` in the scene viewer).
  The browser may ask for the camera again on the new page.

Each sighting logs `ar_camera_other_card` {scenario, location, role,
card_scenario, card_location}. `CameraAR.state()` gives `otherCard` (the card
in view, or null) and `cards` (how many the tracker knows). A stopped tracker's
GPU tensors (each card's tracking picture, about 0.4 MB), which MindAR's own
`dispose` leaves, are freed 3 s after it stops, once its loop cannot reach
them.

**The camera button** (owner's decision of 15 December 2026, superseding
7 December). In class, stations with a printed card open in the camera
when the switch is on. The screen view is the automatic fallback, with
"Try camera again" in the notice. Class tabs have no Camera/Picture button,
ignore any stored choice and no longer log `ar_camera_choice`.

Only the ordinary demo, the camera demo and opted-in local tests offer
"Camera" and "Picture" where `CameraAR.usable` and the overlay's rings
allow it. The choice holds for the tab (`CameraARConfig.setChoice`,
sessionStorage `marsvet-camera-choice`). Without a choice,
`CameraARConfig.wanted()` starts the ordinary demo on the screen and
the camera demo in the camera.
Each press logs `ar_camera_choice` {scenario, location, role, on} and starts a
fresh camera run for the station, logged as a visit of its own. A camera turned
off while the browser still asks for it is stopped the moment it opens. Its
words are the camera mode's own (`toCamera`, `toScreen` in
`js/camera-ar-config.js`).

**A turned phone.** When the phone turns, its camera image swaps its sides
(640 x 480 to 480 x 640). The frame loop sees the new size, drops the pose
and the steady card, and asks the session to restart the tracker
(`session.restart`). With the hold, a card that was pinned or held stays held
in its place on the turned screen; with it off, a held clue is let go. The old
tracker stops at once and the card counts as lost (with the hold off, the
overlay waits and the search shows). The new tracker starts once
the image has held one size for 300 ms (at most 2 s after the turn; a turning
phone reports sizes in between), on the video as it plays: `attachVideo`
does not attach a stream the video already plays, which would reload it.
One restart runs at a time, so two trackers never run together; a turn
reported while a tracker is starting runs the restart once more after it.
`CameraAR.state().restarts` counts them. A turn is never a fallback.

**Phone tests: `?camdebug=1`.** With `camdebug=1` in the station's address,
the camera view shows a small readout, twice a second: the app build the
phone runs (the service worker's cache name), the session state and restarts,
the steady view (`synced`, `live` or `off`) and how often it let the card
move, the tracker's and the screen's rates per second, the video, tracker
input and stage sizes, and the zoom; then the 3D room (`3d`) and where its
picture comes from (`picture`: the camera's, or drawn and why). A student's
address never carries it.

**Printed cards.** The hub's QR section gains "Station cards"
(`ar-app/js/station-cards.js`): one A4 landscape sheet per station with the
target art 230 mm wide, the station number and scenario name in small type in
the margin beside the art, and the teacher footer "Print on matte paper. Do
not laminate." Since 11 December 2026 (owner's request) a class card has no QR
code: in class the student app opens each station for the team and the camera
then finds the card, and the card's code (a link to `scene-viewer.html` at
that station) opened the station on its own, outside the app's way through
the stations. The camera demo's sheets keep theirs (`buildSheets` with the
demo's address for each station).

**The camera demo.** `camera-demo.html` (linked from `demo.html`, owner
decision of 26 November 2026) runs the mode whatever the switch says, for a viva or
a visit: every station with a camera button per role, each station's card full
screen (`?card=<key>`) and as A4 sheets whose QR codes open the station in the
demo (`?station=<key>`; an address with a station that does not exist says so,
over the list of stations). Once a station is open, any other station's card in
the camera opens that station (above). `js/camera-demo.js` makes its tab a demonstration tab
(`marsvet-demo-mode`, so `firebase-config.js` swaps in the in-browser backend
of `js/demo-mode.js`: sample data, nothing saved, no account) and sets
`marsvet-camera-demo`; with both, `CameraARConfig.cameraDemo()` turns the
camera on for that tab only, and `js/demo-storage.js` gives it the `demo-cam:`
namespace. `demo.html` clears the camera flag when it loads, so the ordinary
demo keeps the screen view.

Since the user test of 2 December 2026 the page leads with what the camera
mode is, three numbered steps and one station (HVAC & Refrigeration, Week 1,
station 1, with "Show card" and "Open here"), and says what "Open here" shows
on the device in hand: on a computer the screen view, since the camera mode
needs a phone; on a phone the camera (told apart by the pointer, so the page
never queries the camera itself). Every station,
by subject and week, folds under "All stations"; the research team's settings
(research arm, steady view, lively clues, 3D room, "Start again") fold under
"Advanced options (for the research team)". Both folds ship closed; the
settings work as before. The full-screen card says what to do with it.

**The way back from a demo station.** The scene viewer's exits (Back and the
report button; the bar's Scenario until 7 December 2026) go to the student app
(`index.html`), which the camera demo never sets up: from a station opened in
the demo, Back showed the research consent form. In a camera-demo tab
`leaveViewer()` takes Back instead to `CameraARConfig.demoReturn()`: the view of
`camera-demo.html` the station was opened from, which `js/camera-demo.js`
keeps in sessionStorage `camera-demo-return` (the page, a station's view, or an
anchor such as `#st-<key>`, which opens "All stations" at that row; nothing
else is followed). A head script in `index.html` sends a camera-demo tab back
to the demo page before the consent form can paint. The report button opens
the report (owner's phone test of 11 December 2026: it led back to the demo
page with a note, and the owner wanted the report): `leaveViewer()` marks the
tab (`camera-demo-report`) and goes on to `index.html` with the station, its
role and its language, and the head script lets a marked tab in for that
address only, in the camera demo's own storage, writing the demo's consent
record and the language (`marsvet_research_consent`, `marsvet_language`). The
camera demo is the same demo as the open demo (owner, 12 December 2026: "there
is just demo"): at a station page or its report `js/demo-mode.js` places the
visitor in Team Demo as its fourth member, holding the station's role
(`placeCameraVisitor`), and the class rule holds. The Recorder writes the
report and sends it; in another role the visitor reads that the Recorder is
writing and watches the simulated Recorder fill the form in and send it
(01-student-flow.md, the open demo's student entry). Until then the visitor
was a guest who wrote the report in every role. The writing page shows the
findings logged at the station, as a student's does. Once the report is done
(`proceedAfterWriting`) the tab goes back to the demo page
(`_leaveCameraDemoReport`), with the note `camera-demo-said` when the team's
report was sent: "Report sent. In class, the team goes on to the next
station." Outside a camera-demo tab, a student's included,
`demoReturn()` is null and nothing changes. A link the page opens in a new tab
(Ctrl+click, middle click) is opened by script, so the new tab keeps the demo
flags and never runs as the real app.

**Lively clues (owner's requests of 27 November 2026).** In the camera view the
printed card comes alive: `js/ar-lively.js` draws moving parts over the card
art, lined up with it, from a scene config's `lively` block (AR_SCENE_PLAYBOOK
§5e). Each effect shows what its own clue's label already says, and none links
one clue to another. Every station has one since 28 November 2026 (seam
`LIVELY-ALL`): displays show their readings, a marker pen runs over the lines
of a document a clue is about, the items a clue counts light up one by one,
dashes run round an empty place, water ripples, a dimension line measures a
span, a phone records, what thaws drips, a pin marks a place, liquid or vapour
runs along its line, flakes fall, dots turn where something is still pending,
and the card's own lamps, status lights, fans and clock hands move. Only a
stopped compressor and a bone-dry coil keep just their box, since motion would
contradict them. The first three were these. The condenser unit
(`hvac-refrigeration-01`, location 1): its fan turns, the dial's needle swings
to 22 bar, dust settles on the coil fins, leaves and dirt cling to the intake
grille, the compressor judders and an OVERDUE stamp lands on the service
record. The two Week 0 stations (`week0-ministry-01`, the training scenario):
the checklist's four signature boxes and the watering log's four lines light
up in turn, the BUREAU-TRON's screen blinks its error, dashes run round the
empty plaque frame, the form's five sections light up, a ticket Nº 4 slides
out of the dispenser, a magnifier shows the stamp's engraving, the bell
glints, and the lamps glow. Where they run is `CameraARConfig.lively()`:
`all` in a camera-demo tab (unless the demo's "Lively clues" menu is off,
which adds `?lively=off`) or on a local test server with `?lively=on`;
`students` everywhere else, where only a block with `students: true` runs
(every station since 28 November 2026; the two Week 0 stations from 27
November); `none` with `?lively=off`. Never in the screen view.
`ar_overlay_activated` carries `lively` (true when they ran) and the export
seams `LIVELY-WEEK0` and `LIVELY-ALL` record the change. Opening another station to students changes what the AR classes see:
the owner's decision, with a seam. The overlay drives them (`attach` after it
is built, `fault(f, k)` per clue each frame with the focused reveal's
visibility, `scene()` for the card's own parts); each entrance plays once per
station visit, and under reduced motion every effect holds a still pose.

**The 3D room (owner's request of 27 November 2026: "real 3D augmentation on
the station cards", Week 0 first; every station from 28 November 2026).** On
the pinned card (`pinMode` pinned or
gliding there, and on a held clue) `js/ar-depth.js` draws the card's own art
again as a small lit room in a canvas inside the card's anchor, under the
overlay: the back wall deep inside the card (430 units), the floor running
forward past the card's lower edge (to 200 units in front of the card,
`floorNear`, so what stands at its front stands out of the card), the
furniture standing on it at its own depth, each piece a cut-out of the printed
art with a dark edge and a soft shadow on the wall behind it, and where a card
has a window, the window open onto what lies outside. A card that is a desk
seen from above or a board has no floor: the desk top is the backdrop and the
papers, the cups and the pins stand out of it. Seen straight on it is the
printed card; held still it is
seen from a little above and to the left (the rest view, `REST`), so a still
phone shows the room's depth too (owner's phone test of 27 November 2026: seen
straight on, a still room looked flat). The scene config's `depth` block names
the parts by the art's own section comments (AR_SCENE_PLAYBOOK §5f), so the
art is never changed.
- *The view.* A layer at depth z moves `-z / (D - z)` times the eye's offset,
  as seen through the card's edges (D: the eye's distance); the room's sides
  come into view in the shade. The phone's motion sensors
  (`deviceorientation`, each reading turned into a rotation matrix, so the
  turn between two readings about the device's own axes is the same whatever
  angles the browser reports it in, and then turned to the screen's axes)
  turn the eye from the rest view: a tilt turns the view 2 times as far, at
  most 0.4 rad (and 0.45 rad from straight on), as through a window (the
  phone's right edge going away shows the room from the left); a held tilt
  drifts back to the rest view over about 3 s; an open clue takes the view a
  third of the way (`FRONT_K`), so the zoom shows the clue nearly as printed
  and a tilt still moves it a little. A late reading (a busy page) is still a
  turn; only a leap of more than a radian (the browser re-basing its heading)
  is not. iPhones ask
  once for motion access, from "See in 3D" in the bottom bar (`.cam-3d-btn`,
  before Decide, as a teacher's scene's; on the picture it covered signs and
  clues).
  Chrome 152 and later have the same question, but send the readings without it
  while the site's sensor setting is allowed (the default), so the room reads
  that setting (`navigator.permissions`, `accelerometer`, a name Safari does not
  know) and asks only where it says `prompt`;
  without the sensors or the permission the view holds its rest view, and the
  hint to tilt the phone waits for the sensors' first reading. The tracker's
  angle never turns the view (owner's iPhone video of 10 December 2026: a view
  that followed it swung with its frame-to-frame waver, however smoothed). While
  both report, each sensor axis is checked against the tracker's: only after
  the tracker itself has seen a real turn and the two clearly disagree is the
  axis read mirrored (a browser that reports it so), never on the tracker's
  shake alone.
- *The clues.* `AROverlay.cameraParallax` moves each clue's ring, reading,
  mark and lively effect with the part it marks (HTML parts by the CSS
  `translate` property, SVG parts inside a group of their own), and the
  overlay's layout passes measure without the offsets. A lively effect moves
  piece by piece (`ARLively` `itemNodes`: a marker's line or a count's item,
  else the whole effect by its centre), each with its clue's surface where it
  stands (`clueFactorAt`): a part's or the wall's whole, the floor where each
  piece lies, since a paper lying on the floor recedes with it. A unit test
  keeps every effect on the surface that moves it.
- *A short loss* (a tilt that takes the card's edge out of the camera) keeps
  the room, the pin and the clues for `LOSS_GRACE_MS` (0.9 s); a longer one
  holds the card on the screen with its room, turning with the phone's tilt
  alone (the hold), or with the hold off goes back to the search.
- *A phone moved far* (lowered, with the card kept on the screen) takes the
  view to its largest turn and no further: the phone's summed turn is held
  within `G_MAX`, the turn that reaches `TILT_MAX`, so the view starts back to
  the rest view as soon as the phone stops, and turns back as soon as it does.
- *The live picture* (owner's request of 28 November 2026: the room made of
  the real card). While the camera sees the card, `camera-mode.js` hands the
  room the frame each pose came from and the art-to-frame homography
  (`artToFrame`); the room rectifies the frame onto the card's art on the GPU
  (one WebGL canvas per page, `CAM_K` 0.5 px per scene unit, at most every
  66 ms) and cuts every layer from it: the camera's pixels on the layer's
  surface the camera sees (its shape at rest, less what stands in front of
  it, `cameraSurfaces`), the wall's and the floor's hidden parts filled with
  the camera's colours spread from round them. So the student's own printed
  card pops up into its room, its real ink and light. A card held on the
  screen gets the drawn room back over `FADE_MS`; a phone slower than
  `CAM_CUT_MS` (10 ms, the median of 15 cuts) keeps the drawn room, as does
  one without WebGL or whose GPU context is lost. The rectifier asks for full
  precision where the GPU has it (phones compute `mediump` in half
  precision, a pixel or so off). The print check (`_render`) stays the drawn
  art. `CameraAR.state().depth.cam` reports the fade, the cuts, their cost
  and why the picture stopped (`off`: `'slow'`, `'webgl'`, `'lost'`).
  `ar_camera_time` logs, per visit, the seconds the room was shown (`room_s`)
  and of those the seconds it was cut from the camera's picture
  (`picture_s`, the fade at least half in), the seconds its parts were drawn
  as their 3D models (`models_s`) and the seconds the phone's motion sensors
  turned it (`tilt_s`), from the room's `shown()`; and whether "Tap to see
  in 3D" was tapped on the page by then (`tapped_3d`, `ARDepth.tapped()`,
  seam `MODELS-3D`). The export sums the seconds per station
  (`ar_camera_room_sec`, `ar_camera_picture_sec`, `ar_camera_models_sec`,
  `ar_camera_tilt_sec`) and marks the tap (`ar_camera_tapped_3d`).
  Every phone test costs a merge, so the first one has to show what happened:
  the `?camdebug=1` readout's `picture` line says `camera` or `drawn` and why
  (`held`, `slow`, ...), with the cut's median cost and the cuts so far.
  The students' room is drawn from the card's art (owner's iPhone video of
  10 December 2026: each pose's small error moved the cut picture against the
  card from frame to frame, and wrong poses smeared it dark, so the room
  flickered and shook). The live picture is a phone test's only
  (`CameraARConfig.roomPicture`): `?room=live` cuts it, the slow rule
  applying, and `?room=forced` past the slow rule; the demo's "3D room" menu
  offers "On, from the camera picture".
- *A slow phone* (the room's own drawing slower than 16 ms, the median of its
  last 40 draws) gets the flat card back for the station: the room fades out.
  The page's frame rate is not the test: the card tracker sets it (owner's
  phone test of 27 November 2026: a frame-rate rule took the room away from an
  iPhone that drew it easily). The `?camdebug=1` readout's `3d` line shows the
  draw time; the camera demo passes `camdebug=1` from its own address on to
  the stations it opens.
- *Where it runs.* `CameraARConfig.depth()`: every block in a camera-demo tab
  (the demo's "3D room" menu), for students only blocks with `students: true`
  (all thirty stations since 28 November 2026; the two Week 0 stations the day
  before), none with `?depth=off` or `DEPTH_ENABLED` off. Not with
  `?steady=off` (the room stands on the pinned card). `ar_overlay_activated`
  carries `depth`; the seams `DEPTH-WEEK0` and `DEPTH-ALL` record the
  changes. `CameraAR.state().depth` and the `?camdebug=1` readout's `3d` line
  say what it is doing (its tilt source, the eye's offset, the axes' check).

**Targets.** `node scripts/compile-mind-targets.mjs` compiles one target per
station from its `targetImg` (drawn at 1200 x 800 on white, so a tracked point is
a scene coordinate) and records the art's and the target's SHA-256 and the
feature counts in `ar-app/assets/mind/manifest.json`. Redraw a target SVG and
the unit check `tests/unit/camera-ar-targets.test.mjs` fails until it is
recompiled.

**Permission and privacy.** `firebase.json` sends `camera=(self)` on
`/scene-viewer.html` only and keeps `camera=()` on every other route. Frames stay
in the page (MindAR reads the video element; nothing is stored or uploaded);
with the switch on, the consent screen carries one line saying so.

**Cost when on.** The first station a device opens downloads MindAR (about
2.2 MB) and each station's target (about 0.35 to 0.55 MB); neither is
precached by the service worker, so a camera without a network falls back
with `error`.

## Vendored libraries and which pages load them

`ar-app/vendor/` holds `qrcode.min.js`, the Firebase SDK and one versioned
folder per library, which `scripts/vendor-libs.mjs` copies byte for byte from
the npm packages `scripts/vendor-libs/package.json` pins, with a
`manifest.json` of SHA-384 hashes and the package's licence
(`tests/unit/vendor-libs.test.mjs`). Of the teacher pages' libraries, **none is
loaded by any student-facing AR page**:

| File | Loaded by |
|---|---|
| `vendor/mindar/1.2.5/mindar-image.prod.js` (+ its two chunks) | `js/camera-mode.js`, by dynamic `import()`, only when the switch is on and a station starts the camera |
| `vendor/qrcode.min.js` | `ar-app/hub.html` |
| `vendor/lucide/0.469.0/lucide.min.js` | `ar-app/hub.html`, `ar-app/teacher-dashboard/index.html` |
| `vendor/chart.js/4.4.1/chart.umd.js` | `ar-app/teacher-dashboard/index.html`, `ar-app/analytics/teacher-dashboard.html` |
| `vendor/three/0.160.1/` (three.js and four add-ons) | the import maps of `ar-app/scene-viewer.html` (the stations' 3D models, `js/ar-models.js`, when "See in 3D" is tapped) and `ar-app/test-3d-cooler.html` |

The Lucide and Chart.js tags carry the file's SHA-384 as `integrity`. There
is no CDN fallback: the file ships in the same deploy as the page.

AR module load map (actual `<script src>` tags, not comment mentions):

| Module | Pages |
|---|---|
| `js/ar-hotspots.js` | `hub.html`, `index.html`, `scene-viewer.html` |
| `js/ar-overlay-spec.js`, `js/ar-overlay.js` | `scene-viewer.html` only |
| `js/ar-scenes/*.js` | `scene-viewer.html`; `hub.html`'s printed set loads the chosen scenario's configs (`cmLoadSceneConfigs`) |
| `js/clue-judgement.js` (a clue's judgement for the printed set) | `hub.html`, loaded by the printed set with the configs |
| `js/camera-ar-config.js` (the switch and the camera copy) | `scene-viewer.html`, `index.html`, `hub.html` |
| `js/camera-mode.js` | `scene-viewer.html` only |
| `js/ar-lively.js`, `js/ar-depth.js` (the lively clues and the 3D room: the camera view's, and a teacher's scene in 3D) | `scene-viewer.html` only |
| `js/scene-3d.js` (a teacher's scene in 3D, screen view) | `scene-viewer.html` only |
| `js/object-pool.js` (the Scene Builder's objects; the viewer reads a joined picture with it) | `hub.html`, `scene-viewer.html` |
| `js/station-cards.js` | `hub.html`, `camera-demo.html` |
| `js/ar-session-guard.js` | `scene-viewer.html` only |
| `js/rashomon-narrative.js`, `js/living-story.js` | `index.html`, `scene-viewer.html` |
| `js/collab-scene.js` | `scene-viewer.html` only |
| `js/guide-lines.js`, `js/dialogue-system.js` | `scene-viewer.html` only |
| `js/brief-model.js`, `js/briefing-v3.js` | `index.html` only |
| `js/cases-framework.js` | `index.html` only |
| `scenarios-shared/-hvac/-tourism.js` | `hub.html`, `index.html`, `scene-viewer.html`, `student-progress.html`, `teacher-dashboard/index.html` (deferred) |

`ar-app/hub.html` references `ar-overlay.js` only in comments; it does not load
the engine. Its Scene Builder preview goes through
`ARHotspots.renderSceneIllustration` with an inline scene from
`CustomScenes.toSpecScene`.

## The scenario catalogue

### Files and the build step

`ar-app/scenarios-data.js` (~1.7 MB) is the **canonical, hand-maintained source
of truth** and is **not loaded by any deployed page** (its own header says so;
no `<script src>` anywhere references it). `scripts/build-scenarios.mjs` splits
it into three generated files:

| Output | Size on disk | Content |
|---|---|---|
| `ar-app/scenarios-shared.js` | ~8 KB | Header comments, the CEFR content model's `CEFR_VARIANTS_TEMPLATE` and helpers (`getCEFRVariantsForScenario()`, `getCEFRVariant()`, `getCEFRWordBankTerms()`), and `window.SCENARIOS_DATA = window.SCENARIOS_DATA \|\| {}` |
| `ar-app/scenarios-hvac.js` | ~0.8 MB | `window.SCENARIOS_DATA["hvac-refrigeration"] = { name, scenarios[] }` |
| `ar-app/scenarios-tourism.js` | ~0.9 MB | `window.SCENARIOS_DATA["tourism"] = { name, scenarios[] }` |

The split is **line-marker based, not a parse**. `findSplitPoints()` looks for
lines that literally start with `const SCENARIOS_DATA = {`, `  "hvac-refrigeration":`,
`  "tourism":`, and a line that is exactly `};`. `buildSector()` then requires
the sector's last line to be exactly `  },` or `  }` and throws otherwise. So
the canonical file's indentation and key order are load-bearing.

There is no merge logic beyond "each file assigns its own top-level sector key
onto a shared `window.SCENARIOS_DATA` object". Load order matters only in that
`scenarios-shared.js` must not clobber a populated object — hence the
`|| {}` idiom in all three.

`node scripts/build-scenarios.mjs --check` exits non-zero on drift and runs in
both `.github/workflows/tests.yml` and
`.github/workflows/firebase-deploy.yml` (step "Verify scenarios-data split files are up to date").

The script's header mentions an `ar-viewer.html` that loads "shared + the sector
matching the user's track". **That page does not exist in the repository.**

### Inventory

Two sectors, 13 unique scenarios in the sequence (`week0-ministry-01` is
duplicated under both sector keys with the same id), 26 unique locations, 2
locations per scenario, 132 hotspot entries across all 28 location records.
The figures in the section count the twelve scenarios and training; the
library's extension scenarios (`extension: true`, no `week`) come on top:
today `tourism-x1` in `tourism` (2 locations, 10 hotspots) and
`hvac-refrigeration-x1` in `hvac-refrigeration` (2 locations, 10 hotspots). See
[10-i18n-content.md](10-i18n-content.md) *Extension scenarios*.

| Sector key | `name` | Scenarios |
|---|---|---|
| `hvac-refrigeration` | HVAC & Refrigeration | `week0-ministry-01` (week 0), `hvac-refrigeration-01`..`-06` (weeks 1–6); library: `hvac-refrigeration-x1` |
| `tourism` | Tourism & Hospitality | `week0-ministry-01` (week 0), `tourism-01`..`-06` (weeks 1–6); library: `tourism-x1` |

Decision points per scenario range from 2 to 3.

`loadScenarioData()` breaks on the **first** bucket containing a matching id, so
the duplicated `week0-ministry-01` always resolves to the HVAC copy in the
viewer. The `customScenarios` overlay deliberately replaces the id in **every**
bucket for the same reason.

### Scenario object shape

Field counts below are over the two shipped bundles `scenarios-hvac.js` +
`scenarios-tourism.js`. The **"read by"** column names code that actually
dereferences the field, not merely data that exists.

```
SCENARIOS_DATA
└─ <sectorKey>                      "hvac-refrigeration" | "tourism" | <registry subject id>
   ├─ name          string
   └─ scenarios[]
      ├─ id                string           REQUIRED — the ?scenario= key
      ├─ version, sector, specialization, templateType     strings
      ├─ practice          bool             only week0-ministry-01; app.js _renderTrainingGuide
      ├─ week              number 0..6
      ├─ name              {en,el}
      ├─ description       {en,el}
      ├─ narrativeFlow, targetLevel, estimatedDuration, scaffoldingLevel
      ├─ groupSize         {min,max}
      ├─ languageFocus[]   string[]
      ├─ phases, prerequisite, collaborationSettings, groupSizeAdaptation
      ├─ characters[]      {id,name,role,type,description{en,el},personality{en,el},
      │                     goal{en,el},obstacle{en,el},keyInfo{en,el},avatar,
      │                     line{en,el}?, stations[]?}
      │                     line: what the character says when tapped in the AR
      │                     view, first person, at most 15 words in each language;
      │                     stations: the location ids the character appears at
      │                     (absent: every station). Both from 7 Dec 2026.
      ├─ collaborativeRoles  { navigator|narrator|recorder|critic : {title,titleEl,icon,
      │                        type,requiredGroupSize?,description,descriptionEl,
      │                        responsibilities[],canCombineWith[]} }
      ├─ decisionPoints[]  see below
      └─ locations[]       see below
```

**`locations[]`** (28 records; counts show how many carry the field):

| Field | Present | Read by |
|---|---|---|
| `id` | 28 | `loadScenarioData` (projection), `ARHotspots.loadLocation` key, decision `locationId` match |
| `name` `{en,el}` | 28 | header title, placeholder, Info panel |
| `description` `{en,el}` | 28 | not read on the AR page |
| `sceneImage` | 28 | `loadLocation` → `imgEl.src`; also `hub.html`, `sw.js` precache list |
| `content` | 28 | see below |
| `writingTask` | 28 | `app.js`, `hub.html`, `js/answer-key.js`, `js/writing-task-timer.js`, `js/scenario-normalize.js`, `student-progress.html` — **not** `scene-viewer.html` |
| `keyDiscovery` | 28 | **no reader found anywhere in `ar-app/`** |
| `transitionHook` | 28 | **no reader found anywhere in `ar-app/`** |
| `order` | 26 | not read |
| `type` | 24 | not read |
| `markerId` | 24 | not read (see "What AR means here") |
| `timelineOrder` | 22 | `rashomon-narrative.js` `_getTimelineOrder()` — an array of role names |
| `characterId` | 6 | `scene-viewer` `resolveDialogueCharacter(loc)` |
| `keyInformation` | 0 in built-ins (6 before the 9 Dec 2026 cut) | `app.js` draws its panel only where a location has one, as a teacher's own may |
| `marker` | 4 | not read |
| `vocabulary` | 4 | moved to `content.vocabulary` by `js/scenario-normalize.js` (Template 5–6 HVAC; Greek in `greekTranslation`) |
| `roleSpecificInstructions` | 4 | `app.js`, `js/scenario-normalize.js`, `js/condition-system.js`, `js/brief-model.js` |
| `customSceneId` | 0 in built-ins | `loadLocation` custom-scene branch; written by the hub |

**`location.content`**:

| Field | Present | Read by |
|---|---|---|
| `introduction` `{en,el}` | 28 | `populateInfoPanel` |
| `scenario` `{en,el}` | 28 | `populateInfoPanel` (fallback when no `introduction`), `app.js populateARContent` |
| `hotspots[]` | 28 | the whole AR runtime |
| `arContent[]` | 28 | `populateInfoPanel` cards; `app.js populateARContent`; `cases-framework.getRoleDifferentiatedARContent` |
| `roleExclusiveInfo` `{role:{en,el}}` | 28 | `app.js`, `hub.html`, `brief-model.js`, `condition-system.js` — **not** the AR page |
| `narrativePerspectives` `{role:{...}}` | 28 | `rashomon-narrative.js`, `brief-model.js`, `hub.html` |
| `vocabulary[]` | 24 | not the AR page since 8 Dec 2026 (`app.js` `renderVocabulary`, the station page's Words list, and the writing page's word bank) |
| `roleInstructions` `{role:{en,el}}` | 24 | `app.js`, `condition-system.js`, `brief-model.js` |
| `timelineOrder` | 6 | `rashomon-narrative.js` (checked before `location.timelineOrder`) |

**`content.hotspots[]`** — all 132 entries carry all 12 fields:

| Field | Type | Read by |
|---|---|---|
| `id` | string | everything; must match a `visuals` key for the overlay to animate it |
| `label` | `{en,el}` | dot `data-label`, `ARHotspots` items, overlay callout (not the ring's name) |
| `observationPrompt` | `{en,el}` | `getObservationState().items[].observationPrompt`; the Findings card falls back to it in bare mode |
| `position` | `{x,y,z}` | **not read** by the 2-D runtime (legacy 3-D anchor) |
| `sceneX`, `sceneY` | number, 0–100 | `loadLocation` → `style.left/top` as `%`; for a teacher's scene, percent of the picture, and the dot follows `CustomScenes.toStage` |
| `visualStyle` | `'info'` ×42, `'warning'` ×44, `'alert'` ×40, `'neutral'` ×6 | `.style-<v>` class on the dot; echoed in `getObservationState` (which defaults a missing value to `'neutral'`) |
| `roleVisibility` | role[] | `visibleSubset` / `visibleToRole` |
| `expectedDiagnosis` | `{en,el}` | `logHotspotTap` payload; the overlay callout (suppressed in the viewer); `hub.html` |
| `reportFieldKey` | string | passed through `getObservationState().items[]` |
| `required` | bool | `requiredTotal` / `markedRequired`; **does not** gate completion |
| `vocabularyLink` | string | overlay callout chip, Findings persistence, `hub.html` |

**`decisionPoints[]`** (35 records; the authored schema varies by week, and
`decision-system.js normalizeScenarioDecisionPoints()` folds the variants):

| Field | Present | Note |
|---|---|---|
| `id` | 35 | falls back to `dp<i+1>` |
| `location` | 35 | becomes `locationId`; `getDecisionsForLocation` filters on it |
| `options[]` | 35 | `{id, text\|label {en,el}, consequence\|consequences {en,el}, isOptimal?}` |
| `feedbackByOptionId` | 35 | `{optionId: {en,el}}` — preferred over `option.consequence` |
| `title` | 23 | question-text source (joined with the body when both exist) |
| `description` | 16 | question-text source (body, after `situation`) |
| `trigger`, `situation`, `discussionQuestions` | 11 | `situation` is a question-text source; `trigger` and `discussionQuestions` are not read by `decision-text.js` |
| `requiredConsensus` | 9 | |
| `question` | 8 | question-text source, checked first |
| `correctAnswer` | 8 | option id; marks the point **scored** |
| `explanation` | 8 | |
| `votingEnabled` | 6 | |
| `order`, `name`, `prompt`, `learningFocus` | 4 | `prompt` is the second link in the question-text chain |
| `timeLimit`, `stakeholderApproval` | 3 | |

The question text is resolved by `js/decision-text.js` (`MARSVET_DecisionText.build`),
shared with `hub.html` so the printed set reaches the same sentence.
Normalisation output is `{id, locationId, question, reflection, options[{id, text,
npcResponse, points, isOptimal}]}`; `reflection: true` (no `correctAnswer` and no
`isOptimal`) means open-ended, so no score is shown.

**Vocabulary** lives per-location, never at scenario root:

```js
{ term: "evaporator coils",
  definition: { en: "...", el: "..." },
  example: "…",                 // EN only
  pronunciation: "/ɪˈvæpəreɪtər kɔɪlz/" }
```

The AR page does not show it since 8 December 2026 (seam `AR-VOCAB-GONE`);
until then `populateVocabPanel` read `content.vocabulary` → `location.vocabulary`
→ `loc.content.vocabulary`, and for Template 5–6 HVAC entries fell back to
`entry.greekTranslation` when the language is `el`. A separate global dictionary
lives in `ar-app/js/vocab-spec.json` and drives `MarsVocab` / `VocabPopup`,
which the AR page still loads (`initVocabForScene`).

**Answer keys** are on the writing task, not the AR data:
`location.writingTask.scaffolding.{high,low}` where `high.answers[]` is one
entry per `___` blank in template order, each either `null` or
`{num:{value,tol}, unit, hint{en,el}}` / `{accept:{en:[...],el:[...],also:[...]}, hint}`
(`also`: everyday wordings that only the check takes, see 10-i18n-content.md).
`ar-app/js/answer-key.js` derives the teacher-facing key from the template +
the submitted report — no new data is collected, and it works retroactively.
`docs/OPERATIONS.md` records the accepted trade-off that answer keys ship to the
client.

### Scene config shape (`ar-app/js/ar-scenes/*.js`)

26 files for the twelve scenarios and training, one per unique location,
plus one per extension location (`tourism-x1_tourism_x1_loc1.js`, `…_loc2.js`,
`hvac-refrigeration-x1_pipe_run.js`, `hvac-refrigeration-x1_condensing_unit.js`),
each a self-registering IIFE:

```js
var entry = {
  scenarioId: 'hvac-refrigeration-01',
  locationId: 'walk_in_cooler',
  locationIndex: 0,
  targetImg: 'images/scenes/..._target.svg',   // optional; null keeps the host image
  coordinateSpace: { width, height },          // optional; defaults to SPEC 1200×800
  coils: { x, y },                             // optional connector waypoint
  keepClear: [ { x, y, w, h }, ... ],          // scene-space boxes the placers avoid
  visuals: {
    '<hotspot id>': {
      anim: 'gauge'|'ice'|'timer'|'infil'|'gasket'|'mark'|'thermal'
            |'electrical'|'leak'|'vibration'|'airflow',
      anchor: { x, y },          // scene coordinates
      status: 'danger'|'info'|'beacon'|'success',
      order: 1,                  // inspection sequence; drives ring numbering
      root: true,                // optional — root-cause fault
      ringOff: { x, y },         // optional ring offset from the anchor
      fan: { x, y },             // optional, 'ice' primitive
      art: [[tag, attrs, [children]], ...],          // optional; the item's own look while the clue is open
      readout: { from, to, unit, decimals, chip },   // 'gauge'
      mark: { r, w, h, dx, dy, rotate, text, dir, fall, color, pool },  // primitive-specific; text is {en,el}
      reading:  {en,el},         // Findings band: the value shown
      observed: {en,el},         // Findings band: observed side of the contrast
      expected: {en,el},         // Findings band: expected side
      judge:  { q:{en,el}, opts:[ {label:{en,el}, ok:true}, {label:{en,el}, ok:false, why:{en,el}} ] },
      note:   { term:{en,el}, gloss:{en,el}, pre:{en,el}, post:{en,el}, hint:{en,el},
                options:[ {word:{en,el}, ok:true}, {word:{en,el}, ok:false, why:{en,el}} ] }
    }
  }
};
window.AR_SCENES[entry.scenarioId][entry.locationIndex] = entry;   // and by locationId
```

`buildFaults` reads exactly: `anim, anchor, status, root, fan, ringOff, readout,
mark, reading, observed, expected, judge, note, order`. Everything else in a
fault comes from the hotspot: `label`, `expectedDiagnosis` → `diag`,
`observationPrompt` → `prompt`, `vocabularyLink` → `vocab`.

The printed set reads the configs too. The hub's generator (`generateCaseMats`) loads
the chosen scenario's two configs and `js/clue-judgement.js`, whose
`forClue(scenarioId, locId, hotspotId, lang)` returns what the card asks about
a clue: the observed value as the card shows it (`reading`, else `observed`),
`expected`, the question with its calls and the cloze with its words, in
authored order, with every wrong answer's `why`; `null` when the clue has
neither a `judge` nor a `note`. A config registers itself into
`window.AR_SCENES` and calls nothing else, so the hub needs none of the scene
viewer's modules. The set never prints `expectedDiagnosis`
([02-teacher-flow.md](02-teacher-flow.md)); the scene viewer keeps its own
reading of the configs.

Convention in the shipped configs: one option per `judge` carries `ok: true`
(usually listed first, not always). A wrong call logs nothing and shows that
option's `why` when authored, else a "compare it to the expected value" nudge;
every wrong judgement option in the shipped scenes carries one
([10-i18n-content.md](10-i18n-content.md)). `note` is the ESP language task; its
blank targets vocational English that is *not* printed on the artwork, and
`why` gives the formative gloss for a wrong word.

Artwork: `ar-app/images/scenes/` holds 52 SVGs for the twelve scenarios and
training — 26 illustrations (`<id>.svg`, referenced by `location.sceneImage`)
and 26 neutral redraws (`<id>_target.svg`, referenced by `targetImg`) — plus
the same pair for each extension location (4 for `tourism-x1`, 4 for
`hvac-refrigeration-x1`).

## The Inspection Findings band

`scene-viewer.html` (the "Inspection Findings" block and its `Findings` IIFE), a
closure exposed as `window.Findings` with `{boot, setScene, focus, toPicker}`. It
is the tap-output surface, since the overlay's diagnosis callout is suppressed.

Division of responsibility, as stated in its own header: the band owns the focus
(which clue) and the student's verdicts; `ARHotspots` remains the source of truth
for "observed". A clue becomes observed when a **verdict is logged** — the band
synthesises a `.click()` on the hidden `.scene-hotspot`, and "change" clicks
again to unmark, so markers, dots, progress strip and report gate all read one
state.

- `setScene()` re-keys on `scenarioId::locationIndex::role`. A language flip
  keeps the key, so focus and logged calls survive. On a real change it wipes a
  guest's stored findings and re-hydrates `meta` for restored verdicts straight
  from `AR_SCENES[...][locationIndex].visuals`, so the draft renders on a fresh
  load without a tap.
- `wireBareHotspots()` binds `.scene-hotspot` clicks to `focus({id})` for the
  no-overlay case.
- `focus(info)` calls `LivingStory.noteActivity()` — clue work counts as
  on-task — then stores `{reading, observed, expected, judge, note}` and renders.
  A bare `{id}` never wipes richer meta already captured.
- One card, two steps (`renderJudgment`): the two-option **judgement** first;
  a wrong call shows the option's authored `why` (else the `findNudge`
  fallback) and does **not** log; the correct call stays on the card as a
  compact line (`.fd-logged.is-call`) and opens the **Finding Builder** cloze
  below it (`renderBuild`, labelled by `findBuilder`, the term withheld, the
  gloss as the clue, a three-word bank). Only the correct word logs the
  assembled sentence and marks the clue; a wrong word shows its `why` and
  does **not** log. A `judge` with no `note` logs on the correct call; a
  `note` with no `judge` starts at the cloze. "change" re-opens both steps.
  Every answer emits `finding_attempt {step, choice, correct}`; focus moves to
  the control that continues from the answer when it was on the card.
- Persistence: `localStorage['marsvet:findings:<scenarioId>::<locationIndex>::<role>']`
  (through `ARHotspots.obsStore()`), shaped
  `{scenario, location, role, updatedAt, findings: { <id>: {verdict, text, label,
  anomaly, question, vocab, reading, observed, expected} } }`. **The diagnosis is
  never stored.**
- The report CTA `#fd-report-btn` is `display:none; pointer-events:none` until
  `.fd-report.ready`. `ready = snap.complete && snap.total > 0`; on the idle
  picker that alone sets the class, on a focused clue it also requires that clue
  to be judged, so the CTA never floats over an unanswered finding. It calls
  `goToReport()`.
- `ar-app/app.js` `renderSceneObservations()` reads that same key and lists the
  logged finding sentences on the report screen as a read-only reference — it
  deliberately does **not** prefill the measured answer fields, because the
  writing task measures whether the student integrates observations.

## Story layers on the AR page

### `ar-app/js/rashomon-narrative.js`

`class RashomonNarrative`, instance on `window.RashomonNarrative`.
Each role sees the same location from a different witness and a different point
in time; only sharing all perspectives reconstructs the story.

- `init(scenarioData, currentRole, currentLocationIndex, {teamId, teamSize,
  sessionNumber})`. `_allRoles` is all four roles at every team size: four
  roles operate in every team, and a paired seat (team of two or three) shares
  both of its roles. The viewer passes `TeamSize.forGating(null, teamId)`; without
  a passed size the class falls back to `window.app._getTeamSize()` — which does
  not exist on the AR page.
- `_loadPerspectives()` reads `location.content.narrativePerspectives` first,
  then `location.narrativePerspectives`. Per-role fields consumed by
  `getCurrentPerspective`: `timeframe`, `witness`, `scene`, `keyDetail`,
  `emotionalTone`, `arVisuals`. The station page (`js/brief-model.js`,
  which reads the location itself) shows the first four: the clock, the
  who and scene line and the key detail. `emotionalTone` and `arVisuals`
  stay authoring data and are not drawn (seam `BRIEF-V3`).
- `_getTimelineOrder()` reads `content.timelineOrder` then `location.timelineOrder`,
  defaulting to `['navigator','narrator','recorder','critic']`.
- `markPerspectiveShared(role, method)` is **not called from scene-viewer** —
  the share button lives in the `app.js` shell. On the AR page the module is
  fed by `applyRemoteShare(role, method, timestamp)` from the `teamShares`
  listener, which fires the same `perspective-shared` and
  `rashomon-completeness-changed` events but records no research data (the
  sharing device already logged it). The remote `perspective-shared` names
  the role and carries no timeframe or key detail. The page presents it
  itself (the guide context's `onShare`, R17): a teammate's share is a chip
  over the station's name in the header for 5 s ("The Narrator shared their
  piece (2 of 4)"), the student's own share nothing. Since 7 December 2026
  only a share that arrives while the student is in the AR view shows the
  chip: the record as it stands on arrival (the first snapshot, and up to the
  server's first answer where the device's cache answered first, hence
  `includeMetadataChanges`) is applied as a replay (`shareReplaying`). The
  station page showed those shares, and on entry the chip announced them as
  news (owner's test).
- Guest mode (`ConsentManager.isGuestMode()`, falling back to
  `window.MARSVET_isGuestMode()` because `app.js` is absent here) updates the map
  and fires UI events but writes no sharing history.
- A durable duplicate-share guard lives in
  `localStorage['marsvet-rashomon-shared']`, scoped to scenario **and** week; a
  ledger from another scenario/week is discarded on read.

`armTeamShareSync()` in `scene-viewer.html` subscribes to
`teamShares/<teamId>_<scenarioId>_loc<index>` and replays every
`shares[role]` entry through `applyRemoteShare`. It is torn down and re-keyed on
every station change.

### `ar-app/js/living-story.js`

`class LivingStory` on `window.LivingStory`. Both `init()` and `startSession()`
open with `if (!this.isEnabled()) return;`, and `isEnabled()` is
`window.ConditionSystem && window.ConditionSystem.isAsymmetric()` — a strict
equality with `AR_ASYMMETRIC`. `scene-viewer.html` additionally gates the call
on `currentCondition.indexOf('ASYM') !== -1`.

Health is computed from **two** signals only:

```
overall = infoSharingProgress * 0.70 + timeOnTask * 0.30
```

`infoSharingProgress` is `RashomonNarrative.getStoryCompleteness().percentage`.
`timeOnTask` decays from 100 (activity within 30 s) through a linear ramp to 30
over a 2-minute idle threshold, then asymptotically toward 10. The class comment
records that the former `participationBalance` / `negotiationActivity` /
`integrationQuality` metrics were removed because they were driven by events
never dispatched and `CASES.*` methods that never existed.

Activity is refreshed by `noteActivity()` and by listeners on `decision-made`,
`decision-vote-recorded`, `decision-triggered`, `dialogue-option-selected`,
`rashomon-location-changed`, `rashomon-completeness-changed` (bound on both
`document` and `window`). `Findings.focus()` calls `noteActivity()` directly.

`startSession()` also refuses the Week-0 training scenario
(`ConditionSystem.isPracticeScenario`), ending any session still running: the
training scenario is identical across conditions. Every recompute (the 30 s
tick and the immediate one a share triggers) dispatches `living-story-health`
`{scenarioId, health, breakdown, trend}`.

### `ar-app/js/collab-scene.js` — the collaboration-reactive scene

Armed by `scene-viewer.html` right after `LivingStory.startSession` (inside
the same `ASYM` gate, with `LivingStory.setLanguage(currentLang)` first), and
acting only while `LivingStory.isEnabled()` and `isActive()`. It draws one
`.cs-layer` inside `#scene-image-wrapper` (so it zooms and pans with the art),
`z-index: 5`, `pointer-events: none` — under the `.scene-hotspot` dots (10) and
`.arov-root` (20), so required hotspots and rings are never hidden or blocked.
`CollabScene.sceneState(score)` maps the score:

| Score | Fog opacity | Density | Decorative layers shown |
|---|---|---|---|
| ≥ 75 | 0 | `rich` | glow, motes, sheen |
| 60–74 | 0 | `normal` | glow |
| < 60 | `(60 − score) / 60 × 0.5` (0.5 at 0) | `sparse` | none |

The fog drifts slowly; under `prefers-reduced-motion` (and the `.cs-reduced`
class) it is a static layer with no animation and no transition. A
`living-story-nudge` is shown as a small `role="status"` notice in
`#scene-container` (titled by the NPC mood, EN/EL, dismissible, gone after
9 s, at most one per 90 s) and acknowledged with `delivered = true`, so
LivingStory logs `living_story_nudge` only for a nudge on screen. Each change
of density or of the fog in tenths logs `collab_scene_state`.

The nudge and the guide character are one voice (`window.GuideVoice` in
`js/guide-lines.js`): a nudge is held back (not acknowledged) while a guide
line or an open dialogue is on screen, inside the 90 s cooldown a mood line or
an intervention started, and on a tick whose intervention is due
(`LivingStory.interventionDue`); a nudge shown claims the voice for its 9 s.

### The guide character — `js/guide-lines.js` + `js/dialogue-system.js`

`loadLocation` ends with `armGuide(loc)`: `dialogueSystem.setGuideContext`
gets the scenario, the station, its characters, the roles the student holds
(`TeamComposition.getCombinedRoles`), whether the view is shared (no `_ASYM`
in `visibilityCondition`: symmetric arm, Shared-information class, training)
and the phases; a fresh station entry (not a language redraw) schedules the
role prompt 1.2 s later. `Findings.focus` fires `showHint('hotspot:<id>')`
for a newly opened clue; `decision-triggered` fires `showHint('decision:<id>')`.
Hints and role prompts work in every AR arm; mood lines (`living-story-health`
with a changed level) only while LivingStory runs, never in the writing phase,
never over an open decision card. The bubble sits at the top-left of
`#scene-container` (`z-index: 45`, `pointer-events: none` except its dismiss
button), or inline at the top of `.decision-body` while a decision is open,
and leaves after 7-15 s. The intervention below 20 keeps the dialogue panel,
in the scenario's own character's voice.

`_periodicUpdate()` runs every 30 s, pushes to `_healthHistory` **and** logs
`living_story_health` via `LA.logEvent` — the in-memory arrays are only read by
`exportData()`, which has no caller.

### `ar-app/js/cases-framework.js`

`class MARSVETFramework`, instantiated as `window.MARSVET` with
`window.CASES` as a backward-compatible alias. **It is not loaded on
`scene-viewer.html`** — the only `<script src>` for it in the repository is
`ar-app/index.html`. (`analytics/teacher-dashboard.html` names the module
in a comment about the `cases_info_sharing` event; it does not load it.)

Its AR-relevant surface, used from `app.js`'s in-shell AR screen:

- `getRoleDifferentiatedARContent(arContent, role, locationIndex)` — tags each
  `arContent` entry with `rolePriority`/`roleEmphasis` from a hardcoded
  `arLayerPriority` list per role, substitutes `obj.roleSpecific[role]` when
  present, appends synthesised overlays, sorts priority first, and calls
  `trackExclusiveInfoViewed(role, locationIndex, 'ar_content')`.
- `generateRoleSpecificOverlays(...)` fabricates one `role_overlay` card per
  `info_panel` per role, with **hardcoded bilingual text** (Navigator note,
  Customer Quote, Document the Value, Quality Check) — the card text is in the
  module, not in the scenario data.
- Tracking: `trackExclusiveInfoViewed`, `trackInfoSharing`,
  `trackCollaborativeContribution`, `trackNegotiationEvent`,
  `trackDecisionVoting`, `trackLocationMovement`, `trackMarkerInteraction`,
  `recordLocationDwellTime`, `analyzeProgressionPattern`,
  `calculateInterdependenceScore`, `calculateTurnTakingBalance`,
  `exportResearchData`.
- Writing-task grading: `setRequiredInfoElements`, `gradeAnswerBlank`,
  `validateInfoIntegration`, `getKeyTermsForElement`.

The AR observation events described below do **not** pass through `cases-framework.js`.

## AR interaction → lesson state and analytics

Three stores and one event stream.

**Per-tap, in memory and localStorage**

| Store | Key | Writer | Reader |
|---|---|---|---|
| Tap ledger | `mvet:tapped:<scenarioId>::<locationId>` | `ar-hotspots.js persistTappedToStorage` | `restoreTappedFromStorage` on re-entry; `app.js` writing gate via `getObservationState()` |
| Findings | `marsvet:findings:<scenarioId>::<locationIndex>::<role>` | `scene-viewer.html Findings.persistVerdicts` | `Findings.loadVerdicts`, `app.js renderSceneObservations` |
| Rashomon share ledger | `marsvet-rashomon-shared` | `rashomon-narrative.js _recordPersistedShare` | its own duplicate guard |

**Subscribers.** `ARHotspots.subscribe(cb)` is used three times: the
header's findings count (`renderObservationState`; a strip of its own under
the header until 7 December 2026), the Findings band
(re-render on every change), and — in `deferMark` mode — `ar-overlay.js`, which
mirrors `items[].marked` into `S.logged` so a ring greens on the verdict.
`app.js` subscribes too, for the writing task's checklist panel.

**Gate.** `app.js submitWritingTask()` blocks a manual submit when
`snap.total > 0 && !snap.complete`, logs `hotspot_submission_blocked`, and shows
a localised "N observation(s) remaining" alert. The whole block is guarded on
`!isAutoSubmit`, so a timer-driven auto-submit skips both the gate and that event;
the incomplete state still reaches the data through
`logHotspotsAtSubmission`'s `complete` / `markedTotal` fields, which also carry
`isAutoSubmit`. That call is the join row tying written output to the observation
set, and it is itself gated on `snap.loaded` so a page that never called
`loadLocation` writes no row at all.

**Events.** All go through `window.LA.logEvent` (`analytics/la-module.js`),
which writes to `localStorage` synchronously (so an event survives the unload
when `app.js` fires it immediately before navigating to the viewer) and then
calls `FirebaseService.saveEvent(event)`, flagging `event._synced` only on a
confirmed write so a failure is retried from the offline queue. `logEvent`
returns early when `LA.isActive` is false (guest / no consent / no session),
when `window.MARSVET_SESSION_OVER === true` (set by `ar-session-guard.js`), or
when no spec-format participant id can be minted. `analytics/erasure-filter.js`
is a **read-side** guard — `FirebaseService._visibleDocs` runs every
sessions/events snapshot through `MarsErasure.keep()` and drops E2E probe rows,
failing closed — so it filters withdrawn learners out of dashboards and exports
rather than gating the write.

| Event | Emitted by | Payload highlights |
|---|---|---|
| `ar_view_opened` | `app.js openARCameraView` | `scenarioId`, `locationIndex` |
| `ar_markers_launched` | `app.js launchARMarkerScanner` | same |
| `hotspot_location_start` | `ar-hotspots.js loadLocation` (skipped on re-arm) | `locationKey`, `hotspotCount`, `role`, `condition` — the observation-completion denominator |
| `hotspot_tap` | `ar-hotspots.js handleTap` / `markByIdFromPaperForm` | `locationKey`, `hotspotId`, `marked`, `order`, `role`, `condition`, `expectedDiagnosis`, `source: 'ar_tap'\|'paper_form'` |
| `hotspot_observation_set` | both paths, on the tap that completes the set | `totalTapped`, `durationMs`, `role`, `condition` |
| `hotspot_submission_blocked` | `app.js` writing gate | `markedTotal`, `markedRequired`, `requiredTotal` |
| `hotspot_submission_snapshot` | `app.js` at submission | plus `wordCount`, `tapSequence`, `isAutoSubmit`, `complete` |
| `ar_overlay_activated` | `ar-overlay.js maybeActivate` | `scenario`, `location`, `role`, `faults`, `hasRoot`, `direction`, `reduced`, `view` (`camera` / `screen`: the view the station opened in; a fallback logs a second activation with `screen`; rows without it predate it and were all `screen`) |
| `ar_overlay_fault_revealed` | `ar-overlay.js render` | `faultId`, `order` |
| `ar_overlay_hotspot_tap` | `ar-overlay.js onHotspotTap` | `faultId`, `pinned` |
| `ar_overlay_cta` | `ar-overlay.js onReport` | — |
| `language_changed` | `scene-viewer.html toggleLanguage` (`surface: 'scene'`); the student shell's toggle logs the same event from `app.js setLanguage` (`surface: 'app'`, plus `screen`) | `from`, `to`, `surface`, `scenario`, `location`, `role`, `condition` |
| `finding_attempt` | `scene-viewer.html` Findings `logAttempt` | `locationKey`, `hotspotId`, `step: 'judgement'\|'cloze'`, `choice`, `correct`, `scenario`, `location`, `role`, `condition` |
| `decision_vote` | `js/decision-system.js` | carries `locationIndex`, set by the viewer. `decision_recorder_gate_unlocked` came from here until 7 Dec 2026 and is no longer logged |
| `recorder_seat_handover` | `js/recorder-seat.js`, on the heir's device, once per station (from 7 December 2026, seam `RECORDER-SEAT`) | `scenario_id`, `location_index`, `to_role`, `reason` (`silent`: the Recorder's phone stopped checking in; `absent`: no Recorder checked in), `quiet_seconds` |
| `rashomon_sharing` | `js/rashomon-narrative.js` | `sharing_order`, `sharing_method`, `story_completeness` |
| `living_story_health` | `js/living-story.js` every 30 s | `overall`, `breakdown`, `trend` |
| `collab_scene_state` | `js/collab-scene.js` on a scene change | `scenario_id`, `location_index`, `health`, `density`, `fog`, `previous_density`, `previous_fog` |
| `guide_line` | `js/dialogue-system.js` for each guide line shown | `kind` (`hint` / `role_prompt` / `mood`), `level`, `trigger` (`hotspot:<id>`, `decision:<id>`, `location_entry`, `health`, `intervention`), `scenario_id`, `location_id`, `location_index`, `speaker`, `role`, `delivery` (`bubble` / `inline` / `dialogue`, and `dock` in the findings panel's slot; a docked line arrives folded since 7 December 2026), `health`, `generic` |
| `guide_line_opened` | `js/dialogue-system.js` for each tap that opens a docked line (from 7 December 2026, seam `AR-VIEW-TIDY`) | `kind`, `level`, `trigger`, `scenario_id`, `location_id`, `location_index`, `speaker`, `role` (as `guide_line` logged the line), `opening` (1 for the line's first), `seconds_after_shown` |
| `character_line_opened` | `scene-viewer.html` `presentScenarioCharacterGreeting`, for each tap on a character in Characters (from 7 December 2026, seam `READING-LOAD`) | `scenario_id`, `location_id`, `location_index`, `character_id`, `character_type`, `authored_line` (true when the character has a `line`; false when its `keyInfo` or description was said) |

The header comment on the `logHotspot*` block states the design intent plainly:
`source='paper_form'` makes the paper arm's observation set comparable while tap
geometry is absent, and that contrast is the quantitative operationalisation of
AR vs PAPER.

## Teacher-authored scenes

Two Firestore collections feed the runtime:

- **`customScenarios`** — a whole scenario document in the built-in schema.
  `overlayCustomScenarios()` in `scene-viewer.html` queries
  `where('ownerUid','==', <teacherUid from marsvet-active-class-session>)` and
  **replaces every bucket copy** of a matching `custom.id`; unmatched documents
  with a `specialization` are appended (creating the sector bucket from
  `SubjectsRegistry` if needed). No class link → no overlay, and built-ins stay
  pristine. `boot()` re-runs `loadScenarioData()` afterwards and re-inits
  subsystems when the overlay actually replaced the open scenario.
- **`customScenes`** — the Scene Builder's per-location photo + hotspots,
  resolved lazily by `CustomScenes.getForLocation(scenarioId, locationId)` with
  an owner-keyed doc id `cs__<uid>__<scenario>__<loc>` and a legacy fallback.
  A point's `x` and `y` are percent of the picture on every surface: the
  builder, the station page, the AR view, the effects and the printed set.
  Older scenes held percent of the builder's frame; `onPicture(doc)` turns them
  into the same on every read.

`ar-app/js/custom-scenes.js` supplies four converters:

| Converter | Produces |
|---|---|
| `toSpecScene(doc)` | the inline `{id, path, shape, title, caption, hotspots[{n,x,y,label}]}` shape `renderSceneIllustration` consumes — so the builder preview and the student app use one renderer; `shape` is the picture's width over its height, which the frame takes |
| `toStage(doc)` | `{ <docId>__h<n>: {x, y} }`, percent of the AR view's 3:2 stage |
| `toScenarioHotspots(doc)` | built-in-schema `content.hotspots[]` (`id: <docId>__h<n>`, `observationPrompt` from `h.observation`, `visualStyle: 'warning'`, `required: true`, `roleVisibility` from `h.roles` or all four, `expectedDiagnosis` from `h.keyDetail`, `reportFieldKey: null`); written into the `customScenarios` doc at publish |
| `toEngineScene(doc)` | an `AR_SCENES` entry — **only if** some hotspot carries an `anim.type` in `ANIM_TYPES = ['mark','thermal','electrical','leak','vibration','airflow']`. `targetImg: null` (keep the photo), `coordinateSpace` = the image's natural `imageW/imageH`, anchors converted from percentages, default reticle radius `max(28, min(W,H)*0.08)`, `status` constrained to `ANIM_STATUS = ['danger','info','beacon','success']` |

`toEngineScene` emits no `judge` and no `note`, so authored scenes fall back to
the legacy tap-marks path and the Findings card degrades to the observation
prompt.

### A teacher's scene in 3D (`js/scene-3d.js`)

Owner's go-ahead of 10 December 2026. Where a teacher's scene holds objects
from the object pool (the Scene Builder joins the background and the placed
objects into one SVG, `ObjectPool.composeScene`, stored as the scene doc's
`image`), the screen view's bar offers **"See in 3D"** (`#scene-3d`; "Δες σε
3D"). The tap turns the picture into a 3D room, drawn by the camera view's
own room code (`ARDepth.kit`):

- *The plan* (`ARDepth.kit.scenePlan(text, manifest)`): the background
  (`.mv-base`) is the wall, where the picture is (z 0); each placed object
  (`svg.mv-o`, in the teacher's order) is a part standing in front of it. An
  object with a stock model (`assets/models/stock/models.json`: per pool
  object its file, the model's box in the object's own picture as fractions,
  and its depth per unit of its width) has its back `SCENE_LIFT` (24) off the
  wall and its front out as far again as the model is deep for its width,
  `(SCENE_LIFT + a) / (1 + a / EYE_D)` for `a` the depth times the width, at
  most `SCENE_LIFT + SCENE_DEEP_MAX` (240); an object without one stands out
  flat at `SCENE_FLAT_Z` (40) with an edge `SCENE_FLAT_THICK` (10) thick.
  Drops, steam and bubbles get room in their object's raster. A picture of
  another shape (a teacher's photo) is fitted as the screen shows it, as wide
  as it can be, from the top. 61 of the pool's objects have a model.
- *The models* load after the tap only, through `js/ar-models.js`
  (`createPainter`) from `assets/models/stock/`, while
  `CameraARConfig.scene3dModels()` (`?models=off` keeps the objects flat). The
  files are named by their content's hash and cached for a year
  (`firebase.json`); they are not precached.
- *Turning.* The phone's tilt turns the view (`createTilt`, as in the camera
  view's hold; on an iPhone the tap asks for motion access); on a computer
  the mouse over the picture does. Under reduced motion the room holds its
  rest view. The dots move with their objects (the CSS `translate` of each
  `.scene-hotspot`, from `factorAt` where it stands), the dots on the
  background not at all, and the overlay's rings with them
  (`AROverlay.cameraParallax`, which no longer needs the camera).
- *One layer.* The room's canvas takes the picture's place, in the picture's
  frame, and the picture hides while it shows; "Picture" in the bar brings
  it back. One line ("Tilt the phone a little to look round the objects.",
  or with a mouse "Move the mouse over the picture to look round the
  objects.") shows once per page at the top of the findings panel, after the
  guide's slot, in its flow; it goes once the view has turned (shown four
  seconds at least) or after twelve.
- *A slow device* loses the models first, then the view (the button hides),
  by the camera view's rule: its draws slower than `SLOW_DRAW_MS` (16 ms),
  the median of the last `SLOW_N` (40).
- *Where it is offered.* `Scene3D.offer()` runs on every load of a location
  and once a teacher's picture comes in (`offerScene3d` in
  `scene-viewer.html`); the same visit and picture keep the view, as a
  language flip does. Only a joined picture with objects offers it
  (`pictureOf`): a library scene, a photo alone, a built-in station, or a
  browser without what the room needs get no button.
- *Time.* `ar_scene_3d_time` (seam `SCENE-3D`): per visit at which the view
  was offered, the seconds it was shown, of them the seconds the models were
  drawn and the seconds it was being turned, and whether "See in 3D" was
  tapped on the page; reported when the view is turned off, when the page is
  hidden, and at the visit's end (with no time where it was never shown).
- *The switch* is `CameraARConfig.scene3d()`: `SCENE3D_ENABLED` (on), with
  `?scene3d=off` or `?scene3d=on` for one tab.

`Scene3D.state()` reports what the view is doing; `tests/unit/scene-3d.test.mjs`,
`tests/unit/scene-3d-export.test.mjs` and `tests/e2e/scene-3d.spec.mjs` pin
it.

## Offline behaviour

`ar-app/sw.js` precaches, in the all-or-nothing `CACHE_FILES` list:
`/scene-viewer.html`, the three scenario bundles, `/js/vocab-spec.json`,
`/js/ar-hotspots.js`, `/js/ar-overlay-spec.js`, `/js/ar-overlay.js` and all 26
`/js/ar-scenes/*.js`.

Artwork is in a separate **best-effort** `OPTIONAL_CACHE_FILES` list —
`/assets/scenes-spec.json`, `/assets/illustrations.svg`, and both the 26
illustrations and the 26 `_target.svg` redraws. The header explains the split:
one missing illustration must not block the app shell from installing, and the
targets belong there because `ensureTarget()` swaps to them on every overlay
activation — offline, that swap 404'd, `imgEl.onerror` fired the placeholder,
and the student got "Photo not added" with orphaned rings.
A picture that has an address and does not load now reads "The photo did not
load", and `retryPhoto()` in the page's controller asks for it again: once after
five seconds and on each `online` event, four times at most.

## Adding a scene

`docs/AR_SCENE_PLAYBOOK.md` is the full pipeline (§3 per-scene checklist, §4
neutral redraw rules, §5 config schema and animation catalog, §5d ring-offset
rule of thumb, §7 role jigsaw, §9 per-scene testing checklist). What follows is
the orientation.

The engine is scene-agnostic: adding a scene means adding data, never editing
`ar-overlay.js`.

1. **Author the content in `ar-app/scenarios-data.js`** — the canonical file.
   Add the location under the scenario's `locations[]` with `id`, `name{en,el}`,
   `sceneImage`, and `content.hotspots[]`. Every hotspot needs `id`, `label`,
   `observationPrompt`, `sceneX`/`sceneY` (percent), `visualStyle`,
   `roleVisibility`, `expectedDiagnosis`, `reportFieldKey`, `required`,
   `vocabularyLink`. Give each role a distinct subset if the scenario is meant
   to run in the asymmetric arm.
2. **Run the build.** `node scripts/build-scenarios.mjs` from the repo root.
   CI runs `--check` and fails on drift. Keep the canonical file's two-space
   sector indentation intact — the splitter matches on literal line prefixes.
3. **Draw two SVGs** into `ar-app/images/scenes/`: `<id>.svg` (the illustration,
   referenced by `sceneImage`) and `<id>_target.svg` (the neutral redraw with
   the faults removed, referenced by `targetImg`). Anchors are in the config's
   coordinate space — 1200×800 for the built-ins.
4. **Write the scene config** `ar-app/js/ar-scenes/<scenarioId>_<locationId>.js`,
   copying `hvac-refrigeration-01_walk_in_cooler.js` as the reference. One
   `visuals` entry per hotspot id you want animated; entries whose key does not
   match a hotspot id are silently ignored by `buildFaults`, and hotspots
   without a `visuals` entry keep a plain dot (`tagRingDots` leaves them
   untagged, so they stay visible and observable). Declare `keepClear` boxes
   for any painted device panel or signage the placement passes must not bury.
5. **Add the `<script src>`** to `ar-app/scene-viewer.html` (the block at lines
   89–114) and the same path to `CACHE_FILES` in `ar-app/sw.js`; add both SVGs
   to `OPTIONAL_CACHE_FILES`.
6. **Check the three agreements**: rendered rings = `visibleSubset` output =
   the findings count's denominator; `visuals` keys ⊆ hotspot ids; `order`
   values unique and starting at 1 (they drive ring numbering, the Findings
   breadcrumb "CLUE n OF m" and the report-draft order).
7. **Bilingual or nothing.** Every `label`, `reading`, `observed`, `expected`,
   `judge`, `note` field is `{en, el}`, and so is every `mark.text` tag and
   every `why`. `docs/AR_SCENE_PLAYBOOK.md` §8 records
   the research-integrity rule: one language on screen at a time, never both,
   and the toggle is logged.
8. **Tests.** `tests/e2e/ar-overlay.spec.mjs` holds the behavioural guardrails
   (activation, role-awareness, single-language, hotspot interaction, feature
   gate). Unit pins live in `tests/unit/ar-*.test.mjs`,
   `custom-scene-engine.test.mjs`, `scene-viewer-*.test.mjs`,
   `rashomon-team-size.test.mjs`, `living-story-lifecycle.test.mjs`.
   `docs/OPERATIONS.md` describes how pins are overturned (rewrite, never
   delete).

## Known gaps in the runtime and catalogue

- `location.keyDiscovery` and `location.transitionHook` are authored on all 28
  location records and read by nothing in `ar-app/`.
- `location.markerId` (24), `location.marker` (4), `location.order` (26),
  `location.type` (24) and `hotspot.position{x,y,z}` (132) are likewise
  authored and unread by the shipped runtime.
- `js/living-story.js` `exportData()` has no caller found in `ar-app/`; its own
  comment in `_periodicUpdate()` says so, which is why `_periodicUpdate()` also logs
  `living_story_health` through `LA`. (`cases-framework.js exportResearchData()`
  *is* called — from `ar-app/app.js`.)
- `js/cases-framework.js` `trackMarkerInteraction(markerId, ...)` is defined
  in that file and called from nowhere in `ar-app/`.
- `scripts/build-scenarios.mjs`'s header documents a per-page loader for
  `ar-viewer.html`; that file does not exist.

---

[← Architecture index](../ARCHITECTURE.md) · [Firestore data model](../DATA_MODEL.md)
