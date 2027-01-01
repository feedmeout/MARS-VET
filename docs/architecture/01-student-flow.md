# Student flow

The complete student path, from the login page to the AR scene and back,
including the guest and demo variants. All paths are repo-relative; the
deployed app root is `ar-app/`. Line numbers are indicative — grep the
symbol, not the line.

## Cast of files

| Piece | File(s) |
|---|---|
| Identity / login | `ar-app/student-login.html`, `ar-app/firebase-config.js` |
| App shell (all student screens) | `ar-app/index.html` + `ar-app/app.js` (class `MARSVETApp`) |
| Consent | `ConsentManager` in `ar-app/app.js`, `ar-app/js/guest-mode.js`, `ar-app/js/data-erasure.js` |
| Class/session link | `ar-app/js/session-join.js`, `ar-app/js/session-resume.js`, `ar-app/js/session-lock.js`, `ar-app/js/session-timer.js` |
| Teams & roles | `ar-app/js/team-manager.js`, `ar-app/js/role-rotation.js`, `ar-app/js/team-size.js`, `ar-app/js/team-composition.js` |
| Station page (role card, team brief, scene doorway, team block, words) | `ar-app/js/brief-model.js` (what a role reads, pure), `ar-app/js/briefing-v3.js` (+ `briefing-v3.css`) |
| Decisions | `ar-app/js/decision-system.js` (UI hosted by `scene-viewer.html`) |
| AR scene | `ar-app/scene-viewer.html`, `ar-app/js/ar-hotspots.js`, `ar-app/js/ar-session-guard.js` |
| Progress / grades / leaderboard | `ar-app/student-progress.html`, `ar-app/js/leaderboard-system.js`, `ar-app/js/leaderboard-ui.js` |
| Guest / demo | `ar-app/demo.html`, `ar-app/js/demo-mode.js`, `ar-app/js/guest-mode.js` |
| Research identity | `ar-app/js/pseudonymised-ids.js`, `ar-app/analytics/la-module.js`, `ar-app/js/condition-system.js`, `ar-app/js/research-config.js` |
| Server rules | `firestore.rules` |
| PWA | `ar-app/sw.js`, `ar-app/manifest.json`, `ar-app/offline.html`, `ar-app/js/boot-watchdog.js` |

## Sign-in: student-login.html

`ar-app/student-login.html` is self-contained (its own CSS, no
`app-styles.css`). It loads the Firebase **compat** SDKs synchronously
(`firebase-app`, `firebase-app-check`, `firebase-auth`, `firebase-firestore`,
12.14.0, served from `vendor/firebase/`) after `js/boot-watchdog.js`, then `firebase-config.js`,
`js/error-reporting.js`, `js/login-i18n.js`, `js/session-join.js`,
`js/ms-states.js`.

Three entry methods on the main screen — the older class-session-code and
name-only routes were removed:

1. **Email + password** — `handleLogin()` (student-login.html) calls
   `auth.signInWithEmailAndPassword`; everything else happens in
   `onAuthStateChanged`.
2. **Google** — `handleGoogleLogin()` (student-login.html) uses
   `signInWithPopup`, blocks activated teachers (`teachers/{uid}.activated`),
   blocks removed accounts (`deletedStudents/{uid}` tombstone), then merges a
   profile into `students/{uid}`.
3. **Continue as Guest** — `continueAsGuest()` (student-login.html)
   signs out any lingering account, calls `window.MARSVET_clearStudentState()`
   (shared-device sweep, `ar-app/firebase-config.js`), calls `MARSVET_setGuestMode()`
   to record declined consent and sets `sessionStorage['marsvet-entered']='1'`,
   clears the Firestore IndexedDB cache (`MARSVET_clearFirestoreCache`,
   `firebase-config.js`), and `location.replace('index.html')`.

Secondary screens: **Create account** (`handleRegister`,
student-login.html — validates the name and email, creates the account,
`updateProfile({displayName})`, merge-writes `students/{uid}`) and **Forgot
password** (`handlePasswordReset`, student-login.html).

`onAuthStateChanged` (student-login.html) drives every signed-in
non-anonymous session:

- Anonymous sessions return early (student-login.html), so a persisted
  guest session cannot hide the login form.
- An **activated teacher** gets `showTeacherNotice()` (student-login.html)
  with "Go to your hub" / "Sign out to use the student app" — no hard
  redirect. A failed `teachers/{uid}` read fails **open** as "not a teacher".
- A **`deletedStudents/{uid}` tombstone** signs the session out with "Your
  account has been removed by your teacher".
- Otherwise it claims the device for the signed-in account (`MARSVET_claimDeviceFor`,
  `firebase-config.js` — also called from `goToApp()`) and **upserts
  `students/{uid}`** with `{email, uid, role:'student', lastSeen}`, adding
  `name` only when `displayName` exists. It seeds `teacherUids: []` only after
  reading the doc and finding the field absent — a blanket merge would clobber
  the stamp and un-claim every student. The empty array is what makes the
  student match the teacher hub's unclaimed query
  `where('teacherUids','==',[])`. All profile writes race a 10 s deadline
  (`withWriteDeadline`, student-login.html).
- Finally the **Welcome screen** ("Welcome!" for a fresh account, "Welcome
  back!" otherwise). Its Start Learning button `goToApp()`
  (student-login.html) claims the device (`MARSVET_claimDeviceFor`),
  sets `sessionStorage['marsvet-entered']='1'` and
  `location.replace('index.html')`; the app identifies the student from
  `firebase.auth().currentUser`, not from anything handed over here.

  "Sign out" there waits up to 5 s for work the student wrote without a
  connection, and asks when it cannot be sent, as the app's Log out does.

On a shared device:

- Device state without an owner that holds a consent choice or the guest flag is
  a guest's: the student who signs in next starts clean and is asked for their
  own consent (`MARSVET_claimDeviceFor`).
- The sweep (`MARSVET_clearStudentState`) also clears the tab's clocks, seat
  entry and seen messages, so the next student in the tab starts their own.
  It keeps the local teams (`marsvet_teams`) but takes the members' names out of
  them, unless a teacher's classes are on the browser.
- Tabs share one sign-in. The app and the AR view leave for the login page when
  another account signs in, or the student signs out, in another tab
  (`MARSVET_leaveOnAccountChange`, `firebase-config.js`), so nothing goes on
  under the wrong account.

No pseudonym or consent UI lives on the login page — both are in the app shell.
`js/session-join.js`'s typed-code `join()` is retired here (the code box was
removed); the module survives because the live-session admission path in
`app.js` calls `SessionJoin.linkFromLiveSession()`.

## Boot: index.html + app.js

`ar-app/index.html` is a single-page shell whose screens are `div.screen`
elements toggled by an `active` class.

1. **`js/boot-watchdog.js`** — first script in `<head>` (index.html);
   paints a recovery bar if a synchronous CDN script hangs the parser.
2. **Pre-paint consent guard** (index.html): defines
   `window.MARSVET_hasDecidedConsent()` (reads `localStorage
   marsvet_research_consent` OR `marsvet_guest_mode`) and, when decided,
   stamps `<html class="consent-already-given">` so scoped CSS hides
   `#consent-screen` before it can paint.
