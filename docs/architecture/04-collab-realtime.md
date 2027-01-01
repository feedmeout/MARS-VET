# Collaboration and realtime

There is no server-side realtime code: the project runs no Cloud Functions.
Every realtime behaviour below is client ↔ Firestore: `onSnapshot` listeners,
client transactions, and deterministic document ids.

Surfaces that matter here:

| Surface | Loads | Notes |
|---|---|---|
| `ar-app/index.html` | `ar-app/app.js` + `ar-app/js/*` | The student shell; holds most listeners |
| `ar-app/scene-viewer.html` | its own inline JS, **not** `app.js` | Separate page navigation — shapes several designs below |
| `ar-app/student-progress.html` | `js/leaderboard-system.js`, `js/leaderboard-ui.js` | No `FirebaseService`; ranks from the teacher-published `classLeaderboards` snapshot |
| `ar-app/hub.html` | `js/team-manager.js`, `js/team-manager-ui.js` | Teacher hub, session control |
| `ar-app/teacher-dashboard/` | `dashboard.js`, `attention-queue.js` | Orchestration dashboard |
| `ar-app/analytics/teacher-dashboard.html` | `js/leaderboard-system.js`, `analytics/firebase-service.js` | Publishes leaderboard snapshots |

---

## Team formation — `ar-app/js/team-manager.js`

### Data model

One document per team in `teams`, mirrored in `localStorage` under
`marsvet_teams` (`STORAGE_KEY`). `createTeam` writes:

```js
{ id, name, code, classId, condition, createdAt, createdBy,
  maxSize: null, isConfigured: false, roster: [], members: [],
  captainId: null, isFull: false, isActive: true }
```

`members[]` entries added by a join carry `{ id, name, email, joinedAt, role }`;
`updatedAt` is added by the update paths, not by create.

A team the teacher forms at a known size (the hub's "Form teams",
`createTeam({ size })`, `createMultipleTeams(n, { sizes })`) is created with
that `maxSize`, `isConfigured: true` and `captainId: 'teacher'`
(`TeamManager.FORMED_BY_TEACHER`): the student app offers the size question
only to the first member of a team with no captain, so its first student joins
as a plain member at the teacher's size (the demo review, decision 12). The
mark is no student's trace for `_teamHadMembers`, and `leaveTeam` keeps the
teacher's size when the last student leaves.

- **`id`** is a pseudonymised `T###` from `window.PseudonymisedIds.mintTeamId`
  (device-local counter). The legacy `team_<ts>_<rand>` fallback fires **only**
  when the PseudonymisedIds module is absent (`team-manager.js`). If the
  `T###` space is exhausted, `createTeam` **returns null and refuses** rather
  than minting an id the research export cannot see.
  `createMultipleTeams` stops at the first refusal.
- **`createdBy`** is the teacher's Firebase uid; `createTeam` makes no team
  until the teacher's sign-in has restored. The literal `'teacher'` (or no
  field) is the legacy/unowned value. Class pseudo-ids collide across teachers
  (every teacher's first class is `C01`, every sandbox `C00`), so `classId`
  alone cannot scope a team. In `firestore.rules` (`match /teams/{teamId}`)
  teacher `update` and `delete` are bound to `teamOwnedByCaller()` (a legacy
  team: the admin, or a teacher whose class list holds its `classId`) and
  `create` to `createdBy` being the caller's uid; teacher **reads** stay broad —
  the global `T###` counter census reads the whole collection.
- **`code`** (`MARS-XXXX`, `generateTeamCode`) is an internal
  identifier. The student join-by-code UI is retired; students are placed via
  the roster. The `/teams` rule in `firestore.rules` states why: codes are a shared secret
  rules cannot validate on a query.
- **Sandbox**: `ensureSandboxTeam(specClassId, classCondition)` seeds
  or heals one recognisable team with code `MARS-1234` (`TEST_TEAM_CODE`), syncing only the healed fields via `syncHealFieldsToFirebase`.
- **Conditions**: `CLASS_CONDITIONS` — the four arms of the 2×2 and the two of the
  Same tool study, as in `js/research-config.js`. `getAllowedSizes(condition)` returns `[2,3,4]`
  for every arm, assigned or not: four roles operate in every team, and a
  team of two or three seats one student on a pair of roles
  (`TeamComposition.seatsFor`; see 01-student-flow.md, role claims).

### Joining — three tiers

1. `joinTeam(code, student, teamSize)` — synchronous, local-cache-only, then
   `updateTeam` → `syncMembershipToFirebase`.
2. `joinTeamAsync` — same, falling back to `fetchTeamFromFirebase(code)`
   (no caller in the app; kept as API).
3. `joinTeamTransactional(code, student, teamSize)` — **the
   production path**. A Firestore transaction on `teams/{id}` re-reads fresh
   state, so only one student claims the captaincy and concurrent joins append
   instead of clobbering.

Guards inside the transaction:

| Guard | Behaviour |
|---|---|
| Stale code | If the doc's `code` no longer matches the typed code the `T###` id was reclaimed by a re-seed — evict the local cache entry, fail with "team no longer exists" |
| Idempotent re-join | Matching `id` or `email` returns success without a write |
| Roster outranks capacity | A student whose email is on `roster[]` is never refused as full: `maxSize` is raised up to 4 inside the transaction |

`tx.update` writes exactly `members, captainId, maxSize,
isConfigured, isFull, updatedAt` — the same set the non-teacher rule
`hasOnly()`-locks in the `/teams` update rule of `firestore.rules`. Fallback to local `joinTeam` fires
**only** on genuine unreachability (`navigator.onLine === false`, error codes
`unavailable` / `deadline-exceeded`); contention failures surface as a
retryable error instead. The phones of a team that "Form teams" places join in
the same second: the rules refuse a member list made from an older copy
(`permission-denied`) before the version check a transaction retries, so
`_runOnFreshTeam` starts over from a fresh copy, up to four times, each phone
after a wait of its own. A cloud doc that vanished mid-transaction is reported
as "team no longer exists" unless the team was only ever local.

### Teacher-side removal and deletion

- `stripMemberFromTeamCloud(teamId, email, toId)` — the cloud strip shared by the
  team card's member × and the roster panel's move/unassign, transactional so a
  mid-flight student join cannot be erased. In a move (`toId`) the same
  transaction takes the seat on the new team, or refuses and leaves the student
  where they were. Afterwards, when it freed a seat,
  it best-effort retires the team's `T###` (`PseudonymisedIds.retireTeamId`;
  see Retiring an id below), then best-effort releases the removed student's
  current-week role claims in `roleRotationHistory`; past weeks are retained
  research data and left alone. (Account removal, `MCAllStudents.remove` in
  `hub.html`, strips rosters and seats with its own writes and then retires
  the `T###` of each team whose seat it freed, the same way; pinned by
  `tests/unit/account-removal-retires-team-id.test.mjs`.)
- `deleteTeam` first retires the team's `T###` when the team had members
  (`_retireTeamIdIfPlayed`), then `deleteFromFirebase` deletes the team document
  **and then** its `roleRotationHistory` claim docs — reclaimed `T###` ids
  otherwise inherit a dead team's claims and permanently grey the role picker.
  It returns the promise so `TeamManagerUI.confirmDeleteTeam` can await it.
- **Retiring an id.** The team's events, sessions and drafts outlive its doc,
  still keyed on the `T###`, so a deleted team that had members must never
  lend its id to a new group. `_teamHadMembers` reads the record: a seat in
  `members[]` (written by the student's own device), a `captainId`, or a
  `roster[]` entry (a rostered paper-arm device records its condition against
  the id even if its membership write never lands, and a student who leaves
  from their own device keeps their roster entry). The local copy decides when
  it shows any of the three; otherwise the cloud doc is read fresh, since students
  join from their own phones. `PseudonymisedIds.retireTeamId` then marks
  `pseudonymised_ids/team_T###` `{retired: true, retiredAt}` with an `update()`
  (re-registering the minted shape first when the doc is missing, because the
  create allowlist has no `retired`). It is best effort and never blocks the
  delete. A team whose joined students were all removed from the team card or
  the roster panel before it was deleted has no trace left for
  `_teamHadMembers` — `stripMemberFromTeamCloud` takes the roster entry, the
  seat and, with the last one, the captaincy — so the strip marks the id
  itself whenever it frees a seat, after its transaction commits. A mark on a
  team that still exists changes nothing: the census counts it like a live
  number. Counting `roster[]` is the conservative side: a team the teacher
  placed emails on and then deleted before anyone joined keeps its number too,
  instead of the census reclaiming it.
- `removeMemberByEmail` is deliberately cache-only; the caller owns
  the cloud write.

### Write patterns

`syncToFirebase` (whole-document `set(..., {merge:true})`) is used
**only for team creation**: merge-set replaces array fields, so a whole-document
write carries the teacher's stale `members[]` over students' transactional
joins. Everything after creation is field-scoped:

| Function | Writes |
|---|---|
| `syncMembershipToFirebase` | Student side, membership keys only |
| `syncTeacherFieldsToFirebase` | `roster` plus conditionally `condition`/`name`; never `members`/`captainId` |
| `_writeSeats`, `syncRosterRemovalToFirebase` | Per-entry `arrayUnion`/`arrayRemove` deltas, so a whole-array write cannot resurrect an email the erasure cascade removed. The first is a transaction that counts the seats on the server and refuses a fifth |
| `syncHealFieldsToFirebase` | `classId`/`condition` only, `update()` never `set()` — a heal must not resurrect a deleted team |

`setClassCondition(classNameOrId, condition)` restamps every team in a
class field-scoped and returns `{changed, synced}` so callers can warn when the
cloud write did not land.

### Hydration and id reclaim

- `refreshClassTeamsFromCloud(classId)` — replace semantics for one
  class (teams deleted elsewhere disappear), owner-filtered, then bumps the
  `T###` counter past everything seen.
- `syncTeamCounterFromCloud()` — reads the whole `teams` collection,
  computes max `T###` across cloud plus local plus the highest retired number
  (`PseudonymisedIds.highestRetiredTeamNum`, which reads only
  `pseudonymised_ids` `where('retired', '==', true)`), and calls
  `PseudonymisedIds.setTeamCounterFromLiveSet(max+1)`, **reclaiming** numbers
  freed by Delete All, which is what makes the exhaustion refusal practically
  unreachable, but never a retired one. Counting every registry doc instead
  would hold every number ever minted. When the retired read fails the pass
  only raises the counter (`bumpTeamCounterTo`).
- `loadTeamsFromFirebase` is merge-only legacy and cannot represent deletions;
  it has no caller in the app and applies the same owner (teacherUid) filter.

## Teacher team UI — `ar-app/js/team-manager-ui.js`

`renderTeacherPanel(containerId, classId)` renders the Teams sub-tab.
Everything re-renders through `_rerenderLast()`, which also repaints the hub's
`MCStudentRoster` panel.

- **Condition picker lock** (`_conditionPickerHtml`): with a pinned
  class condition (`_getClassPin`, reads the hub's
  `conditionAssignments`) the picker is disabled and locked to it. Until the hub
  has hydrated pins (`window.__mcConditionsHydrated !== true`) it
  renders a disabled "Loading condition…" option — "no pin" is otherwise
  indistinguishable from "not loaded" on a second device.
- **Card sizing** (`_renderCard`): `maxSlots = Math.max(team.maxSize || 4, rosterCount)`,
  so a 3-capacity team with 4 rostered emails shows `3/4` rather than a false
  green "Ready".
- **Removal honesty**: `removeMember` awaits `stripMemberFromTeamCloud`; the
  local cache is stripped only when the cloud strip landed, and a distinct alert
  covers `rolesReleased === false` (seat freed but weekly role not released).
- **Delete flows** await the cloud delete and re-hydrate on failure so "delete it
  again" has a card to click. `confirmDeleteAllTeams` re-hydrates
  before counting so the confirm covers the real list.
- `createTeams` has a re-entrancy guard (`_creatingTeams`)
  and reports partial creation when the id space refuses.
- All interpolated team and member strings are escaped through `_esc` —
  team names come from an anonymous-writable collection.

The hub's "Logged-in students" panel (`window.MCStudentRoster`,
`ar-app/hub.html`) lists teacher-scoped students via the `MCStudentQuery`
chokepoint (`hub.html`) and assigns them into a team's roster. The hub
hydrates a selected class's teams once per class selection, latched on
`window.__mcTeamsHydrated` (`hub.html`).

