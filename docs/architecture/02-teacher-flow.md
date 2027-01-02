# Teacher flow

From sign-in to what lands on a student device. Four surfaces, all vanilla JS
against the Firebase compat SDK 12.14.0 (served from `ar-app/vendor/firebase/`),
no bundler:

| Surface | Files | Purpose |
|---|---|---|
| Teacher login | `ar-app/teacher-login.html` | Sign-in, registration, PIN activation request, pending-approval waiting room |
| Teacher hub | `ar-app/hub.html` (~25,200 lines, HTML + its own scripts in `ar-app/js/pages/hub/`) | Classes, rosters, sessions, grading, authoring, print kits, analytics, admin |
| Orchestration dashboard | `ar-app/teacher-dashboard/index.html` + `dashboard.js` (~6,200) | Live monitoring and interventions |
| Attention queue | `ar-app/teacher-dashboard/attention-queue.js` (~2,550) + `attention-spec.json` | "Who needs help now" rail, mounted on **both** the hub and the dashboard; its team-stuck rule is also the dashboard's stuck alert (`stuckTeams`) |
| Collaboration rule | `ar-app/js/collab-trend.js` | "Collaboration dropping", one rule read by the dashboard's per-team alert and the rail's `collab-dropping` card |

Operational setup runs through `scripts/set-teacher-pin.mjs`. Nothing in the
teacher flow depends on Cloud Functions. Server-side authority is
`firestore.rules`; the composite index the session-recovery queries need
(`classSessions: teacherId ASC, state ASC, startTime DESC`) is in
`firestore.indexes.json`.

---

## Identity and access

### Sign-in (`ar-app/teacher-login.html`)

Screens toggled by `showScreen()`: `login-screen`, `register-screen`,
`reset-screen`, `verify-screen`, `pin-screen`, plus a `pending-screen` waiting
room.

- **Email/password** — `handleLogin()` → `signInWithEmailAndPassword`.
- **Registration** — `handleRegister()` creates the Auth user, sets
  `displayName`, sends the e-mail confirmation link and shows `verify-screen`.
  It writes no `teachers/{uid}` doc: `firestore.rules` take a teacher profile
  only from a verified account (`isVerifiedAccount()`), under its sign-in
  e-mail. The access request after the PIN makes the profile.
- **E-mail confirmation** — `verify-screen` waits for the link:
  `checkEmailVerified()` reloads the account and mints a fresh token (the rules
  read `email_verified` from the token), on the button, when the tab comes
  back into view, and quietly when the screen opens; `resendVerification()`
  sends the link again. Google accounts arrive verified and skip it.
- **Google** — `handleGoogleLogin()` via `signInWithPopup`, then merges
  `{name, email, uid, createdAt}` into `teachers/{uid}`. Popup-blocked,
  account-exists and network errors get distinct bilingual copy; a
  user-cancelled popup is silent.
- **Password reset** — `handlePasswordReset()` → `sendPasswordResetEmail`.
- Persistence is set to `LOCAL` so a returning teacher keeps the same uid.

Every Firestore write on the page goes through `withWriteDeadline()` (10 s).
An offline Firestore write never settles, so the page distinguishes confirmed,
queued-but-unconfirmed (`WRITE_UNCONFIRMED`) and rejected. A queued
activation is not treated as an activation.

### Post-auth routing (`onAuthStateChanged`)

Reads `teachers/{uid}` once, then:

| Condition | Outcome |
|---|---|
| `activated === true` | `location.replace('hub.html')` — replace, so the login page is not left behind Back |
| read failed, first time | one-shot handoff to `hub.html` (which fails open), tracked in `sessionStorage['marsvet-teacher-activation-handoff']` so the two pages cannot bounce |
| read failed, second time | PIN screen plus an explicit "we could not check your account" alert |
| `activationRequested === true` | `pending-screen` + `watchActivation(uid)` |
| an e-mail/password account whose e-mail is not confirmed (`needsVerification`) | `verify-screen` |
| otherwise | `pin-screen` |

An anonymous session (a student's, on a shared device) is not routed at all:
the sign-in screen stays, and signing in replaces it.

`watchActivation` is an `onSnapshot` on the teacher's own `teachers/{uid}` doc.
It redirects into the hub the instant an admin sets `activated: true`, and drops
back to the PIN screen with an explanation if the request is dismissed.
Cache-served snapshots are ignored so a stale replay cannot read as a dismissal.

### The activation PIN

The PIN is never stored in code. It lives as a SHA-256 hex hash at
`secureSettings/teacherActivation.pinHash`, which only an admin can read. The
page does not compare it: the entered PIN travels with the activation request as
a proof (`activationProofFor`), and the `teachers/{uid}` rule accepts or refuses
the request. A refusal reads "That PIN was not accepted" for a wrong PIN and for a
deployment with no PIN set, since the rules cannot say which; a request the server
has not confirmed has its own message.

`handlePinSubmit()` runs in the order below:

1. **Dual-role guard, before the PIN**. If `students/{uid}` exists the
   account is refused with "use a different email". The guard must run first:
   the rules refuse a request from an account holding a students doc
   (`firestore.rules`), which would read as a PIN not accepted. A *failed*
   students read does not block — the catch is deliberately empty.
2. **Designated-admin bypass** (predicate and branch in `handlePinSubmit`). If
   the rules say the account is the designated admin —
   `window.MARSVET_isDesignatedAdmin` (`ar-app/firebase-config.js`) does a
   server read of `researchArchive`, which only `isDesignatedAdmin()` may read,
   and refuses an unverified token before asking — the PIN gate is skipped: the
   admin bootstraps the deployment and may have no PIN yet. `activateTeacher()`
   self-writes `{activated: true, activatedAt, role:'teacher'}`, a write
   `firestore.rules` permits only for `isDesignatedAdmin()`. `isAdmin` is
   deliberately not in that payload; the hub stamps it later.
3. **Everyone else.** `requestActivation()` writes
   `{name, email, activationRequested: true, activationProof,
   activationRequestedAt, role:'teacher'}`. The trust bit `activated` is deliberately absent so a merge
   can neither raise nor lower it. Admin approval is the only path. The rules
   accept a new request only from a verified account whose sign-in e-mail is
   the `email` sent, so `handlePinSubmit` first checks the token
   (`tokenConfirmed`) and returns to `verify-screen` if it is not confirmed.

### `scripts/set-teacher-pin.mjs`

Two modes (header comment). The PIN is typed at a hidden prompt or piped in,
never passed as an argument (an argument lands in shell history), and must be
at least 8 characters. Write mode needs the project named, and refuses a key
from any other project (`scripts/project-guard.mjs`):

```bash
node scripts/set-teacher-pin.mjs                                                # print mode
node scripts/set-teacher-pin.mjs --project=<id> --write                         # write mode, keyless (gcloud sign-in)
node scripts/set-teacher-pin.mjs --project=<id> --write --dry-run
```

Print mode computes the SHA-256 and prints paste-ready Console instructions.
Write mode lazily imports `firebase-admin` and writes `{pinHash, updatedAt}` with
`merge: true`.

The admin can also rotate the PIN from the hub — Admin tab, "Teacher activation
PIN". `window.mcSetTeacherPin` (`ar-app/hub.html`) hashes with the same
`_sha256Hex` and writes `{pinHash, updatedAt, updatedBy}` to the same doc, but
the hub enforces **8–12 digits** (`/^\d{8,12}$/`). `mcLoadTeacherPinStatus`
shows whether a PIN is set.

### Admin model

- **Designated admin**: the account holding the `admin` custom claim, which
  `isDesignatedAdmin()` in `firestore.rules` checks. Only the Admin SDK sets
  it: `scripts/set-admin-claim.mjs --uid <uid>` (`--remove` to take it away),
  run by the "Admin claim" workflow, which needs the account's uid. No
  address appears anywhere, the rules included, and the pages carry none: `ar-app/hub.html` and `ar-app/teacher-login.html` ask the rules through
  `window.MARSVET_isDesignatedAdmin` (`ar-app/firebase-config.js`), and the
  dashboard reads the `isAdmin` flag the hub stamps.
- **Promoted admins**: `teachers/{uid}.isAdmin === true`, set via Admin tab →
  `makeAdmin()` (`ar-app/hub.html`).
- The hub self-heals the designated admin's `isAdmin` flag on load (hub.html,
  the `designatedProbe` block in the auth handler) and persists the verdict to `localStorage['marsvet-admin']` — button
  visibility only; rules stay the boundary.
- **Revocation** (`revokeTeacher`) clears `activated`,
  `activationRequested` **and** `isAdmin` — a revoked admin would otherwise keep
  every server-side `isExistingAdmin()` privilege (`firestore.rules`) — then
  sweeps duplicate `teachers` docs sharing the email. Self-revocation is blocked.

---

## Hub gate and bootstrap (`ar-app/js/pages/hub/boot.js`, the hub's first script of its own)

The page loads with `document.documentElement.style.visibility = 'hidden'` and
reveals only after the gate. When the sign-in state or the teacher's doc has
not answered after 9 seconds (`GATE_ANSWER_WAIT_MS`), `showHubStillWaiting` lays a
notice over the hidden page: the connection is not responding, and one **Try
again** button that reloads. The gate goes on waiting under it, so a late answer
is treated like a prompt one, and the notice itself lets nobody in. A page on its
way to the login page (`window.hubLeaving`) shows none. Firestore gives
a held read up after about 10 seconds: the browser's cached copy of the doc
answers if there is one, and otherwise the read has failed (step 3).

1. **SDK sanity.** If Firebase is configured but the CDN script never arrived,
   the page reveals with a fixed "Cannot reach the sign-in service… Do not start
   a lesson" banner rather than staying blank.