3. **Body parses.** `#consent-screen` (index.html) ships as the active
   screen. The others: `#landing-screen`, `#waiting-room-screen`,
   `#scenario-screen`, `#me-panel` dialog, `#ar-screen`,
   `#ar-camera-screen`, `#writing-screen`, `#completion-screen`.
   Inline body scripts define the Me panel (including
   `window.logoutStudent`, index.html), the "Need help?" writer (writes
   `help-requests` docs the teacher attention queue listens on), and
   font-scale persistence (`marsvet-font-scale`). The scale multiplies a
   viewport-scaled root (`app-styles.css` `html`: `clamp(1rem, 0.94rem +
   0.3vw, 1.125rem)`, never below the reader's default size); small type holds
   a 0.75rem (12 px) floor, written `max(0.75rem, …)` where the design size is
   smaller, and the 480 px query no longer shrinks text. The scene viewer
   applies the same stored scale and root. `tests/unit/learner-text-floor.test.mjs`
   scans every learner page's CSS for a size under the floor.
4. **Firebase compat SDKs**, then **`firebase-config.js`** (index.html).
   That file holds the real `FIREBASE_CONFIG` for project **ar-vet**, App
   Check plumbing (`MARSVET_initAppCheck`, currently parked — see
   [APPCHECK.md](../APPCHECK.md)), the shared-device sweep helpers, and Firestore
   offline persistence. If `sessionStorage['marsvet-demo-mode']==='1'` it
   `document.write`s **`js/demo-mode.js`** here (after **`js/demo-storage.js`**,
   the tab's own localStorage namespace, unless `js/boot-watchdog.js` already
   installed it), replacing the whole Firebase surface. Right after it comes
   **`js/fb/fb-init.js`**: `MV.fb.ensure`, through which every script below
   starts Firebase (the app once, App Check, and, for
   `analytics/firebase-service.js`, the offline cache), whichever
   `window.firebase` the page has.
5. **Student login gate** (inline, index.html): if
   `sessionStorage['marsvet-entered']!=='1'` and the kill switch
   (`localStorage marsvet-disable-gate='1'`) is off, it initialises Firebase
   itself (`MV.fb.ensure`, without App Check), hides consent and landing by visibility, and waits up to 4 s for
   `onAuthStateChanged`. A persisted **non-anonymous** user passes after a 3 s
   fail-open check of `deletedStudents/{uid}` (removed → sign out + bounce)
   and `teachers/{uid}.activated` (teacher → bounce to `student-login.html`
   without signing the teacher out). Anonymous or no user →
   `location.replace('student-login.html')`. Any thrown error fails **open**.
6. **Module scripts, in load order** (index.html):
   `error-reporting`, `guest-mode`, `analytics/erasure-filter`,
   `analytics/firebase-service`, `pseudonymised-ids`, `contribution-types`,
   `analytics/la-module`, `research-config`, `scenarios-shared.js`,
   `scenarios-hvac.js`, `scenarios-tourism.js`, `scenario-normalize`,
   `subjects-registry`, `ar-hotspots`, `custom-scenes`, `role-marker`,
   `condition-system`, `answer-match`, `answer-key`, `cases-framework`,
   `collaboration-ui`, `narrative-branching`, `decision-text`,
   `decision-system`, `rashomon-narrative`, `living-story`, `session-timer`,
   `session-lock`, `phase-timer`, `team-composition`, `team-size`,
   `role-rotation`, `role-compliance`, `writing-task-timer`,
   `offline-manager`, `team-manager`, `data-erasure`, `session-join`,
   `login-i18n`, `session-resume`, `ms-states`, `vocab-popup`, `vocab`,
   `tour`, `tour-steps`, `ui-dialogs`, **`app.js`**; `brief-model` and
   `briefing-v3` load before `app.js` (after `role-marker`) as plain globals
   that app.js calls when it renders a station. The page loads the split scenario
   catalogue, never `scenarios-data.js`. `ar-hotspots` is loaded here for
   scene illustrations only — its observation gate is inert on `index.html`
   behind `window.MARSVET_INDEX_OBSERVATION_GATE` (app.js).
7. **`MARSVET_bootApp()`** (app.js, fired via
   readystatechange/DOMContentLoaded): `checkConsentOnLoad()` → `window.app =
   new MARSVETApp()` → expose `window.ConsentManager` →
   `wireBackButtonNavigation()` (app.js — a history-sentinel Back trap
   with a parent map, routing scenario-screen through the `_exitToScenarios`
   gate).
8. **`MARSVETApp.init()`** (app.js), in order: `setupEventListeners()`;
   `checkURLParams()` (captures `?scenario/location/resume/writing/view`);
   `loadSavedData()` (rehydrates the `marsvet-team` blob, restores
   role/subject selections, arms the pending-submission listener and role
   coordination); session-window bookkeeping and `_restoreSessionEndedLock`;
   adopt `_liveClassId` from a still-open `marsvet-live-cache`; paper-arm
   routing (`maybeShowPaperNotice`, `_routeToPaperLanding` — a PAPER_*
   student is ejected before any AR content, except with `?consent=1`, which
   keeps the notice open with the consent buttons); `_resolveConditionAuthoritative()`
   and only then `maybeResumeARScene()`; `_initConditionWatch()`;
   `_attemptRosterAutoPlace()` (for a restored team its auth callback arms
   the team-doc watch instead of the roster listener); `_initWeekWatch()`;
   CASES init; `refreshGuestLandingState()`; `_renderResumeBanner()`;
   `populateSubjectPicker()` and `SubjectsRegistry.load()`; language UI; vocab
   spec load; LivingStory init (AR_ASYMMETRIC only); finally
   `window.__marsvetAlive = true`.
9. **Inline boot watchdog** (index.html): if `__marsvetAlive` is not
   set within 15 s, show a Reload / "Reset & reload" bar (unregisters the SW,
   clears caches and storage).

## Consent and the research pseudonym

`#consent-screen` is the first screen a fresh device sees **after** the login
gate passes. It requires two checkboxes (data collection, and publication of
results without the student's name) and offers **I Agree & Continue**
(`acceptConsent`, app.js) or **Continue without the research**
(`declineConsent`, app.js).

- **Accept** stores `{dataCollection, anonymizedPublication, timestamp,
  version:'1.0', noticeVersion}` under `localStorage marsvet_research_consent`
  (`ConsentManager.storeConsent`, app.js), notes the choice on the student's
  account (`ConsentRecord.noteLocalChange`, `js/consent-record.js`), clears `marsvet_guest_mode`,
  re-enables `FirebaseService` writes, and **mints the S### pseudonym**:
  `LA.ensurePseudonymisedId()`, then `FirebaseService.ensureAuth()` (the
  `pseudonymised_ids` rules require `request.auth != null`) followed by
  `PseudonymisedIds.persistAllMappingsToFirestore()`, so T1/T2/T3 survey joins
  need no external mapping file. Then it swaps to the landing screen and arms
  the first-run tour (`localStorage 'mars-vet:tour-seen-v1'`, `js/tour.js`).
- **Decline** stores a declined record, sets `marsvet_guest_mode='true'`,
  `LA.isActive=false` and `FirebaseService.guestMode=true`, and proceeds to the
  landing screen. A student with an account stays in the class team; only a guest
  with no account goes on alone (`_isGuestSolo`).
- On later loads `checkConsentOnLoad()` (app.js) skips the wall when
  either key exists. The landing screen's consent strip
  (`updateConsentManagementUI`, app.js) offers **Withdraw Consent**
  (`ConsentManager.revokeConsent(clearData)`, app.js — optionally files
  `deletionRequests` per device-known id via `js/data-erasure.js`, filters
  the student's rows out of the shared offline queues, then sweeps every
  `marsvet*`/`mvet*`/`la_*` localStorage key except the withdrawal record,
  guest flag, erasure queue and shared survey queues) or **Give Consent**.
  `ConsentManager.revokeConsent` and `handleRevokeConsent` clear local data
  and Firestore persistence only if `fileRequest` confirms or queues every
  request. Otherwise the app keeps the ids and asks the student to retry online.
- `js/guest-mode.js` is the single cross-page answer to "has the person
  declined?" (`window.MARSVET_isGuestMode`), loaded by every page so analytics
  on `scene-viewer.html` obey the same answer.

### Identity model

The research identity is a spec-format pseudonym `S###`
(`STUDENT_ID_REGEX /^S\d{3}$/`, `MAX_STUDENTS: 500`; teams `T###` cap 150,
classes `C##` cap 30, default sandbox class `C00` —
`js/pseudonymised-ids.js`). `_resolveStudentIdAsync()` (app.js)
prefers an id already adopted from the team roster, else a central Firestore
reservation (`LA.ensureReservedParticipantId()`), else `generateStudentId()`,
which can mint a device-suffixed **provisional** id
(`PROVISIONAL_STUDENT_ID_REGEX`, `js/pseudonymised-ids.js`) upgraded on
first sync. It persists at `localStorage marsvet-student-id` and mirrors to
`LA.participantId` / `marsvet-participant-id`. The Firebase uid is a separate
thing, read from `firebase.auth().currentUser` — the login page hands over no
id of its own.

## Landing screen: subject, role, team

`#landing-screen` ("Team Setup") holds a subject `<select>`
(`hvac-refrigeration`, `tourism`, plus registry and teacher-created subjects
overlaid by `populateSubjectPicker`), a role `<select>` (navigator / narrator
/ recorder / critic), the note that the teacher will add the student to a team
(the manual team-code box was removed from the markup; `app.js` keeps guarded
legacy handlers for it - the "Manual team-code entry" block), a hidden team-info panel with the captain
size-selector, the disabled **Start Learning Experience** button, consent
management, tour replay and a font-size control.

`updateStartButton()` (app.js) enables Start only when
`currentSpecialization && currentRole && ((teamVerified && teamName) ||
_isGuestSolo())`. `_isGuestSolo()` (app.js) is `!teamId && !teamVerified
&& ConsentManager.isGuestMode()`.

### Roster auto-placement

1. `_attemptRosterAutoPlace()` (app.js) arms a kept-alive
   `onAuthStateChanged`; with a real email account and no team it calls
   `_armRosterWatch(email)` (app.js), which subscribes
   `teams.where('roster','array-contains', email)` — no compound index.
   The `teams` read rule in `firestore.rules` authorises exactly the roster query: a student reads only
   teams whose roster contains their token email, which also blocks
   enumerating the collection.
2. `_onRosterSnapshot` (app.js) ignores cache-served snapshots.
   `_pickRosterTeam` (app.js) picks the single active team, tie-breaking
   multi-class rosters by the live class, or returns an `AMBIGUOUS` sentinel →
   error toast and keep listening. A full team also keeps listening. On a real
   match it caches the Firestore team into TeamManager's localStorage, detects
   **PAPER_\*** conditions (records membership via `_paperSilentJoin`,
   app.js, then `_routeToPaperLanding`, app.js →
   `student-progress.html?tab=research&paper=1`), adopts an existing member id
   for rejoin continuity, and then either:
   - **first member** (no members and no `captainId`; a team the teacher made
     with "Form teams" carries `captainId: 'teacher'` and its size, so it never
     comes here, decision 12) → `showTeamSizeSelector`
     (app.js): the captain picks the size from
     `TeamManager.getSizeDescriptions(team.condition)`
     (`js/team-manager.js`); a live watch on the team doc demotes the
     device to plain member if someone else claims captaincy first; confirm →
     `joinTeamAsCaptain(team, size)`;
   - otherwise → `joinTeamAsNonCaptain(team)`.
3. Both join paths (`joinTeamAsCaptain` / `joinTeamAsNonCaptain` in app.js) resolve the S### id, then call
   `TeamManager.joinTeamTransactional(...)` — the cloud team doc arbitrates
   the captaincy race. On success: set
   `teamName/teamCode/teamId/teamVerified/isCaptain`, `_initConditionWatch()`,
   `_assignPseudonymisedIds()`, `showVerifiedTeamInfo()`, `saveTeamData()`
   (app.js, persisting the **`marsvet-team`** blob),
   `_initPendingSubmissionsListener()`, `_initRoleCoordination()`.
4. The `teams` update rule (`firestore.rules`, `match /teams`) lets a non-teacher
   write only `members`, `captainId`, `maxSize`, `isConfigured`, `isFull`,
   `updatedAt` — never roster, code, classId, name, condition, isActive or
   createdBy.

The sandbox team **MARS-1234** (`TeamManager.TEST_TEAM_CODE`,
`js/team-manager.js`) belongs to the Default Class `C00` and matches its
live session by `className === 'Default Class'` rather than classId
(app.js). It follows the teacher's week pointer like any real class. Its
default arm does not make the class a study class: while the class has no
condition of its own, its lessons list and show the teacher's own stories
(`AppState.usesReadyStories`, `CustomScenes.usesReadyStories`).

### Role claims

Roles are claimed transactionally per team and week in the
**`roleRotationHistory`** collection, doc id `{teamId}_w{week}` — or
`{teamId}_wpending` when the class week is not confirmed from the shared class
record (`_roleCoordDocId`, app.js) — holding a `roles` map of
role → studentId.

- Four roles operate in every team of two, three or four, in every arm. The
  seats (`TeamComposition.seatsFor`): a team of four has one role per
  student; a team of three seats one student on Navigator+Narrator and keeps
  a Recorder and a Critic seat; a team of two pairs Navigator+Narrator and
  Recorder+Critic. A paired seat holds both roles: both briefings
  (`_getEffectiveRoles`), both roles' hotspots and rings in an asymmetric AR
  arm, both shares on "Mark shared". The size is `TeamSize.seats`: the size
  the team was formed with, or the number of students on the teacher's list
  once a student has left the team for good. A student on the list who is away
  still counts, and roles given out in the bigger team stay as they are: one
  student's share then does not tick the piece that another holds. The
  app stores the answer with the team (`marsvet-team`, `teamSeats`) for the
  scene page, and draws an open station again when it changes
  (`_noteTeamSeats`).
- `_claimRole(role)` refuses a standalone Critic in a team of two, where the
  Critic goes with the Recorder (`TeamSize.usesStandaloneCritic`, toast
  `onboard.role.criticWithRecorderToast`), refuses roles marked out by
  rotation, and runs a transaction that releases any role the student held
  and claims the new one, throwing `role-taken` if a teammate holds it
  (revert + toast). Inside the same transaction, against the fresh claims,
  `_rotationSeatCheck` asks `RoleRotation.checkClaim` whether the claim keeps
  every rostered, still-unclaimed teammate able to take a role they have not
  played (a small matching over the team's history docs); if not it throws
  `role-reserved` (revert + the bilingual `onboard.role.reservedToast`). In a
  team of two or three the other half of a held pair counts as taken. The
  claims doc records `teamSize` (the gating size), so the history credits
  both roles of a paired seat. A claim the
  picker's safety valve let through as a repeat is logged as
  `role_repeat_forced` (`_logForcedRepeat`). Clearing the picker releases the
  claim. Successful claims mirror onto `team.members[].role`
  (`_syncMemberRole`).
- `_initRoleCoordination()` (app.js) agrees the week first
  (`refreshClassWeek`), subscribes the claims doc, pulls the team's earlier
  weeks and computes `_myPastRoles` via `RoleRotation.buildRoleHistory` (week
  0 practice never counts). `_applyRoleAvailability()` greys
  options as taken by a teammate / already played / (team of two) the Critic
  held with the Recorder, and labels an open paired option with the role
  that comes with it (`onboard.role.pairWith`, "— together with the Narrator
  role").
- `js/role-rotation.js` holds the pure rules: teams fixed for 6 weeks, roles
  rotate weekly until every slot is visited, then the cycle resets; a
  3-member team seats Navigator+Narrator together, rotating weekly like any
  seat; 2-member teams pair Navigator+Narrator and Recorder+Critic; a slot of
  two roles counts as one slot and visiting it covers both roles; a safety
  valve never lets marks disable everything.
  `checkClaim` / `slotClaims` / `freshSeatCount` are the team-level half: with
  full attendance nobody repeats a role inside the cycle whatever order the
  team picks in, and a repeat only happens when no unplayed role was open
  (tests/unit/role-rotation-balance.test.mjs).
- The Start button re-claims the role (`_finalizeRoleClaim`, app.js) so
  two students who raced the listener can never both enter.
- Server-side, `firestore.rules` (`match /roleRotationHistory`) lets a student create claim docs and
  add or release entries but never rewrite an existing role's holder.

## Start: the live-session gate and the waiting room

Start runs `enterAfterTeamSetup()` (app.js):

- **Guest solo** or **demo** → straight to `scenario-screen` (free browsing).
- Otherwise the teacher's live session decides. With a db and a classId (or
  the sandbox), `_subscribeLiveSession(classId, db)` (app.js) shows the
  waiting room, ensures auth (anonymous if needed), and subscribes
  `classSessions.where('classId'=='C##')` — or `className=='Default Class'`
  for the sandbox.
- With no db or no classId the student passes only if
  `_wasClassCachedActive(classId)` (app.js — a `marsvet-live-cache` whose
  `endMs` is still in the future); otherwise they wait.

`_onLiveSessionSnapshot` (app.js) is the state machine:

1. **Admission** — the newest session still on its clock (with a stale grace
   for clock skew) and `state==='active'` wins. `_cacheActiveSession()`
   (app.js) writes **`marsvet-live-cache`** `{classId, sessionId,
   classCode, liveStartTimeMs, durationMs, endMs, week}` and clears the ended
   marker. `SessionJoin.linkFromLiveSession()` (`js/session-join.js`)
   writes **`marsvet-active-class-session`** `{sessionId, classCode,
   scenarioId, className, teacherUid, joinedAt}` and arrayUnions the owning
   `teacherUid` onto `students/{uid}` (`_stampOwningTeacher`,
   `js/session-join.js`). That stamp is what the analytics layer copies
   onto every `sessions`/`events` write, and the `match /sessions/{sessionId}` and `match /events/{eventId}` blocks of `firestore.rules`
   scope teacher reads to `resource.data.teacherUid`. `SessionLock.adoptSession`
   and `SessionResume.adoptSession` re-point. The app closes any stale "Session Complete"
   screen, then `_dropIntoLiveScenario(live)` (app.js) reads the lesson's story as
   its teacher has it (`loadCustomScenarios(live)`), five seconds at most (a teacher's copy of a
   ready story that comes later takes the original's place, `_showTeachersCopy`), and
   `_openLiveScenario(live)` aligns
   `currentSpecialization` to the teacher's scenario, waits on for a story of the
   teacher's own that is not in the catalogue yet, refuses
   re-entry to an already-completed scenario, resumes at the saved station from
   `marsvet-active-scenario`, and calls `loadScenarioById(scenarioId,
   resumeAt)`. The clock is the shared teacher clock
   (`SessionTimer.startShared(liveStartTimeMs, durationMs)` in
   `_startSessionClock`, app.js).
2. **Lock-out** — if the device was in a run and no live session remains,
   `_lockOutLiveSession` (app.js) deletes `marsvet-live-cache`, writes the
   ended marker **`marsvet-live-session-ended`** (`MV_LIVE_ENDED_KEY`,
   app.js), runs the deadline capture (`SessionTimer.handleExpiration()`
   when the lock *is* the deadline), closes the phase log, stops the timer and
   shows the "Session Complete" page until the teacher reopens the session. A
   teacher's Lock before the clock's end (`_isPausedLock`, the teacher's own
   times) is a pause: the page reads "Class paused" and the marker carries
   `midLesson`, so the AR page's guard says the same; if the teacher then
   ends the lesson, or its time runs out (`_pauseWatch`), the page and the marker
   move on to "Session Complete", with the end's capture (seam
   `LOCK-IS-A-PAUSE`). A page loaded again in the pause keeps
   `marsvet-active-scenario`, so Unlock takes the student back to their station.
   A device that was in the AR view, or had the app closed, as the lesson's time
   ran out takes the lock-out when it is back (`_lessonEndMissed`).
   `_followClassAfterLockout` (app.js) keeps a `classSessions` listener
   alive so a teacher Unlock re-admits.
   A page back from the AR view with no lesson to go on with (last week's
   story, the training before the Start) follows the class for its next Start
   (`_followForTheNextStart`); the story stays open until then. Where the phone
   does not know its class yet, the team's record starts it
   (`_keepTeamForTheClass`).
3. **`ended-stale`** — an 'active' doc past its clock (teacher tab closed
   before auto-lock) shows the "Session ended" waiting room with a
   check-your-device-clock hint, on a device that was not in that lesson.
4. **Revision (class)** — any `state:'revision'` doc opens free untimed
   browsing.
5. **Revision (per student)** — `_courseComplete()` (app.js) is true for
   a non-guest who has completed at least one scenario in *every* non-practice,
   positive-numbered week of their track, with at least two such weeks
   required, using device-local evidence in `marsvet-completed-scenarios`. It
   enters `_enterRevisionMode()` (app.js): untimed, writing surfaces
   read-only, "Review mode" banner, and the writing screen renders **model
   answers** from the authored answer key (`_renderRevisionAnswers`,
   app.js, via `js/answer-key.js`). Submissions are refused with an
   explanatory toast. No learning session starts (`_unrecorded`; the tab's
   `marsvet-revision` note tells the AR page, and a new page of the app in the
   tab stays in review: `_goOnInReview`), the Recorder's seat passes to
   nobody (`_enterSeat`), and Next does not wait for a report the team never
   wrote (`_refreshLocationNav`).
6. Otherwise → waiting room. When a doc of the class is still 'active' more
   than two hours past its clock, the wait has one more line
   (`waiting-clock`): check the device's date and time. Once the clock is right,
   here and at `ended-stale`, the lesson opens by itself
   (`_lookAgainOnceTheClockIsRight`).

The **waiting room** (`#waiting-room-screen`; `_renderWaitingRoom`,
app.js) has states `waiting` / `waiting-clock` / `blocked` (the gate redirected a picker
request) / `ended` / `ended-stale`, and offers: back to your scenario, the
always-open Week 0 training mission, the leaderboard
(`student-progress.html?focus=leaderboard`), change role, and a diagnostic
behind `localStorage marsvet-debug='1'`.

Session-window locks are triple-redundant and all localStorage-backed so F5
cannot reset a timed research window: `marsvet-local-session-window`
(per-device window, `_localSessionEnded`, app.js),
`marsvet-live-cache.endMs` (`_liveWindowSpent`, app.js) and
`marsvet-live-session-ended` (`_liveSessionEnded`, app.js) — all checked
in `_startSessionClock`.

## Scenario picker and week gating

`showScreen('scenario-screen')` always re-runs `loadScenarioList()`
(app.js). Scenarios come from `SCENARIOS_DATA[specialization].scenarios`
(built-ins from `scenarios-hvac.js` / `scenarios-tourism.js` merged with
`scenarios-shared.js`, plus teacher-authored `customScenarios`). Each card
shows subject eyebrow, week label, name, description, duration and group size.

**During a live lesson** only the lesson's scenario (`_liveSession.scenarioId`)
opens for work: another unlocked week is listed as `not-this-lesson`
(`aria-disabled`), and a tap says which scenario the class is on
(`app.scenarioNotThisLesson`). A finished scenario keeps its review card and
later weeks stay locked; outside a lesson nothing changes (seam
`LESSON-SCENARIO-ONLY`). The study runs one scenario per weekly session, and
weekly courses are not retaken actively. The AR page checks the same on entry,
since an older scene link never passes the picker: when the lesson's clock is
running (`marsvet-live-cache`) and the class link
(`marsvet-active-class-session.scenarioId`, or the live `classSessions` doc)
names another scenario than the page's, `ar-session-guard.js` closes the page
for work before anything starts (`MARSVET_NOT_THIS_LESSON`, which la-module's
`startSession` honours, and `MARSVET_SESSION_OVER`) and links back to the app.
The app checks again before a report or a live draft goes out
(`_outsideTheLesson`); after an AR round trip it reads the lesson's scenario
from the class link of the same session (`_lessonScenarioId`).

**Week gating** compares `scenario.week` to `getCurrentWeek()` (app.js —
`localStorage marsvet-current-week`, default `1`; demo returns 6). The week is
teacher-controlled: `refreshClassWeek()` (app.js) and `_initWeekWatch()`
(app.js) read the teacher's `teacherClasses` doc, scoped by the class
link's `teacherUid` when known, and `_applyClassWeek` (app.js) writes the
matched week to `marsvet-current-week`. Before the week's two early returns it
calls `_applyClassSettings(matched)`, which caches the class's per-class
settings for pages that do not run `app.js`: `deliberationSeconds` (10–60) as
`marsvet-deliberation-seconds`, `infoMode === 'shared'` as
`marsvet-class-info-mode` and a `leaderboardWeights` of `writing` or
`collaboration` as `marsvet-leaderboard-weights` (read by
`LeaderboardSystem.resolveClassPreset` on `student-progress.html`), and a
`cefrLevel` of `A1`, `A2` or `B2` as `marsvet-class-cefr-level` (read by
`getStudentCEFRLevel` and the LA session; B1 is the absence), removing
each key when the class has no valid value so a shared tablet never carries
another class's setting. No deliberation value and no scoring preset is cached
for a team that carries a research arm; the CEFR level is cached in every arm. When the device has no team, or no
class matches its team (including a match refused as ambiguous), it calls
`_applyClassSettings(null)`, which removes all four keys: the 30-second
window, role-divided information, the default leaderboard weights and the B1
level. An empty class list changes nothing. Week-0
`practice:true` scenarios are never locked. Locked cards alert "locked until
Week N"; completed cards open a read-only state card that deep-links `student-progress.html?scenario=<id>`;
open cards call `startScenario(scenario)`. With nothing unlocked, an empty
state explains that the teacher unlocks scenarios in class. All cards are
keyboard-accessible buttons. A library extension scenario (`extension: true`,
no week) is never unlocked by a week: its card, labelled *Library*, is listed
after the weeks only when it can be opened (the live session names it, or a
guest, demo or revision device), its writing runs at the class week's
scaffolding level, and `_courseComplete()` does not count it.

Header buttons: progress (`student-progress.html`) and the **Me panel**
(profile dialog with name, team, role, the scenarios completed on this device, a
link to the progress page, which counts the team's record, and **Log out** — `window.logoutStudent`, `js/pages/index/me-panel.js`, which
first sends the draft and waits up to 5 s for the queued writes, asks before it
leaves when they did not go out, ends the analytics session, removes
`marsvet-entered`, sweeps student state, clears the Firestore cache and
replaces to `student-login.html`).

## In a scenario: ar-screen, briefing, sharing

`startScenario()` (app.js) resumes position for the same scenario (from
the in-memory index or the `marsvet-active-scenario` pointer), initialises
CASES (`_initCasesForScenario`, app.js, registers per-location required-
info terms mined from `roleExclusiveInfo`), CollabUI, NarrativeBranch and
RashomonNarrative, starts LivingStory for AR_ASYMMETRIC, shows `ar-screen`,
renders, and starts the clock. `loadScenarioById()` (app.js) is the
equivalent entry for live drop-ins, resume URLs and QR; it additionally
self-heals LA session start, LivingStory and NarrativeBranch, clamps the
location index, and requires a role.

`renderCurrentLocation()` (app.js) per station: closes the previous
station's duration and phase logs (persisted station clock
`marsvet-station-clock`), writes the resume pointer `marsvet-active-scenario`
`{scenarioId, locationIndex, role, ts}`, re-keys the `teamShares` listener,
renders the Week-0 training guide when `scenario.practice`, tracks the visit,
paints header and badge, the scene doorway and the scene illustration
(`_renderLocationScene`: `MarsBriefingV3.doorway`, and
`ARHotspots.renderSceneIllustration` for a teacher's `customScenes`), the
station line with tappable vocab spans, Key Information, "What to Observe",
the words, nav buttons and dots, then `showRoleActions()` (the card or the
team brief, then the team block through `renderTimelineAssembly`) and
`_placeRoleCard()`.

**The page's order** (the station page of 3 Dec 2026, `js/briefing-v3.js`,
seam `BRIEF-V3`; owner's request of 2 Dec 2026): one page for every class,
read, see, tell. Top to bottom: the training guide (Week 0), the station line
(`#scenario-panel`, a plain line), the role card or the shared team brief
(`#role-actions` in `#bv3-main`, first in every class: `_placeRoleCard`), the
scene doorway (`#scene-doorway`: the station's `sceneImage`, frosted, as one
button into `openARCameraView`; a plain button, with the photo under it, where a
teacher's scene stands for the station's), the team block (`#rashomon-timeline-panel`:
"Mark shared with my team" and the four pieces), the words
(`#vocab-panel`: chips that open their meaning), the way on
(`.ar-navigation` in `.bv3-side`: Writing Task across the column, Previous
and Next under it, and the hint on why Next waits), then Key Information and
"What to Observe" where a station still has them. Since the owner's request
of 7 Dec 2026 there is no bar at the foot of the screen, no station dots and
no AR View button besides the doorway, and the card is the left column from
768 px wide (900 px before), with everything after it on the right; on a
phone the way on closes the page. Before the student has opened the
station's scene (an `ar_view_opened` in the session's events, or the scene's
stored findings or taps), the doorway is the filled action and Writing Task
an outline; after it the doorway reads "Open AR View again" and Writing Task
is filled. Decision 27 put the card first in the demo and in a class without an
arm and kept a study class on its old page; the station page overturns that
pin: the card is first in every class. The training guide is in full at the
first station and one folded line (`details.training-guide--folded`) after it
outside a study class, as before. The shared brief is no longer folded
anywhere; in the demo and in a class without an arm each role's piece there
is still worded for the whole team (`MARSVETApp._teamWordedPiece`: "The torn
piece of the calibration report reads: …", without "Share this with your
team."), and the study's shared arm keeps the words it had (decision 11).

**Role content is the study's core manipulation** (`showRoleActions`,
app.js). The branch is `app._sharedInformation(condition)` on
`ConditionSystem.getCondition()`, and it has no rule of its own: it asks the
one visibility predicate the hotspots and the overlay rings ask
(`ARHotspots.isVisibleTo`, see 05-ar-runtime.md) whether the seat sees every
role's briefing under the value `_visibilityCondition` resolves. With an arm
the value is the arm: `AR_SYMMETRIC` → symmetric path, `AR_ASYMMETRIC` →
asymmetric path (a paper arm, which never reaches the briefing, or an unknown
string reads the `AR_ASYM` default). With no arm (a null condition, and no arm
on the team record either) the class's **Information** setting decides:
`localStorage['marsvet-class-info-mode'] === 'shared'` gives `CLASS_SHARED`,
the symmetric path, anything else the asymmetric one, as before. The research
arm always wins. The station event logs `condition ||
'not_assigned'` on both branches, so class-shared content is never labelled
with an arm. The Week-0 training guide asks the same function, so its copy
matches the card.

**The training scenario is identical across conditions** (a recorded
decision, following the manuscript). `ConditionSystem.isPracticeScenario`
(the standings' rule: `practice === true`, week 0, or a `week0-` id) comes
before the arm in `_visibilityCondition` (`PRACTICE_SHARED`): on the practice scenario every role
sees the full information in every arm, so the symmetric arm is never exposed
to the asymmetry manipulation, and the training guide reads the same,
shared-brief wording for every arm. The same rule gives the scene viewer the
full hotspot and ring set (`visibilityCondition = 'PRACTICE_SHARED'`), keeps
`LivingStory` from starting, and shows no told marks on the writing page;
the arm still tags the telemetry (hotspot events
log `visibility: 'shared'`). The training scenario is excluded from all
scoring: the standings, the hub's Grading lists (`mcLoadPendingSubmissions`)
and the LA dashboard's scoring panels and gradebook export
(`scoredSessions`) skip it, while the research export keeps its rows as week 0.

- **Asymmetric (default branch)** → `renderAsymmetricConditionContent`
  (app.js), a thin call to `MarsBriefingV3.roleCard` (`js/briefing-v3.js`):
  one card with no tabs. Its items come from `MARSVET_BriefModel.forRole`
  (`js/brief-model.js`, pure, the same calls the printed slips are to use):
  the role's name and clock (`timeframe`), "Only you can see your card", the
  who and scene line (`witness`, `scene`), "Tell your team" with the clue
  (`roleExclusiveInfo`, the opening marker stripped by `js/role-marker.js`
  `stripLeading`, one line a list item; a long teacher text is shown in full
  as paragraphs), the key detail on the role's colour, and "Your job". A seat
  that holds two roles (a team of two or three) gets both role names in the
  heading, "Small team: you hold two roles", both pieces and "Your jobs". A
  guest gets "Private to you" and "What only you know". The card files
  `cases_exclusive_info_viewed` per held role (never on a language repaint).
  `emotionalTone` and `arVisuals` are authoring keys and are not drawn. Since
  7 Dec 2026 (seam `READING-LOAD`) a scene line that the role's own clue
  already holds word for word is not drawn, so the card prints it once, in
  the clue (`MARSVET_BriefModel.sameText`; 56 of the 120 English cards, and
  their Greek pairs, repeated the scene there). A scene that says anything
  the clue does not is drawn as before, so no station content is lost; the
  shared brief follows the same model.
- **AR_SYMMETRIC** (and a Shared class, and Week 0 in every arm) →
  `renderSymmetricConditionContent`, a thin call to
  `MarsBriefingV3.teamBrief`: "Team brief", every role's piece in the
  station's time order (clock, who and scene line, clue with every marker
  stripped by `stripAll`, key detail), the student's own marked "Your role",
  then "Everyone's job". No share button and no team block.
- A station that gives no role a job has no job section on the card or in the
  brief. Since 8 Dec 2026 (owner's request, seam `GENERIC-JOBS-GONE`) that is
  the twelve stations of tourism-01 to tourism-06, whose four roles had the
  same three general lines, and no job ends with a step that only says to
  tell the team, which the card's "Tell your team" and the brief's lead
  already say (17 jobs lost that step: week0-ministry-01, hvac-refrigeration-01
  station 1 and hvac-refrigeration-x1). The printed set follows the same data.

**Sharing**: the **"Mark shared with my team"** button is in the team block
after the scene doorway (read, see, tell), an outline in the role's colour,
with its id `share-info-btn-<n>` and its handler. `markInfoShared()` (app.js)
tracks the share in CASES per held role, marks the Rashomon perspective
shared, and publishes to the Firestore **`teamShares`** doc
`{teamId}_{scenarioId}_loc{N}` (app.js) holding a `shares` map. Every
teammate's listener (`_armTeamShareSync`, app.js) applies remote shares via
`RashomonNarrative.applyRemoteShare`, so the team block and completeness
converge across devices without double-logging. `renderTimelineAssembly`
(app.js) draws the team block with every render of the station and on each
`perspective-shared`: in the asymmetric arm the four pieces in time order,
told or not yet, the student's own tagged "You", and the count ("2 of 4
told"; "All four told. Write the report together." at four), with a polite
announcement of a newly told piece; in a class without an arm the button
alone; nothing on the shared brief or for a guest. A tile shows the role and
a tick only: in the asymmetric arm the piece is the sharer's to say, and the
block is on every teammate's device.

Navigation is Previous/Next plus swipe. **Next is disabled until the current
location's writing task has a saved response**, with an on-screen reason line
(`#next-blocked-hint`, index.html).

## The AR handoff: scene-viewer.html and back

The **AR View** button and the hidden screen's **Scene** button do not open the
in-page `#ar-camera-screen`; nothing calls `showScreen('ar-camera-screen')`
anywhere, so that screen is unreachable and its markup is dead. Its labels and
the AR View button's spoken label ("Open AR View") name no camera or marker.
`openARCameraView()` and `launchARMarkerScanner()` (both in `app.js`,
near the end of the file) both eject paper-arm students, log `ar_view_opened` /
`ar_markers_launched`, and set `window.location.href` to
`scene-viewer.html?scenario&location&lang&role&condition` (`condition` only
when `ConditionSystem.getCondition()` returns one).

`ar-app/scene-viewer.html` is a separate page and does not load `app.js`:

- **Paper gate** (defence in depth, from scene-viewer.html): a
  synchronous read of `localStorage marsvet-condition` and an authoritative
  async re-read of the team doc both eject PAPER_* students to
  `student-progress.html?tab=research&paper=1`. In a live lesson the page also
  watches the team doc: a change to the other AR arm takes the student back to
  the station, which is drawn in the new arm.
- **URL params are reconciled against stored state**
  (scene-viewer.html): a stored AR condition and the stored team role
  override `?condition=` and `?role=`, so a student cannot flip arm or role by
  editing the address bar. The URL value survives only when no stored state
  exists (guest/demo deep links).
- It renders the 2D scene image with hotspots via `ARHotspots.loadLocation`
  (role/condition-filtered `visibleSubset`), an observation tracker, the
  Inspection Findings band (findings persist at `localStorage
  'marsvet:findings:<key>'`, scene-viewer.html; observation marks at
  `mvet:tapped:<locationKey>`, `js/ar-hotspots.js`), the dialogue system,
  vocabulary self-initialised from `js/vocab-spec.json`, and the **Decide**
  button.
- **`js/ar-session-guard.js`** is the page's miniature session gate: every 5 s
  (`POLL_MS`) it re-reads `marsvet-live-cache.endMs`,
  `marsvet-local-session-window` and `marsvet-live-session-ended` → a
  "Session Complete" page plus
  `window.MARSVET_SESSION_OVER=true` (which `decision-system`'s submit check
  and `la-module.logEvent` consult), and back to `index.html` by itself when the
  lesson's time is up and the app has not closed the lesson. It also follows the
  linked `classSessions` doc, so a teacher Lock or End mid-clock
  `location.replace`s the student into `index.html` and the standard lockout.
- **Exits all use `location.replace`** (`leaveViewer`, scene-viewer.html):
  `goBackSmart()` → `index.html?resume=ar&scenario&location&lang&role`;
  and the "Begin inspection
  report" CTA `goToReport()` (scene-viewer.html) →
  `index.html?resume=ar&…&writing=1`.

Back in the shell, `checkURLParams()` (app.js) and `maybeResumeARScene()`
(app.js) handle the return: `view=scenarios` shows the picker through
`_mayRunScenario`; a `resume=ar` URL (or a saved pointer while the session
window is live) re-enters via `loadScenarioById`, re-arms the `classSessions`
follow (`_rearmLiveFollowAfterNavigation`, app.js — otherwise a Lock or
End would never reach a page that booted from the AR round-trip), refuses ended
sessions and completed scenarios, and with `writing=1` opens `showWritingTask()`
immediately. The address stays in the bar and moves on with the student
(`_addressFollowsStation`), so a reload opens the station they are at.
Findings logged in AR appear read-only above the report form
(`renderSceneObservations`, app.js).

## Decisions

`DecisionSystem` (`ar-app/js/decision-system.js`, instantiated as
`window.decisionSystem`) only completes `init()` on a page with
`#decision-container`, i.e. `scene-viewer.html`. `index.html` loads the file
anyway: `DecisionSystem.RECORDER_QUIET_MS` (decision-system.js, 90 s) is
the authoritative constant for both surfaces, and the Recorder's seat
(`js/recorder-seat.js`, loaded before it on both pages) reads it back off the
class, so the writing gate and the decision gate cannot drift.

- **Content** — a built-in HVAC Week-1 set over two stations (dp1–dp6; `type`
  is `diagnostic`, `communication`, `diagnostic`, `procedural`,
  `communication`, `professional_judgment` in that order; four options each
  with `points`, `isOptimal`, a `consequence` tag and a bilingual
  `npcResponse`), replaced
  wholesale by the active scenario's authored `decisionPoints` via
  `normalizeScenarioDecisionPoints` (decision-system.js).
- **Trigger** — the viewer's Decide button (`triggerDecisionPoint`,
  scene-viewer.html) reopens a decision that was opened and left (← Back,
  Escape, or another panel) through `reopen()`, which also shows a team answer
  that came in meanwhile with its Continue; otherwise it calls
  `triggerDecision(next.id)` for the next unanswered decision. A dot marks a
  pending decision. A decision is asked and answered only at its own station,
  in both directions (`decideTarget`, seam `DECIDE-AT-ITS-STATION`): Decide
  opens this station's next unanswered decision; while the next one belongs
  to a later station it opens nothing and names that station on the button;
  when an earlier station's decision was missed, or opened and left there,
  the button reads "Go to Station N" and takes the student back, where it
  opens. A decision already answered reopens anywhere as read-only feedback.
  The page knows what was answered before it loaded: the team's official
  answers (`decisionSystem.loadTeamAnswers`, from `teamDecisions`) and this
  device's (`marsvet-decisions-answered`, kept across reloads), marked with
  `markAnswered`, which logs nothing. Decision ids and the shared order are
  unchanged. In team mode
  (`teamId` and team size > 1) a **discussion window** holds even the
  submitter's options disabled; the hold lifts when the timer ends or every
  teammate's suggestion is in. The window is 30 seconds
  (`DISCUSSION_WINDOW_SECONDS`) unless the class sets its own deliberation
  time (10–60 s, hub Settings): `app.js _applyClassSettings` caches the matched
  class's `deliberationSeconds` as `localStorage['marsvet-deliberation-seconds']`
  (removing it when the class has none), and
  `DecisionSystem.resolveDiscussionWindowSeconds()` reads it once per fresh
  decision, falling back to 30 for anything missing or out of range. A device
  that carries a research arm always gets 30, whatever is cached: the resolver
  asks `ConditionSystem.getCondition()` and the persisted `marsvet-condition`
  blob first (`_deviceResearchArm`, read-only), and any `AR_*` or `PAPER_*`
  value means the study's window, which is part of its timed manipulation.
  `decision_made` records the window in force, so 30 for those decisions. The
  AR page has no live listener, so a teacher's change applies from the next
  scene load.
  Leaving and reopening the page resumes the clock rather than restarting
  it, capped at the window the decision opened with. The window runs unseen
  (owner's test of 7 Dec 2026, second round): `#decision-timer` stays hidden
  and empty, and its end says nothing on the page ("Discuss: 10s" and "Time to
  decide!" read as a time limit on the decision, which there is not).
- **Recorder gate** — only the holder of the Recorder's seat submits the
  **official team answer**; other roles' taps are advisory suggestions. The
  seat is the Recorder's while their phone checks in, from any station of the
  scenario; when it has been silent for `RECORDER_QUIET_MS`, or the Recorder
  never came, it passes by itself, for the rest of that station, to a teammate
  there (the last to stand in, else the Critic, the Narrator, the Navigator;
  `teamSeats`, `js/recorder-seat.js`; the rule and the record are in
  04-collab-realtime.md). Nothing on the card asks the team to take it.
  Until 7 Dec 2026 a link ("No Recorder in your team? Submit the answer
  yourself.") let any teammate unlock the options.
  Both go to the Firestore **`teamDecisions`** doc
  `{teamId}__{scenarioId}__{decisionId}` (`_teamDecisionDocId`,
  decision-system.js): suggestions merge into a `suggestions` map of
  role → optionId (`_publishSuggestion`); the official pick writes
  `optionId` and `submittedByRole` (`_publishOfficialAnswer`), which the rules
  keep as first written.
- **The page** (owner's test of 7 Dec 2026, second round, seam
  `DECIDE-PAGE`): Decide takes everything under the header, the scene, the
  findings panel and the bar, and scrolls by itself, its content in one column
  of at most 640 px (`.decision-container`, top at `--sv-head-bottom`, which
  `placeDecidePage` measures). The header stays: its ← Back
  (`goBackSmart`) closes the page first, and Escape does too. MarsArDialogs
  marks it a labelled region (`page: true`), gives it focus itself, holds no
  Tab in it, and makes what it covers inert while it is open. It was a card in
  the middle of the scene with a "−" of its own.
- **A suggestion closes the page** (owner's test of 12 Dec 2026, seam
  `DECIDE-CLOSES`): `suggestOption` dispatches `decision-suggested`, and the
  viewer closes the page (`minimizeDecision`: the window runs on) and says
  "You suggested A to the Recorder" in the chip over the station's name
  (`showHeadChip`, shared with a teammate's share). The Decide button reopens
  the page, where another tap changes the suggestion and closes it again. A
  team answer that comes in with the page closed is said in the same chip
  ("The Recorder sent the team's answer: A"), and the button reads "See answer"
  until the page is opened. A student the Recorder's seat passes to meanwhile
  reads "You send the team's answer", and the button "Send answer". The
  sender's page is not closed by a tap: it asks to confirm, then shows the
  feedback with Continue. The app counts no votes: whoever sends chooses.
- **What the card says** (owner's test of 7 Dec 2026, seam `READING-LOAD`):
  one line above the options, "Suggest an answer. The Recorder sends it."
  (`_renderGateNote`), naming the seat's holder once it has passed ("… The
  Critic sends it."; «Τη στέλνει ο Κριτικός.»). The status line under it
  starts empty and speaks when there is news (the team's answer); its
  "Waiting for the Recorder…" said the lead line again and went on 7 Dec 2026
  (second round). The Recorder, during the discussion window, reads "Discuss
  first. You can send when all have suggested."; the heir
  reads "The Recorder is away. You send the team's answer." («Ο Καταγραφέας
  λείπει. Στέλνεις εσύ την απάντηση της ομάδας.»). Who suggested what shows on the options themselves, a small
  badge per role and "You" for this device's pick (`_renderSuggestionBadges`,
  inside the option so a screen reader reads it with the option). Before, a
  three-line box, "Your suggestion for the Recorder: B" and a separate "Team
  suggestions:" line said it. The guide's tip on the card arrives folded to
  one line (`js/dialogue-system.js`).
- **Live sync** — every teammate subscribes the doc (`_subscribeTeamDecision`). Suggestions stream into per-member vote telemetry and the
  option badges; an arriving official answer is mirrored by `_applyRemoteAnswer`, which locks the options, shows the same NPC feedback, records
  history with `remote:true`, cancels an open confirm dialog on a would-be
  second submitter, and dispatches `decision-made`.
- **Selection** — `selectOption` runs the confirm step, guards the
  remote-answer race, records the submitter's vote, computes
  consensus/voting-pattern research fields, shows feedback with points, and
  publishes the official answer. The confirm is a step in the page
  (`_styledConfirm`): the other options step aside, the chosen one stays, and
  "Do you want to select this answer?" with Choose again / Confirm comes under
  it. Until 7 Dec 2026 it was a card over a dimmed screen that showed the
  chosen answer a second time.

## Writing task, drafts, submission

`showWritingTask()` (app.js) opens `#writing-screen` for
`location.writingTask`: progress strip, task-type badge, the authored
bilingual instruction, the AR-findings box, the hotspot checklist, and the
scaffolding below. Since the owner's test of 7 Dec 2026 (seam `READING-LOAD`)
the instruction shows its first sentence when the form below lists the rest
(`_renderTaskInstruction`; the whole instruction where there is no
template, and always when a teacher wrote it). The form does not carry the language the task asks for, so
since the owner's decision of 18 Dec 2026 (seam `LANGUAGE-AIM`) a task's
`writingTask.languageAim` stays on a line of its own under that first
sentence while the template is on screen ("Use past tense for events that
already happened."); the printed set's report side carries the same aim
under its task. Nothing else is added: the Rashomon "still to gather" nudge
(`RashomonNarrative.getWritingPrompt`) is gone, and in the asymmetric arm
four role marks under the task show who has told the class (`#writing-told`,
`_renderToldTicks`, a tick on each role that has told; never on the training
scenario, nor in the symmetric arm or the demo). A watcher's banner is one
line, with the button to write unchanged.

**Scaffolding**:

- Level is week-based — `ResearchConfig.getScaffoldingLevel`
  (`js/research-config.js`): week 0 HIGH, weeks 1–3 HIGH, weeks 4–6 LOW,
  anything out of range HIGH. There is no MEDIUM. A teacher "Add scaffolding"
  intervention can raise it per team (`_getScaffoldOverride`, app.js). In a class
  of the Same tool study the condition decides it in every week but training
  (`_scaffoldingLevelNow`), and that intervention has no effect.
- **HIGH** renders a fill-in-the-blank template. **LOW** shows a textarea. **NONE**,
  the Same tool study without scaffolding, shows the full task and a textarea, and
  hides the whole writing help (`#scaffolding-section`). A task that asks to complete a
  form has another wording there (`writingTask.instructionWithoutForm`).
  `extractChecklistFromTemplate` builds the checklist from the HIGH template:
  the parts the team writes, without the report's own title and the lines that
  come filled in ("Location: …", "Case: …").
  It skips underscore dividers, keeps each
  checkbox's original tracking index and shows every heading beyond
  the first eight slots as plain text. With a task prompt and no template,
  the full instruction stands alone. For open writing, `renderSceneObservations`
  reminds students to choose details appropriate for the reader.
  A mid-task change of level preserves in-progress work (`switchScaffoldLevel` with
  `preserveWork`): free text stays in its box when help is added, and a form the
  team has begun stays when it is taken back, though LOW and NONE carry none.
- **Writing supports** (`_resolveWritingSupports`, `_renderWritingSupports`):
  a toggle per support the week's level allows — word bank, sentence starters,
  worked example, hints — each starting as the class's CEFR level says
  (`getStudentCEFRLevel`, the scenario's `cefrVariants`). HIGH: word bank
  visible, worked example available; LOW: word bank hidden (revealable), no
  example. The sentence starters are the list for the task's genre
  (`writingTask.genreFamily`: a report, a reply to a customer or guest, an
  internal note; `getSentenceStarters`), the general list for a task without
  one. A word-bank or starter chip inserts through `insertStarter` into the
  blank last written in (HIGH) or the textarea (LOW), never into a watcher's
  read-only form. Toggles are logged (`writing_support_toggled`), the delivery
  once per task (`scaffolding_intensity_delivered`). Each support's chips wrap
  from line to line (`.ws-chips`). The word bank has six words or more for a
  class at any level (`10-i18n-content.md`, "Helper words"); on a Greek page each
  shows its short Greek (`_greekWord`), and a tap writes the English alone.
  On the form the same words open under the blank in use with "Words" /
  «Λέξεις» (`_placeBlankWords`, `toggleBlankWords`; seam `WORDS-AT-THE-BLANK`):
  one row in the page's flow, folded at first, which goes along to the next
  blank while that blank stays where it was tapped. No row in a watcher's form,
  after sending, or where no word bank is offered.
- **Layout** (every class, since the user test of 2 Dec 2026): the form comes
  first and flows in the page; `renderStructuredTemplate` puts each line in a
  `.tpl-line` block, each blank in a `label.tpl-field` with the words before
  it and each checkbox in a `label.tpl-check` with its option
  (`MARSVETApp._groupTemplateParts`), and app-styles.css ("The report form,
  every class") gives every blank 44 px and, on a phone, a row of its own.
  The wrappers add no text and the "Words" row is left out, so
  `_serializeStructuredTemplate` returns the same report as before, which the
  hub's answer key relies on. The Submit bar
  (`#writing-actions`) stands in the page right after the form, with
  "4 of 10 blanks filled" (`_updateFillCount`); where the count does not fit
  beside the button (Greek on a phone) the button takes a row of its own
  below it. Until the owner's phone test of 8 December 2026 (seam
  `ONE-LAYER`, third sweep) the bar was fixed at the foot of the screen with
  the form scrolling under it. At every width, `_relocateChromeIntoScreen` puts
  "Need help?" at the end of each screen's content. On the writing screen
  it follows "Help me write" and the glossary ribbon in `.writing-content`.
  The writing supports follow the Submit bar in "Help me write" (`<details id="scaffolding-section">`), open on
  arrival in a class with a research arm (`_hasResearchArm`), so every support
  the week shows on arrival is shown there as before, and folded in a class
  without one and in the demo (`_setWritingHelpOnArrival`); a teacher's live
  "Add scaffolding" opens it. In the Greek app «Γράψε στα αγγλικά» stands over
  an English form (`_applyWriteInEnglishNote`). The lesson clock in the header
  is labelled "Lesson", small and quiet, and is the screen's only clock.
- **Autosave**: 1 s debounce on both surfaces → `saveDraft(true)` →
  `this.responses[scenarioId][key]` and `localStorage marsvet-responses`.
- **Recorder-only writing** (`_applyWritingRoleGate`, app.js): the
  designated writer is whoever holds the Recorder's seat
  (`_isDesignatedWriter`, app.js — merged roles count; solo and `noteam`
  channels are always writable; the seat passes as at a decision, above). Everyone else sees the same form read-only,
  mirroring the Recorder's keystrokes live through the Firestore
  **`teamDrafts`** doc `{channel}__{scenarioId}__loc{N}`, where the channel is
  the teamId, else `code_<TEAMCODE>`, else `noteam` (`marsvetTeamChannelKey`,
  app.js; `_publishDraft` / `_subscribeTeamDraft`). Watchers get one line
  ("The Recorder is writing. Tell them what you found." / «Ο Καταγραφέας
  γράφει. Πες του τι βρήκες.», naming the heir once the seat has passed); the
  heir's form opens with "The Recorder is away. You write the team's report."
  and the Recorder's last broadcast carried over (`_seedFallbackFromRecorder`).
  Until 7 Dec 2026 watchers also had a takeover link, hidden while the
  Recorder's broadcast was fresher than `RECORDER_QUIET_MS`. A
  watcher's Submit is relabelled Continue and just advances.
- The report is untimed (owner's test of 7 Dec 2026, second round, seam
  `REPORT-UNTIMED`): the team writes for as long as it needs, and the lesson
  clock ends the lesson, sending every report in progress
  (`_handInAtTheEnd`, app.js). In a later lesson with the same scenario
  the team writes on in the report that end handed in, which is sent again once
  something is added; a page left open is at the same station still, an app
  opened anew at the first (seam `LATER-LESSON-REPORT`,
  [04-collab-realtime.md](04-collab-realtime.md)). `showWritingTask` starts no
  `WritingTaskTimer` and drops a deadline a tab parked before the change.
  Until then a per-task timer ran the Integrated Output phase (5 min, 30 s a
  blank on a long form) and auto-submitted on expiry.

**Submission** — `submitWritingTask` (app.js) guards re-entry and
delegates to `_submitWritingTaskInner` (app.js), which runs, in order:

| Gate | Behaviour |
|---|---|
| Revision refusal | `_revisionReadOnly()` refuses the submit and shows the revision notice |
| Auto-submit dedupe | an auto-submit for a location already in `_submittedLocations` is skipped; a manual re-submit is still allowed. The re-entry guard for a submit already in flight is `_submitting`, in `submitWritingTask` (app.js) |
| Completed-scenario refusal | a finished scenario cannot be re-submitted |
| Non-writer advance | watchers continue without submitting; the lesson's end moves nobody on (seam `END-STAYS-AT-STATION`) |
| Hotspot observation gate | manual submits blocked while `ARHotspots.getObservationState()` reports `total > 0 && !complete` (a location with no hotspots never blocks); logged via `LA.logHotspotSubmissionBlocked`. Auto-submit bypasses it so end-of-phase data is still captured |
| `SessionLock.canSubmit()` | a locked session refuses manual submits, logs the attempt, and lets the timer's deadline capture through |
| Empty-submission gate | reads live `<input>`s (`_getWritingResponseStats`), not serialized prose; logs `empty_submission_blocked`. Auto-submit bypasses it |
| Review sheet | `MarsStates.showSubmitReview`, titled "Review before sending" for every role — vocabulary used (`_vocabularyUsed`: the scenario's word lists and the scene's Finding Builder words, in any form of the word; display only, the pending submission's `vocabUsed` is counted as before), roles taken in the team, and on a fill-in slip its blanks filled (free writing keeps the recommended length). With blanks still empty it asks "6 blanks are still empty. Send anyway?"; the words of an option nobody ticked ("[ ] Other: ___", `_isUntickedOption`) are not such a blank; "Keep editing" aborts cleanly |

Then the transactional pending submit: `SessionLock.writePendingSubmission`
(`js/session-lock.js`) creates
`pendingSubmissions/{teamId__scenarioId__locN}` with `status:'pending'` and
`pendingUntilMs = now + PENDING_WINDOW_MS` (30 s, `js/session-lock.js`).
Every teammate's listener renders the undo strip and locks the form. The
strip stands in the page (`js/ms-states.js` `placeInPage`): on the writing
page right after the Submit bar, on any other page under the header (seam
`ONE-LAYER`, third sweep; it was fixed over the screen's foot). On
finalize the transaction winner fires `LA.trackWritingSubmission` (→
`writingSubmissions` / `events`) and consensus tracking; an Undo restores
drafts everywhere. A device whose student has withdrawn never wins: it does
not commit, and it keeps no Recorder's seat, so a teammate in the research
writes and sends the report (`RECORDER-NOT-IN-RESEARCH`); while it still holds
the seat, Submit sends nothing and says so. The winner may be a teammate's device (the Recorder often leaves for
the AR view inside the window), so the research exports credit the report to
the session of the student named in its `recorderStudentId`
(`ar-app/analytics/report-credit.js`). If the write is not acknowledged within
`MARSVETApp.OFFLINE_SUBMIT_TIMEOUT_MS` (6 s, app.js), rejects, or resolves
`null` (refused: no Firestore handle, consent withdrawn, missing field or a
failed `set()`), `_localSubmitFallback` commits locally so offline work is
never lost. `CASES.validateInfoIntegration` computes the integration result.
`_finalizeTeamDraft` stores the submitted text and original `integrationScore`
in the shared `teamDrafts` document.

`CollabUI.createIntegrationFeedback` uses the actual input mode. Open writing
gets a bilingual receipt and an explanation of teacher assessment, without
a percentage or automatic verdict. Structured forms keep their percentage
and checked answers (`_checkedBlanks`), even when some fields have no answer
key. A wrong or empty blank can show an accepted answer. Its label is the
words before it, ended cleanly for the screen (`AnswerKey.shownLabels`).

`proceedAfterWriting()` (app.js) advances to the next location, or —
before completing — sends the team back to any skipped report
(`_firstUnfinishedWritingLocation`, fail-open on degraded reads).

## Completion and student-progress.html

`showCompletion()` (app.js) flushes duration and phase logs, calls
`trackScenarioCompletion` with the story's time (from its opening to now, kept
across page loads in `marsvet-story-clock`; the minutes on the stamp are the
same figure and stop here), ends LivingStory, appends the id to `localStorage
marsvet-completed-scenarios`, clears the resume pointer, renders the completion
stamp and a team-truth summary fetched from the shared docs (so non-recorders
see the real submitted work, not their empty local copy), and offers "View the
weekly leaderboard" (`student-progress.html?focus=leaderboard`) and "Start New
Scenario" (`_exitToScenarios`, which re-applies the live-session gate).

`_renderClosingLine` lists available structured report scores and gives
"Great work!" only when every station has a structured score of at least
80%. With no scores to show, it simply confirms completion.
`_renderCompletionSummary` shows the teacher assessment note if any response
is open or its input mode is uncertain. With no readable response it omits
the writing verdict. Teamwork measures and decision counts remain separate.

`ar-app/student-progress.html` is a standalone page with five tabs — Growth,
Journey, Standings, Feedback, Research (`?tab=` deep-linkable;
`?focus=leaderboard` opens Standings; `?scenario=` opens Journey):

- **Journey** lists the stories with their reports ("Read your reports"). A story
  the team has not finished lists the reports that reached the team's record:
  the screen at the end of a lesson opens the page there ("See my work").
- **Grades and feedback** (each under its story's title and its station) read
  Firestore `gradingDecisions`
  `where('teamId','==', <marsvet-team blob teamId>)`, skip any doc without
  `graded === true`, and map `grade` (a number out of 100, rendered as the
  display string), `feedback` and `gradedAt` (student-progress.html).
  Server-side, the `gradingDecisions` read is scoped through the team roster —
  the same anchor the `/teams` rule trusts (the roster clause of the
  `gradingDecisions` read rule in `firestore.rules`), pinned by
  `tests/firestore-rules/student-reads-own-grades.test.mjs`. There is
  deliberately no extra client-side "week finished" gate: a grade exists only
  after the teacher graded. Competency bars keep computing from local evidence.
- **Standings** — `LeaderboardSystem` / `LeaderboardUI` render a weekly-snapshot
  view (`weeklySnapshot: true`, student-progress.html) so rankings do not
  shuffle mid-grading. A student sees their own team and the two teams adjacent
  to it (±1, `getAdjacentTeams`), the others pseudonymised. A team that has sent
  reports and stands on no published board yet (the lesson ended before its
  completion screen) reads that the teacher publishes the standings after the
  lesson (`hasSentReports`); paper-arm students
  get the same ±1 window from the class standings resolved by class name and
  owning `teacherUid` from `marsvet-active-class-session`.
- **Research** — links the T1/T2/T3 questionnaire waves
  (`research-questionnaire.html?t=N`), with done-state from `localStorage
  marsvet_questionnaire_done`. The state goes with a sign-out; a wave that was
  sent before is ticked again, without a date, once its link has been opened.
- **Paper-arm students** (`?paper=1` or a persisted PAPER condition): Growth,
  Journey and Feedback are hidden and Research is the default tab.
- Growth and Journey are computed from local evidence (`la_session_*` archives,
  `marsvet-completed-scenarios`, words written) and the team's record of its
  handed-in reports, whose words count in a story still in progress too.
  `loadTeacherStories` lays the
  stories of the class's teacher over the catalogue first, so each stands there
  by its title.

## Guest and demo

**Guest** — "Continue as Guest" on the login page.
`marsvet_guest_mode='true'`, which a declined consent sets too, shuts off LA and
FirebaseService writes everywhere, and `js/guest-mode.js` is consulted on every
page including `scene-viewer.html`. A student who declined with an account works
on with the class team (07-security-privacy.md, "Guest mode"). With no account,
`_isGuestSolo()` (app.js) makes the flow solo: Start
needs only subject and role; `enterAfterTeamSetup` skips the live-session gate;
the team channel is `noteam` so the writing and decision gates degrade open;
the landing copy switches to guest wording (`refreshGuestLandingState`). Guests
are excluded from roster placement, from the owning-teacher stamp
(`_stampOwningTeacher` skips anonymous users) and from `_courseComplete`
revision.

**Demo** — `ar-app/demo.html`'s "Enter as a student" sets the per-tab flag
`sessionStorage['marsvet-demo-mode']='1'` and opens `index.html`.
Opened in a new tab, the student and the teacher door lead to
`demo.html?enter=student` / `?enter=teacher`, which goes through the door in that
tab: a new tab does not get the flag of the tab it came from.
`firebase-config.js` then `document.write`s `js/demo-mode.js`, which replaces
the Firebase compat surface with a localStorage-backed stand-in (`__fakefs`,
`js/demo-mode.js`), pre-passes the entry gates, puts a DEMO bar with an exit
at the top of every page (in the page's flow, so it covers nothing), and seeds the class "Demo · HVAC & Refrigeration" (`C00`, track
`hvac`, Week 1, 10 s deliberation) with eleven sample students already placed
in three teams of four: `T001` "Team Demo" (code `MARS-DEMO`: the visitor's
own account plus Students A–C on the roster, a sample captain and size four,
so the visitor joins as a member with no size question and can pick any
role), `T002` "Team Phoenix" and `T003` "Team Odyssey", whose students have
joined. The open demo carries no research arm (no pin, no
team condition), so its Information, Deliberation and Leaderboard settings can
be changed; the research controls sit behind the hub's research mode. A
`DEMO_SEED_VERSION` in `js/demo-storage.js` empties an older open-demo
namespace once, so returning browsers get the current sample data. In the app, `_isDemoMode()` (app.js) opens everything: the week
is always 6, the live-session lobby and every session-window lock are bypassed,
and `_mayBrowseScenarios` always allows the picker. Everything the demo stores
sits in the tab's own localStorage namespace (`js/demo-storage.js`, prefix
`demo-open:`, installed by `js/boot-watchdog.js` before the page's head
scripts), which the exit link empties, as does the first entry of a new visit
(a tab without the demo flag, or one that has only been in the camera demo,
`camera-demo-only`, `demo.html`); the sample is seeded once per
visit, so what a visitor removes stays removed on a reload. Where a browser cannot set up the
namespace, the demo writes the shared keys as before, and its residue is swept on
exit or on the next real visit (`marsvet-demo-touched` →
`MARSVET_clearDemoResidue`). "Enter as a teacher" also puts a class at work
beside it, "Demo · Tourism & Hospitality" (four simulated teams in a running
session, for the live dashboard; see 04-collab-realtime.md, Demo mode).

The open demo's student entry (`installOpenDemoStudent` in `js/demo-mode.js`,
under the `demo-open:` namespace and the camera demo's `demo-cam:`, never in the
walkthrough) runs at the camera demo's stations too, since they are the same
demo (owner, 12 Dec 2026: "there is just demo"): at a station page or its
report the visitor is placed in Team Demo as its fourth member, holding the
role chosen for the station (`placeCameraVisitor`). It adds seven things:
- **Consent.** It passes the research consent form through the form's own
  "I agree", in the demo's namespace, and Team Setup says so
  (`app.consentStatus.demo`, `updateConsentManagementUI`).
- **Week 0 follows the class's Information setting.** `window.
  MARSVET_DEMO_FOLLOWS_CLASS_INFO` lets `_visibilityCondition` (app.js) and
  scene-viewer.html skip the training rule ("everyone sees everything") when
  the device has no arm; with no arm, `ConditionSystem.isAsymmetric()` /
  `isSymmetric()` answer from `marsvet-class-info-mode` (a real arm always
  wins, and `getCondition()` is untouched, so nothing records an arm).
- **Simulated teammates.** When a station's `teamShares` record is watched,
  `MARSVET_DEMO_ON_SHARE_WATCH` shares the other three roles of Team Demo about
  15, 30 and 45 s later, as teammates' devices would. The visitor's roles come
  from `window.app`, or on the AR page from `?role=` and `marsvet-team`; with
  no known role nothing is simulated. A teammate never holds the visitor's
  role (a share of it they made is taken back before the first snapshot) and
  never rewrites a role already shared.
- **A simulated Recorder at the decision point.** On the student pages it
  watches Team Demo's `teamDecisions` records; about 5 s after a visitor who
  is not the Recorder suggests an option (and not inside the decision's
  discussion window, counted from when the decision opened), it writes the suggestion as the team's answer with
  `submittedByRole: 'recorder'` and `demoSimulated: true`. The decision
  system mirrors it as any Recorder's answer and says "Your Recorder
  (simulated in the demo) confirmed your suggestion: B."
- **One story for the visitor** (decisions 17 and 20 of the demo review, the
  user test of 2 Dec 2026 and the owner's test of 7 Dec 2026; all behind the
  flag below): in the team block a told teammate's tile opens under the four
  tiles to one line of what they said (`MarsBriefingV3.saidLine`: their piece
  when it runs to 30 words or fewer, else the opening sentences of their key
  detail that fit 30 words, always the whole first sentence; in class the
  tile is the role and a tick, the piece being spoken), with "Demo: tap a
  teammate to see what they said."; above the report's form, under "Demo:
  you write for the team." for the Recorder and "What your teammates told
  you" for a visitor in another role, each teammate who has told says that line,
  in time order, one at a time on the first arrival (`_renderDemoTeamShared`,
  `_demoTellStaggerMs` apart, 2.5 s, the next teammate shown as speaking),
  in English, the language of the report. Before 7 Dec 2026 a note with a
  "Go to the form" button and "What your team shared", each teammate's whole
  piece and findings, stood there. The simulated teammates' shares count in
  the visitor's teamwork score (`_trackDemoTeammateShares`); and Scenario
  Complete lists the whole team and takes "Times you shared something" and
  "Contributions" (pieces shared, reports sent, decisions taken part in) from
  the run's own records (`_demoRunCounts`).
- **A simulated Recorder for the report** (owner, 12 Dec 2026: the demo follows
  the class's rules). The Recorder writes the team's report, in the demo as in
  class. A visitor in another role has a watcher's writing page ("The Recorder
  is writing. Tell them what you found.", the form read-only, Continue for
  Submit), and the simulated Recorder writes the report through the live-draft
  record a Recorder's device broadcasts (`teamDrafts`), a blank every 2.5 s
  from 4 s after the visitor's form starts following it
  (`MARSVET_DEMO_ON_DRAFT_WATCH`), then sends it as a Recorder's device does:
  the pending submission with its 30 s Undo (sent again 10 s after an Undo,
  three times at most), with the score its report check gives
  (`CASES.validateInfoIntegration`, run on a copy so that the visitor's own
  record keeps only what they did), which Scenario Complete shows each
  teammate. It writes what the team found, never the answer key: each role's
  piece (the visitor's own taken as told) in the blank that asks for that
  role's part, else in the next open blank in the station's time order, then
  the findings the visitor logged. A teammate's piece goes in once they have
  told it (their share; the Recorder knows its own), in the blank it takes
  once the whole team has told, and the report goes once everyone has told
  (after a minute's wait at most, with what was told). A checked blank takes
  only a word its answer accepts, from a piece or finding about that blank, a
  number only as written whole (beside its unit or in a text about the
  blank), and no word twice; a blank that is a role's name alone takes the
  name of its holder; the date and the team's name are filled in and the
  boxes are left to the team. A report with nothing in it is never sent.
  Before 12 Dec 2026 the visitor wrote the report in every role
  (`_demoVisitorWrites`). It works from the station's data (what each role
  tells, the form's blanks and boxes, its template and answers), read from
  the visitor's page while it shows the station and kept, so it goes on when
  the visitor leaves the report page. A visitor who taps Continue before the
  report is sent has it write every teammate's piece and send the report at
  once, with its score (`MARSVET_DEMO_ON_DRAFT_LEAVE`, from
  `proceedAfterWriting`).
- **The demo's decisions** (owner's test of 7 Dec 2026): on each decision the
  simulated teammates who do not hold the Recorder's seat suggest, 3 s apart,
  through the same `teamDecisions` record a real tap writes, so the options
  show their badges; their picks are a fixed rotation over the options from a
  start the decision's id sets, never the same option for two teammates and
  never chosen for being right. The simulated Recorder waits for those
  suggestions (twelve seconds at most) before it confirms the visitor's. The
  demo never passes the Recorder's seat: its Recorder always answers.
- In **every class**, the station's phase notices stop once any teammate
  sends the report (`_reportSentHere`, `_noteTeamReportSent` from the
  pending-submission listener). The stamp counts stations and the scenario's
  "new words", and its route has a stop per station (`routeSvg`,
  js/ms-states.js).
  The progress page says its numbers are a sample, and its leaderboard is an
  example class, where a sample team is marked "(You)" only under the
  visitor's own team name. Real classes run none of it.
- **What the simulated team changes in the app** (`window.
  MARSVET_DEMO_SIMULATED_TEAM`): Team Setup says "Members: 1/4 · 3 more are
  simulated in this demo"; and the review before sending counts the simulated
  seats.
- **After a report** ("Continue →", `proceedAfterWriting`) the next station
  starts with its own sharing state in every class: `_advanceNarrativeToStation`
  moves `RashomonNarrative` as Next and Previous do. Before that fix (decision
  1 of the demo review) only the demo did.

## PWA notes

`ar-app/sw.js` precaches the whole student path — `index.html`, `app.js`,
`scene-viewer.html`, `student-progress.html`, `student-login.html`,
`research-questionnaire.html`, `paper-survey.html`, the split scenario bundles,
the `js/` modules and `offline.html`. It serves navigations network-first with
a timeout, falling back to the cache and then `offline.html`. `CACHE_NAME`
(`sw.js`) is stamped with the git short-SHA at deploy by the hosting
predeploy hook `node scripts/bump-version.mjs` (`firebase.json`). Hosting
rewrites unmatched paths to `index.html`, which is why every page names its
favicon explicitly.

## Where state lives

### Page memory — lost on any navigation, including the AR round-trip

`window.app` fields: `currentScenario`, `currentLocationIndex`, `currentRole`,
`teamId` / `teamName` / `teamCode` / `teamVerified` / `isCaptain`,
`_liveSession`, `_inLiveScenario`, `_liveClassId`, `_revisionMode`,
`_roleClaims`, `_submittedLocations`, and all listeners. The
AR handoff is a real navigation, so anything that must survive it is mirrored
to localStorage.

### sessionStorage (per tab)

| Key | Written by | Meaning |
|---|---|---|
| `marsvet-entered` | login page / gate / demo | passed the student login gate in the current tab |
| `marsvet-demo-mode` | `demo.html` | per-tab demo flag; drives `demo-mode.js` injection |
| `marsvet-teacher-entered` | demo bootstrap | passes the hub gate in demo |
| `marsvet-seat-entry` | `js/recorder-seat.js` | when the device entered the scenario in the running lesson |
| `marsvet-hints-seen` | `app.js` | the teacher's messages the tab has had, with their team |

### localStorage (per device/browser)

| Group | Keys |
|---|---|
| Identity & consent | `marsvet_research_consent`, `marsvet_guest_mode`, `marsvet-student-id`, `marsvet-participant-id`, `marsvet_pseudonymised_ids`, `marsvet-owner-uid`, `mars-vet:tour-seen-v1` |
| Team & class | `marsvet-team`, `marsvet-team-name`, `marsvet-active-class-session`, `marsvet-condition`, `marsvet-condition-assignments`, `marsvet-current-week`, `marsvet-deliberation-seconds`, `marsvet-class-info-mode` (the specialization lives inside the `marsvet-team` blob; nothing writes a `marsvet-specialization` key) |
| Session clocks & locks | `marsvet-live-cache`, `marsvet-live-session-ended`, `marsvet-end-owed`, `marsvet-local-session-window`, `marsvet-session-timer`, `marsvet-station-clock`, `marsvet-story-clock`, `marsvet-tab-<id>`, `marsvet-tabs-asked` |
| Progress & work | `marsvet-active-scenario`, `marsvet-completed-scenarios`, `marsvet-responses`, `marsvet-response-times`, `marsvet-submitted-<draft id>`, `marsvet-end-capture-<draft id>`, `marsvet-reopened-<draft id>`, `marsvet-finalizing`, `marsvet-seats`, `marsvet:findings:<key>`, `mvet:tapped:<locationKey>`, `la_session_*`, `marsvet_questionnaire_done` |
| Prefs & ops | `marsvet_language`, `marsvet-font-scale`, `marsvet-disable-gate`, `marsvet-debug` |
| Offline queues | `marsvet-erasure-queue`, `marsvet-fb-offline-queue`, `marsvet_questionnaire_queue`, `marsvet-paper-micro-surveys` |
| Demo | `__fakefs`, `marsvet-demo-touched` |

### Firestore (project `ar-vet`; rules in `firestore.rules`)

| Collection / doc id | Student-side use |
|---|---|
| `students/{uid}` | own profile; `teacherUids` arrayUnion stamp |
| `deletedStudents/{uid}` | own tombstone read (removed account) |
| `teachers/{uid}` | gate read (activated teacher) |
| `classSessions` | live-session gate (auth read) |
| `teams` | roster-scoped read; membership-field writes only |
| `roleRotationHistory/{teamId}_w{N}` | role claims |
| `teamDrafts/{channel}__{scenario}__loc{N}` | live draft mirror + finalized team truth |
| `teamDecisions/{teamId}__{scenario}__{dpId}` | suggestions + official answer |
| `teamShares/{teamId}_{scenario}_loc{N}` | perspective shares |
| `pendingSubmissions/{teamId}__{scenario}__loc{N}` | 30 s transactional submit window |
| `writingSubmissions`, `sessions`, `events` | analytics, stamped with `teacherUid` for teacher-scoped reads |
| `gradingDecisions` | roster-scoped student read of grade + feedback |
| `help-requests` | student "Need help?" notes |
| `conditions` | create-only from students |
| `pseudonymised_ids` | mapping persistence at consent |
| `deletionRequests` | erasure requests (processed by `scripts/process-deletion-requests.mjs`) |
| `teacherClasses` | week-unlock reads |
| `subjects`, `customScenarios`, `customScenes` | teacher-authored content reads |

---

[← Architecture index](../ARCHITECTURE.md) · [Firestore data model](../DATA_MODEL.md)