---

## The live session model — `classSessions`

### Teacher lifecycle (`ar-app/hub.html`)

`SESSION_STATES = { NOT_STARTED:'not_started', ACTIVE:'active', LOCKED:'locked', ENDED:'ended' }`
(`hub.html`). One document per lesson run; **a new document is minted per
Start** (`sessionId = 'session_' + liveStartTimeMs`), so a class's history is a
series of documents and the newest one is the truth of the class.

`startClassSession(opts)` (`hub.html`) publishes:

```js
{ sessionId, classCode,            // MARS-XXXX from generateSessionCode()
  className, classId, scenarioId, teacherId,
  startTime,                        // ISO
  liveStartTimeMs,                  // Date.now() — the shared clock epoch
  durationMs,                       // durationMinutes * 60_000, default 45 min
  week,                             // the class week on the server; absent without an answer
  endTime: null, autoLockAfterMinutes,
  state: 'active', submissions: [] }
```

`liveStartTimeMs` + `durationMs` are the shared clock. The publish goes through
`_sessionWrite` (`hub.html`), a timeout wrapper returning `false` on an
unconfirmed write, so the teacher is told students cannot join yet instead of
being shown a false success. A local `setTimeout` arms the silent auto-lock at
`durationMs` (`hub.html`). Before publishing, prior ACTIVE documents
for the same class are swept, scoped by `teacherId` and matched on `classId` or
`className` in code (`hub.html`) — an unscoped sweep once ended
other teachers' classes. `teacherEmail` was deliberately removed from the
payload (`hub.html`): `classSessions` is readable by any signed-in
client, so the field harvested every teacher's work email from a student device.

Lock / Unlock / End (`lockClassSession`, `unlockClassSession`,
`endClassSession`) each perform the server `update()` first and only adopt
the state locally when the write confirmed — a failed End must not destroy the
only handle to a still-live document. `endSessionForDeletedClass` ends a
live session as part of class deletion.

`watchClassSessionDoc()` (`hub.html`) is the hub's own `onSnapshot` on
`classSessions/{sessionId}`, so a lock or end from the dashboard or another
device updates the Session pane and the `marsvet-active-session` localStorage
mirror. A deleted document is treated as ended. `adoptLocalSessionRecord`
rebinds on cross-tab `storage` events. `loadActiveSession` recovers the
newest ACTIVE/LOCKED document for the teacher at boot — the query needs the
composite index `classSessions (teacherId ASC, state ASC, startTime DESC)`, which
is present in `firestore.indexes.json` — and arms the adopted clock via
`_armAdoptedSessionClock`.

The revision marker (`classSessions/revision_<classId>`, `state:'revision'`) is
**deliberately not published**: `mcSyncRevisionForClass` (`hub.html`) only
deletes any stray marker. The student revision branch below therefore never fires in
deployment.

`ar-app/teacher-dashboard/dashboard.js` mirrors the document watch
(`_watchClassSessionDoc`) and has its own
`_armSessionAutoLock` writing the same `classSessions` document.

### Student follow (`ar-app/app.js`)

`enterAfterTeamSetup()` is the explicit entry from the Start button:
guests and demo mode free-browse; otherwise a hard gate — no live session means
the waiting room. It calls `_subscribeLiveSession(classId, db)`,
which subscribes **one** `onSnapshot` to `classSessions` filtered by
`classId == <team's C##>`, or by `className == 'Default Class'` for the sandbox
team (className is the stable cross-device key).

`_onLiveSessionSnapshot(snap)` is the whole admission state machine,
re-evaluated on every snapshot:

1. **Candidate** — newest session by `liveStartTimeMs` with
   `timeLeft > -STALE_SESSION_GRACE_MS` (2 h; clock-skew tolerance).
   State is honoured *after* picking the newest, so a teacher's locked or ended
   newest beats an orphaned older active document. A candidate more than
   `ON_CLOCK_TOLERANCE_MS` (60 s) past its clock is not live — a
   session that ended on any healthy clock is refused, not re-based.
2. **Live** → `_cacheActiveSession` (localStorage `marsvet-live-cache` with
   `endMs`), `SessionJoin.linkFromLiveSession`, `SessionLock.adoptSession`,
   `SessionResume.adoptSession`, `SessionTimer.clearExpirationModal()`, then —
   only if the device is not already in the live `sessionId` —
   `_dropIntoLiveScenario(liveNow)` (call site).