2. **No user** → `location.replace('teacher-login.html')`.
3. **`teachers/{uid}` read.** Not activated → replace to login. Read **failed** →
   **fail open** (162–189): reveal with least privilege
   (`window.currentTeacher = {uid, isAdmin:false}`, `window.MARSVET_TEACHER_SCOPE`
   the same) and stop the rest of the bootstrap, except the condition-pin
   listener below, which catches up once the connection is back (the fail-open
   path runs the cache owner guard too, and claims a cache no teacher has claimed,
   since the listener applies pins only to the signed-in teacher's cache).
   `firestore.rules` is the real boundary, and locking a real teacher out
   mid-lesson costs more.
4. **Activated teacher** → reveal, set `window.currentTeacher = {uid,
   ...doc.data()}`, then:
   - **Dual-role detection** (203–207). If `students/{uid}` also exists,
     `window.currentTeacherIsDualRole = true` and the header shows the verified
     email instead of the student display name (`displayTeacherInfo`).
   - **School on the teacher profile.** Under the name, the header's School
     button (`#teacher-school-btn`, `hubEditSchool`) sets the school the teacher
     teaches at. It is stored on `teachers/{uid}` as `school` (≤ 120 characters,
     readable only by the teacher and admins) together with its research
     pseudonym `pseudonymousSchoolId` — the SCH# from
     `PseudonymisedIds.ensureSchoolId`, one number per school name (folded for
     case, accents and punctuation) on every device, reserved in
     `pseudonymised_ids` under the name's salted key. Only the SCH# reaches an
     export (`analysis_main.school_id`, the teachers and schools tables). A school
     saved offline gets its number at the next start
     (`gateEnsureTeacherPseudonym`); an empty entry removes both fields.
   - **Class hydration** (244–355). Classes live in
     `localStorage['marsvet-classes']`, mirrored to `teacherClasses/{uid}`.
     `marsvet-classes-owner-uid` records which teacher owns the cache; a mismatch
     drops the cached classes, the selection and the condition pins — classes
     collide by name on a shared staff-room machine. If local is empty, hydrate
     from `teacherClasses/{uid}`; if that doc is absent, migrate once from
     the legacy global `settings/classes` (own or unstamped entries only).
     After that the open hub follows the document (`mcWatchClassList`): a class
     made, renamed or deleted on another of the teacher's computers changes here
     too, and the open class is followed by its `specId`.
   - **Condition-pin hydration and live sync** (356–468). Class→arm pins
     (`localStorage['marsvet-condition-assignments']`) follow
     `teacherConditions/{uid}` class by class, by one rule (`applyPinRecord`)
     that compares no clocks (a pin's `assignedAt` and a clear's time come
     from two browsers' clocks, which need not agree): a class the doc's
     `cleared` map records as cleared (a clear, rename or class delete on any
     of the teacher's browsers) loses the pin held here, however late its
     `assignedAt`; a class the cloud assigns takes the cloud's pin; a pin the
     cloud has no record of at all (set offline, its write lost: the hub's
     persistence is not guaranteed) is kept. A pin set here offline after a
     clear survives without a clock: until its queued write lands, the same tab's
     snapshots carry it, and landing, it deletes the clear record. Only a
     write lost with its tab leaves such a pin behind, and it goes, on every
     browser alike. The sign-in hydration applies the rule once, to a read of
     the doc on *every* sign-in. Then `watchConditionPins` keeps an
     `onSnapshot` listener (`includeMetadataChanges`) on the doc for as long
     as the hub is open, after a degraded reveal too, and applies the rule to
     every change: an arm cleared or changed on another browser reaches an
     open tab within seconds, the class list repaints and, for the selected
     class, Settings and the Teams panel (its condition picker is locked to
     the pin), and the next Teams paint (`mcReconcileClassCondition`)
     restamps the class's teams from the corrected pin. Both apply only the
     server's copy, never one the browser's cache answers with (offline, or
     ahead of the server's): the cache can be older than the pins here. The
     listener gives back a pin kept here that the doc has no record of, as a
     merge of that class's assignment alone, once per pin; it removes no
     clear record, so a clear that crosses it on the wire still wins. A pin
     it saw the cloud hold that is gone with no clear record (`px-reset`, an
     older hub's clear) is dropped instead. It applies nothing while the
     cached classes are not the teacher's (a logout in another tab sweeps
     the owner marker), and `handleLogout` unsubscribes it. Cost: the sign-in
     read, plus one document read when the listener attaches and one per
     change of the doc; metadata-only events cost none. There is a one-time
     migration from the legacy global `settings/conditionAssignments`
     filtered to the teacher's own classes, to pins the teacher set
     (`assignedBy` is the teacher's email; names collide across teachers)
     and to classes the doc has no clear record for; its write is a merge, so
     the doc's `cleared` map survives it, and it does not run on a cached
     read.
     `window.__mcConditionsHydrated` gates the Teams-tab picker until it resolves.
   - **Admin resolution and stamp** (the `designatedProbe` block), **scope publication**
     (`window.MARSVET_TEACHER_SCOPE = {uid, isAdmin}` — consumed by
     `attention-queue.js` and the hub's own research queries), and a **post-auth
     re-run of `loadActiveSession()`** (501–514): the DOMContentLoaded run happens
     before auth resolves, so the Firestore recovery must repeat once the uid is
     known.

**Logout** (`handleLogout`) stops the condition-pin listener, clears
`marsvet-admin`, the LA dashboard's `marsvet-teacher-entered` marker, the class
cache, owner marker, selection and condition pins, signs out, clears the
Firestore IndexedDB cache, and `replace()`s to login.

A build badge (`checkForUpdate()`, in `ar-app/js/pages/hub/update-notice.js`) polls `version.json` against the
page's `marsvet-build` meta and turns into a red "Update — reload" prompt when
stale. It is the last line of the page, in its flow under every tab, and hidden on
phones.

Teacher chrome is bilingual since 2 Dec 2026: the hub, both dashboards and
the teacher sign-in page follow one choice through `js/i18n-core.js`, with
the «ΕΛ | EN» switch in each header (`10-i18n-content.md`, "The teacher
language layer"). The student app keeps English until a choice is made.

---

## The live class-session model

One model shared by hub, dashboard and students: a `classSessions/{sessionId}`
document with id `session_<ms>`, created by `startClassSession()`
(`ar-app/hub.html`) or `Dashboard.startNewSession()`
(`ar-app/teacher-dashboard/dashboard.js`). Shape (hub.html `startClassSession`):

```
{ sessionId, classCode: 'MARS-XXXX', className, classId,   // classId = pseudonymised C## spec id
  scenarioId, teacherId,                                    // teacherEmail deliberately removed —
                                                            // classSessions is readable by any signed-in client
  startTime (ISO), liveStartTimeMs, durationMs, endTime: null,
  autoLockAfterMinutes (default 45), state, submissions: [] }
```

`SESSION_STATES` is `not_started | active | locked | ended`; a session is
created directly in `active`. Rules (`match /classSessions/{sessionId}` in `firestore.rules`): `create`
requires `isTeacher()` and `teacherId == request.auth.uid`; `update`/`delete`
require `isTeacher()` and owner match, and forbid reassigning `teacherId`. Legacy
docs whose `teacherId` is absent or null stay writable by any teacher so a class
nobody could otherwise end is not stranded.

Key behaviours, all in `ar-app/hub.html`:

- **Start** (`startClassSession`). Warns if the class has zero teams
  (warn, not block — teams can be made mid-session), and if the computer's
  clock is five minutes or more away from the time in the site's own answer
  (`/version.json`), because phones count the lesson from it. From the press on, the
  Session tab says "Starting session…" until the result. The UI tracks one live
  session (`currentSession` + `localStorage['marsvet-active-session']`), so
  starting for a different class first asks permission to end the prior class's
  session (`startClassSession`). `classId` resolves from `cls.specId`; the Default Class
  sandbox is pinned to the reserved `C00`. **A null `classId` refuses to
  publish** — students match a session by classId, so a null-id
  session admits nobody. Before publishing, a sweep scoped
  `where('teacherId','==',uid)` ends the teacher's other ACTIVE docs for the
  same class, matched by classId *or* className, because spec ids are minted
  device-locally and differ across browsers. The publish goes
  through `_sessionWrite()` (10 s bound); on failure the teacher is told
  the session was not published rather than given a false success. Success arms
  the auto-lock for `durationMs`; each student device also self-locks off the
  shared `liveStartTimeMs`. A hub or live page that did not start the lesson and
  whose clock is ahead of the site's by five minutes or more waits for the
  lesson's end by the site's clock (`AppState.timeLeftByTheSite`). Until then it
  shows the lesson as running, and the hub says "Check your computer's clock".
- **Lock / Unlock / End** (`lockClassSession`,
  `unlockClassSession`, `endClassSession`). All confirm the
  server write before adopting local state, and each failure message states the
  true consequence ("students can still submit", "students still cannot submit",
  "students can still join"). Manual lock confirms via dialog; auto-lock passes
  `{silent:true}`. `unlockClassSession` returns a boolean so the attention
  queue's "Unlock now" can report honestly. The Session pane itself renders only
  **End** — Lock/Unlock were removed because the shared clock auto-locks
  (`#mc-active-session-controls`; see the comment beside it).
- **The end of the lesson's time.** Every student's device goes by the lesson's
  own clock (`liveStartTimeMs + durationMs`): at its end the device hands in the
  open report as it stands and stays locked, whatever the doc's state says. A
  Lock before it is a pause, which Unlock ends; after it Unlock opens nothing,
  and a pause that nobody ended hands the reports in then, as End does.
  `AppState.lessonTimeIsUp(session)` answers for both teacher pages: the hub's
  Session tab and the live dashboard's badge then say "Time is up", even when
  the automatic lock is unconfirmed. Both pages keep the session for End and
  the attention queue stops asking for action on teams.
- **Recovery and live-follow.** `loadActiveSession()` reads the
  localStorage record (shape-checked; foreign-teacher records dropped), then
  queries `classSessions` for the teacher's newest active/locked doc —
  the composite index above — and adopts whichever is newer, arming the clock via
  `_armAdoptedSessionClock()`. `watchClassSessionDoc()` follows
  the doc so a lock/unlock/end from the dashboard or another device lands within
  seconds; a **deleted** doc is treated as ended. A same-browser dashboard tab
  syncs via the `storage` event on `marsvet-active-session`
  (`adoptLocalSessionRecord`). `watchForNextLesson()` follows the teacher's newest
  open lesson, so one started on another device shows on a hub left open, once no
  lesson runs on it and its tab is being looked at. Its first answer stands in for
  `loadActiveSession`'s question when that had none (no connection yet). Start reads the server first: a
  running lesson the page has not heard of is shown, and nothing is started or
  ended. Once it has resolved the session,
  `loadActiveSession` asks the attention rail to re-check
  (`AttentionQueue.refresh`), so after sign-in the rail does not wait for its
  next 20 s tick to see a session the cloud lookup just found.
  `mcUpdateSessionUI` asks for the same whenever the lesson or its state is
  another one than before (`mcRefreshAttnRail`), so a card of a lesson that ended
  does not stay beside the new one until that tick.
- **Class deletion** ends the class's live session first and **aborts the delete**
  if the end is not server-confirmed (`endSessionForDeletedClass` →
  `mcSettingsDeleteClass`). Deleting first would strand an ACTIVE doc no UI
  can reach.
- **Revision mode** (`mcSyncRevisionForClass`) publishes nothing: the
  marker doc `revision_<classId>` is only *deleted*. The comment above it
  says why a class-wide marker was dropped; re-enabling it is a recorded open
  product decision.

### How students meet the session

Two paths exist in the tree; only one has a caller.

- **Live path (the one that runs).** `ar-app/app.js` `_subscribeLiveSession()`
  subscribes to `classSessions` with a single-field query — `classId ==
  <the team's classId>`, or `className == 'Default Class'` for a sandbox team. No code typing: the student is placed in a team, and the team's
  classId finds the session. On each admission `SessionJoin.linkFromLiveSession()`
  (`ar-app/js/session-join.js`, called from `app.js`) writes the
  `marsvet-active-class-session` localStorage record and calls
  `_stampOwningTeacher()`, which `arrayUnion`s the session's `teacherId`
  into `students/{uid}.teacherUids`. That stamp is what makes the student
  visible to that teacher and what scopes their research data. `'unknown'` — the
  hub's legacy fallback `teacherId` — is explicitly not treated as a uid.
- **Typed-code path (present, unused).** `SessionJoin.join(code)` queries
  `classSessions where classCode == <MARS-XXXX>` (`session-join.js`). The
  code-entry box was removed from `student-login.html`, leaving `join()` with no
  caller (see the comment in `student-login.html`). `ar-app/app.js` `_looksLikeSessionCode()`
  still queries `classCode` to give a better error when someone types a session
  code into the team-code box.

The student app locks itself out when the doc flips to ended
(`ar-app/app.js` `_lockOutLiveSession`).

---

## hub.html: My Classes

Top-level nav via `showTab`: **My Classes** (default) · **Students** ·
**Content Library** · **Analytics** · **Help** · **Admin**. The Admin button is
hidden unless `currentTeacher.isAdmin`, and `showTab` hard-blocks non-admins. Tab side-effects: Content Library opens on Subjects; Students
renders `MCAllStudents`; Admin runs `loadTeacherList()` and
`mcLoadTeacherPinStatus()`; Analytics lazily loads the LA dashboard iframe
(`ensureDashboardFrameLoaded`).

The browser's Back and Forward move inside the hub. Each click that opens
another place (`hubPlace`: the main tab, its inner tab, the open class) adds a
step to the browser's history, without a change of the address; `popstate`
opens that place again (`hubGoToPlace`) with the functions that the buttons use.
Back from the first place leaves the hub, as does Back with no click before it.
Over an open question or the New class form Back closes that first, as Cancel
does, and the tab stays (`hubOnBack`, `hubCloseCard`), and so it does over "Delete
Team?", the scene library and a story's preview; a name typed in the form
is lost only after a question, also when the page is left.
A class that was renamed or deleted since is not opened. The steps inside the
story, scene and subject editors are not kept.

My Classes has three columns: class sidebar, class detail pane, and the attention
rail (`#attn-panel`, in `#mc-attn-aside`). The rail shows only while a lesson
runs (`mcAttnRailWanted`: active, or locked within the last half hour), open
beside the class whose lesson runs and folded to a "Needs attention" button that
keeps the count beside any other class, which then takes the whole width; the
teacher's fold or unfold is kept per browser (`mvet-attn-folded`,
`mcSyncAttnRail`, called from `mcUpdateSessionUI` and `mcV2ApplyMode`). On a
phone the class list takes the whole width.

On a phone (up to 600 px, 699 px where the My Classes columns stack) the hub
keeps one layout of its own (the owner's review of 8 Dec 2026): the header in
two rows (the logo beside Logout, the teacher's name and school beside the
language switch, `.hub-who`); the tabs in one row, each an icon over its name,
with a short name where the long one will not fit (`.tab-lbl-short`,
`hub.nav.short.*`: Classes, Library); one padding around the content; no build
tag. With no class open, the introduction alone asks for one (no "Select a
class to begin" and no empty card); with one open (`#my-classes.mc-has-class`,
`mcMarkClassOpen`), the sidebar's second "My Classes" title and the
introduction go, and the class is named once, in its header: the Session tab's
"Session controls for" line and the name in its status box, and the Grading
tab's title (kept for screen readers), are not drawn. A team card puts its
size beside its seats and lists a student who has joined once, as a member
(`.tm8-chip--joined`: the member's × removes the student from the team and
its roster alike, so the roster shows only who has not joined); Settings puts
each control under its description, full width; a student in Students is one
short row, the name beside Remove and the team under it; Content Library's
and Analytics' sub-tabs sit two to a row, a long name on two lines. In the
Content Library a list is never wider than the page and a row of controls
(`.ce-row`) goes on to a second line, since the Greek names are the longer
ones; a block of the writing template has a line for its text. Running text (the introductions,
hints, notes, help, the report being graded) is justified on every screen,
Greek breaking at syllables, English never; a sweep of every tab in both
languages and in research mode (8 Dec 2026) added the Help tab's lead, list,
notes and role table (each role's icon and name on one line), the scenario
editor's steps, the Session and Grading lines and the grading key
(`tests/e2e/justified-everywhere.spec.mjs`). An e-mail address inside running
text has a line of its own (`tests/e2e/address-on-its-own-line.spec.mjs`): a
line cannot break inside one, and the words before it were pulled apart.
`tests/e2e/teacher-phone.spec.mjs` measures the layout at 390 px and checks a 1366 px laptop keeps its layout.

- **Sidebar** (`mcRenderClassList`) lists classes from `getClasses()`
  (which synthesises a `Default Class` sandbox entry whenever
  `localStorage['marsvet-classes']` is absent, empty or unparseable, so the
  sandbox can always be selected and reset) and filters the internal
  `verification` class. `Default Class` is the sandbox's stored name in every
  language, the key its lesson and its ready team find each other by; on screen
  it goes by `hub.mc.cls.sandboxName` (`mcShownClassName`; on the live
  dashboard `_shownClassName`). While it is the only class of a teacher whose
  own list has been read (`mcOwnListRead`, called by `boot.js`), the pane says
  how to make the first class instead of asking for one to be selected. Selection goes through
  `AppState.setSelectedClass`; `mcInit` restores it and subscribes
  re-renders via `AppState.onClassChange`.
- **"+ New class"** (`mcV2SubmitCreateClass`): name (uniqueness-checked,
  "Default Class" and the sandbox's name on screen reserved), Subject/Track (built-in HVAC/Tourism plus registry
  subjects; none is picked in advance, since a class keeps its subject, unless the
  form was opened for one, and Create class asks for it; what the form refuses
  stands under its field), **research condition** (condition radios: not assigned,
  or one of two framed study types, "AR vs paper" with `AR_ASYMMETRIC | AR_SYMMETRIC |
  PAPER_ASYMMETRIC | PAPER_SYMMETRIC`, and "Same tool" with `AR_ASYMMETRIC_SCAFFOLDED |
  AR_ASYMMETRIC_UNSCAFFOLDED`; the class Settings list them under the same two
  headings, see 06-research-analytics.md),
  starting week (0 = training … 6), CEFR level (`#mc-v2-new-cefr`, A1–B2, default
  B1; stored only when it differs, and kept under a research condition, since
  the level is the same in every arm), Information (`#mc-v2-new-info`,
  "Role-divided information" or "Shared information"), deliberation time
  (`#mc-v2-new-deliberation`, 10–60 s, default 30) and leaderboard scoring
  (`#mc-v2-new-weights`, default Standard). Each of the last three is stored
  only when it differs from its default, and none while a research condition is
  chosen: `mcV2SyncNewClassLocks` resets and disables all three while one is,
  and gives back the teacher's earlier choices when "Not assigned" is picked
  again. Creation writes through `saveClasses()`,
  which stamps `ownerUid` and the pseudonymised `specId` on every entry,
  mirrors to localStorage and fire-and-forget syncs the whole array to
  `teacherClasses/{uid}`. If a condition was chosen it also goes through
  `saveConditionAssignments()`. Every pin change calls it with the
  classes it changed (here the new class; a rename names both its names) and
  it writes only those: to the local map as it now stands, and to
  `teacherConditions/{uid}` as one `set` with `merge: true`. An assignment
  sets `assignments.<class>` and deletes `cleared.<class>`; a clear (the
  Settings "Not assigned", a rename's old name, a class delete) deletes
  `assignments.<class>` and sets `cleared.<class>` to the time, so the
  teacher's other browsers drop the pin. No save writes a class it did not
  change, so a browser holding an old copy cannot put a cleared arm back or
  write an old arm over a changed one. It still read-merge-writes the legacy
  global doc for one release, as before.
  The dialog then logs the same `condition_assigned` event the Settings tab
  does (`mcSettingsAssignCondition`, below), with the new class's name as
  `className`. "Not assigned" writes neither.

Selecting a class shows a tab strip (`MC_CLASS_TABS`) in the order a lesson
needs it — **Teams · Session · Grading · Settings** — rendered by
`mcRenderActiveSubtab`. A class opens on Teams, or on Session while its lesson
runs (`mcDefaultTabFor`); a new class opens on Teams. The Session tab's live
card has one clock line ("Running 15 min · locks automatically at 18:30") and
a "Print materials for the lesson" button (`mcOpenPrintForClass`) that opens
Print Materials on the printed set, preset to the class's scenario
and Information. The Teams tab counts the class's own students ("15 students ·
11 in teams · 4 waiting"); its team cards wrap in a grid, "Delete all teams"
sits in a "More" menu, and every × is a 44 px target on a row of its own.
Help opens with a link to the teacher videos (`#help-videos`: a Google Drive
folder that anyone with the link can open), then "Your first lesson in 5 steps"
(`mcHelpGo`), Research mode below it.

### Settings sub-tab (`mcRenderSettingsSubtab`)

Rows, top to bottom: Research condition, Curriculum week, CEFR level,
Information, Deliberation time before group decisions, Leaderboard scoring,
Class name (not for the sandbox, which keeps its name), then the Delete (or
sandbox Reset) section. Every control carries an
`id` and an `aria-label` equal to its row title (`#mc-settings-condition`,
`#mc-settings-week`, `#mc-settings-cefr`, `#mc-settings-info`,
`#mc-settings-deliberation`, `#mc-settings-weights`, `#mc-settings-rename-input`).

- **Research condition** (`mcSettingsAssignCondition`). Persists via
  `saveConditionAssignments`, then **propagates to team docs** via
  `TeamManager.setClassCondition` (`ar-app/js/team-manager.js`) — the student
  app reads `team.condition` as its authority. Teams not in the local cache are
  hydrated and then restamped; a failed cloud sync is shown ("students may still
  get the old condition"). *Changing* an arm (prior pin differs, teams already
  stamped, or a session is live) requires a confirm naming how many teams move; a
  first assignment on a clean class is silent. A successful assignment repaints
  the pane, so the Information, deliberation and scoring rows lock at once. Each
  assignment logs a
  `condition_assigned` event to `events` with `{eventType, className,
  condition, assignedBy, teacherUid, timestamp}`. Clearing the pin deliberately
  does **not** unstamp teams — students would drop out of the design — and says so.
- **Curriculum week** (`mcSettingsUpdateWeek`): weeks 0–6. Changing it
  during a live session for the class requires a confirm; student devices follow
  `teacherClasses` in real time and re-key role rotation. Persists via
  `saveClasses()`.
- **CEFR level** (`mcSettingsUpdateCefrLevel`; `#mc-settings-cefr`): "A1
  (beginner)", "A2 (elementary)", "B1 (intermediate, default)", "B2 (upper
  intermediate)" (`mcCefrLevels`), stored as `classes[i].cefrLevel` through
  `saveClasses()`; choosing B1 removes the field. The help says, in plain words,
  that the level decides which words the writing word bank offers and which
  writing supports open first (A1 and A2 the most help, B2 the least), that
  students can still turn each support on or off, and that the level works the
  same way under every research condition and every session records it. Status
  "Set to A2" and so on. A class setting: no pin, no team restamp, no event, no
  stored arm. **Not locked** while a research condition is pinned (a recorded
  decision, see `mcValidCefrLevel`): the level is a class property, applied the
  same way in every arm, and each session logs it (`cefrLevelPerSession`). Student
  devices pick it up through `teacherClasses` and apply it the next time the
  writing screen opens. Per-learner levels are specified in the content model
  and not implemented. See `10-i18n-content.md` § CEFR content model.
- **Information** (`mcSettingsUpdateInfoMode`; `#mc-settings-info`): "Role-divided
  information" (default) or "Shared information", stored as
  `classes[i].infoMode` through `saveClasses()`; status "Set to Shared
  information" / "Set to Role-divided information". A class setting, not a
  research condition: the handler calls no `saveConditionAssignments`, no
  `TeamManager.setClassCondition`, writes no event and no stored arm, and the hub
  logs no other setting change either (only a research-arm assignment is
  logged). While `mcClassPinnedCondition` returns a pin the row is disabled,
  shows what the arm gives (`_SYMMETRIC` arms read "Shared information"), and
  says "Set by the research condition above. Clear the research condition to
  change it here."; the handler refuses too. A phone at a station draws it again when
  the change arrives (`_redrawForArm`). Unpinned, the help adds a note when
  teams in the class already carry an arm from the Teams-tab picker, since their
  students follow the arm.
  The sandbox's ready team is seeded in an arm (`ensureSandboxTeam`) without any
  study: when it is the only team in an arm, the ordinary view's note on this row
  and the two below names that team and what it always has (role-divided
  information, 30 seconds, Standard), and says nothing about a study.
- **Deliberation time before group decisions** (`mcSettingsUpdateDeliberation`;
  `#mc-settings-deliberation`): 10 to 60 seconds in steps of five, "30 seconds
  (default)" when the class has none. Stores `classes[i].deliberationSeconds`
  through `saveClasses()`; status "Set to {n} seconds". No live-session confirm:
  a student device applies it at its next AR scene load, and an open decision
  keeps the window it started with. Read-only while a research condition is
  pinned (`mcDeliberationLocked`), because the 30-second window is part of the
  study's timed manipulation: the row then shows "30 seconds (default)",
  disabled, with "Set by the research condition above: while it is assigned,
  students use the study's 30 seconds, …", and the handler refuses every
  change. Student devices enforce it themselves (any device that carries a
  research arm runs 30 s, `DecisionSystem.resolveDiscussionWindowSeconds`), so a
  value stored before the pin is kept but not applied, and shows again once the
  pin is cleared. Unpinned, the help adds a note when teams in the class already
  carry an arm (the Teams-tab picker, or a cleared pin, which leaves teams in
  their arm), since those students keep 30 s. Every `decision_made` records
  `discussionWindowSeconds`.
- **Leaderboard scoring** (`mcSettingsUpdateWeights`; `#mc-settings-weights`):
  three presets of `LeaderboardSystem.WEIGHT_PRESETS` (`mcLeaderboardPresets`),
  named "Standard (default)", "Writing first" and "Collaboration first" in the
  select; the help lists each one's weights in points of 100 ("Standard: word
  count 35, turn balance 25, info sharing 25", "Writing first: word count 45,
  turn balance 20, info sharing 20", "Collaboration first: word count 25, turn
  balance 30, info sharing 30") and says every option adds the same +15 for
  consensus, so each scores out of the same 100.
  Stores `classes[i].leaderboardWeights` through `saveClasses()`; choosing
  Standard removes the field, which is also the way back to the defaults.
  Status "Set to Standard" / "Set to Writing first" / "Set to Collaboration
  first". A class setting, not a research condition: no pin, no team restamp,
  no event, no stored arm. Read-only while a research condition is pinned
  (`mcLeaderboardWeightsLocked`): the row shows Standard alone, disabled, with
  "Set by the research condition above: while it is assigned, teams are scored
  with the study's standard weights, …", and the handler refuses every change;
  a preset stored before the pin is kept but not applied. Unpinned, the help
  adds a note when teams already carry an arm, since those teams score with the
  defaults. The Leaderboard pane picks the preset up the next time it opens;
  students' standings follow on the LA dashboard's next publish (at most every
  five minutes while it is open), which also refreshes their cached weekly
  board. See `04-collab-realtime.md` § Scoring.
- **Class name** (`mcSettingsRenameClass`): uniqueness and reserved-name
  guards; migrates the condition assignment and the PseudonymisedIds classroom
  mapping so teams keep the same C##. A class of a paper condition asks first:
  the `P_` code of its students is made of their name and the class name
  (`freeTextIdentityKey`), so a new name gives every one of them a new code and
  the answers of before no longer join.
  While the server has not answered, the line under the field says that the new
  name is being saved; when the save fails, the dialog says why and the line
  that the class was not renamed. **Delete class** does the same.
- **Delete class** (`mcSettingsDeleteClass`): the confirm names the
  live-session consequence when one applies; ends the session first and aborts on
  failure; removes the class from `marsvet-classes`/`teacherClasses`, releases its
  device-local name → C## mapping (so a class re-created under the same name
  mints a fresh C## instead of inheriting the deleted class's teams), deletes its
  condition assignment and its published standings, clears the selection. Teams and research data in Firebase
  are deliberately untouched.
- **Sandbox only** — **Reset sandbox** (`mcV2ResetDefaultClass`) replaces
  Delete for the built-in `Default Class`. Deletes the teacher's own
  `classSessions` docs for it (query scoped `className == 'Default Class'` AND
  `teacherId == uid` — scoped even for admins), clears the in-memory
  *sandbox* session and its timers (a real class's live session, its timers and
  its `marsvet-active-session` record are left alone — the stored record is
  swept only when its `className` is `Default Class`), wipes session-scoped
  localStorage keys while **preserving** the cross-class stores (`marsvet_teams`,
  `marsvet_pseudonymised_ids`, `marsvet-condition-assignments`,
  `marsvet-classes-owner-uid`, `marsvet-admin`, classes/selection/language/font)
  and the queues of unsent work (`marsvet-paper-micro-surveys`,
  `marsvet_questionnaire_queue`, `marsvet-erasure-queue`, `marsvet-fb-offline-queue`),
  and deletes only the sandbox's own teams via `TeamManager.deleteTeam`, which
  also deletes each `teams` doc (`deleteFromFirebase`) and first retires the
  `T###` of a team that had members (see `04-collab-realtime.md`, Teacher-side
  removal and deletion).

### Teams sub-tab (`mcRenderTeamsSubtab`)

- Roles (Navigator, Narrator, Recorder, Critic) rotate automatically each week;
  there is no manual reassign control, and the pane says so.
- **Cloud hydration**: teams persist to the `teams` collection but the hub reads
  TeamManager's localStorage cache, so on first render per class it calls
  `TeamManager.refreshClassTeamsFromCloud(specId)` (cloud is
  authoritative — it replaces the local cache and advances the T### mint
  counter), guarded by `__mcTeamsHydrated`/`__mcTeamsHydrating` latches to avoid
  double sandbox seeding. The redraw once the cloud answers keeps a
  number already typed into "Teams" (`#tm-team-count`) and its focus.
- **Condition reconcile** on every paint: `mcReconcileClassCondition`
  restamps any team whose `condition` contradicts the class pin and syncs to
  Firestore — the worst case being an AR experience delivered to a paper-arm
  class — alerting once per class per load if the sync fails.
- **Sandbox seeding**: the Default Class gets one ready team via
  `TeamManager.ensureSandboxTeam` (team-manager.js) seeded with the pinned
  condition.
- **Team cards**: `TeamManagerUI.renderTeacherPanel('mc-teams-container',
  <selected class name>)` (the module's signature in
  `ar-app/js/team-manager-ui.js` names the parameter `classId` and normalises
  internally). Create teams with a condition picker locked to the class pin
  (`_conditionPickerHtml`), plus per-team management. All team CRUD writes
  the `teams` collection from `ar-app/js/team-manager.js` (set/update/delete in
  `syncToFirebase`, `syncHealFieldsToFirebase`, `_writeSeats`, `syncRosterRemovalToFirebase`,
  `syncTeacherFieldsToFirebase`, `syncMembershipToFirebase`,
  `deleteFromFirebase`); role claims live in `roleRotationHistory`
  (`stripMemberFromTeamCloud`, `deleteFromFirebase`).
- **Logged-in students → team assignment** (`MCStudentRoster`) lists
  students through the shared `MCStudentQuery` chokepoint (below). A teacher can
  paste a column of sign-in email addresses in the search box. This filters
  the rows already visible to the teacher by exact email, ignoring case and
  duplicate lines. It saves no list and selects nobody. **Select all waiting**
  still skips students already placed. Assigning
  writes the student's **email into the team's `roster` array**
  (`TeamManager.addToRoster`, team-manager.js). That roster entry is what the
  student app's auto-placement reads — the student lands in the team on their
  next load with nothing typed.
  The menu beside a name (`assign`) reads the class's teams again before it
  writes. It changes nothing when the chosen team is gone or full, or when a
  waiting student is on a team of another class by then (`_takenElsewhere`).
  The seats are counted once more in the write itself: `_writeSeats` is a
  transaction that reads the team on the server, refuses a fifth student
  (roster and members together) and, in a move, takes the student off the old
  team in the same commit. When two devices fill a last seat together, the
  second reads that the team is full, and its list shows the four who sit
  there. Without a line a transaction is not kept for later: nothing is
  changed, and the teacher is told that the assignment was not saved.
  Students placed together (the bulk move, **Form teams**) go in one
  transaction.

### Session sub-tab (`mcRenderSessionSubtab`)

Status box (announced on state change only), scenario select populated from
`SCENARIOS_DATA` and pre-selected to the class's current week's scenario
(track+week resolution); a subject the teacher made, with no story for the
week, gets its next story, or else its last, and while it has none the field
stays on *Select Scenario*. The library's extension scenarios
(`extension: true`, outside the six-week sequence) follow the weeks in an
optgroup *Library — outside the six-week sequence*: the teacher picks one to
run it for the session, the pre-selection never does, and students drop into
it as into any session scenario. A lesson runs in the class's week whatever
story it plays (the role claims and the session documents' `weekNumber` are the
class's), so a story of a later week shows a line under the field that says so, with
a button that moves the class to that week (`mcSessionMoveWeek`, through
`mcSettingsUpdateWeek`) and keeps the chosen story and timer. Then the timer select
(45/60/90 min), **Start Session**, and — while live — **Open live lesson** (`mcV2OpenLiveDashboard`,
opens `teacher-dashboard/index.html` in the hub's own tab) beside **End Session**.
The dashboard's **← Back to <class>** link comes back to the class's Session tab
through `hub.html#class-session`, which `mcInit` reads (`#class-grading` opens
Grading). Status
and errors go to an aria-live `#mc-session-message`, for five seconds; an error
stays for twenty, or until the lesson's state on the page changes.

`mcUpdateSessionUI` scopes the single-slot session to the *selected* class
(another class's live session is never shown or endable here) and calls out a
stale "ended locked" leftover as "start a new one" rather than "no active
session".

There is no one-click launcher on the class screen any more. `mcV2StartLiveSession`
(resolves track+week to a scenario, starts, opens the dashboard) is still defined
and exported on `window`, but the overview dashboard whose "Start a live session"
button called it was removed, and nothing in the page calls it now — the Session
sub-tab's **Start Session** is the live path. Its sibling `mcV2OpenLiveDashboard`
is wired again, to the Session sub-tab's **Open live lesson** button. The
block header in `hub.html` says so and notes what a re-wiring of the launcher
would have to check (`startClassSession` returns `undefined` on every cancelled
or refused path).

### Grading sub-tab (`mcRenderGradingSubtab`)

Two surfaces on one tab, switched by the class's pinned arm.

**AR classes — team-report grading over research events.**

1. `mcLoadPendingSubmissions` joins three id namespaces: `classSessions`
   for the selected class (scoped `teacherId == uid`; the admin waiver was
   deliberately removed) → class codes → `sessions` docs (`where classCode in …`,
   unioned with `className ==` and `classId == specId`, all scoped `teacherUid ==
   uid`; of these only the ones whose team or lesson has the class's id count,
   because a name comes back when a class is deleted or renamed) → LA session ids → `events` with `eventType == 'writing_submission'`
   (chunked `in` queries with index-fallback tiers, deduped by logical event
   identity across live and replay copies) → the teacher's own
   `gradingDecisions` (`where teacherUid == uid`, every class's, joined to the
   events by doc id). The three session queries each return the class's whole
   term, so the page keeps a class's sessions (`_mcGradingSessions`) and a later
   load reads only the teacher's sessions with a newer `savedAt`; the class is
   read whole again after a failed or cached read, and while one of its sessions
   is marked for erasure. A decision saved before the `teacherUid` stamp existed is
   not returned, so its report shows as pending here; an admin still sees it in
   the analytics dashboard. Reports from the Week-0 training scenario
   (`LeaderboardSystem.isPracticeScenario` on the session's scenario) are
   dropped before grouping: the training scenario is excluded from all
   scoring, and the pane says so under its intro note. A team's station can
   hold two reports of one lesson: its end hands in the draft of the teammate
   in the Recorder's seat while the report that the Recorder had sent is still
   on a phone with no connection. The card shows the one that the team sent
   itself (`pendingSubmissionId`), the latest first, and the latest of all
   where none was sent.
2. An **auto-grade overlay** joins `cases_info_integration_validation` events
   keyed by team + scenario + location, with a session fallback: a suggested
   percentage plus a Facts/Open/Roles-integrated breakdown. A sent report takes
   its sender's own check first. Only answers compared with an answer key
   (`graded: 'answers'`) earn a suggestion, and a report with nothing in it a
   0 (`suggestedGrade`). A free text and an `unvalidated` result ("could not be
   checked") show "none", and their grade box opens empty: the check only looks
   for words of the role cards there, which says nothing about the quality of
   the text, and a teacher who confirms a number records it as the grade.
3. Submissions group into **one card per (team, scenario, location)** — a
   collaborative report is one shared artifact and whoever tapped submit is just
   the stamp. The card shows contributors, meta, the auto-grade block, and the
   full report via `mcRenderAnswerMirror`, which reconstructs the report
   against the authored answer key for HIGH-template weeks. The mirror decides on
   evidence of template use, not the calendar, so a scaffolding-bumped team in
   weeks 4–6 still gets the key. In the Same tool study the arm of the team's
   class decides instead of the week (`armOf`), and a report written without
   scaffolding has a note of its own.
4. **Grade team report** (`gradeTeamReport`): one dialog — the grade,
   pre-filled with the auto-suggestion (as "N/100"), and optional feedback. The
   grade must be a number out of 20 or out of 100 and is saved as "17/20" or
   "85/100"; anything else is refused with what is allowed. Cancel commits
   nothing — then **one atomic batch** writing
   `gradingDecisions/{eventDocId}` for every contributing submission, with
   `merge: true`:

   ```
   { graded: true, grade, feedback, team, scenarioId, locationIndex,
     gradedAt (serverTimestamp), teacherUid, teamId }
   ```

   `scenarioId`/`locationIndex` exist because grading bucketed by team name alone
   exported two deliberate grades as a conflict. `teacherUid` is required: the
   create rule refuses a decision that does not carry the caller's own uid, and a
   re-grade is accepted only on the teacher's own decision or an unstamped
   legacy one. `teamId` must not be a colleague's team, except for an admin and for
   a report of the teacher's own lesson (`mayGradeTeam` in `firestore.rules`).
   When the report was graded on another computer in the meantime, the hub asks
   which grade stays; "Keep the saved grade" copies that decision to the report's
   other submissions, so the card leaves the waiting list. The commit is
   time-bounded; a timeout shows a persistent "grade not confirmed — keep the tab open" alert
   rather than a false failure or success.
5. The graded list is paged (10 most recent, "Show all" toggle). A closed row
   names the team, its grade, the story, the station and the word count.

**PAPER classes — the paper progress log** (`mcRenderPaperProgress`). One
Firestore doc per class at `paperProgress/{uid}__{specId}` (owner-keyed,
`_ppDocId`; a legacy bare-`specId` doc is adopted once if unowned or
own) holding:

```
{ classId, className, teacherUid,
  students: [S### account codes — never names],
  weeks: { W0..W6: { S###: { att, s1, s2, grade, note } } } }
```

Students seed from the class roster via
`TeamManager.refreshClassTeamsFromCloud`; `member.id` is the S### the
questionnaire also stamps, so paper progress, psychometrics and arm all join on
`student_id`. Display names come from the roster at render time and are never
persisted. Editing is explicit-Save only, and unsaved edits survive tab switches,
language toggles and a visit to another class (`mcPpHold`). `W0` is the training session: the grid offers attendance
and stations but no grade (the grade cell is read-only, with a note), and the
paper standings (`_fetchPaperTeamEntries`) skip the week, since the training
scenario is excluded from all scoring. `window.mcPpSave` merges the edited cells
of the weeks in `_ppDirty` with the latest book in a transaction. Where two
devices changed the same cell to different values, the teacher sees both and
can confirm a replacement or leave the entries in the form.

**PAPER classes — a paper student's answers** (the `#ppd` section under the observer
coding, `mcPpdFind`). "Delete a paper student's answers" takes the class and the name as
they are typed at the survey, counts the teacher's own answers under the code they make,
and after a yes files a `deletionRequests` document
([07-security-privacy.md](07-security-privacy.md), "Filing a request").

**PAPER classes — observer coding** (the `#ppo` section under the log, `mcPpo*`).
The teacher (or an observer in the room) types in the printed set's observer sheet:
pick a team and a station, for the week selected above, and enter each code —
turns per role, roles that shared their evidence, roles that voted, hints asked,
agreement reached (— / yes / no), words in the report — and who coded it. The fields,
their bounds and the app-side column each fills come from `js/observer-codes.js`
(`MARSVET_ObserverCodes`). An empty box is "not coded", never 0. Save writes one
document per team × station × week to
`observer_codes/{uid}__{classId}__{teamId}__W{week}__S{station}` with a whole-record
`set()` of the sanitised values (a cleared box clears the stored value), stamping
the team's condition and the week's scenario. Unsaved codes survive a repaint, and
switching team, station or week with unsaved codes asks first; when the teacher keeps
them, the form keeps showing — and saving — the record it was loaded for. The
research export ships them as the `observer_codes` table (`data_source =
OBSERVER_CODED`).

## hub.html: Students (`MCAllStudents`)

Cross-class roster of every logged-in student the teacher may see, with live
`onSnapshot` listeners and two sub-tabs, Active and Removed.

- **Visibility scoping** (`MCStudentQuery`). `firestore.rules` scopes `list`
  on `students` (`match /students/{studentId}` block; `allow list: if isTeacher() &&
  studentIsListableBy(request.auth.uid)`), so the panel merges exactly **two**
  queries:

  ```js
  db.collection('students').where('teacherUids', 'array-contains', uid)   // mine
  db.collection('students').where('teacherUids', '==', [])                // unclaimed,
      .where('lastSeen', '>=', <14 days ago>)                             // seen lately
  ```

  The second is mandatory: teams are built *before* students join, and ownership
  is stamped at join time, so an unclaimed student would otherwise be invisible
  to the teacher about to place them. `ar-app/student-login.html` initialises
  `teacherUids: []` at doc creation precisely so that query can match. The rules
  list an unclaimed student only while seen in the last 30 days (`lastSeen`,
  the server's clock at each sign-in), so the hub asks for 14: the ones signing
  in for the class it is forming teams for. A
  partial answer is refused rather than shown. Every read passes through
  `window.MarsErasure.keep()`, which fails closed, so a learner mid-erasure
  vanishes.
- **Rows** show name and email plus an assignment badge (team member / rostered /
  unassigned), resolved against TeamManager.
- **Remove**: one batch writes the tombstone `deletedStudents/{uid}`
  — `{uid, email, name, deletedAt, deletedBy}`, keyed on the doc id, which
  is the auth uid; the tombstone is what blocks sign-in — and deletes
  `students/{uid}`. Then it cloud-strips the email from every `teams.roster`
  (`arrayRemove`), frees claimed member seats (client-side filter, since
  members are objects; resets `isFull`), and releases the student's
  **current-week** role claims in `roleRotationHistory`; past weeks
  are retained research data. Failures to free a seat are surfaced, not swallowed.
- **Removed sub-tab**: tombstones scoped `where('deletedBy','==',uid)` —
  rules are not filters, and the unscoped listener used to show every teacher's
  removed students by name. **Restore** deletes the tombstone and the
  student record self-heals on next login. **Delete forever** (admin only) keeps
  the tombstone but marks `purged: true` and scrubs name and email with
  `FieldValue.delete()` — sign-in stays blocked, PII goes.

Freeing the underlying Auth account is a separate operator step; see
`scripts/purge-auth-accounts.mjs` in [DEPLOY.md](../DEPLOY.md).

## hub.html: Content Library (`clSwitchSubtab`)

Four sub-tabs: Subjects, Scenarios, Scene Builder, Print Materials.

**Unsaved work** (`hubUnsaved`). A story, a scene, a changed ready scenario, an open
grade and the entries of the paper log live on the page alone until the teacher
saves or publishes them. Opening another story, station or scenario over one asks
first (`hubLoseChanges`), and the list goes back to what is open when the teacher
stays. Signing out and the demo's Exit ask too and name the places; closing or
reloading the page makes the browser ask, in its own words. What counts is a
difference from what was opened or last saved, so a form that was only read never
asks. The page does not ask when it sends the teacher away itself: a session that
ended and a demo that starts again set `window.hubLeaving` first.

- **Subjects** (`renderSubjectsManager`, `saveSubject`, `deleteSubject`). CRUD over `js/subjects-registry.js`. Any teacher may create a subject —
  `{id, name{en,el}, shortCode, trackColor, active, builtin:false, createdBy,
  createdAt, updatedAt}` written to `subjects/{id}` with the 10 s bound;
  built-ins render locked. Error copy separates "Greek name in the English field"
  (Latin-only slug) from a genuine built-in clash. Delete warns when scenarios
  are published under the subject and suggests deactivating instead, and
  names the teacher's own classes with the subject.
- **Scenarios** — two authoring modes.
  - **Create New Story**: a six-step wizard (Story Basics → Characters → Scenes →
    Collaboration → Challenges → Media & Vocab). Its tabs carry names and no
    numbers, so its texts name a tab, and Next and Previous open a tab at its
    top (`openStoryStep`). `publishStory()` validates title, scenes, a
    registered subject, that each question has its text and two options or more
    (the phones leave out a question without options; `checkEditAnswers` asks the
    same of an edited story, and words in each option, and
    `saveScenarioToFirebase` asks for its title), a `___` blank where full writing help applies,
    the writing instructions where it does not (from week 4 on, `storyFullHelp`: the
    phones show no form there, and the editor's save asks the same at every station
    with a writing task), and every media address: `unseenMedia` finds one the students' Station Info
    panel would not show (it draws images and diagrams over https, and links
    videos and documents). It then converts via `storyToScenario()` and writes
    `customScenarios/{uid}__{scenarioId}` with `ownerUid` (id built by
    `customScenarioDocId`). Published again, the draft takes the place of the
    stored story, which keeps its scenes (`takeScenes`); the teacher is asked
    first when that one has another title or was changed since the form
    published it (`storyDiffers`). The conversion
    deliberately never gives LOW scaffolding a fill-in `template` — a structured
    fill-in surface at LOW would *be* the HIGH condition, which is the
    manipulation under study — so LOW textarea prose becomes extra hints instead.
    `exportStoryJSON()` downloads the scenario JSON locally.
    Without Firestore, stories stash to localStorage for demos.
  - **Edit Existing**: six edit tabs (Basic Info, AR Content, Characters, Scenes,
    Collaboration including per-location role-exclusive info and decision points,
    Writing Task including HIGH/LOW templates, vocab and the helper words of the
    word bank, one "word = Greek" on a line). `loadScenarioForEdit`
    overlays the teacher's own `customScenarios` copy over the built-in;
    `saveScenarioToFirebase` saves **as the teacher's own copy**
    (`customScenarios/{uid}__{id}` + `ownerUid`) with field-scoped merges so
    English-only form fields never erase authored Greek, and refuses the same
    media addresses. The built-in is never touched, and only the teacher's
    classes see the change.
    The Greek of a text stands folded under its English field
    (`trackEditTranslation`): a student who reads Greek sees the Greek, so it
    opens when the English changes and says that it is still the old text. A
    Greek text saved that way keeps the mark (`elStale`) until it is rewritten.
    A character's place and words are what the students' Characters panel reads:
    `stations` (none: every station) and `line`.
    `hubReadStories` overlays own stories and copies into
    the in-memory `SCENARIOS_DATA` as soon as the page knows who has signed in
    (again after 15 s without a connection),
    and `hubRefillStoryLists` fills every list again: print, session, editor,
    Scene Builder, the subjects' next steps. What was chosen in a list stays.
    No save starts from the page's own copy of a story, which may still be the
    ready one: the editor and the Scene Builder read the stored one first. The
    scenes of a story are the Scene Builder's alone, so the editor's save takes
    them from the stored copy too (`takeScenes`): the story may have stood open
    in the editor while one was made or deleted.
    Save compares the story as opened with the one it reads in the transaction.
    If the words changed, **Keep mine** replaces that version and **Load the new
    one** opens it on the same tab. Cancel leaves both alone. A later change
    asks again. A new scene or save stamp alone needs no question.
    "Back to the original" (`resetScenarioChanges`) shows
    while the copy says something the delivered story does not
    (`readyStoryChanged`), and never on a story of the teacher's own. It takes
    the story from `hubReadyStories`, filled before any overlay, deletes the
    copy and lists the original again; a copy that carries the teacher's scenes
    is written back as the original with those scenes wired in
    (`readyStoryWithScenes`), for scenes are deleted in the Scene Builder. The
    line under the buttons says which version is open and what came of a save;
    a save that gets no answer says so (`hubWithTimeout`). Next and Previous
    open a tab at its top here too (`openEditTab`).
  - **Story Templates**: six narrative plans. Choosing one sets the week and
    puts its plan (both stations, the writing task, the language focus) over
    the wizard; it fills no field.
- **Scene Builder** (`renderSceneBuilder`). Low-code AR observation scenes:
  a workplace photo (client-side downscaled JPEG data-URL embedded in the doc —
  there is no Firebase Storage, so deleting the doc deletes the image, which is
  the retention story, see the comment in `sbSaveScene`), or a whole drawn scene
  picked from the scene library (`sbOpenLibrary`, `js/scene-library.js`; the packs
  are listed in `SB_LIBRARY_PACKS` and the doc stores the scene's path), with
  objects from the object pool on top if the teacher wants (Objects mode,
  `sbSetMode`; `js/object-pool.js`, packs in `SB_OBJECT_PACKS`, shown by
  subject with `sbSetPoolGroup`: dragged on,
  moved, resized and given a motion; `sbComposeNow` joins background, objects
  and motions into one SVG data-URL for `image`, and `objects` + `base` let
  `sbHydrateObjects` reopen it), plus numbered hotspots with bilingual
  labels, role gating, animations and per-role key details. `sbSaveScene`
  writes `customScenes/{cs__<ownerUid>__<scenarioId>__<locationId>}`;
  refuses when signed out, since a bare id would degrade to the shared global
  doc, retires the teacher's own pre-fix legacy global doc, and
  wires the scenario doc (`customScenarios`: `location.customSceneId`, derived
  `content.hotspots`, per-role `narrativePerspectives[role].keyDetail`).
  `sbDeleteScene` deletes owned and own-legacy copies and unwires the
  scenario, which gets back what the scene stood in for: the station's own
  observation points and each role's key detail (`dropSceneKeyDetail`). Where a scene holds objects, students can see it in 3D ("See in
  3D", `js/scene-3d.js`): the objects stand out of the picture, 61 of them as
  their stock 3D models (`assets/models/stock/`), and the view turns with the
  phone's tilt; see `05-ar-runtime.md` §A teacher's scene in 3D. The teacher
  does nothing more for it.
- **Print Materials** — the printed set for classes on paper, plus QR posters. All
  client-side printing, no Firestore writes. Its scenario list (and the Scene
  Builder's) names each subject by its registry name (`scenarioSubjectLabel`:
  a built-in by the `SCENARIOS_DATA` bucket it sits in), the name the New class
  dialog shows. It is a label only: the scenario's `specialization` is unchanged.
  "Print language" stands above both tabs and holds for both; when a menu
  changes, the QR card or set on screen is made again (`pmPrintChanged`).
  - **QR codes** (`generateQRs`, `printQRs`): one front-page QR for the
    whole class — deep-link QRs were dropped — from a persisted base URL
    (`marsvet_hub_base_url`); prints via a popup window, and a blocked popup is
    reported.
  - **The printed set** (`generatePrintKit` → `generateCaseMats`), for a class
    that works without the app. A chosen scenario shows its pages at once, for
    the chosen print language and **Mechanism (Asymmetric/Symmetric)**
    (`#print-mech-select`; "Information" in the ordinary view); the two versions
    differ, and the Help tab warns Paper+Symmetric classes to switch the menu.
    Each team gets **four sides of A4 for each station, two sheets printed on
    both sides**, and the teacher one sheet (owner's rule of 23 December 2026,
    seam `PAPER-FOUR-SIDES`; before, a part of the kit was a sheet of its own and
    many were taller than the paper, so a scenario printed on 23 pages, most of
    them almost empty):

    | Side | `data-cm` | What it holds |
    |---|---|---|
    | 1 | `case` | The situation; the four steps with their minutes (check, share, connect, report: 4, 7, 4 and 5 of 20, the app's shares); the picture with every point's number on it and a line from the number to its object; under it the pictures the teacher gave by web address, with their captions; a line of writing for each point, with a box the Critic ticks once the whole team has heard it. A clue that every role sees is asked here, with a column of boxes for each role; a point for some roles only says "Only on the cards of: …" and has room for what the team learned. At the foot, upside down, the answers to the questions asked here; the first step tells the team to cover them |
    | 2 | `report` | The decision points of the station, for the vote before the writing, as in the app; the task with its language aim (seam `LANGUAGE-AIM`); the form in weeks 0 to 3 and for a library scenario, with a free line for what it does not ask, lines to write on otherwise; the hints; the sentence starters of the task's genre, in English in every set (seam `STARTERS-BY-GENRE`); the station's words, and under them on one line the helper words that fill the app's word bank (seam `WORD-BANK-SIX-WORDS`); the check before signing; the four signatures. A Greek set says over the form that the report is written in English, as the app does. The team keeps the sheet, for the next station's report asks for facts of this one, and hands them all in at the end |
    | 3 and 4, Asymmetric | `cards`, `data-face` | Four cards to cut out, one for each role, printed front and back: what the role does, its piece of evidence, its key detail and job, and the question of every clue that only some roles see and this role is among |
    | 3 and 4, Symmetric | `evidence`, `data-face` | One sheet that the whole team reads: every role's piece, what each role does with its job, and the question of every clue, with a column of boxes for each role |
    | the teacher's | `teacher`, `data-face` | Front: what each team gets, how to print this very set, what to cut, who gets what in a team of four, three and two, the steps of the lesson, and the words each blank of the form expects, from the key the hub shows in Grading (`js/answer-key.js`; a name or a code with the capitals the station's texts give it). Back: the answers of each station (every point's call and finished sentence, each role's key detail with its source, the right choice of a decision and what each choice leads to, which the app says after the vote and no student's sheet does). A story with nothing to answer has no back |
    | behind it | `observer` | Only for a class that is observed (`pmWantsObserverSheet`: research mode on, or a class pinned to a paper arm): a line for each of eight teams at each station, two stations to a side, the columns from `js/observer-codes.js` |

    **A point goes by its number.** The points of a built-in station are numbered
    in the order of the app's rings. Each number stands on the picture beside its
    object, clear of the lettering, with a line that ends at the object
    (`clue-judgement.js` `placeOf`, from its table `PAPER_PLACES`, set by eye picture
    by picture): on a phone a tap on the ring frames the object, and paper has
    nothing in that place. A new or redrawn picture needs its places there; without
    them the number stands where the ring is. As on the AR card, the label waits
    with the answers, for it often gives the call away; the prompt ("Look at the
    panel") is not printed, since the number does its work. A teacher's own scene has
    its numbers where the teacher put them, and its points, which ask nothing, print
    label and prompt in the list. A point that a teacher adds to a copy of a built-in
    story comes after the others, with its label and prompt and without a number on
    the picture.

    **A picture by web address prints too.** The images and diagrams of a station's
    media (`arObjects`), which the app shows under Station Info, stand on the case,
    three to a row; all the pictures of a side share the room that one has, so the
    text keeps its letters. The hub's Content-Security-Policy lets a page show a
    picture of any https address, and showing or printing it needs no permission
    from its server. `cmReadPictures` waits eight seconds for each. One that does
    not come (gone, refused, or an address without https) does not stop the set, as a
    scene's own picture does: the note over the pages names it and its station before
    anybody prints, and says to upload it in the Scene Builder. Videos and documents
    are links in the app and are not printed. (Seam `PAPER-WEB-PICTURES`.)

    **One decision at a time.** The app tells a team where its choice led before it
    asks the next question. A side with more than one decision box therefore says to
    take one box at a time and to wait for the teacher, whose sheet says to read the
    outcome out after each box (`decideTurns`, `tDecideTurns`). A story whose
    options lead nowhere has nothing to read out, so its boxes are decided together
    (`decideCues`).

    **A teacher's own story asks for one report, at its last station**
    (`finalReport`). Side 2 of the stations before it is the team's notes: the
    decision, if there is one, and lines to write on, with no form, no check and no
    signatures. The case of an own story prints both of its texts, the place
    (`content.introduction`) and the situation (`content.scenario`), since the app
    shows both.

    Every role is held in every team: the teacher's sheet says that in a team of
    three one student takes the Navigator and the Narrator (a different student
    each week), and in a team of two the other takes the Recorder and the Critic
    (`TeamComposition.seatsFor`); the four signature lines stay, signed by
    whoever holds each role. The parts of the older kit that stood on sheets of
    their own (the assembly guide, the role cards to laminate, the words cut in
    four, a check page for each role, an observer sheet for each team) are gone
    or on these sides, and so is the A3 version, which no button reached.

    **Every side fits its paper.** The design sets the number of sides, never the
    length of a text. `cmFitKit` measures each side off the screen at its printed
    size, whatever the screen's own scaling (a side sized in the dots of a screen
    at 125 % ran into its foot on paper), and gives it the largest letters its text
    leaves room for, the case the largest picture, and what is left as lines to
    write on. On the second sheet it puts as many questions on the front as have
    room there and the rest on the back, and each answer on the other side from its
    question; the backs of the four cards change places left and right, so that
    each lies behind its front when the paper is turned over on its long edge.
    However long a teacher's own story is, it ends inside its sides. Its letters are
    then small: under 10 px (`CM_SMALL`), which no built-in text needs, the note
    over the pages names the station and says how to get larger ones.

    **One way to print.** The sheets print from the page itself, so the two buttons
    (`printPhysicalCards`; `CM_SUBSETS`: `team`, the team's sides, and `teacher`,
    the sheet behind them) and the browser's own command (Ctrl+P, `beforeprint`)
    give the same pages: `cmPrintStart` marks what is not a sheet of the run, which
    the print styles leave out, and sets the paper to A4 without margins, since each
    sheet carries its own; `cmPrintEnd` takes the marks off. The kit used to print
    through a pop-up window, and Ctrl+P printed the hub around it.
    `pmSyncPrintButtons` shows the buttons with the pages, and a note that says how
    many sheets a team gets and how to print them: Copies set to the number of
    teams, both sides, flipped on the long edge. While a set is being made the pages
    of the one before are gone and the buttons wait (`cmMaking`), so that nobody
    prints the wrong set; on a slow line the note says that the pages are being
    made. A set that breaks off shows no pages, says what to do, and puts the list
    back on its first line (`cmNoSet`). That is also what happens when a file of the
    set does not come, a picture among them, or a teacher's own scene cannot be read:
    a set with half its questions, or with the built-in picture under the teacher's
    points, looked like a whole one. The set on the screen follows
    the story behind it: after an edit in the Scenario editor or the Scene Builder,
    and when research mode is switched, it is made again.

    **The judgement of each clue** is asked as the AR loupe asks it (owner decision
    of 3 December 2026; seam `PAPER-KIT-LOUPE`). Before it builds a sheet the
    generator loads `js/clue-judgement.js`, the card's option order
    (`js/option-order.js`, `window.MarsOptionOrder`), the scene config of each
    built-in station (`cmLoadSceneConfigs`; a teacher's own station or scene has
    none, and prints label and prompt alone) and `js/brief-model.js`. A load that
    fails or stalls settles after a timeout, and no set is made without its files
    (`hub.pm.print.loadFailed`). Which role is
    asked about a clue follows the AR arm's predicate (`ARHotspots.isVisibleTo` with
    `PAPER_ASYMMETRIC` or `PAPER_SYMMETRIC`): in the asymmetric set a clue of every
    role is asked on the case, where each role ticks in its own column, and a clue of
    some roles on the card of each of them; in the symmetric set every clue is asked
    on the shared sheet. Per clue: its number, the observed and expected values and
    the vocabulary chip; the question with its calls as tick boxes; the finding
    sentence with its gap, the word's meaning and the words to circle, in the
    card's order (`clue-judgement.js` orders both lists through
    `MarsOptionOrder.apply` with the card's keys `[scenarioId, locationId, clueId,
    'call' | 'cloze']`). Its answer, upside down, gives the clue's label, the right
    call and word, the finished sentence and the `why` of every wrong one. In a
    Greek set the words, the sentence around the gap, the finished sentence and the
    term print in English, the report's language (`clue-judgement.js` `REPORT_LANG`,
    marked `lang="en"`), while the question, its calls, the meaning, every `why`, the
    values and the set's own words are Greek (owner decision of 3 December 2026,
    10:30: what a student copies into the report stays English; never both languages
    for one text). No side prints a clue's `expectedDiagnosis`.

    **The role's text** comes from `js/brief-model.js`, the model the AR station page
    draws (parity test `tests/unit/paper-slip-brief-parity.test.mjs`): asymmetric, the
    role's card (`forRole`, the role marker stripped from the head only): the clock,
    who and scene, the clue's lead-ins and its lines as a list, the key detail and the
    job (`jobSteps`); symmetric, the team brief (`forStation` order, `forRole` with
    every marker stripped): every role's piece, then every role's job.

    Deliberate deviations from the loupe spec and the AR card, kept on purpose:
    - **A clue of every role is asked once, on the case**, with a column of boxes for
      each role, not on each role's own paper: four copies of the same question were
      what filled the old kit's pages. Every role still answers for itself.
    - **The meaning line** ("Choose the word that means: …") prints beside the
      words from the start: on the card it appears only at step two, after the
      right call; on paper both steps are on the page at once.
    - **The finished sentence among the answers**: the card shows it only once the
      right word is chosen; on paper the answers are where the word is checked.
    - **Chips with judged clues**: each judged clue prints its vocabulary chip
      with its question (the card shows "fill in" until the word is found); a
      chip that names the gap's own answer waits for the answers.
    - **Two-role clues on both roles' cards**: each role that sees a clue in the
      AR arm judges it on paper too.

    Known older difference, kept and declared in the seam: the AR app runs the
    Week 0 training scenario with every clue for every role in both arms
    (`PRACTICE_SHARED`, with the team brief), while the asymmetric set gates Week
    0's clues by role and prints role cards.

    `tests/unit/print-set.mjs` runs the generator without a browser for the tests of
    what the sides say; `tests/e2e/print-set.spec.mjs` measures every set in a browser
    (at 100, 125 and 150 % of screen scaling too) and counts the pages of its PDFs.

## hub.html: Analytics (`ahSwitchSubtab`)

- **LA Dashboard**: an `<iframe data-src="analytics/teacher-dashboard.html">`
  (`#dashboard-frame`), lazy-loaded on first open by `ensureDashboardFrameLoaded`, which
  translates `sessionStorage['marsvet-demo-mode']` into a `?demo=1` on the frame
  URL because an iframe does not inherit the parent's query string (the dashboard
  also seeds its sample data on the flag itself, so a demo tab that opens it any
  other way finds the data too). Its Clear Data clears the dashboard's copy on
  the device and deletes nothing in the database (the event stream is
  append-only). Its internals are a separate subsystem, not covered here.
- **Leaderboard**: re-initialised on every open, scoped to the selected class
  (`LeaderboardSystem.init({classId: specId || 'default-class', className,
  weights})` + `LeaderboardUI.renderTeacherDashboard('teacher-leaderboard-container')`).
  `weights` is the class's Leaderboard scoring preset
  (`mcLeaderboardPresetFor`), Standard while the class has a research pin or none
  is selected. Above the table a line states the weights in force, e.g.
  "Scoring: Standard (word count 35 · turn balance 25 · info sharing 25 ·
  consensus +15)", the documented defaults where an educator sees the board; its
  The Excel file appends each team's preset and weights as five last columns. The
  board pools every run of the class (its newest 500 sessions, by the class's id,
  so the lessons from before a rename count too), and a
  device that does not hold their events yet reads them a lesson or two per
  visit under the read bound (`docs/architecture/06-research-analytics.md`); a
  run still loading is neither scored nor counted Done, and a second line says
  how many are ("Still loading {n} earlier team sessions on your device…",
  `leaderboard.loading.runs`).
- **Data Collection**: a static, documentation-only inventory across six category
  tabs (Session, Collaboration, Storytelling, Language, Writing, Navigation)
  describing what the study collects. No Firestore reads.

## hub.html: Help

Static teacher documentation: the two study types, with the four conditions of the
2×2 (and the Paper+Symmetric print-toggle warning) and the two of "Same tool", the
scaffolding rule (weeks 1–3 HIGH, 4–6 LOW; in "Same tool" the condition decides), the five-step student workflow, where
writing happens (in-app, one device per student, Recorder types, drafts
live-sync), and the role responsibility table.

## hub.html: Admin (entry gated on `isAdmin`)

- **Teacher activation PIN** — status and set; see Identity above.
- **Pending approval** — `loadPendingTeachers` reads `teachers where
  activationRequested == true`, filters out `activated === true`, and shows the
  name, labelled as typed by the requester, and the verified sign-in e-mail
  (the rules bind a new request's `email` to the token's verified address; the
  fields are teacher-written, so they are escaped). **Approve** sets `activated: true`, clears the request and
  stamps `activatedAt`; **Dismiss** clears the request, and the waiting teacher's
  live watcher tells them so. `refreshAdminPendingBadge` puts a count on
  the Admin nav button from any tab.
- **Activated teachers** — `loadTeacherList` reads `teachers where
  activated == true` (admin-only `list` per rules; non-admins get a notice
  without firing the query), dedupes by email, and shows a deterministic non-PII
  handle plus email, with **Make Admin** (`makeAdmin`) and **Revoke** (`revokeTeacher`).
- **Data Export** — `exportDataCSV` / `exportDataJSON`. Reads
  `sessions` and `events` scoped `teacherUid == uid` unless admin
  (`scopeResearchQuery` — the admin waiver is deliberate here; the export
  *is* the deployment-wide dataset), merges into the `DataExport` pipeline's three
  research tables (learning_analytics, rashomon_sharing, session_log), and adds
  `questionnaires`, `paper_micro_surveys`, `paperProgress`
  (`fetchPaperProgress`: every teacher's for an admin, the account's own for
  anyone else) and the provisional→final id crosswalk from
  `pseudonymised_ids` (`fetchIdCrosswalk`). Where the deployed rules still list a
  paper log to its owner alone, an admin's export holds the account's own logs
  and the closing message says so. **7 CSVs** plus
  `known_discontinuities_<date>.json` (the seam register a CSV cannot carry; see
  06-research-analytics.md), or one JSON bundle with the register in its metadata.
  A **Study** selector above the buttons (filled by `loadExportStudies` when the
  Admin tab opens) cuts the export to a study's days; with two or more studies an
  eighth CSV, `study_overlap`, lists the learners seen in two (06-research-analytics.md,
  "Cutting an export to one study").
  All reads pass `MarsErasure.keep()`. Each read goes through
  `adminExportRead`, which shares it with any Admin Export in the minute after
  it lands (keyed on the signed-in account, its scope and the query), so taking
  both formats, or a double-click, reads each collection once. Exports are
  pseudonymised by construction — there is no toggle.

---

## The orchestration dashboard (`ar-app/teacher-dashboard/`)

Opened from the hub — My Classes → Session sub-tab → **Open live lesson**
(`mcV2OpenLiveDashboard`, in the hub's own tab) while the class has a live session — or
directly by URL; a single-page live console driven by the `Dashboard` object in
`dashboard.js`.

### Gate and init (`Dashboard.init`)

Reuses the teacher's real hub session — same origin; the old forced-anonymous
sign-in was removed because every orchestration write is teacher-gated in rules.
No user or an anonymous user → `replace('../teacher-login.html')`. Then it reads
`teachers/{uid}` and **requires `activated === true || isAdmin === true`**:
an unapproved teacher or a signed-in student account previously got a
fully-rendered dashboard whose every write silently failed. A *failed* read fails
open as non-admin, matching the hub. Publishes `this.teacherScope` and
`window.MARSVET_TEACHER_SCOPE`. From then on the page follows the sign-in: when
the teacher signs out in another tab, or a student signs in on the computer, it
goes to the sign-in page. Analytics does the same (`js/pages/analytics-dashboard/gate.js`):
the tab's `marsvet-teacher-entered` marker only shows the page at once, and the
account is checked all the same. Enables Firestore offline persistence with
`synchronizeTabs`. Resolves the live session (`_initClassSession`:
localStorage mirror, then the newest active/locked `classSessions` for the
teacher); a failed recovery is remembered and rendered as "Session unknown
— reload" rather than "no session" (`updateSessionLockUI`). Then arms the
auto-lock, attaches listeners, mounts the attention queue into `#attn-panel`
(`teacher-dashboard/index.html`), and re-evaluates alerts, KPIs and cards every 30 s.

### Live listeners and scoping (`setupRealtimeListeners`)

- **`sessions`** `where endTime == null`, plus `where teacherUid == uid` for
  non-admins. Each doc is a student's LA session; docs group into one card a team
  (`_teamOf`: by the team's id, and for a phone that sent none by the name, unless the
  class or the teacher is another). The card's key is the name it shows; when another
  team on the page has the same name (another teacher's, on an admin's page), the class
  or the team's code is added to it (`_newGroupId`). Events, team documents, drafts and
  hints find their card by the session or the team's id. A team's last session stays for a minute
  after it closes (`_sessionClosed`): every page change closes it, and the AR view opens it
  again. `_sessionBelongsToCurrentClass`
  checks the teacher and lesson code first. Where the code is missing, it uses
  the class id, then time with a 10-minute
  clock-skew tolerance — so a lagging school tablet does not erase a present
  student and a concurrent second class does not leak in.
- **`events`** from ten minutes before the lesson (the rail's own question,
  `eventsSince`; the newest 100 without the rail), plus the teacherUid scope. Feeds the
  activity feed, per-team stats, the "active within 10 min" definition
  (`ACTIVE_WINDOW_MS`, 85) and the selected team's collaboration tiles.
- **`teams`** scoped `where classId == <current class>` once a session resolves —
  previously an unscoped whole-deployment subscription — re-armed whenever the
  class changes (`_refreshTeamsListenerScope`).
- **`classSessions/{sessionId}`** doc listener (`_watchClassSessionDoc`) plus
  cross-tab `storage` adoption (`_adoptLocalSessionRecord`). A page with no lesson
  on it, or with one whose time has run out, follows the teacher's newest open
  lesson (`_watchForNextLesson`), so one started on another device appears without
  a reload. When the startup question had no answer, the listener's first one stands
  for it and lifts "Session unknown".
- All listeners drop docs mid-erasure via `MarsErasure.isErasing`.
- The database ends a listener that it refuses (its rules, or the free plan's reads of
  the day used up) for good. `_listen`, and `listen` on the rail, ask again by
  themselves (`js/connection-watch.js` `listen`): after 1, 2, 4 and 8 minutes, then
  every 15, as each try counts as a read, and not in a tab behind another one. The
  first answer after a refusal also closes the sessions that ended meanwhile.

### Panels

- **Header**: a **← Back to <class>** link (`_renderHeaderContext`; before it
  leaves, `rememberClassForHub` makes the class the hub's chosen one); connection
  status (below); live session code `MARS-XXXX` with an
  Active/Locked badge; elapsed timer from `classSessions.startTime` (em-dash when
  none); buttons that keep their words at every width, **Start session / Lock /
  Unlock / End / Message all / Export**. Lock's confirmation says it pauses
  submissions and can be undone; End's says it finishes the session for everyone
  and cannot be undone (`startNewSession` —
  resolves the teacher's class from the hub's shared localStorage state and the
  week's scenario (for a subject the teacher made it says to start from the hub,
  which has its stories), sweeps the teacher's prior actives for the same class
  (queried by teacherId, classId/className matched in code and bounded by
  `WRITE_TIMEOUT_MS`, as `hub.html startClassSession` does), publishes the same doc shape
  and pops the class-code modal; `lockCurrentSession`, `unlockCurrentSession`
  `endCurrentSession` mirror the hub's semantics on the same doc);
  **Message all** (`broadcastMessage`: a teacher's goes to all their teams; an
  admin's page holds every teacher's teams, so an admin's goes to the ones the
  Teams filter shows and, when some are not the admin's own, `sendBroadcast` asks
  first, with the numbers and the own teams alone as the first choice); **Export** (`exportSession` — a local JSON download of
  `{classSession, groups, alerts, activityLog}`, a monitoring snapshot, not the
  research export. Students are in it by pseudonym, without account ids,
  names and e-mail addresses. After End it holds the lesson that has just ended, and a page
  opened later shows no Export); and **Research export** (`#research-export-link`), which opens
  `analytics/teacher-dashboard.html#research-export` in a new tab, where the
  Research Export panel opens on arrival — the research tables and the paper arm's
  observer-coding export, one click from the live view.
  The status reads "Connected" once the page has opened, and "No connection" from
  the moment the platform stops answering: `js/connection-watch.js` asks for
  `/version.json` at every online, offline and focus signal and twice a minute, and
  announces each change (`marsvet-connection`). The strip under the header then
  says since when, and that the teams are shown as they were at that time. While it
  lasts no alert is raised about a team, and the page goes on by itself when the
  connection is back. With a connection but refused listeners it reads "No news", and
  the strip says since when, that the page keeps trying, and, with the day's limit
  reached, that the app works again at 10:00 in the morning, Greek time.
  On a phone (up to 600 px) the header is four short rows: the way back beside
  the language switch, the title and its connection, the session code, then
  the buttons side by side, each an icon over its word.
- **End summary** (`_showEndSummary`): when the session ends here or elsewhere
  (`endCurrentSession`, the doc listener, `_checkEndedElsewhere`), "Session ended
  at HH:MM" with the class and the number of teams that took part, a line that
  the reports are in Grading (no count: the page has none that agrees with
  Grading in every class, `_endSummaryFor`), and **Open grading** / **Start a
  new session**, both to the class in the hub. An ended lesson stays ended on
  a reload or Back (`_restoreEndedView`): with no live session, the class's
  newest ended `classSessions` doc (or the signed-in teacher's own record, kept
  in this browser at End) brings the summary back, no team counts as live, and "Connected" and
  Message all are hidden.
- **KPI row**: Active Groups (live signal within 10 min), Avg Progress, Avg
  Collaboration, **Needs Attention** — the last mirrored from the attention rail's
  live cards via a MutationObserver, so the KPI and the rail cannot disagree; it
  is a button that brings the rail into view (`showNeedsAttention`). On a phone
  the four sit in one short row.
- **Teams Overview grid**: one card per team; clicking selects. While it waits for
  teams it also says that students who take no part in the research are not shown (the
  app signs them out and writes nothing, so the page cannot see them). On a phone a card
  is a short row (name, status, station and progress). Its progress, its
  details' and the KPI's Avg Progress are the share of the lesson's reports
  that the team has sent (`_displayProgress`, from the drafts feed);
  only where that feed is not live for the team do they read the station
  figure `sessions.progressPercentage`, which reached 100% on arriving at the
  last station (Codex QA, 18 Dec 2026). The research export keeps that field. A card shows
  station and progress, status (`_shownStatusClass`: "stuck" while the team has an
  open stuck alert, else `_groupStatusClass`: "completed" once the team
  has finished the story, `_hasFinished`, which the list's Completed filter reads
  too), and four indicators — Collab Score (only once
  the team has a reading), **Elapsed**
  (since the team's earliest member session, else its first logged event;
  `getSessionDuration`), Members, Last Active — then the **per-role share of
  logged contributions** (a stacked bar and each role's name and percentage beside its
  icon, from `_teamTurnCounts`, the canonical turn set over the team's events of the
  lesson, `_lessonEvents`: the rail's feed of the lesson with this page's own, which
  keeps only the class's last 500; dashes when nothing is
  logged; `_roleShareHTML`; an icon is lit when a member's seat holds the
  role, so in a team of two or three a paired seat lights both of its roles,
  `_seatRoles`) and the **writing status** of the station the team
  is at (where most of its phones are, each by its latest report, `_teamPlace`;
  `_teamWritingStatus`: Not started / Drafting · n words / Submitted · n
  words, from the attention queue's `teamDrafts` cache via
  `AttentionQueue.getTeamDrafts()` — one listener per page; "Writing: —" when the
  feed is not live for the team).
- **Right rail**: `#attn-panel`, then the chosen team's panel (`#team-panel`):
  Team Details (one status per member — Active, Idle or Not joined; once the
  team has sent a report, **Reports sent** with **Read report**, the report in
  a dialog, and **Open grading**, `_teamReportsHTML` / `openTeamReport`), the actions
  card ("Send to <team>") and Collaboration Analytics (turn-taking doughnut via
  Chart.js over the canonical `contribution-types.js` turn set, turn balance, info
  integration, word count (each station's newest report), hints used — the hints the teacher sent in the lesson
  plus the help the team opened, each named under the figure; those sent before the
  page was loaded are read once from `hints` when the team is chosen, `_readHintsSent`). Narrower than
  1200 px the rail comes before the teams, and the team panel opens as a sheet
  titled with the team's name when a team is chosen (`selectGroup` →
  `_showTeamPanel` → `_openTeamSheet`; a dialog while open, Escape or Close shut
  it).
- **Spatial Overview** (`updateSpatialVisualization`): station markers from
  the active scenario's location names, the teacher's own copy of it first
  (`_askOwnStory`), each name kept clear of its neighbours
  (`_markerLabelWidth`); team dots marked with the team's letter, side by side
  above their station, with optional trails; a legend of the teams by name
  (`renderSpatialLegend`).
- **Live Activity Feed**: filtered, normalised event stream. Each row names its team (the
  session id or team id mapped to the team's name) and the station by its scenario title; newest
  first by the events' own times, except that an event stamped more than a minute after it
  arrived takes its arrival time; a team's "joined the session" row carries its session's start
  time, once a lesson (`_normalizeActivityEvent`, `renderActivityFeed`, `updateGroup`). `session_end` and
  `session_resume` are left out: the student app logs both on every page change, so they do not
  say that anybody finished. So is every event without words of its own in
  `_normalizeActivityEvent` (timers, guide lines and other marks of the research log); the
  dashboard's export keeps them all.
- **Alert engine** (`checkGroupAlerts`): **stuck** (`stuck_group`), the
  rail's own team-stuck rule read through `AttentionQueue.stuckTeams()` (nothing
  from the team for 5 minutes: no event, no change to its open draft, no help
  request, no report; over the rail's events of the lesson), raised for the teams the rule names (matched by
  team id, `_stuckByRule`) and cleared when it stops naming them
  (`_clearRuleAlerts`); while the rule has no reading (the rail not mounted, or its
  events not yet arrived) nothing is raised. The rail's re-render is the cue
  (the KPI's MutationObserver runs `checkAlerts` and redraws the cards whose
  alerts changed). It replaced a "5 minutes at the same station" timer that
  flagged every team five minutes after the page opened, while the rail named
  only the team that had stalled. And **collaboration dropping**
  (`collaboration_dropping`, `_collabTrend` → `MARSVET_CollabTrend.assess` in
  `js/collab-trend.js`): over the last 10 minutes, a role that took part earlier in
  the session — a contribution (typing turn, vote, share) or a hotspot tap — has
  logged nothing while its teammates logged at least 3 contributions; it clears when that
  stops being so, as the rail's card does. It replaced a
  "collaboration below 30%" alert that compared the collaboration score, a running
  maximum, with the threshold and so could not report a decline. Alert bar plus a
  detail modal with Dismiss (15-minute cooldown, which ends when the rule clears the
  alert, so the team's next stall is raised at once, as the rail
  raises it) and Mark Resolved. Each alert has an id of its own (a counter beside
  the time), so Dismiss on one team's banner never dismisses another's. On a
  phone the bar leaves a stuck team to the "Needs attention" card right under
  it, which carries the same team with its hint (`updateAlertBar`); every other
  alert keeps its place in the bar.

### Interventions and messaging

All delivery uses the `hints`, `nudges` and `interventions` collections, which the
student app subscribes to **by real team doc id** (`ar-app/app.js`, the `hints` / `nudges` / `interventions` listeners). `_realTeamId` resolves the display-name group key to the team
doc id from `teamData` or the session docs, never by display-name matching — team
names are anonymous-writable and could capture another team's messages. Every
send resolves true, false or `'waiting'` and the activity feed reports what actually
happened; buttons disable while in flight (`_beginBusy`). A write the server has not
answered in 10 s is not lost: Firestore sends it when the line is back, so the page says
that it waits and is not to be sent again (`_waitsText`), empties the box, and logs
"sent" when it lands. The attention rail's buttons say the same after 3 s
(`sayWhileWaiting`). The teacher is told where they
are looking too: a toast names the team ("Hint sent to Team D") or says why
nothing was sent (`_toast`, `_toastLastFailure`), and a button whose send landed
reads "Sent ✓" for two seconds so one tap cannot send twice (`_afterSend`). The
quick actions show the words they send before they are pressed (`_quickWords`,
`_renderTeamActions`), and a per-team action with no team chosen says "Choose a
team first" (`_requireTeam`).

| Control | Entry | Writes |
|---|---|---|
| Scaffolding High / Low | `setScaffolding` → `_writeScaffolding` | `interventions` `{teamId, kind, delta, createdAt}` |
| Send Hint | `sendHint` | `hints` via `sendMessageToGroup(…, 'hint')` |
| Encourage | `sendEncouragement` | `hints`, canned bilingual |
| Get Attention | `requestAttention` | `hints` with `playSound: true` |
| Free-text group message | `sendGroupMessage`, `sendModalGroupMessage` | `hints` |
| Broadcast to all teams (an admin: `_broadcastTeams`, `_isOwnTeam`) | `broadcastMessage` → `sendBroadcast` | `hints` per team; results aggregated into "reached N of M" |

`kind` is `'scaffolding-bump'` for High and **`'scaffolding-reset'`** for Low:
Low returns the team to its *assigned* level, because forcing LOW would change
the experimental condition mid-study. In the Same tool study the scaffolding is
the condition itself: both buttons are off for such a team, with the reason under
them (`_scaffoldFixedByStudy`, `_lockScaffold`), its cards have no "Add writing
support" (`isHelpFixedTeam`), and the student app ignores one that arrives. The optimistic button flip reverts on
failure, and while a change waits for the line; it lights again when the change lands. `createdAt` must stay an **ISO string** — the student's live/backlog
discrimination is a string comparison, and a Firestore Timestamp compares false
there, so the bump would apply with no notification.

`sendMessageToGroup` writes `hints/{teamId__ts__rand}` `{teamId, text,
textEl, url, kind, sound, createdAt}`. Student side (`ar-app/app.js`):
listens on `hints` and `nudges` by `teamId`, shows `textEl` when the UI language
is Greek, and plays the chime when `sound` is set. Whatever arrives after the
server's first answer was sent while the page listened and is shown; only that
first answer is judged by `createdAt`, as the teacher's clock and the phone's can
be minutes apart. A page that opens for the first time shows nothing from before;
one back from the AR view (a page of its own, which hears no teacher) or from a
reload shows what was sent in the last 15 minutes and this tab has not had
(sessionStorage `marsvet-hints-seen`). Messages that arrive within 3 s of each
other stand in one notice. The interventions listener applies bumps and resets
with client-side chronological ordering and lesson-day gating for backlog bumps;
a bump persists per team in localStorage and re-applies on reload.

"Pause All" was **removed**, control and handler both (`index.html`,
`dashboard.js`): it wrote a `paused` flag on the `classSessions` doc
that nothing student-side ever read, so the control lied about a class-wide
freeze. Broadcast covers "tell everyone something".

Rules for the channels (`firestore.rules`): `hints` — public read, `isTeacher()`
write; `nudges` — same; `interventions` — public read,
`isTeacher()` create; `help-requests` (its `match` block) — **teacher-only
read** (`allow read: if isTeacher()`), because the note is candid student
free text. Create stays open to the anonymous student client but is
field-allowlisted and length-capped; update and delete are
teacher-gated.

---

## The attention queue

Controller for the `.attn-panel` right rail, the action layer that replaced a
flat roster. Loaded by `ar-app/hub.html` (script tag at the foot of the page, mounted at
DOMContentLoaded into `#attn-panel`) and by
`ar-app/teacher-dashboard/index.html` (`#attn-panel`, mounted in
`Dashboard.init`). Signal copy, actions and ordering live in
`ar-app/teacher-dashboard/attention-spec.json`, fetched relative to the script; a
failed fetch renders an explicit failure state rather than a misleading empty
rail.

Each spec signal carries `priority`, `icon`, `trigger`, bilingual `headline` and
`detail` (`{en, el}`, with `{minutes}`-style interpolation tokens), and an
`actions` array of `{id, kind, label{en,el}}`. A top-level `ordering` array fixes
display order. A card leads with `who`: for every team-addressed signal that is
`team.name || team.code` (idle-writer appends "· Recorder", help-requested the
role), because the Teams tab shows team names and no longer shows the
`MARS-XXXX` code. Below its detail every card names its class, the session's
("Class: <name>", `classLineHtml`): the hub keeps one class open in My Classes
while a lesson can run in another, and a card about the lesson's Team C read as
a team of the open class. When the hub's open class (`AppState`'s selection)
is another, the line adds "not the class you have open", in bold; the
not-unlocked card, headed by the class, carries that note alone. The rail redraws
when the teacher opens another class (`AppState.onClassChange`). The live
dashboard selects no class, so its cards name the class with no note. No card or
hint mentions a marker or a camera: the AR view is a
2D scene, and `tests/audit-copy.mjs` (`no-markers`) scans the spec's English
copy for that wording.

### Lifecycle

Evaluates every 20 s (`POLL_INTERVAL_MS`, 53), and when the hub's
`loadActiveSession` has resolved the session, against the teacher's current
session (`localStorage['marsvet-active-session']` / `window.currentSession`).
Signals exist only for a live (active or locked) session, and a session past its
scheduled window with 2 h of student silence is treated as abandoned
(`SESSION_IDLE_EXPIRY_MS`, 68). Team membership resolves through
`window.TeamManager` with a 60 s cloud re-hydrate during lessons
(`TEAM_HYDRATE_MS`, 58), in a tab that is on the screen. The listeners are asked for again when the lesson, its
teams or the signed-in account change: a reloaded hub mounts the rail before the
teacher's sign-in is back, and the rules refuse what is asked for then. Manual dismissals persist per teacher × session × alert
in `localStorage['marsvet-attn-dismissed-v1']` (75) with a 24 h TTL (76); "Clear
all" respects the active urgency filter. A dismissed `team-stuck` or
`not-unlocked` card comes back for a new event: the team has worked since and
stopped again, or a later pause was forgotten (`isDismissed`).

### Data sources

- `help-requests` `where classCode == session.classCode` — student "Need
  help?" taps with a free-text note, rendered in whatever language the student
  wrote.
- `client_errors` that name this teacher (`teacherUid`, stamped from the
  pupil's class link), from the session start, filtered to `NotAllowedError`
  (any browser permission refusal; the app opens no camera, so the card names
  no particular permission).
- `pendingSubmissions` and `teamDrafts`, both scoped by
  `subscribeByTeam` over `chunkTeamIds` of the current class's team ids. The
  `teamDrafts` cache (with each draft's `locationIndex` and submitted
  `wordCount`) is also what the dashboard's team cards read for their writing
  status, through `getTeamDrafts()` — null until the first snapshot lands. Team
  **codes** are included as `code_XXXX` ids (`teamIdsFor`) because a device whose roster
  read was denied publishes under them. No teams resolved means **no listener at
  all**, not an unscoped one.
- `events` from ten minutes before the lesson started (from an hour back with no
  lesson, or an hour after the time of one that nobody ended was up), scoped
  `teacherUid == uid` for non-admins. The time
  it starts from goes by ten minutes and is the same whenever a page opens in the
  lesson (`eventsSince`), so a page loaded again within half an hour pays only for
  what is new, and the
  live dashboard's feed asks with the same one: two equal queries on a page are one listener, so
  the database delivers and counts each event once. The
  queue **waits for `window.MARSVET_TEACHER_SCOPE`** (`waitForTeacherScope`)
  before attaching, since rules deny an unscoped query. Each cached event keeps
  its id, team, type, time and the acting role (`data.role`, one of the four), and an
  event that arrived in several copies is kept once. `getTeamEvents()` gives the live
  dashboard one team's events of the lesson.
  Until the listener's first snapshot lands (`state.eventsLoaded`) the cache is
  empty, which the team-stuck rule would read as nobody having moved, so no
  team-stuck card is raised and `stuckTeams()` returns null. `stuckTeams()` is the
  rule's reading for the dashboard's stuck alert: the teams `evalTeamStuck`
  names now, a dismissed card's team included.
- A team has **finished** (`hasFinished`) once its drafts show the report of every
  station of the ready-made story as sent, or its phones logged
  `scenario_completion`, which they do only after every report is sent (a story of
  the teacher's own may have any number of stations); a report taken back with Undo
  makes it a team at work again. `team-stuck` and `collab-dropping` are asked only
  about the teams still at work (`teamsAtWork`), and `finishedTeams()` gives the
  others to the dashboard's cards.
- Without a connection (`window.MARSVET_Connection`, `js/connection-watch.js`)
  nothing arrives from any team, and the rules would name them all as stuck. So the
  queue judges nothing until 20 s after the connection is back: the cards stay as
  they were, a card can still be dismissed, `stuckTeams()` returns null, and the
  footer and the empty panel say that the page has no connection. While the database
  refuses the events, the drafts or the reports, only the rules that read a team's
  silence wait (`waitingRules`; with the day's limit reached `not-joined` too, as the
  teams are not read again either). A request for help still raises its card, and the
  footer and the empty panel say since when there is no news.
- All snapshots pass the erasure filter.

### Signals

Ordering (from `attention-spec.json`): `help-requested → permission-denied →
not-joined → not-unlocked → team-stuck → idle-writer → collab-dropping →
submission-flagged`.

| Signal | Priority | Fires when | Actions |
|---|---|---|---|
| `help-requested` | high | a `help-requests` doc with the lesson's class code, whatever its time; shows team, role, the note and how long ago: by the server's time, and without one by the moment this page had it, never by the phone's clock | **Mark resolved** → deletes the doc |
| `permission-denied` | high | a `client_errors` doc in the session window containing `NotAllowedError`; headline "browser permission blocked" | **Send fix steps** → hint "Allow the site in your browser's site settings, then reload the page." (+ `textEl`) with Chrome's site-settings support URL, to the team, or to every joined team when the error carries no team id |
| `not-joined` | high | session **active**, at least 8 min in (`SESSION_START_GRACE_MIN`), and a team has fewer members than its roster (`maxSize` for a team without one) — so a fully-rostered team nobody could join still fires, and a team that has lost a student for good does not; with some members in, the card says that the team is not complete (`headlineSome`) and how many have joined | **Show class code** (display + clipboard; there is no push channel to someone not in the app); **Reassign role** → opens My Classes → Teams |
| `not-unlocked` | high | session state `locked` for at least 3 min (`NOT_UNLOCKED_THRESHOLD_MIN`) and the lesson's time not over | **Unlock now** → `window.unlockClassSession()` on the hub, awaiting its boolean, or a direct `classSessions` update on the standalone dashboard |
| `team-stuck` | med | session active; team has members and has not finished the story; nothing from the team since the start for at least 5 min: no event of any kind, no change to its open draft, no help request, no report (a team that has done nothing at all: 10 min from the start). The time of a pause is not counted, also after a reload: the lesson's document keeps the pauses that are over (`pauses`). Until 3 Dec 2026 the rule timed the team at its station (10 min without a new location and 5 without a hotspot), which flagged teams at work at one station. **PAPER-arm teams are excluded** (`isPaperArmTeam`) — they emit no AR telemetry, and flagging them permanently would bias teacher attention by study arm. The live dashboard's stuck alert reads the same rule (`stuckTeams`). Headline "may be stuck"; detail: "Nothing from the team for {minutes} minutes: no clue opened, nothing shared, no writing. They may need help." | **Send hint** → hint doc to the team: "Teacher hint: open AR View again and look closely — there may be clues you missed." (+ `textEl`, `kind: 'location'`) |
| `idle-writer` | med | session active; a `teamDrafts` doc for the current class, not submitted, updated after session start, idle at least 5 min (`IDLE_WRITER_THRESHOLD_MIN`), the time of a pause not counted | **Send nudge** → `nudges` doc "Keep going — you are on the right track." (+ `textEl`); **Add scaffolding** (spec id `add-scaffolding`) → `interventions` `{kind:'scaffolding-bump', delta: 1}`, the document the dashboard's HIGH button writes: full writing support for the current lesson, which the dashboard's LOW takes back off |
| `collab-dropping` | low | session active for at least 10 min; an **AR-arm** team (paper teams log no app telemetry) that has not finished the story, where a role that acted earlier in the session (contribution, vote, share or hotspot tap) has logged nothing in the last 10 min while its teammates logged at least 3 contributions — `evalCollabDropping` over the events cache, the same rule (`js/collab-trend.js`) as the dashboard's per-team alert. Detail names the quiet role(s) in the teacher's language | **Nudge turn-taking** (`nudge-turns`) → hint doc to the team: "Teacher note: make sure every role gets a turn — ask your quietest teammate what their role found." (+ `textEl`) |
| `submission-flagged` | low | a `pendingSubmissions` doc with `status:'final'` finalised inside the session's window, for a team in the current class: a form with blanks left empty (the team's `teamDrafts` doc holds them; the words of an option nobody ticked are not one), or free writing below 60 words; either above 250 (`evalSubmissionFlagged`) | **Review** → opens My Classes → Grading |

Action writes: `writeHintDoc` → `hints/{teamId__ts}` `{teamId, text, textEl,
url, kind, createdAt}` — English in `text`, Greek in `textEl`, which the student
app shows when its UI is Greek; nudges → `nudges.add` `{teamId, text, textEl,
createdAt}`, the same two-language contract;
scaffolding → `interventions.add`; help resolution → `help-requests` delete;
unlock → `classSessions` update. Hub navigation actions go through
`openHubSection`, which selects the class and opens the right sub-tab, or
navigates to `hub.html` from the standalone dashboard.

---

## Firestore read/write matrix (teacher surfaces)

Line numbers are `ar-app/hub.html` unless another file is named.

| Collection / doc | Read by | Written by |
|---|---|---|
| `secureSettings/teacherActivation` | the `teachers/{uid}` rule, for an activation request's proof; hub Admin PIN status (`mcLoadTeacherPinStatus`) | `scripts/set-teacher-pin.mjs` write mode; hub `mcSetTeacherPin` |
| `teachers/{uid}` | login routing; hub gate; dashboard gate (`dashboard.js`); Admin lists (`loadTeacherList`, `loadPendingTeachers`) | login registration, Google, activation, request; hub admin stamp (`designatedProbe` block); approve / dismiss / revoke / makeAdmin (`approveTeacher`, `dismissPendingTeacher`, `revokeTeacher`, `makeAdmin`); the pseudonym stamps (`gateEnsureTeacherPseudonym`) and the School field (`hubEditSchool`) |
| `students/{uid}` | dual-role checks (login, hub); `MCStudentQuery` two scoped queries | Students-tab remove deletes the doc; `session-join.js` `arrayUnion`s `teacherUids` (student-side) |
| `deletedStudents/{uid}` | Removed sub-tab, scoped `deletedBy == uid` | remove tombstone, restore delete, purge scrub |
| `teacherClasses/{uid}` | hub bootstrap hydration, live list (`mcWatchClassList`) | `saveClasses` sync; one-time migration write |
| `teacherConditions/{uid}` | pin hydration on every sign-in; `watchConditionPins` listener while the hub is open | `saveConditionAssignments` per-class merge; the listener's give-back; one-time migration write |
| `settings/classes`, `settings/conditionAssignments` | legacy one-time migrations | legacy compatibility write, one release |
| `classSessions` | recovery (`dashboard.js`), doc watchers (`dashboard.js`), grading class-code join, sandbox-reset sweep, student live-follow (`app.js`) | supersede-other-class end, prior-active sweep, publish, lock, unlock, end, end-on-class-delete; `dashboard.js` (end, lock and auto-lock paths); attention-queue unlock; revision marker delete-only |
| `teams` | Teams-tab hydration; dashboard listener scoped by classId; `team-manager.js` reads (`fetchTeamFromFirebase`, `refreshClassTeamsFromCloud`, `syncTeamCounterFromCloud`, `loadTeamsFromFirebase`, `_retireTeamIdIfPlayed`) | `team-manager.js` CRUD (`syncToFirebase`, `syncHealFieldsToFirebase`, `_writeSeats`, `syncRosterRemovalToFirebase`, `syncTeacherFieldsToFirebase`, `syncMembershipToFirebase`, `deleteFromFirebase`); Students-tab roster/member strips |
| `roleRotationHistory` | Students-tab claim lookup; `team-manager.js` (`stripMemberFromTeamCloud`, `deleteFromFirebase`) | current-week claim release; team-manager claim writes |
| `sessions` | grading join (scoped `teacherUid`); dashboard groups listener (`dashboard.js`); exports | — student-written |
| `events` | grading `writing_submission` + auto-grade validation events; dashboard feed (`dashboard.js`); attention-queue last-hour cache; exports | `condition_assigned` log |
| `gradingDecisions/{eventId}` | grading decision join, scoped `teacherUid` (`mcLoadPendingSubmissions`) | team-grade batch (`gradeTeamReport`) |
| `pendingSubmissions`, `teamDrafts` | attention-queue team-scoped listeners | — student-written |
| `help-requests` | attention-queue by classCode | resolve = delete |
| `client_errors` | attention-queue session-window listener, scoped `teacherUid` | — |
| `hints`, `nudges`, `interventions` | — student-read channels (`app.js` `hints` / `nudges` / `interventions` listeners) | dashboard messaging (`dashboard.js`) and scaffolding; attention-queue hints (`writeHintDoc`), nudges, scaffolding |
| `customScenarios/{uid}__{id}` | editor load, hub overlay, dashboard scenario labels | editor save / reset, story publish, scene-builder wiring |
| `customScenes/{cs__uid__…}` | scene-builder load/delete checks | scene save, delete, legacy retire |
| `subjects/{id}` | SubjectsRegistry load | save, delete |
| `paperProgress/{uid}__{specId}` | paper-grading load (legacy adopt); export (`fetchPaperProgress`: all for an admin, else owner-scoped) | `mcPpSave` transaction |
| `observer_codes/{uid}__{classId}__{teamId}__W#__S#` | Grading pane observer coding (`mcPpoLoad`); research export (owner-scoped) | `mcPpoSave` (whole-record `set`) |
| `questionnaires`, `paper_micro_surveys` | exports; the count before a paper student's answers are deleted (`mcPpdFind`) | — |
| `pseudonymised_ids` | exports (`fetchIdCrosswalk`); the `T###` mint census reads the retired team ids (`PseudonymisedIds.highestRetiredTeamNum`) | `team_T###` at mint (`PseudonymisedIds.mintTeamId`); its `retired` mark (`PseudonymisedIds.retireTeamId`, from `TeamManager.deleteTeam` and `stripMemberFromTeamCloud`) |

---

## Notes for the operator

- **Bootstrap order**: set the PIN (script or Console) → sign in at
  `/teacher-login.html` as the designated admin, whose account holds the
  `admin` claim (the "Admin claim" workflow sets it, by uid; sign out and in
  again for a fresh token) → enter the PIN, or skip it if you are the admin and no PIN exists yet → hub →
  Admin tab → set or rotate the PIN and approve colleague requests as the badge
  surfaces them.
- **Deploy `firestore.indexes.json`.** The hub, dashboard and grading depend on
  composite indexes there — notably `classSessions (teacherId, state, startTime
  desc)`, the `events (teacherUid, eventType, sessionId)` family and the LA
  dashboard's per-session `events (sessionId, timestamp desc)` pair. Missing
  indexes degrade with explicit console errors and, on the dashboard, a "Session
  unknown — reload" badge; the emulators do not enforce indexes, so
  `tests/unit/firestore-index-coverage.test.mjs` is what catches a missing one.
- **Per-teacher isolation is pervasive**: classes (`teacherClasses`), condition
  pins (`teacherConditions`), sessions (`teacherId`), research reads
  (`teacherUid`), tombstones (`deletedBy`), paper progress and custom content
  (owner-keyed doc ids) are all uid-scoped. The only deliberate admin waiver is
  the Admin-tab research export (`scopeResearchQuery`).
- **Offline honesty is a design invariant.** Every hub write that matters is
  bounded at 10 s (`hubWithTimeout` / `HUB_SAVE_TIMEOUT_MS`, `ar-app/hub.html`;
  session control writes go through `_sessionWrite`; the login
  page has its own `withWriteDeadline`) and the UI distinguishes
  rejected, unconfirmed and confirmed. No hub page enables IndexedDB persistence,
  so a queued write dies with the tab — and the timeout copy says exactly that.
  A refused class save, grade, paper grade or placement in a team names its
  reason (`hubSaveRefused`): signed out, no right, no connection, or the free
  plan's limit for the day (`resource-exhausted`), with the hour from which the
  app works again (10:00 in Greece). At that limit Firestore refuses a
  transaction but keeps a plain write waiting without a word, so a grade that
  is not answered in 10 s asks once with a transaction (`hubAtDayLimit`).
  The dashboard is the exception: `Dashboard.init` enables offline persistence
  with `synchronizeTabs`.

---

[← Architecture index](../ARCHITECTURE.md) · [Firestore data model](../DATA_MODEL.md)
