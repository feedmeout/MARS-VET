# Firestore data model

MARS-VET runs against one Firestore database (project `ar-vet`, `ar-app/firebase-config.js`
`firebaseConfig`). Apart from the [research archive](#researcharchive), there are no subcollections,
and there are no `collectionGroup()` queries anywhere in `ar-app/` or `scripts/`:
every platform collection is top-level, and cross-document
structure is carried by deterministic composite doc ids (`{teamId}__{scenarioId}__loc{N}`,
`{uid}__{classId}`, …) plus ownership stamps (`teacherUid`, `ownerUid`, `createdBy`).

`firestore.rules` has a match block for every collection below. Two collections named in
`scripts/wipe-firestore.mjs` have no match block and therefore default-deny (`messages`,
`sessionControl`). A test enforces that a collection appearing in `firestore.rules` is in
one of the wipe script's two lists — see the comment inside `PRESERVED_BY_DEFAULT`
in `scripts/wipe-firestore.mjs`.

## Actors

| Actor | Auth | Surfaces |
|---|---|---|
| Student app | Anonymous sign-in (guest / session-join paths) or email/Google credential (`ar-app/student-login.html`) | `ar-app/index.html` + `ar-app/app.js`, `ar-app/scene-viewer.html`, `ar-app/student-progress.html`, `ar-app/research-questionnaire.html`, `ar-app/paper-survey.html` |
| Teacher console | Email/password or Google, and `teachers/{uid}.activated == true` | `ar-app/hub.html`, `ar-app/teacher-dashboard/dashboard.js` + `attention-queue.js`, `ar-app/analytics/teacher-dashboard.html` |
| Admin | The designated-admin account (the one holding the `admin` custom claim that `isDesignatedAdmin()` in `firestore.rules` checks, set with `scripts/set-admin-claim.mjs`), or any teacher doc with `isAdmin: true` | hub Admin tab, LA dashboard Clear Data (the device's copy only) |
| Admin SDK (bypasses rules) | Service account | `scripts/*.mjs` (the Spark plan runs no Cloud Functions) |

`request.auth != null` is deliberately **not** a privilege boundary: every student is
signed in, most anonymously. The rules file repeats the point throughout.

## Access-control primitives

Shared helpers at the top of `firestore.rules`:

| Helper | Line | What it means |
|---|---|---|
| `isTeacher()` | 24 | a `/teachers/{uid}` doc with `activated == true` **or** `isAdmin == true` |
| `teamOwnedByCaller()` | 41 | `createdBy` is the caller; a legacy team (`createdBy` missing/null/the literal `'teacher'`) is the admin's or that of a teacher whose class list (`teacherClasses/{uid}`, first 30 classes) holds its `classId` |
| `studentIsListableBy(uid)` | 84 | student is owned by `uid`, or is unclaimed and was seen in the last 30 days (`studentSeenRecently()`) |
| `isNonAnonymousAccount()` | 101 | `sign_in_provider != 'anonymous'` |
| `isVerifiedAccount()` | 132 | a non-anonymous account whose token carries an e-mail with `email_verified == true` |
| `isExistingAdmin()` | 106 | persisted `teachers/{uid}.isAdmin == true` |
| `isDesignatedAdmin()` | 116 | the token carries the `admin` custom claim (`true`), which only the Admin SDK sets |
| `readsTeam(teamId)` | 272 | who reads a team's work: its rostered students, its staff. The student is asked first (`onRosterVerified()`, one looked-up document, the team's), because every look a rule takes counts as a read, once for each listener a phone opens |
| `strUnder(data, field, max)` | 159 | null-tolerant string cap — `data.get(f,'').size()` errors on a present-but-null field and denies the whole write |
| `ownerUidOk(data)` | 170 | the survey owner stamp: `teacherUid` absent, or a string of 1–128 characters |
| `ownsResponseOrAdmin()` | 182 | survey read: the activated teacher named in `teacherUid`, or an admin; unstamped is admin-only |
| `isValidPendingSubmission()` | 198 | the 14-field literal the Recorder writes, plus the lesson's `sessionId` |
| `isValidTeamDraft()` | 233 | key-locked draft shape incl. `retractedAt` and a key-locked `teamMetrics` |
| `isValidTeamDecision()` | 277 | key-locked decision shape (validates the merged result) |

Per-collection validators are defined further down the same file:
`isValidQuestionnaire()`, `isOpaqueToken(v)`,
`pseudonymMapValueIsOpaque()`.

No admin address appears anywhere, the rules included: the hub and the teacher
login ask the rules (`window.MARSVET_isDesignatedAdmin` in
`ar-app/firebase-config.js`, a server read of `researchArchive`, which only
`isDesignatedAdmin()` may read, made only for a token carrying the claim).

## Erasure as a cross-cutting concern

The GDPR processor is `scripts/process-deletion-requests.mjs`, run daily by
`.github/workflows/erasure-processor.yml`. Erasure is soft-delete plus a grace window
(`GRACE_DAYS`, env `ERASURE_GRACE_DAYS`, default 7).

Phase 1 tags matching docs `_erasurePending: true`, `_erasureRequestId: <deletionRequests
doc id>`, `_erasureMarkedAt: <serverTimestamp>`. After the window, `purgeExpired`
calls `markRequest` again under the same request id to include late arrivals, then
`purgeByRequestId` hard-deletes tagged documents. Readers filter tagged docs through `ar-app/analytics/erasure-filter.js`
(`window.MarsErasure.keep`), loaded by `index.html`, `scene-viewer.html`,
`student-progress.html`, `hub.html`, `teacher-dashboard/index.html` and
`analytics/teacher-dashboard.html`.

The cascade (`CASCADE` in the processor) keys on the field that actually carries the
learner's pseudonym:

| Key field | Collections |
|---|---|
| `participantId` | `events`, `sessions`, `erasureHeld` |
| `pseudonym` | `consents`, `diagnosticResults`, `writingSubmissions` |
| `studentId` | `questionnaires`, `paper_micro_surveys`, `help-requests` |
| `pseudoId` | `pseudonymised_ids` |
| auth uid (doc id) | `users`, `students`, `studentIdClaims` — `UID_KEYED` |

A team's report is not tagged. `keepTeamReport` rewrites its event in place as the
team's own record, without the student (`scripts/team-record.mjs`), and keeps the
original in `erasureHeld` until the purge, so Grading and the grade file keep the
report from the mark on.

For an approved final `S###` without `authUid`, `markRequest` uses the document id
of a unique `studentIdClaims.pseudoId` match. It records that uid on the request
and audit. With no match or multiple matches it logs why and skips the uid marks.
For `P_` codes it checks `teacherUid` across the whole cascade before writing
marks, including when it repeats the scan. Mixed values return the request to
`pending` for admin review. A missing teacher counts as a separate value.
`followPaperCodes` files a request of its own for each `P_` code that the
`questionnaires.paperStudentId` of a leaving `S###` names.

Shared documents are **redacted in place at purge time**. `redactReportField`
removes the leaver's identifiers from `teamDrafts` and `pendingSubmissions`,
and `redactReportEvents` replaces their code with `erased` in the
`data.recorderStudentId` of `events` logged on a teammate's device.
Other redactors include `redactTeamMembership` (`teams`), `redactPaperProgress`
(`paperProgress`), `redactRoleRotation` (`roleRotationHistory`),
`redactTeamShares` (`teamShares`) and `scrubDeletedStudentTombstone` for the
name and e-mail on a `deletedStudents` doc. Roster-only e-mails stay.
`redactTeamMembership` also hands a team's `captainId` on, by the rule a teacher's
removal of the student follows, and retires the team's `T###` in `pseudonymised_ids`.

After the purge the erasure's own records stop linking the pseudonym to the account.
The request drops `pseudonym` and `authUid` as it is marked `done`; `erasureAudit` keeps
them `KEEP_PAIR_DAYS` (env `ERASURE_KEEP_PAIR_DAYS`, default 35) after `purgedAt`,
because the backups re-apply a finished erasure by them, and the daily purge run then
drops them too (`unlinkFinishedErasures`). Both records keep the request id, the dates,
the counts, the phase or status and `namedAccount`, which shows the erasure was done.

The backups (`scripts/backup-firestore.mjs`, kept on the owner's computer) keep erased
data until the erasures are re-applied to them: every backup run does that, and
`--apply-erasures` does only that, to be run after each completed erasure (the erasure
workflow's run summary says when; docs/DEPLOY.md, "Monthly backup"). In a backup the
erased learner's `captainId` becomes `null` and the erasure records lose the pair.
`eraseRecord` in `scripts/backup-lib.mjs` applies the same report redactions. What was
answered under a `P_` code after its purge is kept: the same name can be typed again.

On the device, `ConsentManager.revokeConsent` and `handleRevokeConsent` in
`ar-app/app.js` clear local data and Firestore's offline cache only after each
request is confirmed or saved in `marsvet-erasure-queue`. Otherwise they preserve
the ids and ask the student to retry with a connection.

**Outside per-pupil erasure, by decision** are the team's joint work in `teamDrafts`,
`pendingSubmissions` and `teamDecisions` and the research archive (`researchArchive`).
Teammates keep the text. The team id is retired and never reused.
The archive holds the records of a finished study
keyed by study codes, not platform users.

## App Check

Wiring exists (`MARSVET_initAppCheck`, `ar-app/firebase-config.js`). The site key was
restored on 2026-11-19 (`window.APP_CHECK_SITE_KEY`, with the same value kept beside it as
`APP_CHECK_SITE_KEY_PARKED` for a one-line rollback), so pages mint tokens, but nothing is
enforced yet (docs/APPCHECK.md). The cross-team surface it was once named as the fix for
(`pendingSubmissions`, `teamDrafts`, `teamDecisions`) is closed by rule now: those
collections check the caller's token e-mail against the team's teacher-written roster
(`onTeamRoster`). What App Check is still the answer for: the kiosk surveys and help
requests that any anonymous session can create, and a signed-in student forging rows into
their own teacher's stream. See `docs/APPCHECK.md`.

## Composite indexes

`firestore.indexes.json` carries 31 indexes and no field overrides. `sessions` and
`events` are dominated by `teacherUid + …` combinations matching the owner-scoped
dashboard queries; `tests/unit/firestore-index-coverage.test.mjs` lists every
ordered, ranged or array-contains query in `ar-app/` with the index serving it,
and fails on one that has none (the emulators do not enforce indexes, so nothing
else would). Five are load-bearing elsewhere:

| Collection | Fields | Serves |
|---|---|---|
| `classSessions` | `teacherId` ASC, `state` ASC, `startTime` DESC | the hub's prior-active sweep |
| `deletionRequests` | `status` ASC, `purgeAfter` ASC | the purge query `where('status','==','marked').where('purgeAfter','<=',now)` |
| `students` | `teacherUids` ASC, `lastSeen` ASC | the hub's unclaimed-students query `where('teacherUids','==',[]).where('lastSeen','>=',since)` |
| `client_errors` | `teacherUid` ASC, `timestamp` ASC | the attention rail's error feed `where('teacherUid','==',uid).where('timestamp','>=',sessionStart)` |
| `teachers` | `verified` ASC, `requestedAt` DESC | none: the query that used it has been removed |

The `teachers` index is dead in practice: nothing writes or reads `verified`/`requestedAt`
any more. The live activation fields are `activated` / `activationRequested*`.

## Identity

### users

- **Path**: `users/{userId}` — doc id = Auth uid.
- **Writers**: none. The profile writers in `ar-app/analytics/firebase-service.js`
  had no caller and have been removed. Empty in practice, as the rules comment states.
- **Readers**: none.
- **Erasure**: `UID_KEYED` — tagged/purged by uid if a doc ever exists.
- **Rules**: `get` for `isTeacher()` or the owner; **no `list`** (deliberately dropped);
  `write` owner-only.

| Field | Type | Written by |
|---|---|---|
| *(none written)* | | |

### teachers

The privilege anchor of the whole rules file.

- **Path**: `teachers/{teacherId}` — doc id = Auth uid.
- **Writers**: `ar-app/teacher-login.html` — registration writes no profile (it sends
  the e-mail confirmation link; the access request below makes the profile); Google
  sign-in `set({name, email, uid, createdAt}, {merge:true})`; designated-admin self-activation `set({...userData, activated:true,
  activatedAt, role:'teacher'}, {merge:true})` (passes rules only for
  `isDesignatedAdmin()`); PIN-passed activation request `set({...userData,
  activationRequested:true, activationRequestedAt, role:'teacher'}, {merge:true})` —
  which deliberately never writes `activated:false`, so a network blip cannot
  de-activate a real account. `ar-app/hub.html` Admin tab issues four
  `teachers/{id}.update()` calls: approve (`approveTeacher`), revoke (`revokeTeacher`), make-admin
  (`makeAdmin`), dismiss request (`dismissPendingTeacher`). At a confirmed teacher's start the hub gate
  (`gateEnsureTeacherPseudonym`) merge-sets `pseudonymousTeacherId` on the teacher's
  own doc once a TCH# is reserved (below). The header's School button
  (`hubEditSchool`) merge-sets `{school, pseudonymousSchoolId}` on the teacher's own
  doc — the SCH# from `PseudonymisedIds.ensureSchoolId`, or a field delete when none
  could be reserved, which the same gate retries at the next start; an empty entry
  deletes both.
- **Readers**: teacher-login (own doc, plus an `onSnapshot` on it while awaiting
  approval); the hub gate and its admin rosters (`where('activated','==',true)`,
  `loadTeacherList()` in hub.html; `where('activationRequested','==',true)`);
  `ar-app/index.html` and `ar-app/student-login.html` self-checks that route a
  signed-in teacher away from the student app; `teacher-dashboard/dashboard.js`;
  `analytics/research-analytics-export.js` (whole-collection read — admin-only under
  current rules).
- **Rules**: `get` self-or-admin; `list` admin-only; self-writes may never raise
  `isAdmin` or `activated` (with per-clause admin escape hatches, and an already-
  activated doc may keep the flag on idempotent rewrites), and must pass
  `teacherProfileFieldsOk()` — `school` a string of at most 120 characters,
  `pseudonymousSchoolId` matching `^SCH[0-9]{1,2}$`, `pseudonymousTeacherId` matching
  `^TCH[0-9]{1,2}$`, each when present; a second `update` rule lets
  `isExistingAdmin()` edit anyone. A profile is created only by a verified account
  (`isVerifiedAccount()`) and its `email` is the token's e-mail; a new access request,
  or a changed `email`, needs the same, so the admin's approval list shows the verified
  sign-in address. Other self-writes need no verification, so teachers activated
  before the check keep working.

| Field | Type | Meaning |
|---|---|---|
| `name`, `email`, `uid` | string | display name, account email, uid mirror |
| `activated` | bool | **the trust bit** — only an admin may set it true |
| `activatedAt` | server timestamp | approval time |
| `activationRequested` | bool | PIN entered, awaiting approval |
| `activationRequestedAt` | server timestamp | request time |
| `role` | `'teacher'` | label |
| `isAdmin` | bool | admin flag; self-grant blocked by rules |
| `createdAt` | server timestamp | registration |
| `pseudonymousTeacherId` | `TCH#` string | the teacher's research pseudonym, reserved at the first hub start (`PseudonymisedIds.ensureTeacherId`; again when the registry no longer holds the number a browser remembers, as after a wipe) and stamped here so every device of the teacher, and an admin export of the teacher's rows, reads the same id; `analysis_main.teacher_id` and the teachers export's `teacher_id` |
| `school` | string ≤ 120 | the school as the teacher typed it on her hub profile. Readable only by the teacher and admins; never exported |
| `pseudonymousSchoolId` | `SCH#` string | the school's research pseudonym (`PseudonymisedIds.ensureSchoolId`: the same number for the same school name, folded for case, accents and punctuation, on every device); `analysis_main.school_id`, the teachers export's `school_id` and the schools export |

### students

The one collection holding minors' real PII (name + email), which drives its special
handling.

- **Path**: `students/{studentId}` — doc id = Auth uid.
- **Writers** (the student's own device): `ar-app/student-login.html` registration
  `set({name, email, uid, createdAt, role:'student'}, {merge:true})`; Google sign-in
  `set({email, uid, role:'student', createdAt, name?}, {merge:true})`; every
  non-anonymous auth resolution upserts `{email, uid, role:'student', lastSeen, name?}`
  and seeds `teacherUids: []` **only when the field is absent** — that
  seed is what makes the hub's unclaimed-students query match. `lastSeen` may only be
  the server's clock (or kept), since it decides how long an unclaimed student stays
  listable.
  `ar-app/js/session-join.js` `_stampOwningTeacher` merges
  `teacherUids: arrayUnion(teacherUid)` at class join. Teacher-side delete:
  the hub Students tab batches `delete(students/{uid})` with the tombstone write.
- **Readers**: the hub's two-query pattern —
  `where('teacherUids','array-contains', uid)` and `where('teacherUids','==',[])
  .where('lastSeen','>=', <14 days ago>)` (`ar-app/hub.html` `_queries()`; the second
  needs the `students` composite index in `firestore.indexes.json`); `analytics/research-analytics-export.js`;
  self-reads on the login page.
- **Rules**: `get` self, admin, or a teacher on the same terms as delete; `list`
  `isTeacher() && studentIsListableBy(uid)`.
  The list predicate reads `teacherUids` **directly** rather than through
  `.get(field, default)`, so a doc without the field is invisible; both idioms are
  emulator-proven, per the long comment in `firestore.rules`. `create, update` self,
  **and** no `deletedStudents/{uid}` tombstone (blocks resurrection after removal),
  **and** an e-mail or Google account whose token e-mail is the stored `email`, with
  `uid`/`role` pinned, `name` capped and `teacherUids` a list (an anonymous script could
  plant a fake student in every teacher's unclaimed list); self-`delete` as before;
  teacher `delete` only for an owned student or an unclaimed one seen in the last 30
  days (admin: any), scoped to delete so a teacher cannot rewrite a student's PII.

| Field | Type | Meaning |
|---|---|---|
| `name` | string | real name (omitted when unknown so a merge cannot blank it) |
| `email` | string | real email |
| `uid` | string | auth uid |
| `role` | `'student'` | label |
| `createdAt` | server timestamp | registration |
| `lastSeen` | server timestamp | refreshed on every auth resolution |
| `teacherUids` | array of uid | owning teachers; `[]` = unclaimed |

### deletedStudents

Client-side substitute for an Admin-SDK account delete (Cloud Functions are not deployed).

- **Path**: `deletedStudents/{studentId}` — doc id = the removed student's Auth uid.
- **Writers**: hub Students-tab Remove — `batch.set({uid, email, name, deletedAt,
  deletedBy}, {merge:true})` alongside the `students/{uid}` delete; admin Purge —
  `set({purged:true, name: FieldValue.delete(), email: FieldValue.delete(), purgedAt,
  purgedBy}, {merge:true})`; Restore = `delete()`. The erasure processor scrubs
  `name`/`email` but keeps the tombstone (`scrubDeletedStudentTombstone`).
- **Readers**: the student's own client checks its tombstone at login and app entry and
  signs out (`ar-app/student-login.html`, `ar-app/index.html`); the hub Removed tab
  subscribes `where('deletedBy','==', myUid)`; `scripts/purge-auth-accounts.mjs` reads
  the whole collection to bulk-delete the matching Firebase **Auth** users by doc-id uid.
- **Rules**: `get` self-or-teacher (that is how a student's client learns it was
  removed); `list` `isTeacher() && resource.data.get('deletedBy','') == uid` — tombstones
  carry names and emails, so the list is scoped to the removing teacher;
  `create, update` a teacher, never on a uid that has a `teachers` doc (the purge script
  deletes the Auth account behind every tombstone), and only for an owned student or an
  unclaimed one seen in the last 30 days, read from the `students` doc before the batch
  deletes it; once that doc is
  gone, only the original remover re-writes the tombstone (update because re-removal via
  merge-set is an idempotent update); `delete` (Restore) the remover or an admin.

| Field | Type | Meaning |
|---|---|---|
| `uid` | string | removed account uid |
| `email`, `name` | string \| deleted | scrubbed on purge or erasure |
| `deletedAt` | server timestamp | removal time |
| `deletedBy` | string | removing teacher's uid — the list scope key |
| `purged` | bool | admin permanently deleted; hides the row from the Removed tab |
| `purgedAt`, `purgedBy` | timestamp, string | purge audit |

## Telemetry

### sessions

- **Path**: `sessions/{sessionId}` — doc id from `generateSessionId()`,
  `'sess_' + Date.now() + '_' + random` (`ar-app/analytics/la-module.js`). A
  different namespace from `classSessions`' `session_<ms>` ids.
- **Writers**: the student app only. `la-module.js` `startSession()` builds `sessionData`
  and persists immediately. A heartbeat looks once a minute, and every `cases_*`
  event looks too: they re-save via `_persistSessionDoc()` only when the document
  would say something new, or as a keepalive after five minutes. That stamps
  `lastActivityAt` and `_liveProgressFields()`. `endSession()` stamps `endTime` and
  re-saves. The write itself is `FirebaseService.saveSession` —
  `set(..., {merge:true})` adding `teacherUid` (resolved from the class-session link
  only when the session has no such field; a null of the session start stays),
  `userId` and `savedAt` (`ar-app/analytics/firebase-service.js`).
  `ar-app/js/condition-system.js` merges `{condition, conditionSetAt, conditionSetBy, userId}`
  onto the same doc (`syncConditionToFirebase`). Guest mode and DNT block all of it (`_isWriteBlocked`).
- **Readers**: teacher surfaces only — hub grading and research CSV,
  `teacher-dashboard/dashboard.js`, and `analytics/data-export.js`.
- **Erasure**: cascade key `participantId`, through the Admin SDK processor. No client
  deletes a session, admins included (the LA dashboard's Clear Data clears the
  device's copy only).
- **Rules**: `read` only for an activated teacher matching `teacherUid` or an admin, so a
  non-admin list query **must** filter by `teacherUid` and legacy/unstamped docs are
  admin-only; `create` a signed-in caller (anonymous included) with
  `isValidSession()` (the key list below, field sizes) and `userId` the writer's own (a
  write refused before sign-in is queued and replayed); `update` the same shape, with
  `sessionId`, `startTime`, `userId` and `teacherUid` write-once, `participantId`
  changing only from a provisional id to its `S###`, and `condition`, once it names an
  arm, only to the arm of the session's team (`sessionArmKept`); **no `delete` rule**,
  admins included.

| Field | Type | Meaning |
|---|---|---|
| `sessionId` | string `sess_*` | doc id mirror |
| `participantId` | string `S###` (or provisional `S###-xxxx`) | student pseudonym — the erasure key |
| `startTime` / `endTime` | ISO string / ISO \| null | bounds; a resume keeps the original start |
| `teamName`, `role` | string | team display name; the role held when the session started or was last resumed |
| `scenarioId`, `specialization` | string | scenario and track. The research exports derive `scenario_kind` from the id at export time: `extension` for a library extension scenario (`<track>-x<n>`), `sequence` otherwise; nothing is stored |
| `classCode`, `className` | string \| null | live-class link, from `marsvet-active-class-session` |
| `teamId`, `classId` | string \| null | from the `marsvet-team` blob (T###/C##) |
| `teacherUid` | string \| null | **ownership stamp**; scopes every teacher read |
| `condition` | string | `AR_ASYMMETRIC` \| `AR_SYMMETRIC` \| `PAPER_*` \| `AR_ASYMMETRIC_SCAFFOLDED` \| `AR_ASYMMETRIC_UNSCAFFOLDED` \| `'not_assigned'` |
| `conditionSetAt`, `conditionSetBy` | string | condition provenance |
| `device` | map | `getDeviceInfo()` snapshot |
| `weekNumber` | number \| null | repeated-measures factor, from the class-week key — for a library extension run too, which the exports tell apart by `scenario_kind` |
| `scaffoldingLevelPerSession` | null | placeholder; its tracker method has no caller |
| `cefrLevelPerSession` | string \| null | the class's CEFR level at session start (`A1`–`B2`; B1 when the class sets none), from `marsvet-class-cefr-level`; `cefr_level_per_session` logs it |
| `scaffoldingIntensityDelivered` | array | scaffolding actually shown, the latest 300 entries; each is also a `scaffolding_intensity_delivered` event |
| `lastActivityAt` | ISO string | heartbeat freshness, up to about six minutes old in a live session |
| `currentLocationIndex`, `progressPercentage` | number | live progress for the dashboard |
| `collaborationMetrics` | map | `{interdependenceScore, infoSharingEvents, interdependenceComponents?}` |
| `_truncated` | `true`, optional | the device's storage was full and events not yet sent were dropped from its copy (event `storage_truncated`) |
| `userId` | string | auth uid of the first writer |
| `savedAt` | server timestamp | last save |
| `teamRecord` | `true`, optional | not a visit: the team's session for a report whose student had their data erased (`teamrecord_<hash>`). It has the team, class and scenario fields and the lesson's hour, and no `participantId`; written by the erasure processor |

### classSessions

The teacher-side live lesson: class code, scenario, shared clock, lock state.

- **Path**: `classSessions/{sessionId}` — doc id = `'session_' + liveStartTimeMs`
  (`ar-app/hub.html` `startClassSession`; `teacher-dashboard/dashboard.js`
  `startNewSession` mirrors it as `'session_' + startMs`).
- **Writers** (teacher only): the hub's `startClassSession` writes the full doc
  (`teacherEmail` was deliberately removed); a prior-active sweep scoped
  `where('teacherId','==',uid)` then per-doc `update({state:'ended',
  endedReason:'superseded'})`; lock `update({state:'locked', lockedAt, pausedCount: FieldValue.increment(1)})`; unlock
  `update({state:'active', lockedAt: FieldValue.delete(), pauses})` (`AppState.changeLesson` adds
  the pause that ends); end `update({state:'ended',
  endTime})`; a class-deleted end adds `endedReason:'class-deleted'`; class rename
  updates `className`. The revision-marker path
  only deletes `revision_*` docs. `dashboard.js` writes the same shapes;
  `teacher-dashboard/attention-queue.js` updates lock state too.
- **Readers**: students — `ar-app/js/session-join.js` `join()` queries
  `where('classCode','==', 'MARS-XXXX')` (retired typed-code path, no caller
  in the app); `ar-app/app.js` `_subscribeLiveSession()`
  subscribes the live-session gate (the sandbox path matches
  `className == 'Default Class'`); `ar-app/js/session-lock.js` `setupSessionListener()` follows the
  joined doc for lock state. Teachers — a hub `onSnapshot` on the session doc and a
  per-class `where('className','==', selected)` listing; `dashboard.js`.
- **Rules**: `read` any signed-in account; `create` teacher **and**
  `request.resource.data.teacherId == uid`; `update`/`delete` owner-scoped with a legacy
  null-`teacherId` escape and a no-reassignment guard.

| Field | Type | Meaning |
|---|---|---|
| `sessionId` | string `session_<ms>` | doc id mirror |
| `classCode` | string `MARS-XXXX` | the join code the teacher projects |
| `className` | string | raw class name |
| `classId` | string `C##` \| null | pseudonymised classroom id (C00 = Default Class sandbox) — the student's subscribe key |
| `readyOnly` | optional boolean | A study lesson uses the original story. The class link carries this flag so the viewer can select the original before the team loads. |
| `scenarioId` | string | scenario chosen: the week's, or a library extension scenario (`tourism-x1`, `hvac-refrigeration-x1`, outside the six-week sequence) the teacher picked |
| `teacherId` | string uid \| `'unknown'` | owner; rules bind writes to it. Students copy it out as `teacherUid`, treating `'unknown'` as null |
| `startTime` | ISO string | start |
| `liveStartTimeMs` | number | **the shared clock** every device counts down from |
| `durationMs` / `autoLockAfterMinutes` | number | timer (default 45 min) |
| `week` | number 0–6, optional | the class week on the server at Start: the week whose roles the lesson has (`app.js` `_roleWeek`); absent when the server did not answer |
| `endTime` | ISO \| null | set on End |
| `state` | `'active'` \| `'locked'` \| `'ended'` (also `'revision'` in the disabled path) | lifecycle |
| `lockedAt` | ISO string | set on Lock, deleted on Unlock |
| `pausedCount` | number | the lesson's Locks, counted (absent before the first); a team answer confirmed by a device that had not seen every one is not sent (seam `DECISION-ONE-ANSWER`) |
| `pauses` | array of `{from, to}` (ISO strings) | the lesson's pauses that are over, one added by each Unlock (the time of its Lock and its own); the "Needs attention" rail takes them off a team's silent minutes, also after a reload |
| `endedReason` | string | `'superseded'`, `'class-deleted'`, `'superseded-by-other-class'` |
| `submissions` | array | initialised `[]` (hub.html `startClassSession`, dashboard.js `startNewSession`); no writer that appends to it was found |

### events

Immutable, append-only research log.

- **Path**: `events/{eventId}` — the event's own id (`'evt_' + ts + '_' + random`),
  which the payload carries too, so an event that is sent twice is one document.
  (Versions of the app before January 2027 stored it under an auto-id, and the hub's
  `condition_assigned` still has one; readers therefore dedupe on the field.)
- **Writers**: `la-module.js` `logEvent()` → `FirebaseService.saveEvent` /
  `saveEventsBatch`, which strip the local `_synced` flag and stamp `teacherUid`
  (fallback), `userId` and `savedAt`. A localStorage replay re-sends the events that are
  not marked `_synced` on the next load. One teacher-side writer: the hub logs
  `condition_assigned` events `{eventType, className, condition, assignedBy: <teacher
  uid — the same value as teacherUid>, teacherUid, userId, timestamp}` (a server time,
  and none of the other fields below), the same doc whether
  the arm is assigned on the class's Settings tab (`mcSettingsAssignCondition`) or in
  the New class dialog (`mcV2SubmitCreateClass`). Events written by
  older hub builds carry the teacher's email in `assignedBy`; whether to scrub them
  from exports is an open decision.
- **Readers**: teacher surfaces — hub grading/export, `attention-queue.js`'s last-hour
  listener (`where('teacherUid','==',uid).where('timestamp','>=',…)`),
  `dashboard.js`, `analytics/data-export.js`.
- **Erasure**: cascade key `participantId`.
- **Rules**: `read` by the activated teacher matching `teacherUid` or an admin.
  `create` requires a signed-in caller and
  `isValidEvent()`: at most 24 keys, an `eventType` of `[A-Za-z0-9_.:-]` (no markup: the
  dashboard renders it), capped ids, `timestamp` an ISO string or a server timestamp,
  `data` a map within the size limits of `eventDataOk()`, `userId` the writer's own. It
  enumerates no key set, so a new field
  still writes, and it reads no other document (events are the highest-volume write on
  a Spark-plan quota). **No `delete` rule, and an `update` for one case only**: the same
  event once more, from the account that sent it, with nothing changed but `savedAt`,
  which must be the server's time. A phone sends an event again when the answer to the
  first write did not reach it. So the stream is append-only for every client, admins
  included: it can be audited and replayed, and the stamps are tamper-proof. The right to erasure
  removes events through the Admin SDK processor, which rules do not govern. (An
  admin delete backed the LA dashboard's Clear Data until the stream became
  append-only; Clear Data now clears the dashboard's copy on the device.)

| Field | Type | Meaning |
|---|---|---|
| `eventId` | string `evt_*` | client-minted id, and the id of the document |
| `sessionId` | string `sess_*` | joins to `sessions` |
| `participantId` | string `S###` | pseudonym — erasure key |
| `teacherUid` | string \| null | ownership stamp, frozen at session start |
| `classSessionId` | string `session_<ms>` \| null | joins to `classSessions` — a different id namespace, stamped deliberately |
| `teamId` | string \| null | team stamp; feeds the attention queue |
| `eventType` | string | e.g. `writing_submission`, `condition_assigned` (a teacher's event as above; a student device logs one of the same name, with its fields in `data`), `cases_*`, `late_submission_attempt`, `writing_submission_undone_by_team`, `draft_publish_failed` |
| `timestamp` | ISO string | client time |
| `data` | map | event-type-specific payload; for `writing_submission` it includes the full response text |
| `userId` | string | auth uid at save |
| `savedAt` | server timestamp | ingest time |
| `teamRecord` | `true`, optional | the team's own record of a report whose student had their data erased: no `participantId` and no `userId`, `sessionId` is the team's `teamrecord_<hash>` (written by the erasure processor) |

### conditions

- **Path**: `conditions/{conditionId}` — auto-id.
- **Writer**: `ar-app/js/condition-system.js` `syncConditionToFirebase` writes
  the whole local condition blob as an audit trail. It runs on the **student** device
  when `setCondition` fires.
- **Readers**: none in the client tree. Querying is the researcher's, from teacher
  context.
- **Rules**: `read` teacher-only — the docs pair team *names* with study arms, i.e. the
  allocation schedule; `create` a signed-in caller, a `condition` of `[A-Za-z_]`, capped
  strings. `syncConditionToFirebase` signs in through `FirebaseService.ensureAuth` first,
  and records nothing in guest mode.

| Field | Type | Meaning |
|---|---|---|
| `condition` | string | `AR_ASYMMETRIC` \| `AR_SYMMETRIC` \| `PAPER_ASYMMETRIC` \| `PAPER_SYMMETRIC` \| `AR_ASYMMETRIC_SCAFFOLDED` \| `AR_ASYMMETRIC_UNSCAFFOLDED` |
| `setAt` | ISO string | when assigned |
| `teamName` | string | team display name |
| `setBy` | string | default `'teacher'` |
| `sessionId` | string \| null | LA session at assignment |
| `timestamp` | server timestamp | write time |
| *(spread)* | — | any extra metadata the caller passed |

### interventions

- **Path**: `interventions/{id}` — auto-id.
- **Writers** (teacher dashboards only): `teacher-dashboard/dashboard.js` `_writeScaffolding()` and
  `attention-queue.js` `handleAction()` — `{teamId, kind: 'scaffolding-bump' |
  'scaffolding-reset', delta: 1|0, createdAt: ISO}`. The bump (full support for the
  current lesson) comes from the dashboard's HIGH button and from the idle-writer card's
  "Add scaffolding" (`add-scaffolding`); the reset comes from the dashboard's LOW button.
  "Lower" means reset to the assigned level, never below the experimental one.
- **Readers**: the student app subscribes `where('teamId','==', this.teamId)` and
  applies or clears the scaffolding bump (`ar-app/app.js` `_initTeacherInterventionsListener()`, replayed in teacher
  order via `_orderInterventions`); `analytics/data-export.js` exports them.
- **Rules**: `read: if true` — the student device may be unauthenticated on the AR
  surface and the docs are PII-free; `create` teacher-only. No update or delete rule,
  so both default-deny.

## Team collaboration state

### pendingSubmissions

The transactional 30 s team-undo window.

- **Path**: `pendingSubmissions/{teamId}__{scenarioId}__loc{N}` —
  `_pendingDocIdFor` (`ar-app/js/session-lock.js`), so resubmits are idempotent.
- **Writers** (student devices, possibly anonymous): Recorder confirm →
  `writePendingSubmission` does a full `.set()` of the exact 14-field shape, plus the
  running lesson's `sessionId`, and refuses
  when consent is withdrawn; any teammate's Undo → a transactional **delete**
  (`undoSubmission`, which refuses a non-`pending` doc); the first device past the
  deadline → a commit transaction `update({status:'final', finalizedAt:
  serverTimestamp, finalizedBy: <that device's studentId>})` (`commitSubmission`), also
  run as recovery for stale pending docs on the initial listener snapshot. A device
  whose student has withdrawn or declined runs no commit.
- **Readers**: every teammate via `where('teamId','==',ctx.teamId).onSnapshot`
  (`initPendingSubmissionsListener`), driving the undo strip and final markers.
- **Erasure** keeps the document and text. At purge `redactReportField` removes
  `recorderStudentId` and, via `redactFinalizedBy`, `finalizedBy` independently
  when the field matches the leaver's pseudonym or uid.
- **Rules**: TEAM-SCOPED — every read and write needs the caller's token e-mail on the
  team's teacher-written roster (`onTeamRoster`; a teamId with no `/teams` doc is a
  legacy channel any signed-in person may use), and the data's `teamId` must be the doc
  id's. Teachers read; a `get` checks the id's team, a `list` must filter by `teamId`.
  `create` must satisfy `isValidPendingSubmission()` **and**
  `status == 'pending'`, and a report that names its lesson must come from the role in
  that lesson's seat record for the station, or from the Recorder while the station has no
  report of a teammate's (`currentReportWriter()`): a send queued before a handover is
  taken, and cannot replace the new writer's; `update` is either a full valid re-submit while the current doc
  is **not** `final` (a finalised report can never be rewritten) or a control flip whose
  diff `hasOnly(['status','finalizedAt','finalizedBy'])` **and lands on** `'final'`;
  `delete` only while the stored `status` is not `'final'` (or the doc does not exist) —
  the undo path stays open, and delete-then-recreate cannot rewrite a finalised report.

| Field | Type | Meaning |
|---|---|---|
| `teamId` | string | team channel (rules cap 256) |
| `recorderStudentId` | string \| null \| deleted | submitter's id, removed at purge |
| `submittedByRole` | string \| null | which **role** pressed Submit (lower-cased, ≤ 40 chars); `recorder` where one student holds the Recorder and the Critic |
| `sessionId` | string, optional | the running lesson (`classSessions` id) |
| `scenarioId` | string | scenario |
| `locationIndex` | number | station index |
| `responseText` | string | full rendered report (rules cap 50 000) |
| `userText` | string | student-typed content only, no template prose |
| `wordCount`, `timeSpentSec` | number | word count, writing time |
| `vocabUsed` | array | vocabulary hits |
| `recordedAt` | server timestamp | submit time; the deadline derives from it when present |
| `pendingUntilMs` | number | client-computed undo deadline (now + 30 000) |
| `status` | `'pending'` \| `'final'` | lifecycle |
| `version` | number `1` | shape version |
| `finalizedAt`, `finalizedBy` | server timestamp, string | commit stamps. The finalizer's id can be redacted. |

### teamDrafts

- **Erasure** keeps the draft or submitted text. At purge `redactReportField`
  removes only `writerUid` where it matches the account uid.
- **Path**: `teamDrafts/{channel}__{scenarioId}__loc{N}`, where `channel` =
  `marsvetTeamChannelKey(teamId, teamCode)` → the teamId, else `'code_' + CODE`, else
  `'noteam'` (`ar-app/app.js` `marsvetTeamChannelKey`; id built in `_teamDraftIdFor`).
- **Writers** (student devices): the Recorder's live typing → debounced `.set({teamId,
  scenarioId, locationIndex, text, role:'recorder', updatedAt, sessionId?, fields?,
  checks?, fieldCount?, checkCount?})` (`_publishDraft`; `fields`/`checks` mirror the
  structured template per input). On a successful submit the acting writer overwrites
  with the finalized shape adding `submitted:true, wordCount, integrationScore,
  submittedByRole, submittedAt, teamMetrics?` (`_syncTeamSubmission`) and keeping the
  template's `fields`/`checks`, so another device can go on with the report. An in-window Undo
  merges `{submitted:false, wordCount:0, retractedAt, updatedAt}`
  (`_retractTeamSubmission`), in a transaction and only while the doc still holds the
  report that was taken back (its `submittedAt` within 10 s of the pending doc's
  `version`): a phone that hears of the Undo late leaves a later hand-in as it stands.
- **Readers**: teammates' read-only mirrored form via an `onSnapshot` on the same doc;
  completion truth (`_fetchTeamCompletionTruth` reads each location's doc);
  `ar-app/js/leaderboard-system.js` synthesises evidence from
  `where('teamId','==',channel)`; `student-progress.html` through leaderboard-system.
- **Rules**: reads TEAM-SCOPED like `pendingSubmissions` (`get` by the id's team, `list`
  filtered by `teamId`; teachers read); `create, update` must satisfy
  `isValidTeamDraft()` (key-locked to the fields above including `retractedAt`, size
  caps, and a key-locked `teamMetrics`), come from a signed-in e-mail/Google account,
  and carry the doc id's `teamId` — but read no roster: the draft is sent 2.5 s after
  each pause in typing (at least every 10 s while typing goes on), and on the Spark plan every rules read counts against quota. A
  non-member who knows a team's id could still overwrite its live draft (the submitted
  report is in `pendingSubmissions`, roster-checked). `delete` teacher-only.

### teamDecisions

- **Path**: `teamDecisions/{teamId}__{scenarioId}__{decisionId}` — `_teamDecisionDocId`
  (`ar-app/js/decision-system.js`). **No location segment**; readers query
  `where('teamId', …)` rather than reconstructing the id.
- **Writers** (student devices): a teammate's advisory pick → `set({teamId, scenarioId,
  locationIndex, decisionId, suggestions: {<role>: optionId}, updatedAt}, {merge:true})`
  (`_publishSuggestion`); whoever holds the Recorder's seat (the Recorder, or the
  teammate the seat passed to, see teamSeats) writes the official answer →
  `set({...ids, optionId, submittedByRole, updatedAt}, {merge:true})` in a
  transaction that keeps an answer already there (`_claimOfficialAnswer`). The
  same transaction reads the running lesson's `classSessions` doc (while its
  clock runs) and the student's role claim (`marsvet-role-claim`): a locked or
  ended lesson, or a role the claim no longer gives the student, sends nothing.
  An answer already there is the team's: the device shows it and logs no
  `decision_made`. A failed or refused commit is followed by a read of the doc,
  and while the record cannot be reached the answer waits and is tried again;
  `decision_made` is logged once the record takes it, with its measures as of
  the Confirm (seam `DECISION-ONE-ANSWER`). The answer carries the lesson's
  pauses the device had seen (`pausedCount`); one it missed sends nothing. A
  waiting answer is kept in `marsvet-pending-team-answer` from the Confirm and,
  after a reload, sent by the AR page under the same checks in the same running
  lesson, and the page says so. With two tabs open on it, one of them logs it
  (`marsvet-answer-logged`: the Confirm that a second tab has logged). A lesson that stops (Lock or End) drops it, and
  any page drops one from a lesson that is not running. Without the record (solo practice, no database)
  the answer is set as before (`_publishOfficialAnswer`).
- **Readers**: teammates via an `onSnapshot` on the doc (`_subscribeTeamDecision`) — suggestions become
  vote telemetry and `optionId` mirrors the official answer; completion truth via
  `where('teamId', …).where('scenarioId', …)` in `app.js`.
- **Fields**: exactly those of the two writes above. `locationIndex` counts from 0;
  `updatedAt` is a number (ms, the device's clock): the time of the Confirm for the
  answer, then of the latest suggestion merged after it.
- **Rules**: TEAM-SCOPED reads and writes (`onTeamRoster`, the doc id's `teamId`;
  the team's teacher and an admin read too, `teamStaff`); `create, update` via `isValidTeamDecision()`, which
  validates the *merged* result so one key-lock covers both write shapes; since
  7 Dec 2026 `keepsTeamAnswer()` keeps `optionId` and `submittedByRole` as first
  written (a later merge may add suggestions, never change the answer); `delete` by
  the team's teacher or an admin.

### teamSeats

- **Path**: `teamSeats/{teamId}__{scenarioId}__{sessionId}` — `MARSVET_RecorderSeat.docId`
  (`ar-app/js/recorder-seat.js`), one per team and scenario in a lesson (seam
  `RECORDER-SEAT`). Without a lesson link the path ends at `{scenarioId}`.
  Only a device with a team id takes part, and a device whose
  student is not in the research only reads it (`watchOnly`, seam
  `RECORDER-NOT-IN-RESEARCH`): no check-in, beat or seat.
- **Fields**: `teamId`, `scenarioId`, `firstAt` (the scenario's first check-in),
  `beats` (`{<role>: <the role's last check-in>}`), `seats`
  (`{'<station>': {role, reason: 'silent'|'absent', at}}`, a station's seat once it
  has passed) and `newSeat` (the station key the last seat write added). Every time
  is the server's.
- **Writers** (student devices): a check-in, a transaction that makes the doc with
  `firstAt` when it is missing and otherwise merges `beats: {<role>:
  serverTimestamp()}` under every role the device holds, when the device opens a
  station page, the AR view or the writing page (`app.js _enterSeat`,
  `scene-viewer.html enterSeat`; a repaint of the same station within 20 s does not
  check in again); the Recorder's device also merges its beat every 40 s while the
  page is on screen. A station's seat: a transaction's `update({'seats.<n>': {role,
  reason, at: serverTimestamp()}, newSeat: '<n>'})` by the teammate's own device when
  the Recorder has not checked in for 90 s, or never checked in and `firstAt` is 90 s
  old; the device is one at that station that follows the doc (the last to stand in,
  else the Critic, then the Narrator 15 s later, then the Navigator).
- **Readers**: the writing page and the AR view follow the doc (`onSnapshot` with
  metadata; a cached snapshot or one with the device's own write pending decides
  nothing) and repaint on `recorder-seat-changed`. The Recorder's own device does so
  only while its check-ins do not hold the seat (`recorder-seat.js holds`).
- **Rules**: TEAM-SCOPED reads and writes, as teamDecisions; `isValidTeamSeat()`
  key-locks the doc and the roles, requires `firstAt` and every changed check-in to be
  `request.time` (no device stamps a time of its own) and keeps `teamId`,
  `scenarioId` and `firstAt` as made; `isNewTeamSeat()` lets one station's seat be
  added per write, to a teammate's role, with the server's time, and only when
  `request.time` is more than 90 s after the Recorder's last check-in (`silent`) or
  after `firstAt` when the Recorder never checked in (`absent`); a seat is never
  changed or removed; `delete` the team's staff only.
- **Personal data**: none (role names and server times); cleared with the team's
  other records by `scripts/wipe-firestore.mjs` and `scripts/px-reset.mjs`.

### teams

- **Path**: `teams/{teamId}` — id = a pseudonymised `T###` from the PseudonymisedIds
  mint, or the legacy `team_<ts>_<rand>` fallback when that module is unavailable
  (`ar-app/js/team-manager.js` `createTeam()`).
- **Writers**: *teacher* — `createTeam` writes the full doc and `syncToFirebase` merges
  it; roster deltas `update({roster: arrayUnion|arrayRemove(email), updatedAt})`, so an
  erased address cannot be resurrected; teacher-field sync `update({roster, condition?,
  name?, updatedAt})`; a heal path `update({classId?, condition?, updatedAt})`; delete,
  which also deletes the team's `roleRotationHistory` claims. *Student* —
  `syncMembershipToFirebase` updates only `{members, captainId, maxSize, isConfigured,
  isFull, updatedAt}`, matching the rules' allowlist exactly; `app.js` `_syncMemberRole`
  mirrors a claimed role into `members[].role`. *Erasure processor* — redacts a leaver
  from `members[]` and `roster[]` in place, reopens the seat (`isFull`), and hands
  `captainId` to the next member (`null`, with `maxSize` and `isConfigured` reset, when
  none is left), as `TeamManager.stripMemberFromTeamCloud` does.
- **Readers**: student roster auto-placement `where('roster','array-contains', <their
  lowercase email>)` (`ar-app/app.js` `_armRosterWatch()`); a team-condition watch via
  `doc(teamId).onSnapshot`; a captain-race watch; hub team hydration plus the global
  `T###` mint census (a whole-collection `.get()` — which is why reads stay broad);
  leaderboard `where('classId','==',classId)`; dashboard team panels; the research export
  (the teams table, and `analysis_main`'s `never_joined_class`, which looks the rows'
  students up in `members[].id` and `captainId` and exports no member list).
- **Rules**: `read` by the owning teacher, any teacher for legacy unowned teams,
  an admin **or** a verified caller whose `request.auth.token.email` is
  in `resource.data.roster`. That single clause both authorises the auto-placement query
  and blocks roster scraping; it is incompatible with anonymous code-join, which was
  retired. `create` teacher with `createdBy` the caller's uid (`createTeam` makes no
  team before the teacher's sign-in has restored); `update` owner-teacher (a legacy
  team without an owner: the admin, or the teacher whose class holds it) **or** a verified account whose token e-mail
  (lower-cased) is on this team's `roster` and whose diff
  `hasOnly(['members','captainId','maxSize','isConfigured','isFull','updatedAt'])`.
  A student may append their own seat, leave it or change its role. Other entries
  keep their order and content. Capacity may increase on join. The last student
  leaving a student-formed team can clear its size. Deletion requires the owning
  teacher or, for a legacy team, the class teacher or an admin.

| Field | Type | Meaning |
|---|---|---|
| `id` | string `T###` | doc id mirror |
| `name` | string | display name |
| `code` | string | legacy join code (still minted) |
| `classId` | string `C##` | pseudonymised class — device-local, which is why ownership exists |
| `condition` | string \| null | study arm stamped from the class pin — **how students learn their arm** |
| `createdAt` | ISO string | creation |
| `createdBy` | string uid (legacy: `'teacher'` or missing) | **owner** |
| `maxSize` | 2–4 \| null | team size: set by the teacher's Form teams, else chosen by the first student (captain) |
| `isConfigured` | bool | size set |
| `roster` | array of lowercase emails | teacher pre-assignment list — the auto-placement trust anchor, and what the `/teams` and `/gradingDecisions` student-read rules key on |
| `members` | array of `{id: S###, name, email, joinedAt, role \| null}` | who actually joined; carries real name/email, redacted on erasure |
| `captainId` | string `S###` \| `'teacher'` \| null | captain; `'teacher'` (`TeamManager.FORMED_BY_TEACHER`) on a team the teacher formed at a known size, whose first student is not asked for one |
| `isFull`, `isActive` | bool | status |
| `updatedAt` | ISO string | last sync |

### roleRotationHistory

- **Path**: `roleRotationHistory/{teamId}_w{week}`, or `{teamId}_wpending` when the
  server's copy of the classes holds no week for the team (`ar-app/app.js`
  `_roleCoordDocId`, `_classWeekAfterServer`). Until the server's copy has answered,
  a device reads and writes no claim record and no team entry: the picker waits and
  a pick is held on the device, then claimed with every check in the verified
  week's record (`_roleWeekSettled`, `_waitForRoleWeek`; Codex QA on 44e6407: a
  page opened with the database out had written `{teamId}_wpending` and a second
  Navigator into the team).
- **Writers**: the student claim transaction `_claimRole` writes `{teamId, week:
  <confirmed week | null>, roles: {<role>: <S###>}, teamSize: <2 | 3 | 4>, updatedAt:
  serverTimestamp}`. `teamSize` is the team's gating size when the claim was made
  (`_teamSizeForGating`); docs written before the field have none. It
  re-checks `roles[role]` inside the transaction (`'role-taken'`) and releases the
  claimer's other entries; clearing a pick releases via a transaction too. A claim
  that the doc already holds in full is not written again (Start confirms the pick,
  the lesson's end twice more), so `updatedAt` is the last change. `week` is
  the week of the doc's own id (`_claimDocWeek`), and a claim whose doc the device's
  coordination left while the transaction was on its way writes nothing there
  (`'week-moved'`); before 18 Dec 2026 a claim in flight at a week change could stamp
  the next week on the previous week's doc, so readers take the week from the id
  (seam `ROLE-WEEK-FROM-ID`). Picks go one at a time per device (`_claimRole`,
  `_claimRoleNow`); a refused pick returns the page to the role the doc holds for
  the student. Start and the restored claim at sign-in (`_finalizeRoleClaim`, the
  retro-claim) never move a held claim to another role (`'held-elsewhere'`), so a
  stale tab cannot enter as a second role; on Team Setup the page follows the doc
  (`_settleRoleToRecord`), and the team entry's `members[].role` follows the
  held role, none included (`_reconcileMemberRole`; seam `ROLE-HELD-ONE`). A page
  inside the lesson whose role the doc now gives the student elsewhere, or a
  teammate, goes back to Team Setup (`_leaveLessonIfRoleMoved`); the AR view
  (`scene-viewer.html`, no `app.js`) follows the record the app names in
  `marsvet-role-claim` and closes for work behind an opaque overlay
  (`ar-session-guard.js`). A device whose
  final S### was reserved after it joined keeps, for the team's records, the
  provisional id the team and the claim hold, and only its own
  (`PseudonymisedIds.ownProvisionalFor`, `_keepPublishedId`).
  Teacher: the hub deletes a team's claim docs along with the team.
- **Readers**: a team history query `where('teamId','==', teamId)` marks out
  already-played roles; live claims via `doc.onSnapshot`. Four roles operate in every
  team, so in a team of two or three one student's seat holds a pair (Navigator+Narrator;
  in a team of two also Recorder+Critic) while `roles` records only the role picked:
  `RoleRotation.buildRoleHistory` widens a claim to its whole seat when the doc carries
  `teamSize` 2 or 3, and counts the picked role alone when it does not.
- **Erasure**: redacted — the leaver's `roles.<r>` entries are field-deleted
  (`redactRoleRotation`).
- **Rules**: TEAM-SCOPED — `read` teacher or a caller on the team's roster
  (`onTeamRoster`; a `get` of a doc not yet written is allowed, it reveals nothing),
  `create` a rostered caller with the doc id `{teamId}_w{week|pending}` (both were any
  signed-in account, which let any anonymous session list every team's role → S###
  map); `update` teacher **or** a rostered caller whose diff keeps `teamId` and whose
  `roles` mapdiff has `changedKeys().size() == 0`, so existing holders are immutable to
  students while add and release stay allowed. The rules do not check `teamSize`. The two-write release-and-retake hole is
  acknowledged and accepted for a supervised classroom. `delete` teacher.

### teamShares

- **Path**: `teamShares/{teamId}__{scenarioId}__loc{N}`, with `_w{week}` at the end when
  the class plays the story in another week than its own (`ar-app/app.js`
  `_teamShareDocRef`; seam `SHARES-PER-WEEK`). `N` counts from 0. Older documents have
  single underscores.
- **Writer**: each student's device merges its own roles' shares, one write for each role —
  `set({teamId, scenarioId, locationIndex, updatedAt: ISO, shares: {<role>: {method:
  'described_it', at: ISO, by: <S### | null>}}}, {merge:true})` (`_publishTeamShares`).
  `by` is null for a student who declined or withdrew.
- **Readers**: teammates' listener (on the AR page `armTeamShareSync`) ticks shared roles in the station page's team block (formerly the Story Timeline)
  (`_armTeamShareSync` → `RashomonNarrative.applyRemoteShare`).
- **Erasure**: redacted — the leaver's `shares.<role>` entries are deleted
  (`redactTeamShares`).
- **Rules**: TEAM-SCOPED like `roleRotationHistory` (they were `read, create`
  signed-in): `read` the team's teacher, an admin or a rostered caller, `create` a
  rostered caller with a doc id of three `__` parts, the first the `teamId`; `update` the
  team's teacher or an admin, **or** a rostered caller, keeping `teamId`; for the
  rostered caller the `shares` mapdiff has zero changed and zero removed keys — add-only,
  which closed the `FieldValue.delete()` retraction hole; `delete` the team's teacher or
  an admin.

## Teacher-authored content and configuration

### customScenarios

- **Path**: `customScenarios/{ownerUid}__{baseScenarioId}` — `customScenarioDocId`
  (`ar-app/hub.html`). Per-teacher copies of, or additions to, the built-in
  scenarios; the stock content is never mutated.
- **Writers** (hub only): the scenario editor save, the Scene-Builder key-detail wiring,
  and the story-builder publish each `set({...full scenario object, ownerUid, updatedAt:
  serverTimestamp, updatedBy: ownerUid})`; reset is a `delete()`; the unwire path reads
  and rewrites the doc (`sbDeleteScene()` in hub.html).
- **Readers**: the hub overlays its own docs `where('ownerUid','==',uid)`; the student
  app, its AR view and the progress page overlay the joined class's teacher's docs
  `where('ownerUid','==', link.teacherUid)`; the student app, as a lesson opens, and
  `teacher-dashboard/dashboard.js` read the running scenario's own copy by its id.
- **Rules**: `read: if true` — scenario content is not sensitive and visibility comes
  from the owner-scoped query; `create` teacher with `ownerUid == uid`; `update`/`delete`
  owner (checked on both the existing and the incoming stamp) or admin, which freezes
  legacy unstamped docs to admin-only.
- **Fields**: the full scenario object (`id`, `specialization`, `week`, `locations[]`
  with `content`, `writingTask.scaffolding.{high,low}`, `narrativePerspectives`,
  vocabulary and so on — the shape defined by `ar-app/scenarios-*.js`), plus `ownerUid`,
  `updatedAt`, `updatedBy`.

### customScenes

- **Path**: `customScenes/cs__{authorUid}__{scenarioId}__{locationId}` —
  `CustomScenes.docIdFor` (`ar-app/js/custom-scenes.js`). The pre-owner-keyed
  global id `cs__{scenarioId}__{locationId}` is retained as `legacyDocIdFor` for reads;
  the hub migrates such docs then deletes them.
- **Writer**: the hub's Scene Builder `sbSaveScene` → `set(sceneDoc)` (hub.html line
  8495) built by `sbBuildSceneDoc()`; unpublish is a `delete()`.
- **Readers**: `ar-app/js/custom-scenes.js` loads the scene and hotspot layers pre-auth
  for the student AR surface; the hub preview.
- **Rules**: `read: if true`; `create, update` teacher **and** `sceneId` matching
  `^cs__<uid>__` **and** `createdBy == uid` **and** a shape gate (`subjectId`/`scenarioId`
  strings, `image` under 400 000 chars, `hotspots` a list of at most 8); `delete` the
  author (by owned id **or** `createdBy` match, the legacy escape) or admin. The image is
  an embedded downscaled JPEG data URL, so deleting the doc deletes the image — the
  retention story the rules state.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | doc id mirror |
| `subjectId`, `scenarioId`, `locationId` | string | placement |
| `week` | number | scenario week |
| `subjectWeekKey` | string `subject::wN` | stamped by the Scene Builder; no reader queries it (scenes resolve by doc id) |
| `title` | `{en, el}` | location name |
| `image`, `imageW`, `imageH` | data-URL or scene-library path, numbers | the illustrated scene (under 400 KB by rule). A scene picked from the scene library stores its page-relative path (`assets/scene-library/<pack>/<file>.svg`) and 1200 × 800; the file ships with the app, so deleting the doc removes only the reference. With objects placed, `image` is one SVG data-URL (`data:image/svg+xml;charset=utf-8,…`) that carries the background (the library scene's markup, or the photo as an embedded JPEG), the objects and their motions as CSS |
| `objects` | array ≤ 12 of `{pack, id, x, y, w, motion}`, optional | objects from the object pool, kept so the scene can be reopened and edited: `x`, `y` the centre and `w` the width in percent of the picture; `motion` one of `none`, `blink`, `pulse`, `spin`, `sway`, `drip`, `steam`, `bubbles`. Written only when there are objects |
| `base` | scene-library path or `'photo'`, optional | the background the objects sit on; for `'photo'` the hub takes the photo back out of `image` on reopening. Written only with `objects` |
| `hotspots` | array ≤ 8 of `{n, x, y, label, observation, roles \| null, keyDetail \| null, keyDetailRole \| null, vocab \| null, anim \| null}` | numbered role-gated hotspots; `x`, `y` in percent of the picture (see `pointsOn`); `anim` is `{type, status, text \| null, dir \| null}` |
| `pointsOn` | `'picture'`, optional | what `x` and `y` of a hotspot are percent of. Scenes saved before 22 December 2026 do not have it and hold percent of the builder's 800 × 500 frame; `CustomScenes.onPicture` turns them into the same on every read, and the next save writes the field |
| `createdBy` | string uid | author — rules-checked |
| `updatedAt` | ISO string | save time |

### subjects

- **Path**: `subjects/{subjectId}` — a human slug. The two built-ins
  `hvac-refrigeration` and `tourism` are **reserved**: they are a hardcoded offline
  fallback in `ar-app/js/subjects-registry.js` and may never exist as docs.
- **Writer**: the hub Subjects manager — `set({name:{en,el}, shortCode, trackColor,
  active, builtin:false, createdBy, createdAt, updatedAt})`, plus a delete path.
- **Readers**: `subjects-registry.js` loads the whole collection pre-auth to
  build the student subject picker, filtering invalid and built-in ids; cached in
  `marsvet-subjects-cache`.
- **Rules**: `read: if true`; `create, update` teacher, id not a built-in, with a field
  gate (`name.en`/`name.el` strings of at most 200, `shortCode` 2–6 chars, `trackColor`
  matching `#RRGGBB`); a NEW id must be the hub's slug, `subj-[a-z0-9-]{1,40}` (a quote
  in a teacher-chosen id ran as script in other teachers' hubs); `delete` teacher,
  non-builtin. Editing stays shared across teachers by design (every teacher sees Edit
  and Delete on every non-built-in subject).

### assets

- **Path**: `assets/{uuid}` — id = the Storage filename uuid. A provenance index for
  teacher Storage uploads.
- **Writer**: `MARSVET_uploadImageAsset` (`ar-app/firebase-config.js`):
  `set({id, ownerUid, path: 'teacher-uploads/<uid>/<uuid>.<ext>', url, contentType, kind,
  w, h, createdAt: serverTimestamp})`. **Dormant**: `window.STORAGE_UPLOADS_ENABLED`
  defaults to `false` because Storage needs Blaze, so the function returns the
  base64 data URL early and never writes.
- **Readers**: none found.
- **Rules**: `read: if true`; owner-stamped create/update/delete like `customScenarios`.
  Storage side: `storage.rules` `teacher-uploads/{ownerUid}/{fileName}` — public read,
  uploads by the activated teacher who owns the folder, raster images under 5 MiB.
  The signed-in folder owner can delete. `storage.rules` deploys via no workflow; the
  bucket is dormant on Spark.

### teacherClasses

- **Path**: `teacherClasses/{teacherUid}` — one doc per teacher; replaces the
  single-tenant `settings/classes`.
- **Writer**: the hub's `saveClasses` writes `{classes, nextClassroomNum, ownerUid, updatedAt}`
  in one transaction. The optional `nextClassroomNum` starts above the teacher's
  existing C01–C89 ids and never decreases, even on deletion. The sandbox and
  demo ids do not count. A one-time legacy migration adds `migratedFromLegacy: true`. `classes` entries are
  class objects `{name, week, isDefault?, specId (C##; Default Class pinned to C00),
  ownerUid, deliberationSeconds?, infoMode?, leaderboardWeights?, cefrLevel?, …}`.
  - `deliberationSeconds` (optional, integer 10–60): the class's discussion window
    before a group decision, from Settings → "Deliberation time before group
    decisions" or the New class modal (stored only when it differs from 30). Absent
    means the app default of 30 s. Read-only in the hub while the class has a pinned
    research condition, where the row shows 30 s; a value stored before the pin is
    kept but not applied. A student device that carries a research arm runs 30 s
    whatever the field says, and caches no value for a team with an arm.
    `saveClasses` drops an out-of-range value before writing.
  - `infoMode` (optional, `'role' | 'shared'`): the class's information distribution
    while no research condition is assigned, from Settings → "Information" or the New
    class modal. Absent means role-divided. A class setting, not a research
    condition: writing it touches no pin, team, event or stored arm; it is read-only
    in the hub while a research condition is pinned; and a student device applies it
    only when the student has no arm.
  - `leaderboardWeights` (optional, `'default' | 'writing' | 'collaboration'`): the
    class's leaderboard scoring preset, from Settings → "Leaderboard scoring" or the
    New class modal. Absent (or `'default'`) means the study's weights: word count 35,
    turn balance 25, info sharing 25, consensus +15. Choosing Standard removes the
    field; the modal stores it only when it differs. A class setting, not a research
    condition: writing it touches no pin, team, event or stored arm; it is read-only
    in the hub while a research condition is pinned, where the row shows Standard and
    a preset stored before the pin is kept but not applied; and every team that
    carries a research arm scores with the defaults whatever the field says.
    `saveClasses` drops an unknown preset before writing.
  - `cefrLevel` (optional, `'A1' | 'A2' | 'B1' | 'B2'`): the class's CEFR level, set by
    the educator for the whole class from Settings → "CEFR level" or the New class
    modal. Absent means B1; choosing B1 removes the field, and the modal stores it
    only when it differs. It selects the class's variant of each scenario's CEFR
    content model (the word bank's vocabulary tier and which writing supports start
    shown). NOT locked by a pinned research condition, unlike the three settings
    above: the level is a class property applied the same way in every arm, and every
    session records it (`sessions.cefrLevelPerSession`). A student device caches it as
    `marsvet-class-cefr-level` whatever its arm. `saveClasses` drops an unknown level
    before writing. Per-learner levels are specified in the content model and not
    implemented.
- **Readers**: hub hydration on sign-in and its live list after it (`mcWatchClassList`);
  the **student app** `refreshClassWeek` reads
  `teacherClasses/{link.teacherUid}` when a class link exists (`ar-app/app.js`)
  and otherwise falls back to listing the whole collection, and watches it
  live to resolve the class's current **week** — which drives the scaffolding level and
  the repeated-measures factor.
- **Rules**: `read: if true`, because students may be unauthenticated and the contents
  are class names, weeks and pseudonymised ids; `create`/`update` owner-teacher or
  admin, with the per-class settings range-checked on entries 0..9 (rules cannot
  iterate a list, and each request has a 1000-expression budget); `delete`
  owner-teacher or admin. No other shape check, so every older hub's write is still
  accepted.
- **Research exports**: the classes table (`analytics/research-analytics-export.js`
  `getClasses` → `_classRecords`) reads the class lists, every teacher's for an admin and
  the teacher's own for anyone else, and takes each entry's `specId` (as `class_id`) and
  owner (as the TCH# and SCH#), never its name. `analysis_main`'s `arm_check` reads the
  same lists, in the same read, to find a student's class by `specId` or name; the name
  is matched, never exported. No per-class setting reaches an export
  column: the CEFR level reaches the exports through the sessions
  (`cefrLevelPerSession` → `cefr_level`), and the other settings not at all.

### teacherConditions

- **Path**: `teacherConditions/{teacherUid}` — the class → research-arm pins, per teacher.
- **Shape**: `{assignments: {<className>: {condition, assignedAt, assignedBy: <teacher
  email>}}, cleared: {<className>: <ISO time of its last clear>}, ownerUid, updatedAt,
  updatedBy: <teacher email>}`, plus `migratedFromLegacy: true` on a doc the first-run
  migration wrote. A save leaves its class in at most one of the two maps (an
  assignment removes its clear record, a clear its assignment). Nothing else
  removes a clear record, so a pin the listener's give-back writes beside one (it
  crossed a clear on the wire) reads as cleared. `cleared` keeps a key for each
  class name cleared and not pinned since (never pruned). A class name is a map
  key, so a dot in it is safe.
- **Writers**: the hub's `saveConditionAssignments`, which each pin change calls with
  the classes it changed (an assign or change, a clear, both names of a rename, a
  class delete) and which writes only those, as one `set(…, {merge: true})` with
  nested maps (the first write creates the doc): an assignment sets
  `assignments.<className>` and deletes `cleared.<className>`
  (`FieldValue.delete()`); a clear deletes `assignments.<className>` and sets
  `cleared.<className>` to the time; `ownerUid`, `updatedAt` and `updatedBy` with
  either. The hub's pin listener gives back a pin a browser holds that the doc has
  neither an assignment nor a clear record for, as a merge of
  `assignments.<className>` alone. Sign-in migrates from the legacy global doc (a
  merge, so `cleared` survives), taking only pins whose class is on the device, whose
  `assignedBy` is the signed-in teacher's email and whose class has no clear record.
- **Readers**: the hub's sign-in hydration and its live listener (an `onSnapshot` on
  the doc for as long as the hub is open: one read when attached, one per change of
  the doc), which apply the server's copy (never a cached one) to the browser's
  pins class by class, comparing no clocks: a class with a clear record loses its
  pin, however late its `assignedAt`; a class's assignment is taken; a pin with no
  record is kept and given back. Students never read it — their arm reaches them
  via `teams/{id}.condition`. The research export's classes table reads the
  `assignments` map for each class's `condition` (every teacher's doc for an admin,
  the teacher's own otherwise) and nothing else, and `analysis_main`'s `arm_check`
  compares each student's `condition` with the same pin (a student with lessons in more
  than one arm reads `mismatch` whatever the pin); `assignedBy` and `updatedBy`
  never reach a column.
- **Rules**: `read` and `write` both owner-teacher or admin. Teacher-only read is
  deliberate: the pins are the allocation schedule and carry the teacher's email.

### settings

- **Path**: `settings/{settingId}`. Two docs are referenced in code:
  `settings/classes` (the legacy global class list — the hub reads it once as a migration
  source and `ar-app/app.js` still falls back to it; the hub no longer writes it) and
  `settings/conditionAssignments` (the legacy global pin map — the hub still
  read-merge-writes it for not-yet-migrated devices; carries `assignments`, `updatedAt`,
  and an `updatedBy` email).
- **Rules**: `read` open **except** `settingId == 'conditionAssignments'`, which is
  teacher-only; `write` teacher.

## Assessment and standings

### gradingDecisions

- **Path**: `gradingDecisions/{eventId}` — doc id = the graded `writing_submission`
  **event's** `eventId`. A natural 1:1 join that never touches the immutable events.
- **Writer**: the hub grading pane fans one decision across every submission event of the
  team report in a batch: `set({graded:true, grade, feedback, team, scenarioId,
  locationIndex, gradedAt: serverTimestamp, teacherUid,
  teamId}, {merge:true})` (`gradeTeamReport` in `ar-app/hub.html`). `teacherUid` is the
  signed-in teacher's uid, which the create rule requires.
  Before it writes, the save reads one of these documents from the server, that of the
  report's first submission. When its grade or feedback is not what the list had loaded and
  not what the same form sent, the teacher chooses to keep it or to replace it. When the read
  gives no answer (nobody has graded the report, or no connection), the save goes on.
- **Readers**: the hub Grading tab (`mcLoadPendingSubmissions`,
  `where('teacherUid','==',uid)`, joined to the class's events by doc id),
  `analytics/teacher-dashboard.html` (`fetchManualTeamGrades` for the grade file and
  `loadSubmissions`, both through `FirebaseService._scopedCollection`, so scoped by
  `teacherUid` for a non-admin and unscoped for an admin), and **students** —
  `ar-app/student-progress.html` reads `where('teamId','==', myTeamId)` for
  their own team's grades. The research export (`research-analytics-export.js`) does not
  read `gradingDecisions`.
- **Rules**: `read` by an activated teacher whose uid is the doc's `teacherUid`, by an
  admin (`isExistingAdmin()`), **or** by a caller with a non-null
  `request.auth.token.email` that appears in `teams/{resource.data.teamId}.roster`. The
  teacher clause compares the field directly, so a teacher's list must carry
  `where('teacherUid','==',uid)` and an unfiltered one is denied. The roster clause
  guards on `teamId` being present and the team `exists()` first, so older decisions
  without `teamId` are not student-readable. `create` teacher with `teacherUid == uid`,
  for a `teamId` they may grade; `update` teacher on their own doc or one with no
  `teacherUid`, which it leaves with their own uid, and a changed `teamId` must be one
  they may grade; `delete` teacher on their own doc or one with no `teacherUid`. A
  teacher may grade (`mayGradeTeam`) their own team, a team with no real owner, and a
  `teamId` that no team has (none, a deleted team, a team's name). A colleague's team is refused, because its students would read the
  grade, except to an admin and to the teacher whose lesson the graded report came from
  (the event's `teacherUid`, written by an account on the team's roster): a team can pass
  to a colleague before its older reports are graded. Decisions
  written before the stamp existed carry none and were not backfilled: they are
  readable by an admin only. The hub stores no name or e-mail of the teacher; the
  analytics page and its grade list take the name from `teachers/{teacherUid}`.

| Field | Type | Meaning |
|---|---|---|
| `graded` | bool `true` | grading happened |
| `grade` | number (0–100) | the mark |
| `feedback` | string | free text, may be `''` |
| `team` | string \| null | team display name (legacy join key) |
| `scenarioId`, `locationIndex` | string \| null, number \| null | which report |
| `gradedAt` | server timestamp | grading time |
| `gradedBy` | string | the grader, on older decisions only |
| `teacherUid` | string \| null | ownership stamp; scopes every teacher read and write (absent on legacy decisions) |
| `teamId` | string \| null | collision-free join key and the student-read scope anchor |

### classLeaderboards

- **Path**: `classLeaderboards/{teacherUid}__{safeClassName}` — the class key sanitised
  by stripping `/ \ # ? %` and truncating to 100 chars, or the literal `'default'`
  (`ar-app/js/leaderboard-system.js`).
- **Writer**: `LeaderboardSystem.publishClassSnapshots` in teacher context —
  `set({className, classId, teams: [...], updatedAt: ISO, publishedBy: uid})`. `classId`
  is the class's id in `teacherClasses` (`C01`), left out where it is not known. `teams`
  merges AR standings (from the publisher's own `sessions`) with PAPER-arm entries computed
  from `paperProgress` + `teams` (`_fetchPaperTeamEntries`). Runs are grouped by the
  class's id and published under its name in `teacherClasses`, so a renamed class keeps
  its earlier runs; a run whose class is not in that list keeps the name it was recorded
  with, unless another class has that name now: then it is left out. PII-free by design: team
  display names and metric percentages only. Each AR team entry also carries
  `weights: {preset, wordCount, turnBalance, infoSharing, consensusBonus}`, the
  scoring weights its `compositeScore` was computed with (whole points of 100, from
  `LeaderboardSystem.weightsRecord`): the class's preset from `teacherClasses`, or the
  default for a class with a research pin (`teacherConditions`, or the pins the
  publishing browser holds) and for any team whose sessions carry a research arm.
  The browser's pins (`marsvet-condition-assignments`) are the map the hub's own
  lock reads, keyed by class name only and not filtered by teacher (each pin's
  `assignedBy` is an email); the hub drops the map at sign-out and when a
  different teacher signs in, and a stale pin left there can only hold a class
  at the default.
  Additive: entries published before it, and paper entries (grade means, not weighted
  composites), have no `weights`.
- **Readers**: `fetchPublishedClassTeams`, behind a 5 s race. A student's phone gets the
  doc under its class link's name; where that is missing (the class was renamed) or belongs
  to another class that got the name, it lists that one teacher's docs and takes the one
  with its own team's `classId`. It never matches by a team's name alone, so a student of a
  deleted class sees no standings. Loaded by `student-progress.html`, `hub.html` and
  `analytics/teacher-dashboard.html`.
- **Rules**: `get: if true`; `list` signed in, or admin; `create, update` teacher **and**
  the doc id's first part (before `__`) `== request.auth.uid`, binding the doc id to the
  caller, with keys locked to `['className','classId','teams','updatedAt','publishedBy']`,
  `classId` a string, `teams` capped at 200, and `publishedBy == uid`; `delete`
  owner-teacher or admin.

### paperProgress

- **Path**: `paperProgress/{teacherUid}__{classId}` — owner-keyed. Legacy bare
  `{classId}` docs are adopted into the owned id on first load and never written again
  (`ar-app/hub.html` loader).
- **Writer**: in the Grading pane, `mcPpSave` reads the current book and merges
  the header and edited weeks in one transaction. Each edited week keeps a row for
  every student, including absences. Changes to different cells survive. If a
  saved value and the teacher's entry both differ from the value originally
  shown, the teacher confirms a replacement before the transaction retries.
- **Readers**: the hub loader (`doc.get`), `leaderboard-system._fetchPaperTeamEntries`
  (`where('teacherUid','==',uid)`), the hub research export `fetchPaperProgress`,
  and `analytics/research-analytics-export.js`.
- **Erasure**: redacted in place — the leaver is removed from `students[]` and their
  `weeks.W#.<S###>` entries are field-deleted.
- **Rules**: `get` teacher and (owned id, or a legacy bare id that is unowned or their
  own), or an admin; `list` teacher and
  `resource.data.teacherUid == request.auth.uid`, or an admin. The split is not tidying: on a query
  there is no document id, so `docId.matches(...)` raises a null-value error and the query
  is *denied* rather than evaluating false. A single combined rule silently emptied every
  paperProgress query — published PAPER standings, the paper_progress CSV, and the
  analysis join — while single-doc reads kept working. `write` teacher, the same two ids
  as `get`, and any incoming `teacherUid` must be the caller.

| Field | Type | Meaning |
|---|---|---|
| `classId` | string `C##` | class (also in the doc id) |
| `className` | string | display name |
| `teacherUid` | string | owner stamp — the list scope |
| `students` | array of `S###`/P-codes | roster, ids only; legacy `{id,name}` objects normalised on load |
| `weeks` | map `W# → {<studentId>: {att: bool, s1: bool, s2: bool, grade: string ≤40, note: string ≤300}}` | attendance, station ticks, writing grade, teacher note |
| `updatedAt` | ISO string | last save |

### observer_codes

The paper arm's observer-coded process measures: what the teacher (or an observer in
the room) tallied on the printed set's observer sheet, typed in afterwards. The
scheme — codes, bounds, document id, and the app-side column each code fills — is
`ar-app/js/observer-codes.js` (`MARSVET_ObserverCodes`), read by the printed sheet, the
entry form and the export alike.

- **Path**: `observer_codes/{teacherUid}__{classId}__{teamId}__W{week}__S{station}` —
  owner-keyed like paperProgress; one document per team × station × week, re-saved in
  place.
- **Writer**: the hub Grading pane for PAPER classes (the Observer coding section,
  `mcPpoSave`): a whole-document `set()` of `MARSVET_ObserverCodes.sanitize(...)`, so a
  box cleared on screen is cleared in the store.
- **Readers**: the same form (`get` by id); `analytics/research-analytics-export.js`
  `getObserverCodes` (owner-scoped `where('teacherUid','==',uid)`; an admin reads all),
  which builds the observer_codes table.
- **Erasure**: holds no student identifier (team-level tallies only); the team id is a
  `T###` pseudonym.
- **Rules**: `get` teacher and (owner from the id, or admin); `list` teacher and
  (`resource.data.teacherUid == uid`, or admin); `create` teacher with `teacherUid ==
  uid`; `update` owner or admin, and `teacherUid` cannot change; `delete` owner or admin.
  Every write passes `observerCodeOk(docId)`: the strict key list below (`hasOnly`),
  the key fields required, the id rebuilt from the body, and every value bounded.
  Exercised on the emulator in `tests/firestore-rules/observer-codes.test.mjs`.

| Field | Type | Meaning |
|---|---|---|
| `teacherUid` | string | owner stamp — the list scope; also the id's first part |
| `classId`, `teamId` | string `[A-Za-z0-9_-]{1,64}` | the class and team (`T###`) |
| `week` | int 0–12 | study week |
| `station` | int 1–6 | station number in the scenario |
| `scenarioId` | string, optional | the week's scenario, when the hub resolves it |
| `condition` | string `[A-Z_]{1,40}`, optional | the team's arm at save time |
| `coder` | `'teacher' \| 'observer'` | who coded the station |
| `updatedAt` | ISO string ≤ 40 | last save |
| `turns_<role>` | int 0–99, per role | turns taken (tally) → `turn_balance`, scored by the export's own 1 − Gini |
| `shared_<role>` | bool, per role | evidence shared → `info_sharing_events` (roles that shared) |
| `voted_<role>` | bool, per role | voted on the decision → `decision_votes` (the `decision_vote` events) |
| `hints_asked` | int 0–99 | hints asked of the teacher → `hints_used` |
| `consensus` | bool | agreement reached → `consensus_reached` |
| `report_words` | int 0–5000 | words in the team report → `word_count` |

Roles are `navigator`, `narrator`, `recorder`, `critic`. A field left out is "not
coded", never 0.

## Research instruments

### questionnaires

- **Path**: `questionnaires/{id}` — id = `'q_' + timepoint + '_' + (teacherUid ||
  'none') + '_' + studentId` (`submitQuestionnaire` in
  `ar-app/js/pages/research-questionnaire/questionnaire.js`), written with
  `.doc(id).set()`: one answer per student and wave, and a second one is refused with
  "already submitted" (`saveDoc`). Older documents end in a time instead.
- **Writer**: `research-questionnaire.html` for both study arms. Kiosks sign in anonymously.
- **Readers**: the hub research CSV/JSON (`scopeResearchQuery`) and
  `analytics/research-analytics-export.js` (`_surveyCollection`) — teacher surfaces only,
  each scoped `where('teacherUid','==',uid)` for a non-admin, unscoped for an admin.
- **Erasure**: cascade key `studentId`.
- **Rules**: `update` accepts only an identical retry. On `create`, `isValidQuestionnaire()`
  requires the ID, wave, student ID, class ID, timestamp and all anxiety and WTC items.
  T1 also requires demographics, T2 requires cognitive load and manipulation checks,
  and T3 requires manipulation checks. Allowed keys are `id, timepoint,
  studentId, paperStudentId, classId, condition, timestamp, teacherUid`, `sflcas_1..8`,
  `wtc_meaning_1..5`, `wtc_form_1..5`, `icl_1..2`, `ecl_1..3`, `gcl_1..2`,
  `manip_asymmetry`, `manip_sharing`, `manip_role_clarity`, `age`, `gender`, `l1`,
  `years_english`, `prior_ar_experience`, `prior_vr_experience`; `timepoint in
  ['T1','T2','T3']`; string caps via `strUnder`; `teacherUid` absent or a string of 1–128
  characters (`ownerUidOk`); and `questionnaireValuesOk()`: every scale answer an integer
  in range (1–5; 1–7 for `icl/ecl/gcl`), `age` 10–99, `years_english` 0–20,
  `prior_*` 0 or 1, `gender`/`l1`/`condition` from their fixed options. It is written as
  one list check per scale because a request may evaluate at most 1000 expressions
  (`survey-teacher-scope.test.mjs` measures the headroom). Create and update need a
  signed-in caller, anonymous included: the page signs in anonymously before it writes
  (`js/kiosk-auth.js`), unless the device already holds an account. `read` `ownsResponseOrAdmin()`: the activated teacher named
  in `teacherUid`, or an admin; a doc without the stamp is admin-only (records isolated
  per teacher, owner decision of 30 October 2026).

| Field group | Meaning |
|---|---|
| `id`, `timepoint`, `timestamp` | doc identity, wave (T1/T2/T3), ISO time |
| `studentId` | `S###` for signed-in students (LA pseudonym), or a `P_`/`k_`-derived free-text pseudonym at a kiosk |
| `paperStudentId` | bridge field: the paper-arm student's kiosk `P_<hex8>`, so psychometrics join to micro-surveys |
| `classId`, `condition` | signed in: class and arm from the `marsvet-team` / `marsvet-condition` blobs (a class the student typed comes first). Kiosk: `classId` is the class's name, chosen from the paper classes of the device's teacher (`ar-app/js/paper-classes.js`) or typed where it holds none, and there is no `condition` |
| `teacherUid` | **ownership stamp**, absent when no owner is known (then admin-only). Signed in: the class-session link `marsvet-active-class-session.teacherUid`, the value stamped on the student's sessions and events. Kiosk: the teacher signed into the hub on the device (`marsvet-classes-owner-uid`), then the class-session link; with neither, the kiosk keeps the answers in the form and sends nothing until a teacher signs in (seam `KIOSK-OWNER-REQUIRED`) |
| `sflcas_*`, `wtc_*`, `icl/ecl/gcl_*`, `manip_*` | Likert item scores — the study's primary outcome measures. `sflcas_*` are the eight items of the published S-FLCAS (Botes et al., 2022), stored as answered; the export reverses items 4 and 5 in the means (register note `SFLCAS-PUBLISHED-ITEMS`) |
| `age, gender, l1, years_english, prior_ar_experience, prior_vr_experience` | demographics (T1) |

### paper_micro_surveys

- **Path**: `paper_micro_surveys/{responseId}` — id = the response's own
  `micro_<ts>_<rand>` (`ar-app/components/paper-micro-survey.js`), written with
  `.doc(id).set()` so retries are idempotent.
- **Writer**: the paper-arm kiosk survey component, loaded by `ar-app/paper-survey.html`,
  which signs in anonymously before each cloud write (`js/kiosk-auth.js`). localStorage
  (`marsvet-paper-micro-surveys`) is the
  primary record; the cloud sync retries with `_synced`/`_tries`/`_ownPhone` bookkeeping
  that is **stripped** before writing, since the rules' `hasOnly` would otherwise reject
  it. The phone of a student who declined or withdrew writes nothing (seam
  `SURVEY-REFUSAL-DEVICE`). On a teacher's device the same holds for the one student
  whom the teacher's teams name for the code left with a refusal (seam
  `LEFT-CODE-NOT-USED`).
- **Readers**: the hub research CSV/JSON and `analytics/research-analytics-export.js`,
  scoped `where('teacherUid','==',uid)` for a non-admin, unscoped for an admin.
- **Erasure**: cascade key `studentId`.
- **Rules**: `read` `ownsResponseOrAdmin()` (the stamped teacher, or an admin; unstamped
  admin-only); `create` by a signed-in caller (anonymous included), key-locked
  `hasOnly(['id','stationId','studentId','timestamp','selfSharedInfo','speakingAmount',
  'teamDiscussed','teacherUid'])` with string caps and `ownerUidOk`, two booleans and a
  `speakingAmount` integer 1–5 (the form's radio buttons). A signed-in kiosk can
  repeat the identical answer at its own document id after a lost acknowledgement.

| Field | Type | Meaning |
|---|---|---|
| `id` | string `micro_*` | doc id mirror |
| `stationId` | string `paper_<class>_W<week>_S<station>` | kiosk setup stamp (`ar-app/js/paper-kiosk-setup.js`) |
| `studentId` | string `P_<hex8>` | canonical paper pseudonym, from the chosen or typed class and the typed name; a device keeps a code it gave before (`S###`) |
| `timestamp` | ISO string | response time |
| `selfSharedInfo` | bool, optional | manipulation check; absent where it was not asked (`PAPER_SYMMETRIC`, seam `SURVEY-Q1-ONE-ARM`) |
| `speakingAmount` | number | turn-balance proxy |
| `teamDiscussed` | bool | collaboration proxy |
| `teacherUid` | string, optional | **ownership stamp**: the teacher signed into the hub on the kiosk device (`marsvet-classes-owner-uid`), then the class-session link; absent (admin-only) when neither is known; the kiosk page (`paper-survey.html`) then does not start a survey (seam `KIOSK-OWNER-REQUIRED`). Stamped on the local record, so a retry keeps it |

### consents

- **Path**: `consents/{consentId}`. **No live client writer** — no
  `collection('consents')` call exists in `ar-app/`. Consent itself lives in localStorage
  (`marsvet_research_consent`); withdrawal files a `deletionRequests` doc. Still in the
  erasure cascade (key `pseudonym`) and the wipe list; the wipe script's `--preset=demo`
  deliberately preserves it as a compliance record.
- **Rules**: `read` admin-only, no client create (with no writer, the old signed-in create
  only ever admitted forged rows).

### consentRecords

- **Path**: `consentRecords/{uid}`, one per signed-in student account. Writer:
  `ar-app/js/consent-record.js` (`ConsentRecord.sync`), called when the student
  consents, declines or withdraws (`ConsentManager.storeConsent` and
  `revokeConsent` in `app.js`) and when a student signs in on `index.html`.
- **Fields**: `status` (`consented`, `declined` or `withdrawn`), `dataCollection`
  (true exactly when consented), `publication` (true only with consent),
  `noticeVersion` (the consent notice the choice was made on; null for a choice
  made before the notice was versioned), `updatedAt` (server time).
- **Meaning**: the student's own choice in the app. The paper consent of a parent
  or guardian is the consent of record. Only a refusal travels from the account
  to a device; consent is given on each device, where it also mints the device's
  pseudonymised id.
- **Rules**: created and updated only by the account itself (an e-mail or Google
  account, never an anonymous guest), in the fixed shape above with the server's
  clock; read by the account and an admin; deleted by an admin only. Not in the
  erasure cascade: it is what keeps a withdrawal in force. The wipe script clears
  it with the accounts and its `--preset=demo` keeps it.

### diagnosticQuizzes / diagnosticResults

- **Paths**: `diagnosticQuizzes/{quizId}` (hand-authored CEFR templates),
  `diagnosticResults/{resultId}`.
- Neither has any `collection(...)` call in `ar-app/`. Quizzes are set up out-of-band and
  preserved by `scripts/wipe-firestore.mjs`; results are in the erasure cascade (key
  `pseudonym`) and the wipe list. Whether either holds documents in production was not
  established from the repo.
- **Rules**: quizzes — `read: if true`, `write` teacher. Results — `read` admin-only, no
  client create (there is no client writer; create was open to every session).

### pretest_surveys / posttest_surveys

- **Paths**: `pretest_surveys/{id}`, `posttest_surveys/{id}`. No writer: the T1/T2/T3
  waves go to `questionnaires` instead, and no `collection(...)` call for either exists
  in `ar-app/`. Kept for legacy data.
- **Rules**: `read` admin-only, no client create.

### writingSubmissions

- **Path**: `writingSubmissions/{submissionId}`. No module under `ar-app/` references it;
  grading reads `events` and writes `gradingDecisions`. Historical docs may exist — the
  erasure cascade still covers it (key `pseudonym`) and the wipe script clears it.
- **Rules**: `read` admin-only. All writes are denied.

### learnerProfiles

- **Path**: `learnerProfiles/{profileId}`. Never populated: no reader and no writer
  anywhere in `ar-app/` (the only occurrence of the name is a comment in
  `teacher-dashboard/dashboard.js`). Its would-be writer, `cefr-learner-model.js`, is not
  present in `ar-app/js/`. The erasure cascade documents its exclusion for exactly that
  reason.
- **Rules**: teachers can read. Only admins can write.

## Aggregates and legacy registries

### aggregates

- **Path**: `aggregates/realtime` — a single doc.
- **Writer**: none. Nothing in `ar-app/` writes this collection, so the doc is only
  present if it was created outside the app.
- **Reader**: `ar-app/analytics/data-export.js` line 705 (`doc('realtime').get()`).
- **Rules**: `read` signed-in; `write` teacher.

### team_metrics

- **Path**: `team_metrics/{metricId}`. `ar-app/js/leaderboard-system.js` records that its
  writer was deleted; no reads exist. Legacy data only; in the wipe list.
- **Rules**: `read` teacher; no client create (both were any signed-in session, anonymous
  included).

### session_flags

- **Path**: `session_flags/{sessionId}` — doc id = the LA `sess_*` session id.
- **Writer**: `ar-app/analytics/data-export.js` `setSessionFlags` —
  `set({ar_technical_issue, used_backup_paper, updatedAt}, {merge:true})`,
  mirrored to localStorage `marsvet_session_flags_<sessionId>`. QA annotations for the
  export; the module is loaded on the hub and the analytics dashboard.
- **Readers**: `_getSessionFlags` reads the localStorage mirror. No Firestore read-back
  was found; whether anything consumes the cloud copy was not established.
- **Rules**: the activated teacher named by the session's `teacherUid` or an admin
  can get and write its flag. Only admins can list flags.

### schools / classes

- **Paths**: `schools/{schoolId}`, `classes/{classId}`. No client writer, and no export
  reads either. The schools table is built from the `pseudonymousSchoolId` stamps on
  `teachers` (one row per SCH# with its teacher count), and the classes table from the
  hub's `teacherClasses` and `teacherConditions` docs (see those collections), so no free
  text from a schools or classes document can reach an export.
  The school/class pseudonym mappings that are actually used live in localStorage and
  `pseudonymised_ids`.
- **Rules**: `read` signed-in; `write` teacher.

## Pseudonymisation registry

### pseudonymised_ids

The cross-device pseudonym registry **and** the student-ID reservation contract: creating
`student_S###` *is* the reservation.

- **Path**: `pseudonymised_ids/{entityType}_{pseudoId}` — e.g. `student_S001`,
  `team_T003`, `classroom_C01`, `school_SCH1`, `teacher_TCH1`.
- **Writers**: student devices — `reserveStudentId` runs a transaction that creates the
  mapping and bumps the counter (`ar-app/js/pseudonymised-ids.js`, with a
  jittered retry against the sign-in stampede); `_syncToFirebase` /
  `persistAllMappingsToFirestore` merge-set mappings at consent time. `internalId` always
  passes through `_safeInternalId`, so no raw name or email can be persisted. The hub's
  `TeamManager.deleteTeam` marks a deleted team's `team_T###` `{retired, retiredAt}` with an
  `update()` (`PseudonymisedIds.retireTeamId`) when the team had members, and
  `TeamManager.stripMemberFromTeamCloud` does the same whenever it frees a joined seat (the
  strip leaves no trace of the student for the delete to find), so the id is never minted
  again. The hub, at a confirmed teacher's start with no `pseudonymousTeacherId` stamp,
  reserves the first free `teacher_TCH#` (TCH1–TCH9) in a transaction
  (`PseudonymisedIds._reserveTeacherNumber`); the doc carries `internalId = pseudoId`,
  never the uid — the stamp on `teachers/{uid}` is what ties the number to the account.
  A school the teacher sets on her profile is found or reserved the same way
  (`PseudonymisedIds._reserveSchoolNumber`, SCH1–SCH9): one transaction reads every
  `school_SCH#` doc, returns the one whose `internalId` is the school's salted key
  (`schoolKey`, `k_<hex8>` of the folded name), else creates the first free one with it —
  so two teachers of one school get one number, and the registry never holds the name.
  `scripts/repair-pseudonym-ids.mjs` rewrites malformed rows via the Admin SDK.
- **Readers**: the reservation transaction `get`s candidate docs by id; the hub research
  export reads the student crosswalk `where('entityType','==','student')` — a teacher-only
  list whose catch degrades to empty; the hub's `T###` mint census reads
  `where('retired','==',true)` (`PseudonymisedIds.highestRetiredTeamNum`, teacher-only) and
  never lowers the counter below the highest retired number.
- **Erasure**: cascade key `pseudoId`.
- **Rules**: `get` signed-in — the reservation probe needs it, and doc ids are
  enumerable, which is why the shape guard exists; `list` teacher-only, closing the
  reverse-lookup exploit; `create` signed-in **and** `pseudonymMapValueIsOpaque()`
  (`firestore.rules`: keys locked to `entityType, internalId, pseudoId,
  assignedAt, updatedAt`; `entityType` matching
  `^(student|team|classroom|school|teacher)$`; both ids matching an opaque token shape —
  `S###`, `P###`, `P_<hex8>`, `T###`, `C##`, `SCH#`, `TCH#`, provisional `S###-<slug>`,
  or `k_<hex8>`, per `isOpaqueToken`); `update` teacher **or** a
  timestamps-only diff, keeping identity fields immutable to students (so only a teacher
  sets or clears `retired`, which the create allowlist does not admit); `delete` teacher.

| Field | Type | Meaning |
|---|---|---|
| `entityType` | `student \| team \| classroom \| school \| teacher` | namespace |
| `internalId` | opaque token | pre-reservation/provisional id, never PII |
| `pseudoId` | opaque token | the canonical pseudonym |
| `assignedAt` | ISO string | mint or re-sync time |
| `updatedAt` | ISO string | written on merge re-syncs |
| `retired` | boolean, `team_T###` only | `true` once the hub took a joined student off the team or deleted the team while it had members; their events, sessions and drafts still carry the id |
| `retiredAt` | ISO string, with `retired` | when the id was last marked (a seat freed, or the team deleted) |

### pseudonymised_ids_meta

- **Path**: `pseudonymised_ids_meta/{docId}` — two docs: `studentCounter` = `{next: int,
  updatedAt}`, the reservation low-water hint bumped inside the reservation transaction;
  and `latest` = `{updatedAt, counts: {students, teams, classrooms}}`, a consent-time
  snapshot.
- **Rules**: `read`, `create` and `update` signed-in; for `studentCounter`, both `create`
  and `update` additionally require
  `next` to be an int in `1..501`, and `update` additionally requires it to strictly
  increase — with a rewind allowed only when the stored value is already past 500, which
  heals a counter a hostile one-write would otherwise have bricked. A student moves it only
  with the reservation it records (`counterMovedByClaim`: a new claim in the same request,
  `next` = the claimed number + 1, within the 40-slot probe window); a teacher may move it
  forward anywhere (the seed path). Other docs update on plain auth; `delete` teacher.

### studentIdClaims

- **Path**: `studentIdClaims/{uid}` = `{pseudoId: 'S###', claimedAt}`: the one student id an
  account reserved. Written by `reserveStudentId` (pseudonymised-ids.js) in the reservation
  transaction, together with `pseudonymised_ids/student_S###`.
- **Rules**: `create` once, by the account, only with `claimedAt == request.time` and only
  in the request that creates the reservation doc it names (`!exists` before, `existsAfter`
  after), so a claim never points at another student's id. A `student_S###` reservation is
  refused without its claim (teachers excepted). `get` the owner or an admin; `list` admin;
  no update or delete.
- **Lifecycle**: the client reuses an account's claim (a second device keeps one id). The
  erasure cascade removes it with the account's other uid docs (`UID_KEYED`); a wipe that
  clears the registry clears the claims.

## Erasure, audit and secrets

### secureSettings

- **Path**: `secureSettings/teacherActivation` — `{pinHash: <sha256 hex of the
  PIN>, updatedAt, updatedBy?}`.
- **Writers**: the hub Admin tab's `mcSetTeacherPin` (admin-gated by rules) and
  `scripts/set-teacher-pin.mjs` via the Admin SDK.
- **Readers**: the `teachers/{uid}` rule, which checks an activation request's proof
  (`activationProofFor()` in the teacher login) against it, and the hub's PIN-status display.
- **Rules**: `read` admin-only (`isExistingAdmin() || isDesignatedAdmin()`); `write`
  admin-only. No client compares the hash any more: the `teachers/{uid}` rule checks an
  activation request's `activationProof` = SHA-256(pinHash + ':' + uid) against this doc
  with a rules-context `get()`. The read used to be open to every non-anonymous account
  without a `students` doc, and e-mail sign-up is open, so anyone could read the hash and
  reverse a numeric PIN. The hub sets 8–12 digits; `updatedBy` holds the admin's e-mail.

### deletionRequests

The GDPR right-to-erasure queue.

- **Path**: `deletionRequests/{requestId}` — auto-id.
- **Writer**: `ar-app/js/data-erasure.js` `fileRequest`, called from
  `ConsentManager.revokeConsent` — `{pseudonym | null, authUid | null, requestedAt:
  serverTimestamp, requestedAtIso, status:'pending', source: 'client-revoke-consent' |
  'client-drain-queue'}`, deadlined and backed by the localStorage
  queue `marsvet-erasure-queue`. The hub's `mcPpdFind` files one for a paper student's
  answers with `teacherUid` (the teacher) and `source: 'hub-paper-answers'`. The processor
  itself adds `{requestId}-paper-{n}` with `fromRequest`, `teacherUid` and
  `source: 'paper-code'` for a code that a leaving student's questionnaire names.
- **Review** starts at `pending`. `autoReview` approves requests that prove ownership, and a
  teacher's for a `P_` code when every row under it is that teacher's.
  An admin decides the rest in the hub. A `P_` collision at review, mark or purge leaves
  the request `pending` with the reason in `lastError`.
- **Consumer** (Admin SDK, bypassing rules): `scripts/process-deletion-requests.mjs`
  flips `status` `approved → marked` (adding `markedAt`, `purgeAfter`, `processedBy`),
  then after the grace window to `done` (adding `processedAt` and `namedAccount`, and
  deleting `pseudonym` and `authUid`); a failed mark stays `approved` for the next run. The mark query is
  `where('status','==','approved')`; the purge query is
  `where('status','==','marked').where('purgeAfter','<=',now)`; `--check-review` fails the
  scheduled run when a `pending` request is older than 14 days.
- **Rules**: `read` admin-only — the queue is a pseudonym ↔ authUid re-identification
  table; `create` signed-in, keys locked to `[pseudonym, authUid, requestedAt,
  requestedAtIso, status, source, teacherUid]` with caps, `status == 'pending'` and `authUid`
  null or the caller; `teacherUid` only on a `P_` code without `authUid`, by a teacher, and only
  the caller's own; `update` only an admin's review (`pending` → `approved`/`rejected`, diff of
  `status`, `reviewedBy` = the caller, `reviewedAt` = server time); `delete: if false`.
  Only the Admin SDK progresses an approved request.
- **Supervision**: the hub's Admin tab › Erasure requests (`ar-app/js/erasure-requests.js`,
  admins only) reads the queue and `erasureAudit`; its one write is Approve or Reject on a
  pending request. It shows open requests with
  the date each becomes final (`purgeAfter`, or an estimate once approved), Cancel as the
  processor's `--cancel <requestId>` command, and **Download the erasure record**
  (`erasure_record_<date>.csv` / `.json`, plus `erasure_record_seams_<date>.json` from
  `analytics/export-seams.js`). The record carries the pseudonym while a record still
  holds one, the request id and whether an account was named — never the `authUid`.

### erasureAudit

- **Path**: `erasureAudit/{requestId}` — id mirrors the `deletionRequests` doc.
- **Writer**: the erasure processor only. Mark phase: `{requestId, pseudonym, authUid,
  phase:'marked', counts: {<collection>: n}, markedAt, purgeAfter, graceDays,
  processedBy}`. Purge phase merges `{phase:'purged', purgeCounts (including the
  redaction counters `teamsRedacted`, `captainsCleared`, `teamIdsRetired`,
  `paperProgressRedacted`, `roleRotationRedacted`, `finalizedByRedacted`,
  `teamSharesRedacted`, `reportEventsRedacted`, `tombstonesScrubbed`), purgedAt}`. `KEEP_PAIR_DAYS` after
  `purgedAt` (default 35) the purge run deletes `pseudonym` and `authUid` and adds
  `{namedAccount, pairRemovedAt}` (`unlinkFinishedErasures`); until then the backups
  re-apply the erasure by them.
- **Rules**: `read` admin-only; `write: if false` — clients never write, and the Admin SDK
  bypasses rules. The `erasureAudit` record is what makes a mistaken erasure
  recoverable during the grace window.
- **Readers**: the hub's Admin tab › Erasure requests (the completed list, and the
  downloaded erasure record, joined with `deletionRequests` by request id).

### erasureHeld

- **Path**: `erasureHeld/{eventId}` — the id of the `events` document it was copied from.
- **Writer**: the erasure processor only (`keepTeamReport`). It holds the event of a team's
  report as the student's phone logged it, with the three erasure tags, for the days in
  which the request can be cancelled. The purge deletes it; `--cancel` writes it back to
  `events` and removes the team's session.
- **Rules**: none, so every client is denied.

## Research archive

### researchArchive

- **Path**: `researchArchive/{studyId}` (`PX` first), with one subcollection per study
  file beneath it: for PX `participants/{pid}`, `tasks/{pid}_{task}`,
  `openResponses/{pid}`, `taskCoding/{pid}_{task}`, `q1Coding/{pid}` and
  `codebook/{row}`. The only subcollections in the database.
- **Writer**: `scripts/import-research-archive.mjs` (Admin SDK), from a study folder kept
  outside the repository, after checking it against its manifest, codebook and protocol.
  The study document holds the manifest's metadata, file hashes, per-subcollection
  counts and hashes, `schemaVersion` and `importedAt`.
- **Readers**: the designated admin, on the hub's Admin tab (`ar-app/js/research-archive.js`
  lists the studies, reads a table's rows when it is opened, and checks them against
  the study document's counts and hashes); the import script reads it back.
- **Erasure**: outside the cascade. Its records are about the teachers of a finished
  study, keyed by study codes, not about platform users.
- **Rules**: `read: if isDesignatedAdmin()` on the whole subtree (not `isExistingAdmin()`:
  the owner's account only, not an admin they promote); `write: if false` for every
  client, the admin included. A collection-group query matches no rule. `wipe-firestore.mjs`
  never deletes it; `wipe-firebase.mjs` keeps it unless `--include-archive` is passed.

### researchStages

- **Path**: `researchStages/{stageId}`: a study's id (`PX`) for a study in the archive;
  for a study the platform records itself, a research programme id
  (`teacher-evaluation`, `student-evaluation`; `PROGRAMME`
  in `ar-app/js/research-archive.js`) or `stage-` and up to 24 lower-case letters or
  digits for one the admin adds.
- **Writer** (designated admin, Admin tab → Research programme → Arrange studies,
  `ar-app/js/research-archive.js` `stageDocument`): one batch per save, `set` on every
  study and `delete` on each one removed, and on a card filed under a programme id from
  the `stage-…` id it had before. A programme study's label is the programme's name.
  `{kind: 'archive' | 'platform', label, note,
  order (0–999), visible, hiddenTables (archive: subcollections it hides), from, to
  (platform, `YYYY-MM-DD`, each only when given), updatedAt: serverTimestamp, updatedBy:
  uid}`.
- **Reader**: the same section, which shows the visible studies in `order`, then any
  archive study with no document yet, then any programme study with none (as planned);
  and the study selector of both research export panels
  (`ar-app/analytics/study-windows.js` `readWindows`), which lists every platform study
  with a day set and cuts an export to its days.
  A platform study's days come only from `from` and `to` here; `PROGRAMME` holds no days,
  so a study whose days are not set yet reads "Dates to be set" under a Planned badge.
  Every read in the section, of the layout and of the archive, is
  `get({ source: 'server' })`.
- **Erasure**: outside the cascade; names and notes the admin typed, no learner data.
- **Rules**: `read, delete: if isDesignatedAdmin()`; `create, update` also need
  `isValidResearchStage(stageId, data)`: those keys only, `kind, label, note, order,
  visible, updatedAt, updatedBy` present, a label of at most 120 characters (not empty on
  a platform study) and a note of at most 2,000, the id the kind requires, `from`/`to`
  as days and only on a platform study, `hiddenTables` only on an archive study and at
  most 50 of them (rules cannot walk a list, so its entries are not typed; the page reads
  only strings), `updatedAt == request.time` and `updatedBy` the caller. Kept and deleted
  with the archive by both wipe scripts.

## Classroom messaging and observability

### hints

- **Path**: `hints/{teamId}__{ts}` (`teacher-dashboard/attention-queue.js` `writeHintDoc()`) or a
  dashboard-minted `docId` (`teacher-dashboard/dashboard.js` `sendMessageToGroup()`).
- **Writers** (teacher): `{teamId, text, url | null, kind ('hint' | 'location' |
  'turns' | a broadcast type), createdAt: ISO}`; the dashboard broadcast adds `textEl` (Greek text)
  and `sound` (chime flag).
- **Reader**: the student app subscribes `where('teamId','==', this.teamId)`
  (`ar-app/app.js` `_listenTeacherChannel`) and surfaces the hint in-app, with an optional chime.
  The live page reads the lesson's messages to a team once, when the teacher chooses the
  team (`_readHintsSent`), and counts the kinds `hint` and `location` in Hints Used.
- **Rules**: `read` the team and its teacher; `write` the team's teacher.

### nudges

- **Path**: `nudges/{autoId}` — `.add({teamId, text, createdAt})`
  (`attention-queue.js` `handleAction()`). Teacher "keep going" pings; the student app
  subscribes exactly as it does for hints (`ar-app/app.js` `_listenTeacherChannel`).
- **Rules**: `read: if true`; `create`, `update`, `delete` teacher.

### help-requests

- **Path**: `help-requests/{autoId}` — `.add()` from `ar-app/index.html` (behind a 10 s deadline).
- **Writer** (student, possibly anonymous): `{teamId, teamCode | null, classCode, classId
  | null, studentId (S###), role | null, note: {en, el} (the active language filled),
  createdAt: server time, resolved: false}`. A phone with an older app writes `createdAt` as
  an ISO string by its own clock; the reader does not use that one, and counts from the
  moment the page had the request.
- **Readers**: `attention-queue.js` listens `where('classCode','==', session.classCode)`
  (`subscribeAll()`) and renders help cards; handled requests are deleted (`handleAction()`) or flipped
  to `resolved`.
- **Erasure**: cascade key `studentId` — the free-text `note` is exactly what erasure is
  for.
- **Rules**: `read` teacher-only, since notes are candid free text; `create` needs a
  signed-in caller (anonymous will do; `studentRequestHelp` signs a signed-out student in
  first) and is key-locked to the nine fields with caps (`note.en`/`note.el` at 1024 each via `strUnder`, and `note`
  holding no other key; `createdAt` an ISO string of at most 40 or a server timestamp,
  never `.size()`d as a timestamp; `resolved` false on create); `update,
  delete` teacher-only (the attention queue's mark-handled runs as a teacher).

### client_errors

- **Path**: `client_errors/{autoId}` — `.add()` from `ar-app/js/error-reporting.js`
  (both the primary and the fallback path), with an offline queue `marsvet_error_queue` and guest-mode gating.
- **Writer payload** (`buildPayload`): `{errorType, message ≤1500, stack ≤4000, url ≤500,
  userAgent ≤400, timestamp: ISO, sessionId (LA session id) | null, teacherUid | null,
  language, appVersion}` — null fields dropped. `appVersion` is the build stamped on the
  page (`<meta name="marsvet-build">`; `unknown` on a page without the stamp). `url` is the page address without its
  query string or fragment. `teacherUid` is the class teacher's uid from the device's
  class link (`marsvet-active-class-session`), so a report from a pupil in a class names
  that class's teacher; a report from anywhere else carries none.
- **Reader**: the `attention-queue.js` NotAllowedError feed,
  `where('teacherUid','==', uid).where('timestamp','>=', sessionStart)` (`subscribeAll()`),
  on the `client_errors (teacherUid, timestamp)` composite index.
- **Rules**: `read` by the admin, or by the teacher a report names (`teacherUid`); a report
  that names no teacher is for the admin only. `create` needs a signed-in caller (the
  reporter buffers a report until its page has a user, then flushes on the sign-in) and is
  key-locked to the ten fields with per-field caps (`teacherUid` through `ownerUidOk`);
  `timestamp` a server timestamp or an ISO string of at most 64, never `.size()`d as a
  timestamp;
  `update, delete: if false` (immutable log).

## Collections with no rules match block

Both default-deny and exist only in the wipe script's lists:

- **`sessionControl`** — the retired 6-char-code session model from the old design of
  `ar-app/js/session-lock.js`; nothing reads or writes it. Preserved by default in
  `scripts/wipe-firestore.mjs`.
- **`messages`** — old teacher-to-group messaging; its dashboard writer now delivers
  through `hints`. In `WIPE_COLLECTIONS`.

---

## Operational scripts (Admin SDK — bypass all rules)

| Script | Touches |
|---|---|
| `scripts/process-deletion-requests.mjs` | `markRequest` tags the cascade and writes `erasureAudit`. `purgeExpired` repeats the mark, redacts shared documents including both team reports, scrubs tombstones and deletes tagged documents. `purgeLateRows` deletes what arrives under an erased pseudonym later. `unlinkFinishedErasures` drops the audit's identifiers after 35 days. `--cancel <id>` undoes a mark within the grace window. |
| `scripts/wipe-firestore.mjs` | Deletes every doc in `WIPE_COLLECTIONS`; preserves `secureSettings`, `diagnosticQuizzes`, `customScenarios`, `settings`, `sessionControl`, `subjects`, `assets`, `researchArchive` and `researchStages` (`PRESERVED_BY_DEFAULT`). `--preset=demo` clears session/progress/team state while keeping identities, config, compliance records and the research archive. Never deletes the archive: an `--only=` naming `researchArchive` or `researchStages`, or a path inside one, is refused |
| `scripts/wipe-firebase.mjs` | The scorched-earth wipe — can clear every collection including the preserved ones, and every Auth user. Keeps `researchArchive` and `researchStages` (and refuses `--collections` naming either or a path inside one) unless `--include-archive` is passed, and then deletes them recursively |
| `scripts/import-research-archive.mjs` | Writes `researchArchive/{study}` from a study folder outside the repository, then reads it back; dry run by default, `--confirm=archive-<study>` to write |
| `scripts/set-teacher-pin.mjs` | Writes `secureSettings/teacherActivation.pinHash` |
| `scripts/repair-pseudonym-ids.mjs` | Reads and rewrites `pseudonymised_ids` rows |
| `scripts/purge-auth-accounts.mjs` | Reads `deletedStudents`, deletes the matching Firebase **Auth** users |
| `scripts/app-check.mjs`, `scripts/appcheck-traffic.mjs` | App Check enforcement toggle / token-minting probe |
| `scripts/build-scenarios.mjs`, `scripts/bump-version.mjs`, `scripts/restore-stamps.mjs` | Build and deploy only — no Firestore |

Both wipe scripts are dry runs unless given their confirm flag, and both are
irreversible. See [DEPLOY.md](DEPLOY.md).

---

## Device storage

Firestore is not the only store. The sweep logic that manages device state on shared
devices is `MARSVET_clearStudentState` (`ar-app/firebase-config.js`),
`MARSVET_clearDemoResidue` and `MARSVET_claimDeviceFor` — a prefix
sweep over `marsvet-`, `marsvet_`, `marsvet:`, `mvet:`, `mvet_`, `mvet-`, `mars-vet`,
`la_`, `leaderboard_snapshot_`, with a reasoned PRESERVE set.

### localStorage — identity and session

| Key | Contents | Written by |
|---|---|---|
| `marsvet-active-class-session` | `{sessionId, classCode, scenarioId, className, teacherUid, joinedAt, readyOnly?}` — the class-session link every `teacherUid` stamp resolves from (a kiosk answer tries `marsvet-classes-owner-uid` first) | `ar-app/js/session-join.js` |
| `marsvet-team` | team blob `{teamId, teamCode, classId, …}`, read by la-module, leaderboard and questionnaire | `ar-app/app.js` `saveTeamData` |
| `marsvet-team-name` | team display name | `app.js` |
| `marsvet-team-composition` | member map read by `TeamComposition.init()`; its only writer (`registerMember`) has no caller in the app, so the key is never written | `js/team-composition.js` |
| `marsvet-student-id`, `marsvet-participant-id`, `marsvet-student-name` | the device's student pseudonym and name | `app.js` / PseudonymisedIds |
| `marsvet_pseudonymised_ids` | the whole device mapping table (`students`, `teams`, `classrooms`, `reservedStudentId`, `provisionalStudentId` — the last two stripped on handover) | `ar-app/js/pseudonymised-ids.js` |
| `marsvet-owner-uid` | which account owns the device's state (handover detection) | `firebase-config.js` |
| `marsvet-condition` | `{condition, setAt, teamName, setBy, sessionId}` cached study arm | `ar-app/js/condition-system.js` |
| `marsvet_research_consent`, `marsvet_guest_mode` | consent record / guest flag — both keys gate every research write | ConsentManager (`app.js`) / guest-mode |
| `marsvet-current-week`, `marsvet-week-highwater` | class-week cache and rollback detector | `app.js` |
| `marsvet-live-cache`, `marsvet-live-session-ended`, `marsvet-local-session-window` | live-lesson resume state | `app.js` |
| `marsvet-end-owed` | `{sessionId, at}`: a lesson whose end is still handing its reports in; one left behind is done when the app is next opened | `app.js` |
| `marsvet-active-scenario`, `marsvet-completed-scenarios`, `marsvet-responses`, `marsvet-writing-committed`, `marsvet-writing-deadline`, `marsvet-session-timer`, `marsvet-station-clock`, `marsvet-phase-timer` | scenario progress, drafts, submit markers, timers | `app.js` / timer modules |
| `marsvet-reports-taken-back` | `["<pendingSubmissions doc id><version>", …]`, the last 50: the reports taken back with Undo on this device. One undone without a connection still waits in the device's queue, also once the page is closed; when it arrives, it is taken back again | `app.js` |
| `marsvet-decisions-answered` | `{ "<teamId or solo>::<scenarioId>": { <decisionId>: <optionId> } }`: the decisions answered on this device, so a reload of the AR view does not offer them again or send the student back for them | `js/pages/scene-viewer/controller.js` |
| `marsvet-rashomon-shared`, `mvet:tapped:<scene>`, `marsvet:findings:<scene>::<role>`, `marsvet-cases-tiles::<scenario>`, `marsvet-narrative-branching`, `marsvet-role-compliance`, `marsvet-scaffold-override-*` | per-mechanic state | the respective modules |

### localStorage — queues (unsynced data; always preserved on handover)

A student who refused the research takes their own rows of the questionnaire,
station-survey and event queues along: `MARSVET_clearStudentState` drops them
together with the refusal that had held them back.

| Key | Contents |
|---|---|
| `marsvet-erasure-queue` | pending GDPR deletion requests (`ar-app/js/data-erasure.js`) |
| `marsvet-fb-offline-queue` | FirebaseService offline event/session queue (cap 2000) |
| `marsvet-offline-queue` | legacy — no live writer (the OfflineManager queue removed under #48); still preserved on handover in case an older build left one |
| `marsvet_questionnaire_queue`, `marsvet_questionnaire_draft`, `marsvet_questionnaire_done` | questionnaire retry queue, in-progress draft, completed-wave lock. The draft is `{ wave, owner, a, kept }`: `kept` holds the drafts of other students in the tab, by owner |
| `marsvet-paper-micro-surveys` | the paper arm's primary record of micro-survey responses |
| `marsvet_error_queue` | buffered client error reports |

### localStorage — analytics archive and teacher hub

| Key | Contents |
|---|---|
| `la_sessions`, `la_session_<id>`, `la_synced_sessions`, `la_demo_session_ids`, `la-session-id`, `la-endpoint`, `marsvet-la-session` | LA module local session archive and sync bookkeeping |
| `marsvet-classes`, `marsvet-classes-v2`, `marsvet-classes-owner-uid`, `marsvet-selected-class`, `marsvet-admin`, `marsvet_hub_base_url`, `marsvet-hub-seen-build` | teacher-hub class list and UI state — same origin as the student app, which is why the sweep needs a PRESERVE set. `marsvet-classes-owner-uid` (the hub's signed-in teacher) is also the owner stamp of a kiosk survey answer |
| `marsvet-active-session` | the hub's local copy of the live `classSessions` doc |
| `marsvet-condition-assignments` | the hub's local pin map |
| `marsvet_teams` | TeamManager's local team store, shared across classes |
| `marsvet_session_flags_<sessionId>` | data-export QA flags mirror |
| `marsvet-attn-dismissed-v1` | attention-queue dismissed cards |
| `marsvet_paper_kiosk_setup` | `{cls, week, station}` kiosk setup (`ar-app/js/paper-kiosk-setup.js`) |
| `marsvet-teacher-activation-handoff` | teacher-login → hub handoff |
| `marsvet-subjects-cache` | subjects registry cache |
| `leaderboard_snapshot_*`, `marsvet_leaderboard` | leaderboard local evidence |
| `marsvet_language`, `marsvet-font-scale`, `marsvet-language-changed` | device preferences (preserved) |
| `marsvet-debug`, `marsvet-disable-gate`, `marsvet-build`, `marsvet-sync` | dev/build flags |
| `marsvet-demo-touched`, `__fakefs`, `customScenarios`, `storyDrafts` | demo residue marker; demo mode's in-page Firestore stand-in; local-mode scenario/story stashes |
| `demo-open:<key>`, `demo-walk:<key>` | everything a demonstration tab stores, the open demo's and the walkthrough's apart: `ar-app/js/demo-storage.js` puts the tab's keys under its prefix, so `__fakefs` and the rest of a demo never meet a real session's keys. Neither prefix is an app prefix, so a real tab's clean-ups (sign-out, "delete my data", the sandbox reset) leave a running demo alone |
| `marsvet-walkthrough`, `marsvet-walkthrough-sim` (inside `demo-walk:`) | the walkthrough of the teachers' evaluation session: its state (session, simulated teams, alert, guide step) and which tab moves the class on (`ar-app/js/demo-walkthrough.js`) |
| `marsvet-demo-restart` (inside `demo-open:`) | when the open demo was last restarted from the DEMO bar (`ar-app/js/demo-mode.js` restartDemo); every other open-demo tab reloads when it changes. "Exit" and a new visit (`demo.html`) write it just before they empty the namespace, for the same reason |
| `marsvet-demo-sample-data` (inside `demo-open:`) | the visit's sample teams, students and report are in (`ar-app/js/demo-mode.js` seedSample); later loads add nothing, so what the visitor removed stays removed. Gone with the namespace on "Exit", "Restart the demo" and a new visit (`demo.html`) |
| `marsvet-session-lock`, `marsvet-late-attempts` | retired keys, actively removed on boot by `ar-app/js/session-lock.js` |

### sessionStorage (per tab)

| Key | Contents |
|---|---|
| `marsvet-entered` / `marsvet-teacher-entered` | entry-gate flags for the student app / hub |
| `marsvet-revision` | the team id, once the app has opened in review mode in the tab (`app.js _enterRevisionMode`); the AR page and the way back from it start no learning session then, and the app is in review mode again |
| `marsvet-demo-mode` | `'1'` = the tab runs the demo Firebase stand-in (`ar-app/js/demo-mode.js`, swapped in by `firebase-config.js`) |
| `marsvet-demo-walkthrough` | `'teacher-evaluation'` = the demo tab is the walkthrough of the teachers' evaluation session (set by `ar-app/demo.html`) |
| `marsvet-walkthrough-guide-collapsed` | `'1'` = the walkthrough's guide bar is shrunk to one line in the tab |
| `userEmail` | no reader and no writer: `ar-app/components/paper-micro-survey.js` once read it as a fallback id, but nothing writes it, so that fallback always yielded `'anonymous'` and the read was removed |
| `la-session-id` | legacy fallback read by `ar-app/js/error-reporting.js`; nothing writes it |

### IndexedDB

One database is opened directly: **`marsvet-la-events`**, the LA dashboard's and
the hub leaderboard's device store (`EVENT_STORE_DB` and `_storeRun` in
`ar-app/analytics/firebase-service.js`). Store `sessions`, keyed
`{teacherUid}|{sessionId}`, holds `{ v, events }`: the events of a session read
whole once its doc was quiet, at that doc's version `v` (`_sessionVersion`), so
a finished session is read once per teacher device. Store `meta` holds `order`,
the keys oldest stored first, which caps it at `EVENT_STORE_SESSIONS` (2,000),
and the research exports' copy of the events (`export|{uid}|{all or own}|head` and
one key per page; `ar-app/analytics/events-copy.js`).
Written only for a page with a teacher scope; deleted at sign-out
(`MARSVET_clearFirestoreCache`). See the read bound in
`docs/architecture/06-research-analytics.md`.

Otherwise IndexedDB is reached only through SDKs: **Firestore offline
persistence** — `enablePersistence({synchronizeTabs:true})`, made by
`MV.fb.ensure` (`ar-app/js/fb/fb-init.js`) for
`ar-app/analytics/firebase-service.js` (`init()`) and
`ar-app/teacher-dashboard/dashboard.js` (`init()`); the hub deliberately does not
enable it — and **Firebase Auth**'s own session store. Sign-out clears the
Firestore cache and the store above via `MARSVET_clearFirestoreCache`
(`terminate()` + `clearPersistence()`, time-boxed; `ar-app/firebase-config.js`).
`ar-app/sw.js` uses the Cache Storage API for the PWA shell, not IndexedDB.

---

[← Architecture index](ARCHITECTURE.md)