3. **Was live, none running** → `_lockOutLiveSession(newestOnClock)`:
   clears `marsvet-live-cache`, records the lesson-ended marker, runs the
   deferred role re-key, captures the end-of-session deadline (a lock or end at
   or past `liveStart + duration − 5 s` on a device whose timer had not expired
   calls `SessionTimer.handleExpiration()` so the report is auto-submitted; a
   mid-lesson manual Lock deliberately does not file half-written reports until
   the lesson's time is up, `_endedByItsClock`),
   closes the phase log, stops the timer, and raises the non-dismissable
   "Session Complete" overlay. It does **not** unsubscribe: the same listener
   stays attached, so a teacher Unlock or new Start re-admits through branch 2.
4. **Newest doc still `active` but past its clock** → the waiting
   room in its `'ended-stale'` copy. Checked before the revision branches.
5. **`state:'revision'`** → untimed free browsing. Never reached in deployment
   (the hub publishes no marker, see above).
6. **`_courseComplete()`** → `_enterRevisionMode()`:
   untimed, read-only (submit refusals, draft broadcast suppressed), banner,
   model answers. Branch 6 is the operative revision entry.
7. Otherwise the waiting room, in its `'ended'` copy when the
   newest doc is locked/ended with time still on its clock, else `'waiting'`.

`_dropIntoLiveScenario(live)` waits in the waiting room for the lesson's story as
its teacher has it, five seconds at most: `loadCustomScenarios(live)` reads that
one document for each lesson, by the class linkage that the admission has just
written (seam `TEACHER-COPY-FIRST-LESSON`). `_openLiveScenario(live)` then aligns
`currentSpecialization` to whichever subject bucket holds `live.scenarioId`. A
story of the teacher's own that is not there yet un-commits the admission and
holds the waiting room; the record is taken again, as it stands by then, when the
slow read is in, and ten seconds after one that failed.

Re-arm paths for the one live-session listener: `enterAfterTeamSetup` (explicit
entry, tears down any seeded follow first), `_rearmLiveFollowAfterNavigation`
(after the AR round trip, and on a boot that opens the scenario list: Back from
the leaderboard once the story is done, or the progress page's "Pick a scenario";
seeds `_liveSession` from
`marsvet-live-cache` so the handler takes the lock-out branch; follow only), and
`_followClassAfterLockout` (nothing seeded, so re-entry uses the
admission branch). The last covers the boots where the lock goes up with no
listener behind it: `_restoreSessionEndedLock` (call at) and the
refused `?resume=ar` re-entry. All three no-op when a subscription
is already held. Teardown is `_teardownLiveSession`.

### Companion session modules

- **`ar-app/js/session-join.js`** — `join(code)` (typed-code path; its
  UI was removed but the module remains callable) queries
  `classSessions.where('classCode','==',code)`, refuses non-active state and
  sessions more than `STALE_SESSION_GRACE_MS` (2 h) past
  `liveStart + duration`, and writes the linkage
  `{ sessionId, classCode, scenarioId, className, teacherUid, joinedAt }` to
  `marsvet-active-class-session`. **`linkFromLiveSession(data)`** is
  the operative writer, called from the admission branch on every snapshot. Both
  stamp the owning teacher onto `students/{uid}.teacherUids` via `arrayUnion`
  (`_stampOwningTeacher`).
- **`ar-app/js/session-lock.js`** — the submit-time backstop. `setupSessionListener`
  follows the adopted `classSessions/{sessionId}` document;
  `isLocked` is true for `state` in `{'locked','ended'}`; `canSubmit()`
  is consulted by `app.js` before any submission and logs
  `late_submission_attempt`. `adoptSession(sessionId)`
  re-points the listener mid-page and resets the lock flags — init reads the
  linkage at DOMContentLoaded, which for a fresh lesson still names the previous
  *ended* document. It also owns the pending-submission window (below).
- **`ar-app/js/session-resume.js`** — the "In class: X · Leave / Continue
  independently" banner at the top of the page (in its flow since
  8 December 2026; it stuck to the top of the screen), with its own `onSnapshot` on
  `classSessions/{sessionId}`; `adoptSession()` re-points
  after admission; the Leave button is withheld while the lesson's clock is
  open, read from the app's live cache or from the session record's own
  `liveStartTimeMs + durationMs` (an Unlock's snapshot can reach the banner
  before the app re-writes the cache); a teacher's Lock while that clock runs
  reads "Your teacher has paused the class." with no button (seam
  `LOCK-IS-A-PAUSE`), and so does an end for six hours after the device saw
  it (`marsvet-live-session-ended`) or after the record's own `endTime` /
  `lockedAt` (the banner's snapshot can arrive before the marker), when the
  Session Complete page holds the next step; later "Continue independently"
  is offered as before; once the linked lesson has ended, a second listener looks
  for an active lesson of the same teacher's class and the banner goes when there is
  one (a phone brings last week's link to the Role screen, until Start admits it);
  `_watchedSessionId` is released on action so a same-id
  re-admission can re-arm.
- **`ar-app/js/ar-session-guard.js`** — the scene-viewer's guard, since that page
  loads no `app.js`. It polls `liveWindowSpent()` / `localWindowSpent()` /
  `liveSessionEnded()` from localStorage and shows a non-dismissable
  overlay, goes back to `index.html` when the lesson's time is up and the app has
  not closed the lesson (its spent live cache is still there, for two hours),
  and arms one `onSnapshot` on the linked `classSessions/{sessionId}`
  that does `window.location.replace('index.html')` on a mid-lesson
  lock or end, and closes the page for work when an active lesson's doc
  (or the class link, on entry) names another scenario than the page's.
  The attach waits for `FirebaseService.isInitialized` so
  persistence is enabled first.

---

## The shared clock — `ar-app/js/session-timer.js`

`config` defaults: `totalDuration` 45 min. `warningAt` / `criticalAt` /
`autoSubmitAt` are **derived** by `_deriveDeadlines()` as
`total − 5 min` / `total − 60 s` / `total`, so teacher-chosen lengths keep their
meaning. The file header records the intended structure — 2 stations × 20 min,
per station 4 min Individual Discovery / 11 min Collaborative Sharing / 5 min
Integrated Output — and `config.phaseDurations` carries those three
numbers.

- **`start()`** — the local per-device clock (resume, solo, offline paths),
  persisted to `marsvet-session-timer`. `loadSavedState` restores it, or on a
  cold return past the window shows the recoverable "Session ended / Start a new
  session" screen (`handleStaleSessionOnLoad`).
- **`startShared(liveStartTimeMs, durationMs)`** — the live-session
  clock: every device counts down from the teacher's Go-Live epoch. **Never
  persisted**; the session document and `marsvet-live-cache` are the source of
  truth. Re-arming with the same epoch is a no-op. `_detectClockSkew`:
  a device behind the epoch is corrected fully; a device at or past
  `autoSubmitAt` gets **no** correction and expires immediately; modest skew is
  left alone, being indistinguishable from joining late. `getElapsed()` floors at
  0 and subtracts `clockSkewMs`.
- **Expiry** (`handleExpiration`) is one-shot. `autoSubmitWriting()` reads
  the writing screen when it is active — stale inputs from a previous location
  must not be filed under the current index — and reads whichever surface is
  live (`#team-response` free text or `#structured-response` for HIGH
  scaffolding). Off that screen it asks `app._openSavedReportForCapture()`,
  which reopens the page quietly (no reading time, no writing start) on the
  station's OWN saved draft (`responses[scenario][scenario-locN]`), only on the
  writing device in the research and only when nothing for the station was sent
  (`_stationReportSent`): after a pause and Unlock the team is back on the
  station page. Under Submit's open review the end closes the review as "keep
  editing" (`_cancelSubmitReview`) and captures; a submission past its review is
  left alone. Every end path calls `app._captureAtLessonEnd`, which runs
  `handleExpiration` once (`warnings.expiredShown`) whether or not the clock
  is running: End during a pause, from the AR view (the AR page sends the
  student back to the app), after a reload, and on Team Setup after browser
  Back. With no station in memory, `_restoreStationForCapture` takes the one in
  `marsvet-active-scenario`, only for the ending lesson's scenario, with the
  role kept there, and starts the analytics session so the report reaches
  Grading (seam `END-CAPTURE-ANY-PAGE`). Whose report it is, and the stations
  left unsent: "What the end hands in", under `teamDrafts` below.
  Empty logs `session_expired_no_submission` instead of a junk row; non-empty
  does a silent `saveDraft(true)` then `app.submitWritingTask(true)`. Then
  `app._endPhaseLog('session expired')`, the `session_expired` LA event, and the
  firm "Session Complete" overlay with no student dismissal.
- The shell mirrors a spent **local** window to `marsvet-local-session-window`
  (`app.js _recordLocalSessionWindow`) precisely because `stop()`
  deletes `marsvet-session-timer`; F5 must not reset a timed condition.

### `ar-app/js/phase-timer.js`

A passive per-station tracker. It does **not** hard-code durations:
`_normalisePhases` reads the scenario's `phases` array —
`{ id, name: {en, el}, duration }` with `duration` in minutes, authored in
`ar-app/scenarios-data.js` (first block: discovery 4, sharing 11,
output 5) — keeps only `id` and `durationSec`, and drops any phase with a zero
duration.

It never blocks (UDL/WCAG "Timing Adjustable"). It fires `phasetimer:location-start`,
`:phase-enter`, `:phase-warning`, `:phase-complete`, `:location-end` window events
and logs `phase_enter` / `phase_warning` / `phase_complete` /
`location_phase_summary` to LA, ticking every `TICK_INTERVAL_MS` (5 s)
off wall-clock timestamps, with a `WARNING_LEAD_SEC` of 30. A
sessionStorage snapshot (`marsvet-phase-timer`) lets the AR round trip
resume the same station's phase log. `PhaseTimer.endLocation()` is
reached on station change or completion; `app.js` additionally closes the log on
expiry and lock-out.

The warnings reach the student through `App._armPhaseNotices()` (armed in
`init`): `phase-warning` shows "About 30 seconds left in {phase}. Next: {next}.
Move on when your team is ready." and `phase-enter` (from the second phase on)
shows "Now: {phase}, about {n} min." in one dismissable `#phase-notice` line,
in the page under the screen's header where the coaching notes stand
(`_placePhaseNotice`; it floated at the screen's foot until 8 December 2026,
seam `ONE-LAYER`), whose text is a `role="status"` live region (`phaseTimer.*` keys in
`js/login-i18n.js`, phase names from the scenario's bilingual `phases[].name`).
It never blocks, focuses, pauses or redirects. Silent for the last phase's
warning (the writing deadline is `WritingTaskTimer`'s, which warns on its own),
for the last phase's "now" while the writing screen is up, in read-only
revision, and for an event from a station the student has left;
`location-end` clears it.

---

## Realtime collaboration channels

### `teamShares` — Rashomon perspective sharing

Document id `{teamId}_{scenarioId}_loc{N}` (`app.js _teamShareDocRef`), holding a
`shares` map `role → {method, at, by}` where `method` is the hardcoded literal
`'described_it'`.

Writer: `app.js _publishTeamShares(roles)` — `set(..., {merge:true})`
of the device's own roles, called from `markInfoShared()` which computes
`_getEffectiveRoles()` from the team's places (`TeamSize.seats`), so role pairs
share both roles and an absent teammate's role is never handed over.

Readers: `app.js _armTeamShareSync`, one `onSnapshot` per current
location, re-keyed by `renderCurrentLocation` on every station change; and the
identical re-keyed listener in `ar-app/scene-viewer.html` (`armTeamShareSync`,
re-keyed by `goToLocation`). Both
feed `RashomonNarrative.applyRemoteShare`, retried while the engine initialises
and idempotent.

Rules (`firestore.rules`, `match /teamShares`): read and create for any signed-in caller; student
updates may **only add** map keys — both `changedKeys().size() == 0` and
`removedKeys().size() == 0` (the second condition closed a `FieldValue.delete()`
retraction hole). Teachers may correct or clear anything.

### `teams` — roster auto-placement, captain race, membership watch

- **Roster watch** (`app.js _armRosterWatch`):
  `teams.where('roster','array-contains', <token email>)` — the exact query shape
  the `teams` read rule authorises for a student (`firestore.rules`, `match /teams`).
  Armed by a kept-alive `onAuthStateChanged` listener whenever a real email
  account appears, with a retry ladder (`_scheduleRosterRecheck`) re-arming after
  errors. In `_onRosterSnapshot`, **cache-served snapshots never place anyone**
  (`snap.metadata.fromCache` return); ambiguous multi-class matches
  are refused, tie-broken by the live class when known; a genuinely-at-4 team
  keeps the watch alive; on a match the watch is torn down before acting, the
  Firestore team is cached locally, paper-arm students are routed to their
  profile after a silent membership record, and a prior member id for the token
  email is adopted so role claims and research rows stay keyed under it.
- **Captain-race watch** (`showTeamSizeSelector`): while the size
  picker is up, an `onSnapshot` on `teams/{id}` watches for somebody else's
  captaincy landing and converts the device to a plain member join. The write
  itself is arbitrated by `joinTeamTransactional` regardless.
- **Condition and membership watch** (`_initConditionWatch`): the one
  post-join listener on `teams/{teamId}`, and email users only — an anonymous
  read would only ever be denied. It treats `doc.exists === false` as
  team-deleted and a missing member or roster entry as removed-mid-lesson (both
  → `_onTeamMembershipLost`, which also takes down the "Session Complete" page
  of a lesson just over, so new teams can start the next one); treats a `permission-denied` stream error as the
  removal signal (rules key the read on roster membership and
  Firestore cancels a denied listener); refreshes the device's team mirror so
  late-joining teammates become visible to size-dependent gates, and Team
  Setup's "Members: n/m" with it (`_refreshTeamMembersCount`; it was written
  once at join, so four teammates read four different counts); and applies
  teacher condition corrections live via `ConditionSystem.setCondition`, which
  can eject a paper-arm student to their profile mid-session. An arm that comes
  from the phone's own copy of the doc is not applied: the server is asked
  (`_resolveConditionAuthoritative`), or a class put back from paper would send
  the phone to the paper page and back without end.

### `roleRotationHistory` — weekly role claims

Document id `{teamId}_w{week}`, or `{teamId}_wpending` while the class week is
unconfirmed (`_roleCoordDocId`, `app.js`), holding
`roles: { role → studentId }`.

`app.js _initRoleCoordination` agrees the week first
(`refreshClassWeek`), is generation-guarded against concurrent re-inits, loads
the team's past-week documents to grey out roles the student already played
(teams are fixed, roles rotate over a 6-week cycle), then arms **one**
`onSnapshot` on the current week's document. Claiming (`_claimRole`)
is a transaction: it fails with a toast if the role is held by someone else,
releases any prior claim of the student in the same write, and on transport
failure keeps the pick provisionally so the Start button's `_finalizeRoleClaim`
can retry. Retro-claims are refused into past-week documents, mid-run, and across
week changes. A lesson does not open on a role claimed in another week: the
student is asked for one (`showRoleRequiredPrompt`), also when the class's week
arrives after the lesson opened. A lesson keeps the class week of its Start
(`classSessions.week`; without it, the week the device entered it in;
`marsvet-live-cache.week`, `_roleWeek`), so a class moved on before the bell
changes no role until the lesson ends. A pause drops the cache, and the lock's own
note holds the week for as long (`marsvet-live-session-ended`, `week` and `endMs`).
Start waits for a class save that is
still on its way. A successful claim is mirrored onto `team.members[].role` via a
transaction on the team document (`_syncMemberRole`).

Rules (`firestore.rules`, `match /roleRotationHistory`): read and create for any signed-in caller; student
updates require `roles` `changedKeys().size() == 0`, so an existing role's holder
can never be rewritten. The rule text names its own residual gap: rules cannot
bind an anonymous auth uid to a claim's `S###` id, so a hostile client could
release and re-add in two writes.

### `pendingSubmissions` — the transactional 30 s team-undo window

Owned by `ar-app/js/session-lock.js`. Deterministic id
`{teamId}__{scenarioId}__loc{N}`. Recorder confirm →
`writePendingSubmission(data)`, **refused when consent is withdrawn**, writing:

```js
{ teamId, recorderStudentId, submittedByRole, scenarioId, locationIndex,
  responseText, userText, wordCount, timeSpentSec, vocabUsed,
  recordedAt: serverTimestamp(),
  pendingUntilMs: now + PENDING_WINDOW_MS,   // 30000
  status: 'pending', version: 1 }
```

Every teammate's device holds one `onSnapshot` on
`pendingSubmissions.where('teamId','==',teamId)` (`initPendingSubmissionsListener`),
armed from `app.js _initPendingSubmissionsListener` on
join, restore and team-channel heal — the same call also arms the hints and
interventions listeners. On restore the call comes before `SessionLock.init()`
has its database (app.js boots at readyState 'interactive', session-lock at
DOMContentLoaded): the request is kept and `init()` arms it, and the query waits
for the restored auth user. `onPending` renders the undo strip, `onRemoved` handles
an undo, `onFinal` fires the analytics commit on the transaction winner's flip.

**Undo** is a delete transaction (`undoSubmission`; idempotent, loses
the race to commit silently). **Commit** is a transaction flipping
`status:'final'` plus `finalizedAt`/`finalizedBy` (`commitSubmission`);
the first device past the deadline wins, and the winner is the one device that
logs the report's `writing_submission`, under its own session, with the
submitter in `data.recorderStudentId`. `finalizedBy` names the student, and
`onFinal` replays every final document to each device at each start of the app,
so a device logs only a commit it made itself (`SessionLock.finalizedHere`, kept
in `marsvet-finalizing`; seam `REPORT-RECORDED-ONCE`). A device whose student has withdrawn or
declined does not commit (`commitSubmission` returns `consent-withdrawn`
before any transaction), since it could not record the report: the report
waits for a consenting teammate's timer, or for the rescue on the next load of
a team device. The research exports credit the report to the submitter's
session (`ar-app/analytics/report-credit.js`, seam `REPORT-CREDIT-RECORDER`). The recovery scan auto-commits stale
pendings on the initial snapshot only, with staleness measured from the
document's *server* timestamp when present so a fast teammate clock
cannot destroy the team's undo window. `app.js` races the write against
`MARSVETApp.OFFLINE_SUBMIT_TIMEOUT_MS` (6000 ms) and `navigator.onLine === false`
and falls back to a local commit so an offline submit is never silently lost,
de-duplicating against a late Firestore echo.

Rules (`firestore.rules`, `match /pendingSubmissions`): open read; create and resubmit must be
shape-valid `status:'pending'`; a **finalised document can never be
content-rewritten** — only the `{status, finalizedAt, finalizedBy}` control flip,
which must land on `'final'`. Delete stays open until the document is final:
`undoSubmission` deletes a pending document, and that is how the undo strip
works. A final one cannot be deleted, so delete-then-recreate cannot rewrite it
either; the offline Undo's plain delete (`_localSubmitFallback`) logs such a
refusal as "already final" rather than as a failed retraction.

### `teamDrafts` — the Recorder's live draft broadcast

Document id `{channelKey}__{scenarioId}__loc{N}` from `_teamDraftIdFor`
(`app.js`), where the channel key is `marsvetTeamChannelKey(teamId, teamCode)`
(`app.js`): the `teamId` if present, else `'code_' + CODE`, else `'noteam'`.

Writer: only the designated writer (acting Recorder) — `app.js _publishDraft`,
debounced 2.5 s with a 10 s max-wait (`DRAFT_PUBLISH_DEBOUNCE_MS`,
`DRAFT_PUBLISH_MAX_WAIT_MS`), and flushed when focus leaves the form, the page
hides or the station changes, on every keystroke via a delegated
`input` listener on `.writing-area`. It is a blind `set()` of
`{teamId, scenarioId, locationIndex, text (sliced to 48000), role:'recorder',
updatedAt}` plus `fields`/`checks`/`fieldCount`/`checkCount` when the structured
template is on screen. Suppressed on consent withdrawal, in read-only
revision, on the `'noteam'` channel, and once the station's report was sent
from the device (`_stationReportSent`). A form the writer has not typed into
since it opened (`_editedSinceOpen`, set by `_noteWritingInput`) is sent only
when the station has no team draft yet (`_teamDraftWritten`; a failed read
counts as one): opening a report never sends an older copy, or the bare
template, over the team's draft, an emptied one included, and a fresh station
still gets its first document for the idle-writer card.

The device's own copy: `saveDraft` saves a second after the last key and also
as the page hides or unloads (`_flushDraftAutosave` on `visibilitychange` and
`pagehide`), and records when (`marsvet-response-times`, beside the drafts).
`_recoverDraftFromTeam` reads the station's document once a few seconds
(`_readTeamDraft`, shared by the station page, once per station, the writing
page and the broadcast check) and, for the writing device in the research, an
unsent station of the lesson, and a document of the same scenario and station
that is not submitted, takes it as the device's draft when the device holds
none, or holds an older one than the document's `updatedAt`, including one the
writer emptied (only typing empties the document, by the rule above). A copy
saved before the times were recorded stays the device's. On the writing page,
while nothing is typed, the form shows the device's copy
(`_fillFormFromOwnCopy`). Typed into before the document was there, the form
keeps what was typed since it opened and follows a newer document everywhere
else (`_joinTeamAnswers`; a free text around the typed words, `_typedInto`), also
when the writer has gone on to another station by then; where that station's
report is open already, as this one opens again (`_lateDrafts`). The broadcast
waits for that read, half a minute at most (`_holdDraftUntil`), and Submit 5 s
(`_waitForTeamDraft`). On
Team Setup ("Continue where you left off") the
Recorder's record of the station (`marsvet-active-scenario`) is brought up to
the team's the same way (`_prefetchSetupDraft`), so the end can hand the report
in without Continue.

Tabs of one browser at the end: each tab records where it is
(`marsvet-tab-<id>`, on every screen change and every 15 s, removed as it
closes). A tab off the writing page leaves the station to a tab on it and logs
nothing (`_otherTabWritingHere`). It asks first whether that tab is still open
(`_askOtherTabs`), as a browser that was killed takes no mark away: an open tab
hears the question (`marsvet-tabs-asked`, a `storage` event) and renews its mark,
and one not renewed within 2 s is removed. The first tab to hand the station's
report in takes it for the lesson (`marsvet-end-capture-<draft id>`,
`_takeEndCapture`), and another sends and logs nothing
(`_endCaptureTakenElsewhere`).

What the end hands in (`_handInAtTheEnd`, seam `SEAT-KNOWN-AT-END`): each
station's report once, from whoever holds its seat.

- The station on screen first (`autoSubmitWriting`), then the scenario's other
  stations that were written in on the device in the lesson and not sent
  (`_reportsLeftOpen`, `_handInReportsLeftOpen`). Next waits for a station's
  report, but the pages of the stations before it stay open.
- The Recorder's phone, in touch all along, hands in at once, as its copy is the
  team's report. Every other device that may hand one in reads the station's
  document from the server first (`_readReportAtTheEnd`), asked again every
  second and for 10 s at most: one that may not know who holds the seat
  (`unsure`, below), the teammate in the seat, and a writer whose words wait for
  the team's draft. A report the team sent itself, or that another device handed
  in during the lesson, stays as it is. Otherwise the newer of the document and
  the device's copy goes; without an answer, the writer's own copy.
- A teammate in the seat hands theirs in all the same where it differs from the
  one handed in: their phone was offline as the Recorder's sent it for them.
- The Recorder whose seat passed leaves the teammate 8 s, and then hands the
  document in for them: their phone may have died.
- Until a device has handed in (`_atTheEnd`), its page, the seat it knows and the
  student's role stay: the waiting room, which leaves the seat, does not come up
  behind "Session Complete", and a new week's roles wait.
- An End from a pause hands in the same way, also from a page that was loaded
  again in the pause: it keeps the station it was at (`marsvet-active-scenario`)
  and takes the lesson from the class's record (`_captureAtLessonEnd`). A pause
  that nobody ended is the end once the lesson's time is up (`_pauseWatch`,
  `_endedByItsClock`), as an Unlock opens nothing then.
- Nor is a report lost whose writer was not in the app when the time ran out. The
  AR view goes back to it by itself, also when it is loaded again after the time
  (`ar-session-guard.js`), and a device that still holds the spent
  `marsvet-live-cache`, which only a lock takes away, has not closed that lesson:
  it keeps the station and hands in once the class's record is here, for two
  hours (`_lessonEndMissed`). The same where the page was closed while the end was
  still asking the server: the lesson stands in `marsvet-end-owed` until its
  reports are in (`_endHandedIn`).
- A teacher's own story comes a moment after the class's record. A page that has
  only just opened closes the lesson once the story is here (`_whenScenarioHere`).
- Team Setup runs no clock. Where no teacher's page locks the lesson at its time,
  a page left there looks at the class's record again a minute later
  (`_endWatch`).
- A page opened over a minute after the lesson, by its time or by the teacher's
  End, logs the report that it hands in, and nothing else of the lesson
  (`_openedAfterTheLesson`): the student was not there at its end.
- A class that goes on meanwhile has its own end, and nothing goes from the last.

A later lesson with the same scenario (seam `LATER-LESSON-REPORT`) goes on where
the earlier one stopped. The end leaves every device at its station: a watcher's
writing page holds the writer's text, so `autoSubmitWriting` neither saves nor
submits it there and nobody moves on (seam `END-STAYS-AT-STATION`). A page left
open goes on from that station; an app opened anew for the later lesson starts at
the first one.

- A report that a lesson's end handed in counts as sent until the writer's first
  edit in the later lesson (`_noteWritingInput`), which opens it again on the
  device (`_reopenReportFromEarlierLesson`): the capture's record names another
  lesson and the receipt followed the capture within seconds, or the receipt is
  older than the running lesson. A report the team sent itself (a document in
  `pendingSubmissions`, replayed to every device at each start of the app) stays
  as sent in every lesson. Once it is final its page is closed for the writer too
  (`_reportClosed`): the form is read-only and mirrors the team's document as a
  watcher's does, the line above it says that the report is sent, and the button
  goes on. Until that listener's first snapshot no report is
  opened again (`_teamSentItself`, `SessionLock.whenPendingRead`); one typed
  into by then opens as soon as the team's document has been read
  (`_recoverDraftFromTeam`).
- From that edit on the draft is broadcast as before a submission, over the
  submitted document, and Submit or that lesson's end hands in the whole report
  once more: a second `writing_submission` of the station, whose last one the
  exports and Grading show. Where the page still holds the answers the team's
  record has as sent (`_teamHasTheReport`; a slip's blanks are compared, as its
  text is in the language of the phone that sent it), the end hands in nothing.
  Next closes with the edit, as at any station whose report is not sent
  (`marsvet-reopened-<draft id>`). What was typed in a tab left open since the
  last lesson is that lesson's: admission to the next one sends it off and opens
  no report by it (`_editedSinceOpen`).
- The class standings (`_newestPerStation`) and the figures of the teacher's
  analytics page (`newestReports`) count a station's newest report, as the later
  one holds the whole of the earlier.
- Another device, or a teammate in the Recorder's seat, opens the report with the
  team's answers: the submitted document keeps the blanks and ticks, and
  `_recoverDraftFromTeam` takes it over as it does an unsent draft, noting it as
  sent (`_noteReportSentElsewhere`). A watcher's device only notes a report sent
  before the running lesson, so its Next opens. Reports sent before 23 Dec 2026
  hold no blanks: their form opens blank on another device.

Watchers: `_subscribeTeamDraft` mirrors the document into read-only
surfaces via `_applyDraftToReadOnlyForm`; mirrored checkboxes are `aria-disabled`
and event-guarded rather than `disabled`.

On submission `_finalizeTeamDraft` (called from `_submitWritingTaskInner`)
overwrites the same document with a blind `set()`:

```js
{ teamId, scenarioId, locationIndex, text, role: 'recorder', updatedAt,
  submitted: true, wordCount, integrationScore, submittedByRole, submittedAt,
  fields?, checks?, fieldCount?, checkCount?,   // a fill-in slip's blanks and ticks
  teamMetrics? }   // teamMetrics present only when CASES data is available
```

It returns early on consent withdrawal, revision read-only, a non-designated
writer, the `'noteam'` channel, and empty or all-blank content; it also cancels
the debounced keystroke publish first, since a queued publish landing afterwards
would strip the `submitted` flag again.

After a reload or on a teammate's device, `_reportInputMode` uses the
submitted `wordCount` or its local copy when available. A textarea counts all
words. A form counts only typed entries, so a smaller count than the full
text identifies a structured response when a template exists. Without a
usable count, saved fields and checks must reproduce the text. A pasted
template alone cannot establish the mode. Uncertain responses get the
same neutral display as open writing. The stored `integrationScore` and
teacher grading are unchanged.

The team-channel heal (around `app.js`) re-points the draft channel when the
cached team id diverges from the canonical team document and, in one call,
re-arms pendingSubmissions plus hints plus interventions; role coordination
re-arms only when no writing task is in progress, else it is deferred.

Rules (`firestore.rules`, `match /teamDrafts`): open read; shape-validated create and update;
**delete is teacher-only**. The rule text states the residual gap plainly — the
write half cannot be bound to a team, because anonymous students give rules no
identity, so cross-team forgery needs App Check enforcement or authenticated
students.

### `teamDecisions` — decision-point votes

`ar-app/js/decision-system.js`. Document id `{teamId}__{scenarioId}__{decisionId}`
(`_teamDecisionDocId`) — **no location segment**, because
differently-paced teammates computed different ids for the same decision and
waited on a document nobody would write.

Teammates merge advisory `suggestions: { role → optionId }` (`_publishSuggestion`,
merge-set); whoever holds the Recorder's seat (below) merges the official
`optionId` (`_publishOfficialAnswer`), written once: the rules keep `optionId` and
`submittedByRole` as first written (`keepsTeamAnswer`, 7 Dec 2026). Every device's
`_subscribeTeamDecision` mirrors: suggestions feed vote telemetry and
lift the discuss-hold once everyone has weighed in; an `optionId` triggers
`_applyRemoteAnswer` (lock options, cancel a second submitter's confirm dialog,
record in decisionHistory so all devices agree). Rules
(`firestore.rules`, `match /teamDecisions`) mirror `teamDrafts`: open read, shape-validated writes,
teacher-only delete, same acknowledged forgery gap.

### `teamSeats` — the Recorder's seat

`ar-app/js/recorder-seat.js` (`window.MARSVET_RecorderSeat`), from 7 December 2026
(owner's decision; seam `RECORDER-SEAT`). Only the seat's holder writes the
team's report and sends the team's answer at a decision. Until that day a
teammate could take the seat with a link ("No Recorder in your team? …"); now the
app hands it on by itself, and nothing on the screen asks the team to.

- **The record.** One document per team and scenario in a lesson,
  `teamSeats/{team}__{scenarioId}__{sessionId}`. The station, report and AR view
  read the same lesson ID from `marsvet-active-class-session`. Without a lesson
  link the key ends at `{scenarioId}`. A pause keeps the record and a new lesson
  starts one without changing the report or the old seat. Each document holds
  `firstAt` (the scenario's first check-in),
  `beats.<role>` (each role's last check-in) and `seats.<station>` (the station's
  seat, once it has passed). The rules make every time the server's own.
- **Check-ins.** Every device checks in when it opens a station page
  (`app.js _enterSeat` from `renderCurrentLocation`), the writing page
  (`showWritingTask`) or the AR view (`scene-viewer.html enterSeat`, at load and
  on a station change); the first check-in makes the document with `firstAt`.
  The Recorder's device also checks in every 40 s, wherever it is in the
  scenario, while the page is on screen (and again when it comes back on
  screen): the longest pace at which one lost check-in does not pass the seat.
  Each is a write, and a read on every phone that follows the record. No seat can
  pass while they arrive, so the Recorder's own phone follows the record only until
  it has read it with a teammate in it, and again when a check-in is not confirmed
  by the time of the next (`holds`, `keepUp`). The shell stops checking in on leaving the scenario's screens.
  A check-in under a role the device does not hold also tells the completion
  page that the student had company (`company`, read by `app.js _hadCompanyThisRun`).
- **The rule** (`decide`, pure). With `RECORDER_QUIET_MS` (90 s, read off
  `DecisionSystem`), measured in the server's times: the Recorder holds a
  station's seat while their last check-in, from any station, is within the
  window, so a Recorder still writing the last station's report keeps it and
  the team waits; the seat falls due when the Recorder has been quiet for the
  window, or never checked in and `firstAt` is that old. Typing has nothing to do
  with it, so a Recorder who reads before writing keeps the seat. A device that
  would take the seat counts the window from its own entry to the scenario in the
  running lesson at the earliest, and after a pause from its first page since
  (`entryAt`, sessionStorage `marsvet-seat-entry`; `pausedCount` in
  `marsvet-live-cache`, and in the AR view `MARSVET_LESSON_PAUSES`): the
  Recorder's last check-in is from before it, and
  until 23 Dec 2026 the first teammate on a page that follows the record took the
  seat at once (seam `LATER-LESSON-REPORT`).
- **The takeover.** A due seat goes to a device at that station that follows
  the record (the writing page or the AR view) and holds no Recorder's role:
  the teammate who stood in last takes it at once, else the Critic, then the
  Narrator 15 s later, then the Navigator 15 s after that (a team of two already
  pairs the Recorder with the Critic). The device estimates the server's time
  from the record's newest time and the time since it arrived, and writes
  `seats.<n>` in a transaction; the rules let a station's seat be written once,
  and only when `request.time` shows the 90 s of silence (`isNewTeamSeat`), so a
  device that guesses early is refused and tries again 10 s later. Every device
  keeps the Recorder as the holder until the written seat arrives, then follows
  it for the rest of the station (`recorder-seat-changed`): the heir's writing
  form opens with the Recorder's last broadcast carried over
  (`_seedFallbackFromRecorder`) and its Decide options open, everyone else's
  banner and cue name the heir, and a Recorder whose phone comes back watches and
  suggests there and holds the seat again at the next station. A report they had
  sent while offline is the team's when it comes in, as long as the heir has not
  sent one ("A sent report stays", below). Where the heir has, it is refused:
  they are told so once (`_tellSeatPassed`), the check
  of it, the mark that opens Next and a finished story are taken back
  (`_sendTurnedDown`). Until the heir sends, the writing page of a Recorder who
  had not sent lists what they wrote that the heir's report does not have, to be
  read out (`_showOwnAnswers`). Their own copy stays on
  the phone: it takes no teammate's draft over it before it knows who writes
  (`_recoverDraftFromTeam`), and an answer that holds its own kept check-in alone,
  with no `firstAt`, is not taken for the record (`look`). A tap on the language
  draws the page again and leaves the watch on the record as it is. The heir's
  device logs `recorder_seat_handover`. Nothing is decided from a snapshot served from
  the cache or carrying the device's own pending write, and a device off screen
  takes no seat, so an offline phone or one in a pocket hands nothing on. None
  passes once the lesson is over or paused (`over`, asked as the seat is taken),
  and a phone takes none in its first 5 s back on screen (`WAKE_MS`): one that
  slept through a pause or an End learns of it a moment after it wakes.
  After 20 s or more without the server (`cutAt`: the followed record comes from
  the cache, or a takeover fails for want of a connection or is answered only
  after 5 s) the device counts the
  90 s from its return, because a router without internet cuts the Recorder off
  with the rest of the team (seam `SEAT-TEAM-OFFLINE`). At the database's daily
  limit (`resource-exhausted`) it does the same and tries no second time before
  the next record arrives, and the page tells the student (`tellLimit`,
  [08-pwa-offline.md](08-pwa-offline.md)).
- **A sent report stays** (seam `SENT-REPORT-STAYS`). The rules take a report
  that the Recorder sent, and its sent draft, after the seat has passed too, for
  as long as the station has none of a teammate's (`currentReportWriter`,
  `keepsDraftSeat`). On the heir's page the form closes under the sent report
  for its whole 30 s of Undo, counted from the moment it came in
  (`_onPendingSubmissionAppeared`, `_reportOnItsWay`), and lists what the heir
  had written that it does not have (`_showOwnAnswers`); after Undo those lines
  go into the blanks that it left empty (`_putOwnAnswersBack`), and the heir
  sends the whole. The phone that sent it, once it knows that its seat has passed,
  leaves the end of that time to the others (`settle` in `_localSubmitFallback`).
  The sending phone can miss the server's answer on a weak line and send the
  same version again: one that was taken back is taken back once more, quietly
  (`_takenBack`). Where the lesson ended first, the end hands in the heir's
  draft and the sent report comes in later: Grading shows the sent one
  ([02-teacher-flow.md](02-teacher-flow.md)). Before 31 Dec 2026 the report was
  refused, and the heir's older draft was what the teacher got.
- **What a page knows** (seam `SEAT-KNOWN-AT-END`). The station page does not
  follow the record: its check-in reads it, and a seat once read stays on the
  device for its next page (`marsvet-seats`), as a written seat never changes.
  `unsure(station)` says that a change may have been missed, because the page has
  not read the record yet or the Recorder's phone was out of touch for the whole
  window, dark or offline (no check-in that the server confirmed); `whenRead(wait)`
  reads it, asking again every second. Two callers ask first: the form before it
  takes the team's report over (`_whenTeamRead`, 3 s) and the lesson's end before
  it hands a report in ("What the end hands in", above). Until 23 Dec 2026 the end
  took no report from a teammate in the seat who was in the AR view, and a
  Recorder's phone woken after the lesson handed in its own, older copy over the
  teammate's.
- **Not in the research** (seam `RECORDER-NOT-IN-RESEARCH`). A student who
  declined or withdrew (`js/guest-mode.js`) enters with `watchOnly`
  (`app.js _enterSeat`, from `_collectionWithdrawn`; `scene-viewer.html
  enterSeat`, from `MARSVET_isGuestMode`): the device follows the record and
  reads the holder, and writes nothing to it, no check-in, no beat, no seat as
  an heir. Their report would be refused anyway (`SessionLock`), so a Recorder
  in that state is, to the record, a Recorder who never checks in: the seat
  passes to a teammate in the research, who writes and sends. Until it does,
  or with nobody to take it, the Recorder's writing page says that nothing is
  sent (`writing-unsent-note`) and Submit refuses with the same words
  (`_writerNotInResearch`). At a decision the device never sends the team's
  answer (`decision-system.js _canSubmit`, `selectOption`): it suggests,
  sending nothing, and its Recorder reads why (`decision.notInResearchSender`). The heir's note reads "You write the team's report
  here, in place of the Recorder." (and "You send the team's answer …" at a
  decision), with no reason, so nothing on a teammate's screen tells a
  withdrawal from an absence.
- **Not run** in the open demo (its Recorder is simulated), without a team id, or
  without Firestore; the Recorder then keeps the seat. No role's piece of the
  story moves with it.
- **The screen stays on.** The Recorder's device asks for a Screen Wake Lock
  while in the scenario, so a phone that would otherwise sleep does not hand
  the seat on; it is released on leaving.
- **Cost.** Three check-ins every two minutes from each team's Recorder and a
  few per station from each device, one roster read per write in the rules, and
  one read per write for each teammate's device (the Recorder's own does not
  read its check-ins). What a whole lesson costs is in `docs/OPERATIONS.md`,
  "What a lesson costs".

### Teacher → student channels: `hints`, `nudges`, `interventions`

Written by teacher surfaces: `ar-app/teacher-dashboard/attention-queue.js`
(the `hints`, `nudges` and `interventions` writes) and
`ar-app/teacher-dashboard/dashboard.js` (the `interventions` and `hints` writes). Read by `app.js` per-team listeners — `_initTeacherHintsListener` and
`_initTeacherInterventionsListener` — all
`where('teamId','==',teamId)` with `docChanges()` handling and per-id dedupe.

- Hints and nudges share one handler. The first answer of the server is judged by
  `createdAt` (a first page shows nothing older than itself; one back from the AR
  view or a reload shows the last 15 minutes the tab has not had, by
  sessionStorage `marsvet-hints-seen`); whatever arrives later is shown, whatever
  the two clocks say. The Greek variant
  (`textEl`) is honoured when the UI language is `el`; `data.sound` triggers an
  optional chime, best-effort against autoplay policy.
- Interventions carry `scaffolding-bump` / `scaffolding-reset`, the reset being
  what un-sticks a team from HIGH scaffolding. The backlog is replayed in
  client-side `createdAt` order (`_orderInterventions` — deliberately
  not `orderBy`, which needs a composite index and drops documents missing the
  field), and a backlog bump applies only if it belongs to the current lesson
  day, because the stored override otherwise re-stamps itself with the week it is
  replayed in.

### `teacherClasses` — week and course unlock watch

`app.js _initWeekWatch`: one `onSnapshot` on
`teacherClasses/{linkTeacherUid}` when a class-session link exists, else on the
**whole collection** (pilot-sized; class names and week pointers only). It first
checks three states — SDK absent, SDK present with an initialised app, and SDK
present with no initialised app — because calling `firebase.firestore()` in the
third throws and the watch runs bare inside `init()`. Snapshot provenance rides
along: `_onTeacherClassesUpdate(classes, fromCache)` passes it to
`_applyClassWeek`, so a cache-served snapshot may apply a week but not confirm
it. `refreshClassWeek()` remains the one-shot fallback on stream errors.

---

## Rashomon narrative engine — `ar-app/js/rashomon-narrative.js`

Singleton `window.RashomonNarrative`; the AR_ASYMMETRIC information-gap mechanic.
`_allRoles` defaults to `['navigator','narrator','recorder','critic']`
and **shrinks to 3 when the passed or derived team size is 3** — the
caller passes the size because scene-viewer has no `window.app`. Completeness,
prompts and role-count wording are all sized from `_allRoles`.

`init(scenarioData, role, locationIndex, options)` is called from
`app.js startScenario` (with `_rashomonOptions()` supplying
`teamId`/`sessionNumber`), from `ar-app/js/briefing-v3.js` `roleCard` (the
init that actually runs on the live-session and resume paths), and from
`ar-app/scene-viewer.html`.

- `markPerspectiveShared(role, method)` — per-location
  `_sharedPerspectives` map, a scenario-scoped `_sharingHistory` row whose
  `sharing_order` is the size of the shared set **including remote shares**, and
  a durable duplicate guard: the localStorage ledger `marsvet-rashomon-shared`
  scoped to scenario and week, which is what stops
  share → AR → back → share writing a second row after `_sharingHistory` dies on
  the page navigation. It emits `perspective-shared` and
  `rashomon-completeness-changed`, calls `CASES.trackInfoSharing`, and persists
  one `rashomon_sharing` LA event. Guest mode updates UI state only.
- `applyRemoteShare(role, method, timestamp)` — a teammate's share
  arriving via the `teamShares` listener updates the map and fires the same UI
  events but records **nothing**; the sharer's device already logged the research
  row. Its `perspective-shared` event names the role and carries **no**
  perspective text (`timeframe` and `keyDetail` are empty): the teammate's
  piece is theirs to tell, and the event reaches every listener on the device.
- `advanceLocation(n)` snapshots the leaving location's completeness and resets
  the shared map. `assemblePerspectives(lang)` orders shared entries by
  the location's `timelineOrder`. `getStoryCompleteness()` returns
  `{percentage, sharedRoles, missingRoles, isComplete}`. `getWritingPrompt(lang)`
  produces the complete or partial bilingual prompt sized to the team's
  real role set; the writing page has not called it since 7 Dec 2026 (seam
  `READING-LOAD`), and reads `getStoryCompleteness()` for its four role
  marks instead (app.js `_renderToldTicks`).

## Living Story engine — `ar-app/js/living-story.js`

Singleton `window.LivingStory`; **AR_ASYMMETRIC only** (`isEnabled()`,
checks `ConditionSystem.isAsymmetric()`; `app.js` defers init via a kept-alive
`condition-changed` listener until the asymmetric arm actually arrives).
`startSession(scenarioId)` (called from `startScenario`, the
resume path, and `scene-viewer.html`) starts a **30 s interval**
running `_periodicUpdate`. `endSession()` is called on scenario
completion (`app.js`); without it the engine nudged teams over their own
completion screen.

- **Health** = `infoSharingProgress × 0.70 + timeOnTask × 0.30` —
  the only two observable signals; the former participation, negotiation and
  integration metrics were driven by events that never existed and were removed.
  `infoSharingProgress` comes from `RashomonNarrative.getStoryCompleteness().percentage`;
  `timeOnTask` decays from `_lastActivityTimestamp`, fed by activity events
  (`decision-made`, `decision-vote-recorded`, `decision-triggered`,
  `dialogue-option-selected`, `rashomon-location-changed`,
  `rashomon-completeness-changed`) plus the public `noteActivity()`.
  The score is the team's sharing at one station: `rashomon-location-changed`
  sets it back to its first value and takes the bar off the page until the new
  station has a figure of its own, and a share ends the idle time at once, so
  it never lowers the bar.
- Every tick logs `living_story_health` to LA — the adaptive-coaching
  record must survive the tab. A large swing dispatches `living-story-update`,
  consumed by `collaboration-ui.js`'s health bar.
  Every recompute also dispatches `living-story-health`, which the AR view's
  `js/collab-scene.js` turns into fog, decorative density and a concerned
  nudge (see `05-ar-runtime.md`). The training scenario never starts a
  session (`ConditionSystem.isPracticeScenario`).
- **Nudges** fire below health 60. `generateNudge()` picks
  celebration / missing-perspectives / idle / generic; identical repeats are
  suppressed for `NUDGE_COOLDOWN_MS` (3 min); dispatched as
  `living-story-nudge` with `detail.delivered = false`. **Only a renderer that
  sets `delivered = true` makes it count** — history and the `living_story_nudge`
  LA event are recorded only for a dispatch a renderer took, because
  scene-viewer does not load `collaboration-ui` and nudges there must not be
  falsely logged as shown.
- **Interventions** fire below health 20, with `INTERVENTION_COOLDOWN_MS`
  (5 min) stamped at the attempt; the rule lives in the public
  `interventionDue(score)`, which the guide character and the AR nudge also
  ask, so a tick whose intervention is due is left to it (one voice). The same
  `delivered` acknowledgement gates `_interventionHistory` and the
  `living_story_intervention` LA event. The only renderer is `dialogue-system.js`.
- `getNPCMood(healthScore)` maps health to
  `{mood, dialogueModifier, suggestedHint, shouldIntervene}` at thresholds 80
  (`encouraging`) / 50 (`neutral`) / 20, consumed by the dialogue system.

## NPC dialogue — `ar-app/js/dialogue-system.js`

`window.dialogueSystem`, initialised at DOMContentLoaded; DOM ids
`#dialogue-container/-text/-options`, `#npc-avatar/-name/-role`. Only HVAC
Week 1 has built-in bilingual greetings. The scene viewer uses each
character's scenario data for other lines. `populateAgentsPanel` invites
students to read what the character says and discuss any questions with
their team.

**The guide character.** `js/guide-lines.js` (`window.GuideLines`) holds, for
all thirteen built-in scenarios (training included) and every station, 2-3
trigger-keyed hints (`hotspot:<id>`, `decision:<id>`), a prompt per role
drafted from the role's own key detail, a team invitation, and four mood
levels of two lines or more, spoken by the scenario's own character
(`speaker`, an id in its `characters`); a generic set with no character name
covers teacher-made scenarios. The scene viewer calls `setGuideContext` on
every `loadLocation`; then `showHint(trigger)` fires from a clue opened
(`Findings.focus`) and from `decision-triggered`, `scheduleRolePrompt()` on a
fresh station entry shows the prompt for each role the student holds under
the asymmetric arm (the team invitation under shared information), and
`onGuideHealth` speaks on every `living-story-health` whose mood level differs
from the last one voiced. Lines are a non-blocking bubble (`role="status"`)
at the top-left of the AR view, or at the top of an open decision card; hints
and prompts once per student per tab (sessionStorage `marsvet-guide-shown`).
Mood lines only while LivingStory runs, never in the writing phase (PhaseTimer,
or the tab's `marsvet-phase-timer` snapshot on the scene viewer), never over an
open decision. **One voice:** `window.GuideVoice` (same file) keeps one line on
screen and one 90 s cooldown between a mood line, collab-scene's nudge and an
intervention; an open dialogue panel holds the stage; a hint or a prompt takes
over a bubble or a nudge but never a panel. Each line shown logs `guide_line`
(`kind` hint | role_prompt | mood, `level`, `trigger`, `speaker`, `delivery`).
On the AR page a line docks in the findings panel's slot as a one-line chip
that opens only on a tap (since 7 December 2026), and each opening logs
`guide_line_opened`. Typewriter at
25 ms/char with tap-to-skip; `_cancelTyping` clears timers **and** state, since a
stale `_fullText` once resurrected the previous NPC's line over an instant
message. Dialogues without options always end on a localized "Continue"
affordance. All dialogue text renders via `textContent` — teacher-authored
custom-scenario strings must never parse as markup.

Realtime wiring (`_setupLivingStoryListeners`):

- `living-story-intervention` (AR_ASYMMETRIC only) → `showCollaborationFeedback(health, mood)`,
  reading `detail.health` and `detail.npcMood.mood`, force-showing the
  scenario character's next `mood` line from `js/guide-lines.js` (Maria's
  `moodDialogue[mood]` only when the page set no guide context) and setting
  `detail.delivered = true` — the acknowledgement Living Story requires.
- `living-story-health` → `onGuideHealth` (the mood line on a change of
  level); `living-story-started` resets the level to LivingStory's own start.
- `decision-triggered` (window) → `showHint('decision:' + id)`.
- No `decision-made` listener. Per-option NPC feedback after a decision is
  decision-system's job: its normalizer folds the scenario's
  `feedbackByOptionId` into each option's `npcResponse`, and `showFeedback()`
  renders it in the decision panel.
- `perspective-shared` (AR_ASYMMETRIC only) → a brief instant acknowledgment
  naming the role, and the timeframe only when the event carries one. A
  teammate's share (`applyRemoteShare`) carries none. A page whose guide
  context has `onShare` presents the share itself and no panel opens: the AR
  page shows a chip over the station's name (R17), and since 7 December 2026
  only for a share that arrives while the student is there, not for the ones
  already in the team's record on entry (`docs/architecture/05-ar-runtime.md`).
  The panel presents it in the scenario guide's name (`_presentAsGuide`: the
  character `js/guide-lines.js` names for the station, Inspector Pixel in the
  training mission; decision 16 of the demo review), where it said "Maria
  Papadopoulos, Senior HVAC Technician" in every scenario. A page that sets no
  guide context keeps its NPC; nothing more is logged.

Nudges are deliberately not rendered here; `collaboration-ui` owns that toast.

## Collaboration UI — `ar-app/js/collaboration-ui.js`

`window.CollabUI` (class `CollaborationUI`), `init(currentRole)` from `app.js`
(`initCASESFramework()` and `startScenario()`).

- **Typing and turn analytics**: `trackTypingActivity` is bound to the
  `input` event of both writing surfaces (`app.js` `showWritingTask`): the
  free-writing textarea passes its text, and the structured template of the
  full-support weeks passes the words typed into its blanks
  (`_getWritingResponseStats().userText`), never its printed labels, so
  `turn_balance` counts typing turns the same way at every support level
  (seam `STRUCTURED-TYPING-TURNS`). One turn per 5 s window
  — the CASES `collaborative_contribution` call shares the same
  throttle as `recordTurn`, so a sentence is one turn, not dozens.
  That CASES payload carries `locationIndex`, because
  `calculateTurnBalance` (`ar-app/analytics/la-module.js`) is per-location and
  drops contributions without one. The old turn-taking panel and
  self-report buttons were removed; the DOM updates null-guard.
- **Status panels**: `createCollabStatusPanel(locationIndex)` (never mounted —
  no surface creates `#collab-status-panel`, so its `perspective-shared` refresh
  is inert);
  `createTimelineAssemblyPanel(assembledTimeline)` (per-role timeline
  cards with locked placeholders for unshared roles, AR_ASYMMETRIC via
  `ConditionSystem.shouldShowTimelineAssembly()`; a shared card shows the
  role and a tick, never the perspective's timeframe or key detail);
  `updateStoryCompleteness(data)`;
  `createHealthIndicator(healthData)`.
- **Event listeners** (`_bindRashomonEventListeners`):
  `perspective-shared` refreshes the status panel, timeline and completeness
  (asymmetric only); `living-story-update` replaces the health indicator in place
  or, on first update, inserts it after `#role-actions`;
  `living-story-nudge` calls `showNudge` (auto dismiss for positive types,
  sticky for concern) and sets `e.detail.delivered = true` when it showed the
  nudge. Since 8 Dec 2026 the notice stands in the page under the active
  screen's header (`[role="banner"]`) and pushes the page down, never over it
  (it was a fixed toast over the header); a coaching nudge is shown, and
  counted, only while that place is in view (`{ onlyInView: true }`), and a
  teacher's hint further down the page is scrolled into view.
- `createIntegrationFeedback(validationResult, { blanks, mode })` gives
  open writing a bilingual receipt and explains the teacher's role in
  assessment. Structured forms retain the score, checked blanks and
  explanation of any deduction due solely to role integration.

---

## Leaderboard — `ar-app/js/leaderboard-system.js` + `leaderboard-ui.js`

**No `onSnapshot` anywhere in either file** (grep count 0). The leaderboard is
one-shot `get()`s raced against 5 s timeouts, memoized per init.

### Scoring

`METRICS_WEIGHTS`: `wordCount` 0.35 (normalized 20-150), `turnBalance`
0.25 (normalized 0.5-1.0), `infoSharing` 0.25 (normalized 0-8),
`consensusBonus` 15 flat. The values are the documented defaults: the leaderboard
weighting is educator-configurable per class, as one of three presets
(`WEIGHT_PRESETS`; `METRICS_WEIGHTS` is the same object as
`WEIGHT_PRESETS.default`):

| Preset (hub label) | word count | turn balance | info sharing | consensus |
|---|---|---|---|---|
| `default` — "Standard" | 35 | 25 | 25 | +15 |
| `writing` — "Writing first" | 45 | 20 | 20 | +15 |
| `collaboration` — "Collaboration first" | 25 | 30 | 30 | +15 |

Every preset's weights add up to 85 and the bonus is 15, so each scores out of
the same 100 and the student's "+15" chip stays true. The teacher picks one in
the hub (My Classes → Settings → "Leaderboard scoring", or the New class
modal); it is stored as `teacherClasses/{uid}.classes[i].leaderboardWeights`
(absent is the default), and firestore.rules accepts exactly the three preset ids.
`calculateCompositeScore(rawMetrics, weights)` takes the preset's weights;
with none it uses the defaults, and a class that never touches the setting
scores exactly as before on every surface.

**Which preset a score uses** (`_presetForSession`): a session or pooled team
run stamped with any research arm (an `AR_*` or `PAPER_*` value, or a pool's
`'mixed'`) always scores with the default, because the leaderboard is part of
the study design; only a run with no arm (`'not_assigned'`, or no stamp)
follows its class's preset. The arm is the session's own stamp, the same one
the symmetric sharing gate reads. On top of that, per surface:

- **Hub Leaderboard pane**: `init({weights})` names the selected class's preset,
  Standard while the class has a research pin (`mcLeaderboardPresetFor`, the
  same lock as the Settings row).
- **LA dashboard publish** (`publishClassSnapshots`): reads the teacher's
  `teacherClasses` and `teacherConditions` docs (plus the pins the browser
  holds) once per publish (`_fetchClassPresets`) and scores each class with its
  own preset, the default for a pinned class; if either read fails, every
  class publishes with the default.
- **Student device** (`student-progress.html`, no class record): app.js
  `_applyClassSettings` caches a non-default preset as
  `localStorage['marsvet-leaderboard-weights']`, never for a team that carries
  an arm, and removes it otherwise (a shared tablet drops the previous class's
  preset); `resolveClassPreset` returns the default on any device that carries
  an arm (`ConditionSystem.getCondition`, then the `marsvet-condition` blob;
  reads only), else the cached preset if it is a known id.
- **Demo mocks** always score with the default.
- **A team with no finished run** (only open runs, which the completion gate
  keeps out of scoring) is `pending` in `processTeamsForLeaderboard`: the
  hub's board shows "Pending" with no score, trend or health verdict and
  lists it after the scored teams, `generateHealthAlerts` raises nothing for
  it, the average, top score and health counts leave it out, and the file
  leaves its score cells empty. Before, it read 0% with a Warning.

**The file.** "Export to Excel" saves an `.xlsx` (`exportRows`, `MV.xlsx`). The word count, balance and sharing columns hold the displayed
component scores from 0 to 100. For example, 85 words in the 20 to 150 word
band score 50%. The vocabulary column is the mean percentage across final
station reports. Progress Delta is measured in percentage points.

**What is recorded.** Every scored record carries `weights: {preset, wordCount,
turnBalance, infoSharing, consensusBonus}` in whole points
(`weightsRecord`), and `processTeamsForLeaderboard` copies the latest record's
onto the team entry, so the published `classLeaderboards.teams[]` entries and
the hub's CSV (five columns appended after "Session Count": "Scoring Preset",
"Weight Word Count", "Weight Turn Balance", "Weight Info Sharing", "Consensus
Bonus") say which weights each `compositeScore` used. Paper entries (grade
means) and records from before the presets carry none. The student's
Performance Breakdown chips read `weights` (the defaults when absent: '35%',
'25%', '25%', '+15', exactly as before); the hub's board shows a line
"Scoring: <preset> (word count … · consensus +15)" above the table
(`LeaderboardUI._scoringLine`). When a listed team's recorded preset differs
from the pane's, a sentence follows: "Teams with a research arm always score
with Standard; …" for a team at Standard on a board scored with another
preset, and "Standings last published with <preset>; the next publish uses
<preset>." when the board is the published snapshot (entries marked
`fromPublished`, see *Data sources*) and that publish used another preset. A
publish's preset is the one its non-Standard entries carry, else Standard.

**When a change shows.** A class's whole history is rescored with its current
preset each time a board is built, so the trend compares like with like. The
hub pane follows at its next open; students' standings at the LA dashboard's
next publish (throttled to once per five minutes, `PUBLISH_THROTTLE_MS`), which
also invalidates their cached weekly board (`publishedUpdatedAt`); a student's
own Impact score (`getLocalSessionMetrics`) at the next page load after their
device has synced the class record.

Renormalisation: the "Mark shared" button exists only in the
asymmetric briefing, so when `infoSharingMeasurable === false` the sharing
component is dropped and the remaining weights rescale by `total / applicable`,
where `total` is the preset's three weights (exactly the 0.85 the line used
to hold, for the default) — with all three present the rescale is the identity.
Without it the symmetric arm's composite was structurally capped at 75. A
symmetric team is in a research arm and so always uses the default; the
formula holds for any preset all the same. The breakdown and the leaderboard
file show the effective weights to two decimal places. For a shared brief the
sharing score is blank in the file and its effective weight is zero. Stored
`weights` still identify the preset before rescaling.

`infoSharingMeasurable` is `_shareButtonShown(condition, events)`: false for
the AR_SYMMETRIC arm, and false for any run whose `station_content_delivered`
events were all the shared brief (`contentType: 'shared'`, or
`visibility: 'shared'`). That second test covers a class with no research arm
that its teacher set to Shared information, whose sessions say `not_assigned`
and which was capped at 75 in the same way. One role-divided delivery in the
run keeps sharing measured, since a button was on someone's screen, and a run
with no delivery events keeps the arm test alone. The hub's pooled path
(`_deriveSessionMetrics`), the progress page (`getLocalSessionMetrics`) and the
LA-summary path (`normalizeMetrics`) all ask the same function.

`compareStandings(a, b)` is the single comparator both the publisher
and the student merge use: `provisional` (attendance-only paper entries) always
rank below graded entries regardless of raw score. Equal scores in the same
category share a rank (1, 1, 3). The student window still uses adjacent rows.

### Data sources (`getAllTeams`)

1. **Demo mode** — localStorage mocks only; stale mocks are purged per team on
   real init.
2. **Teacher surfaces** (`FirebaseService.getAllSessionsWithEvents` present) —
   aggregates the class-scoped sessions-plus-events feed, by the class's id
   (`_inClass`; by its name for the testing sandbox and for a session with no id).
   `_aggregateTeamsFromSessions` pools all device page-sessions of one
   team run and dedupes events by `eventId`; one entry per device would show 0%
   turn balance and info sharing on every real team.
3. **Student surfaces** (no `FirebaseService`, i.e. `student-progress.html`;
   students cannot read `sessions`/`events`, which are teacher-uid-scoped) —
   local evidence plus the teacher-published `classLeaderboards` snapshot.
   Teacher surfaces take the same path when the feed fails or holds no team.
   Entries taken from the snapshot carry `fromPublished: true`.
   **Ranking uses the published snapshot for every team including your own** (one
   evidence basis), while the student's own card carries `liveScore` /
   `liveSessionCount` / `localAhead` alongside, so fresher local evidence is
   shown without being substituted into a rank it did not earn.

`primeTeamSubmissionTruth()` reads the team's `teamDrafts` documents with
`submitted: true` to give non-writer devices the team's real submitted words and
quality per scenario; its channel key mirrors `marsvetTeamChannelKey`.

### Publishing

`publishClassSnapshots(sessionsWithEvents)`, called from
`ar-app/analytics/teacher-dashboard.html`. Teacher-only per
`firestore.rules` (public read; teacher-only key-locked writes that require
the doc id's `__`-prefix to equal the caller's uid and pin `publishedBy` to it),
throttled by `PUBLISH_THROTTLE_MS`
(5 min), `demo_`-prefixed sessions and, for an admin, who reads them all, other
teachers' sessions filtered out (`_ownLessons`), the sessions and
paper marks of a deleted class left out, a class's lessons from
before the newest 500 added (`docs/architecture/06-research-analytics.md`,
"A class's whole programme"), and paper-arm teams
overlaid from the hub's `paperProgress` log (`_fetchPaperTeamEntries`;
the `W0` training week is skipped, as `isPracticeScenario` skips the AR arm's)
so an all-paper class still gets a snapshot. The mean uses percentage marks.
For example, `8/10` contributes 80. A mark with no denominator is out of
100, so the hub's progress log asks before it saves a bare number up to 20 and
writes it as `17/20` (`mcPpScaleGrades`). A missing or invalid mark stays out of the mean. The leaderboard file
appends `Score Basis` (Composite, Writing grade or Participation). Paper teams
have no app-only breakdown or health verdict. Participation counts attendance
and station boxes and stays out of the class mean and top score. Document id `{teacherUid}__{class}`
so teachers never clobber each other. `fetchPublishedClassTeams` reads
it back scoped: student context takes the document under the class link's name, or
the one with the `classId` of the phone's own team; teacher context
only among the owning teacher's documents, never cross-teacher by class name.
When a class is deleted the hub deletes its document, and when it is renamed it
moves it to the new name (`retireClassSnapshot`), so the next class that gets
the old name does not show these teams to its students. The id tells the two
apart on the phone: a renamed class is found by it, and a student of a deleted
class sees no standings, not those of the teacher's other class.

### UI (`ar-app/js/leaderboard-ui.js`)

- Student view (`renderStudentDashboard`) shows a ±1 adjacent-team window
  (`getAdjacentTeams`, `range = 1`: the own team and the two teams adjacent to it)
  with every other team anonymised from `ANONYMOUS_NAMES`
  (`leaderboard-system.js`), plus an optional weekly-snapshot mode
  (`getWeeklySnapshot`) that freezes rankings per ISO week. A story finished
  on the device since the board was kept is not in it, and the card says so
  (`localAhead`). Empty states
  distinguish "guest sessions aren't tracked" from "complete a session".
- `renderClassStandings` (the paper-arm view, from the published snapshot) shows
  the same ±1 window around the viewer's own team, with the same anonymity
  contract: only the viewer's own row is named. A team missing from the
  published list sees no other team (`paper.standings.notListed`); the full
  standings are the teacher's view in both arms.
- Teacher view (`renderTeacherDashboard`) renders the full table plus health
  alerts; `assessTeamHealth` compares `ALERT_THRESHOLDS` against the raw 0-1
  `turnBalanceRaw` and skips the sharing alert when
  `infoSharingMeasurable === false`.
- All team names are HTML-escaped; the source collection is anonymous-writable.

---

## Listener topology

### Student shell (`ar-app/index.html` → `app.js` + modules)

| Listener | Target | Armed / re-armed by | Torn down by |
|---|---|---|---|
| Live session follow | `classSessions` where `classId == C##` or `className == 'Default Class'` | `enterAfterTeamSetup`; `_rearmLiveFollowAfterNavigation` (post-AR, seeded); `_followClassAfterLockout` (boot-time lock / refused AR resume, unseeded) | `_teardownLiveSession` on each re-subscribe |
| Roster auto-place | `teams` where `roster` array-contains email | kept-alive `onAuthStateChanged`; retry ladder on error | join landed / sign-out / before every re-subscribe |
| Captain race | `teams/{id}` doc | `showTeamSizeSelector` while the picker is open | race resolved either way; sign-out |
| Team condition + membership | `teams/{teamId}` doc, email users only | `_initConditionWatch` on join and auth-restore | team change (re-arm tears down first) |
| Role claims | `roleRotationHistory/{teamId}_w{week}` doc | `_initRoleCoordination` (join, restore, week change) | `_teardownRoleCoord`, generation guard |
| Pending submissions | `pendingSubmissions` where `teamId ==` | `_initPendingSubmissionsListener` (join, restore, team-channel heal) | `SessionLock.teardownPendingListener` |
| Teacher hints / nudges | `hints` and `nudges` where `teamId ==` | with the pending listener | `_teardownTeacherHintsListener` (re-arm, membership loss) |
| Teacher interventions | `interventions` where `teamId ==` | with the pending listener; backlog client-sorted by `createdAt` | `_teardownTeacherInterventionsListener` (re-arm, membership loss) |
| Week unlock | `teacherClasses/{uid}` doc, or the whole collection | `_initWeekWatch` at init; `_reapplyClassWeek` on join | `_teardownWeekWatch` |
| Team shares | `teamShares/{team}_{scen}_loc{N}` doc | `_armTeamShareSync` from `renderCurrentLocation`, re-keyed per station | previous station's unsub |
| Team draft mirror | `teamDrafts/{draftId}` doc | `_subscribeTeamDraft`; re-pointed by the team-channel heal | `_unsubscribeTeamDraft` |
| Team decision | `teamDecisions/{team}__{scen}__{decision}` doc | `decision-system.js _subscribeTeamDecision`, per decision | `_unsubscribeTeamDecision` |
| Recorder's seat | `teamSeats/{team}__{scen}__{sessionId}` doc | `recorder-seat.js enter` with `listen`, from `app.js _enterSeat` (`showWritingTask`; the station page checks in without following) | `enter` without `listen`; `leave` (a new lesson or scenario, the scenario's screens left, page unload) |
| Submit backstop | `classSessions/{adopted sessionId}` doc | `session-lock.js setupSessionListener`; re-pointed by `adoptSession` | replaced on re-subscribe |
| Resume banner | `classSessions/{sessionId}` doc | `session-resume.js` init / `adoptSession` | Leave/Continue action; doc deleted |
| The class's next lesson | `classSessions` where `classId` + `teacherId` + `state == 'active'` | `session-resume.js`, once the linked lesson has ended | `adoptSession`; Leave/Continue action |

### AR page (`ar-app/scene-viewer.html`)

Exactly one `onSnapshot` in the page itself — `teamShares/{...}`, re-keyed per
station — plus the `classSessions/{linked sessionId}` watch inside
`ar-app/js/ar-session-guard.js` and its localStorage clock poll, the
`teamDecisions` follow inside `decision-system.js`, and the `teamSeats` follow
inside `recorder-seat.js` (`enterSeat`, one record per scenario in a lesson). No
roster, team or role listeners; the page reads the `marsvet-team` blob.

### Teacher hub (`ar-app/hub.html`)

`classSessions/{currentSession.sessionId}` (`watchClassSessionDoc`); `students` via the scoped two-query `MCStudentQuery.subscribe`
plus `deletedStudents.where('deletedBy','==',uid)`. Teams data is **not** live — it is hydrated per class
selection and on the roster panel's Refresh.

### Orchestration dashboard (`ar-app/teacher-dashboard/`)

`dashboard.js` holds four `onSnapshot`s: `sessions` where `endTime == null`,
`events` ordered by `timestamp desc` limit 100 — both
narrowed by `where('teacherUid','==',scope.uid)` unless the scope is admin
(`setupRealtimeListeners`) — a `teams` listener scoped by `where('classId','==',classId)`
when a class session is resolved and unscoped otherwise, with docs another
teacher owns (`createdBy`) dropped in the handler because class ids collide
across teachers (`_armTeamsListener`), and `classSessions/{sessionId}`
(`_watchClassSessionDoc`).

`attention-queue.js` subscribes `pendingSubmissions` and `teamDrafts` **chunked**
by `where('teamId','in', ≤9 ids)` (`IN_LIMIT = 9`, below Firestore's 30
because the rules read each team's owner and a request may read at most 10
documents; `subscribeByTeam`),
one listener per chunk each owning its cache slice; plus
last-hour teacher-scoped `events` (`waitForTeacherScope`, because the
`events` rule denies an unscoped query), `help-requests` and
`client_errors`, both scoped to the teacher's uid as the rules require.

### Demo mode

`ar-app/js/demo-mode.js` fakes the compat SDK over localStorage `__fakefs`. Its
`onSnapshot` is live. Each listener gets its first snapshot at once. After any
write in the tab, and after another demo tab writes the store (the `storage`
event on `__fakefs`), each listener's result is worked out again and delivered
only if it changed, with `docChanges()` saying what was added, modified or
removed. A page that writes on every snapshot of its own result is slowed to
two turns a second after forty in one second, until two seconds pass with no
turn, rather than spinning.

`ar-app/js/demo-storage.js`, installed by `js/boot-watchdog.js` before any
page script, gives every demo tab its own localStorage namespace (`demo-open:`
for the open demo, `demo-walk:` for the walkthrough), so nothing the demo
writes reaches a real session in the same browser. The exit link empties that
namespace, and so does a new visit: a tab that enters the open demo from
`demo.html` for the first time (no demo flag yet) empties `demo-open:` first,
the visitor's language kept, while a tab already in the demo keeps it. The
sample (`demo-mode.js` `seedSample`) is seeded once per visit
(`marsvet-demo-sample-data`), so a student the visitor removed or a team they
deleted stays gone on a reload. The replay of the teachers' evaluation
session runs on top of both.

The open demo reaches every teacher surface without an account. Its "Enter
as a teacher" (`demo.html`) puts the walkthrough's class at work in the open
demo's namespace before the hub loads (`js/demo-walkthrough.js` `seedOpen`,
the walkthrough's own simulator: four teams in a running session), beside the
sample class `demo-mode.js` seeds; `demo-mode.js` then loads the module on
every demo page whose namespace holds the class, so the hub tab (or a live
dashboard tab on its own) moves the teams on once a minute, with no guide. A
page of the platform that a demo tab opens with `window.open` stays a demo
tab: `demo-mode.js` drops `noopener`/`noreferrer` for same-origin pages, which
copies session storage (the hub's "Open live lesson" asks for `noopener`).
The analytics dashboard seeds its sample data in any demo tab, with or
without `?demo`. Where the browser cannot keep the namespace, the hub opens on
the sample class alone and nothing is prepared. In the open demo one team
(Team C) stalls half a minute in and carries on once the teacher's help reaches
it, and the DEMO bar on the teacher's pages restarts the demo.

---

## Write-pattern summary

- **Transactions** (read-modify-write arbitration): `joinTeamTransactional`,
  `stripMemberFromTeamCloud`, role claim and release (`_claimRole`), the
  member-role mirror (`_syncMemberRole`), and pending-submission
  `undoSubmission` / `commitSubmission`.
- **Field-scoped `update()` and array deltas** (teacher-versus-student field
  ownership; never resurrect or overwrite the other side): all `TeamManager`
  post-create syncs, the hub's `_sessionWrite`-wrapped session control writes,
  and `SessionJoin._stampOwningTeacher` (`arrayUnion`).
- **Blind `set()` / merge-set, last-writer-wins by construction**: `teamDrafts`
  (single designated writer), `teamShares` (merge into a rules-enforced add-only
  map), `teamDecisions` (merge of per-role suggestion keys plus the official
  answer), `pendingSubmissions` create (deterministic id, finality enforced by
  rules), `classLeaderboards` (per-teacher document id), `classSessions` create.
- **Server-side guards behind the client transactions** (`firestore.rules`):
  membership-key `hasOnly` for non-teachers on `teams` plus `createdBy` ownership
  for teachers; no rewrite of an existing holder on `roleRotationHistory`;
  add-only map on `teamShares`; final-is-immutable on `pendingSubmissions`;
  owner-scoped writes and auth-only reads on `classSessions`. The residual gap is
  stated in the rules themselves: anonymous students give rules no identity, so
  `teamDrafts` and `teamDecisions` forgery across teams is mitigated only by App
  Check, which is parked (see [APPCHECK.md](../APPCHECK.md)).

## Erasure reach into the collaboration collections

`scripts/process-deletion-requests.mjs` is the erasure processor.

| Collection | Treatment |
|---|---|
| `pendingSubmissions` | `redactReportField` removes `recorderStudentId` and, through `redactFinalizedBy`, `finalizedBy` only when each matches the withdrawing student's pseudonym or uid. The team keeps the text. |
| `teams` | Never marked, redacted at purge — `redactTeamMembership(pseudonym)` removes the leaver's `members[]` entries and the `roster` emails those entries carry, hands a `captainId` the leaver held to the next member as `stripMemberFromTeamCloud` does, and retires the `T###` |
| `roleRotationHistory` | Own redactor (`redactRoleRotation`), because the pseudonym is a nested map value |
| `teamShares` | Own redactor (`redactTeamShares`) deleting only the leaver's own `shares.<role>` keys; the document belongs to the team, so a teammate's share at the same station is untouched |
| `teamDrafts` | `redactReportField` removes only the matching `writerUid` at purge. The draft and submitted text stay. |
| `teamDecisions` | The team's decisions stay outside per-student erasure. |
| `classSessions` | Not referenced by the deletion script |

---

[← Architecture index](../ARCHITECTURE.md) · [Firestore data model](../DATA_MODEL.md)
