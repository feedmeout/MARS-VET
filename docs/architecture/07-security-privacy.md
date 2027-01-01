# Security, privacy and the erasure pipeline

The authorization layer is `firestore.rules` (one match block per
collection) plus `storage.rules` (currently dormant). Everything the
client does is a request the server may refuse; nothing in the browser is a
boundary. The sections below map who may do what, where the checks actually live,
and how a learner's data is removed.

The security model document, the operator-facing statement of the same model,
is kept outside the repository. Where the two disagree, the rules file wins and the divergence
is listed under [Where the model doc and the rules disagree](#where-the-model-doc-and-the-rules-disagree).

---

## Identity and authorization

### Students

Students sign in on `ar-app/student-login.html` with email/password or Google
(`signInWithEmailAndPassword`, `createUserWithEmailAndPassword`,
`GoogleAuthProvider`). A successful non-anonymous sign-in upserts
`students/{auth uid}` with `{ email, uid, role:'student', lastSeen }`, plus
`name` when a `displayName` exists and `teacherUids: []` when the doc does not
already carry that array (`ar-app/student-login.html`, the `students/{uid}` upsert). The empty array
is load-bearing: the `students` list rule cannot match a document that lacks
the field (see `studentIsListableBy` in `firestore.rules`).

Anonymous auth still exists, but not as a login. Three call sites sign in
anonymously when there is no current user:

| Site | Why |
|---|---|
| `ar-app/js/session-join.js` `ensureAuth()` / `join()` | reading `classSessions` to resolve a class code requires `request.auth != null` |
| `ar-app/analytics/firebase-service.js` `ensureAuth()` | best-effort auth for analytics writes; returns `null` outright in guest mode |
| `ar-app/js/data-erasure.js` `ensureAuthForWrite()` | `deletionRequests` create requires auth, and `ensureAuth()` refuses once guest mode is set |

Both `session-join.js` and `firebase-service.js` await the first
`onAuthStateChanged` tick before deciding, so an anonymous sign-in never
replaces a restored email session (`ensureAuth()` in `session-join.js`,
`firebase-service.js` `ensureAuth()`).

The entry gate on `ar-app/index.html` (the inline student login gate) admits a session only on
`user && !user.isAnonymous`, and short-circuits when
`sessionStorage['marsvet-entered'] === '1'` — which `continueAsGuest()` sets
after signing the browser out entirely (`ar-app/student-login.html` `continueAsGuest()`).
The gate then makes two reads under one shared 3-second **fail-open** budget:

- `deletedStudents/{uid}` exists → sign out and bounce to login (removal
  tombstone).
- `teachers/{uid}.activated === true` → bounce to login **without** signing out
  (a teacher session must not be admitted as a student on a shared device).

A stalled or failed read lets the student in. The rules are the boundary; the
gate is routing.

### Teachers: activation and the PIN

A `/teachers` document alone proves nothing — any authenticated session,
including an anonymous one, can create its own `teachers/{own uid}`. The trust
bit is `activated`, and `firestore.rules` defines:

```
isTeacher() = auth != null
              && exists(/teachers/{uid})
              && (teachers/{uid}.activated == true || teachers/{uid}.isAdmin == true)
```

The `teachers` write rules (`match /teachers/{teacherId}` in `firestore.rules`) split create from update
and lock two fields on both: a self-write may not set `isAdmin` true and may
not raise `activated` unless the caller is the designated admin or an existing
admin. An already-activated doc may keep its flag on an idempotent re-write. A
second `allow update: if isExistingAdmin()` is what the hub's Approve action
uses.

The PIN flow, end to end:

1. The admin sets the PIN in the hub's Admin tab (8–12 digits) or with
   `scripts/set-teacher-pin.mjs`, which reads it at a hidden prompt or from
   stdin (never as an argument) and needs 8+ characters; either writes
   `secureSettings/teacherActivation = { pinHash, updatedAt }`. The plaintext is
   never stored, and **only an admin can read the doc**.
2. `handlePinSubmit()` first refuses any account that already holds a
   `students/{uid}` doc (dual-role), before the PIN is sent, so that account
   reads the real reason rather than "PIN not accepted".
3. The designated admin skips the PIN and self-activates (`activateTeacher`).
   Everyone else writes `activationRequested: true` with
   `activationProof` = SHA-256(SHA-256(pin) + ':' + uid) (`activationProofFor`,
   `requestActivation`) and waits. **The rules check the PIN**: the
   `teachers/{uid}` rule recomputes the proof from `secureSettings` with a
   rules-context `get()` on the transition into a request, and refuses an
   account with a `students` doc. A refusal reads "That PIN was not accepted"
   (wrong PIN, or none set: the rules cannot say which without revealing
   whether a PIN exists). `activated` is deliberately absent from the payload —
   the rules permit a self-write that *lowers* `activated`, so stamping
   `activated:false` there de-activated real accounts over a network blip.
   The page used to read the hash and compare it in the browser, which served
   it to any registered account, and the request itself needed no PIN at all.
   The request, like any teacher profile, is taken only from a non-anonymous
   account whose e-mail the sign-in provider has verified
   (`isVerifiedAccount()`), and its `email` must be that sign-in e-mail, so the
   approval list shows the verified address, not one the requester typed. An
   e-mail/password account confirms its address through the link
   `handleRegister()` sends (`verify-screen`); Google accounts arrive verified.
5. An admin approves from the hub's Admin tab (`approveTeacher`,
   `ar-app/hub.html`), which sets `activated: true` and clears
   `activationRequested`.

Writes are raced against a 10 s deadline (`PROFILE_WRITE_TIMEOUT_MS`,
`teacher-login.html`) because an offline Firestore write never settles;
"queued" is reported separately from "confirmed" and is **not** treated as
activation (`withWriteDeadline()` in `teacher-login.html`).

**The PIN is checked by the rules.** The activation request carries
`activationProof = SHA-256(pinHash + ':' + uid)`, and the `teachers/{uid}` rule
recomputes it from `secureSettings/teacherActivation.pinHash`, which only an
admin can read (`tests/firestore-rules/teacher-activation-pin.test.mjs`). Only
the transition to `activationRequested: true` needs the proof. A PIN is 8–12
digits, because a refused request costs a guesser nothing and the rules cannot
count guesses; the hub refuses anything shorter.

### The designated admin

`isDesignatedAdmin()` in `firestore.rules` checks the `admin` custom claim on
the sign-in token (`request.auth.token.get('admin', false) == true`). Only the
Admin SDK sets a custom claim: `scripts/set-admin-claim.mjs`, run by the
"Admin claim" workflow with the account's uid. No e-mail, verified or not, an
anonymous session or a field the account writes counts, and admin moves to
another account without a rules deploy. The rule used to compare the token's
e-mail with a literal address, at first without `email_verified`, so a
registered copy of the address created `teachers/{attacker}` with
`isAdmin:true`, after which `isExistingAdmin()` stayed true from the persisted
doc (`tests/firestore-rules/admin-claim.test.mjs` pins the claim).

The repository holds no admin address. Three served pages used to, readable by
anyone who opened them. `ar-app/hub.html` and `ar-app/teacher-login.html` ask
the rules through `window.MARSVET_isDesignatedAdmin`
(`ar-app/firebase-config.js`): a server read of `researchArchive`, which only
`isDesignatedAdmin()` may read, made only when the token carries the claim.
The LA dashboard reads the `isAdmin` flag the hub stamps.
`tests/unit/admin-email-in-sync.test.mjs` fails if the rules compare a token
e-mail with an address again. The PX sandbox tools refuse a sandbox whose
Authentication holds an account with the claim (`px-lib.mjs`).

`isExistingAdmin()` (`firestore.rules`) is the runtime admin predicate:
an authenticated caller whose own `/teachers` doc carries `isAdmin == true`.
Admin gates: research-data deletes on `sessions` (no client deletes an `events`
doc, admins included: the stream is append-only), `secureSettings`
writes, `deletionRequests` and `erasureAudit` reads, `teachers` list, and
cleanup deletes on `customScenarios` / `assets` / `customScenes` /
`classLeaderboards`.

Revocation (`revokeTeacher()` in `ar-app/hub.html`) clears `activated`, `isAdmin` **and**
`activationRequested`, then sweeps every other `teachers` doc sharing the same
email — because the roster collapses rows by email and hidden duplicates
otherwise stayed activated.

### Client gates, and where they actually bind

Every teacher surface has its own gate. All of them fail **open** on a read
error, on the stated grounds that `firestore.rules` is the boundary and
ejecting a real teacher mid-lesson costs more.

| Surface | Gate | On read failure |
|---|---|---|
| `ar-app/hub.html` (head guard script) | redirect to `teacher-login.html` unless `teachers/{uid}.activated === true` | reveal page with `{uid, isAdmin:false}` scope |
| `ar-app/teacher-dashboard/dashboard.js` (auth gate) | redirect unless signed in non-anonymously **and** `activated \|\| isAdmin` | reveal, `isAdmin:false` |
| `ar-app/analytics/teacher-dashboard.html` (auth gate) | redirect unless `activated \|\| isAdmin` | (reveals) |
| `ar-app/student-login.html` (teacher notice) | shows a "you are signed in as a teacher" notice, keeps the student form | treated as not-a-teacher |

The hub publishes `window.MARSVET_TEACHER_SCOPE = { uid, isAdmin }`
(`hub.html`), which `attention-queue.js` and the dashboards use to build
the `where('teacherUid','==',uid)` clause the rules require of non-admins.
`localStorage['marsvet-admin']` (`hub.html`) governs only the visibility of
the LA dashboard's Clear Data button, which clears the dashboard's copy on the
device (the sample data and the copies of sessions the database holds; a session
the device has not sent stays) and deletes nothing in the database
(`analytics/teacher-dashboard.html` `clearDemoData`).

---

## firestore.rules

### Shared helpers

| Helper | Line | Meaning |
|---|---|---|
| `isTeacher()` | 24 | authed **and** `/teachers/{uid}` exists **and** `activated == true \|\| isAdmin == true` |
| `isExistingAdmin()` | 106 | authed and `/teachers/{uid}.isAdmin == true` |
| `isDesignatedAdmin()` | 116 | the token's `admin` custom claim is `true` (set by the Admin SDK only) |
| `isNonAnonymousAccount()` | 101 | `sign_in_provider != 'anonymous'` — weaker than `isTeacher()` on purpose, for the pre-approval PIN read |
| `isVerifiedAccount()` | 132 | `isNonAnonymousAccount()` **and** a token e-mail with `email_verified == true`: teacher profiles and new access requests |
| `teamOwnedByCaller()` | 41 | `createdBy` equal to the caller's uid; a legacy team (`createdBy` missing / null / `'teacher'`) only for the admin or a teacher whose `teacherClasses/{uid}` list (first 30) holds its `classId` |
| `studentIsListableBy(uid)` | 84 | `teacherUids` empty and `lastSeen` in the last 30 days (`studentSeenRecently()`), or `teacherUids` contains `uid`. Reads the field **directly** — `.get(field, [])` would make a field-less doc look unclaimed and re-open collection enumeration; an `is list` guard was measured to evaluate TRUE under `get` and FALSE under `list` and had to go |
| `strUnder(data, field, max)` | 159 | null-tolerant string cap. `data.get(f,'').size()` errors on a key present with value `null`, which denies the whole write |
| `isValidPendingSubmission()` | 198 | 14-key `hasOnly` lock + caps for the Recorder's submission |
| `isValidTeamDraft()` | 233 | 17-key lock, caps, `teamMetrics` key-locked to four fields |
| `isValidTeamDecision()` | 277 | 8-key lock + caps |
| `isOpaqueToken(v)` | 1683 | allowlist of pseudonym shapes: `S###`, `P###`, `P_<hex8>`, `T###`, `C##`, `SCH#`, `TCH#`, `S###-<suffix>`, `k_<hex8>` |
| `pseudonymMapValueIsOpaque()` | 1726 | 5-key lock + both id fields must be opaque tokens + `entityType` enum |
| `isValidQuestionnaire()` | — | Allowed keys, required fields for T1, T2 or T3, string caps, `ownerUidOk` and `questionnaireValuesOk()` for scale ranges, demographics and fixed options |
| `ownerUidOk(data)` | 170 | `teacherUid` absent, or a non-empty string of at most 128 characters (a list would pass `strUnder`, so the type is checked directly) |
| `ownsResponseOrAdmin()` | 182 | read of a stamped research response: `isTeacher()` **and** `resource.data.teacherUid == uid`, or `isExistingAdmin()`; an unstamped doc is admin-only |

### Collection-by-collection

`true` means the rule literally allows everyone, including unauthenticated
callers. `auth` means `request.auth != null` — which, as the file repeatedly
notes, is not a privilege boundary here. Blank means no rule, i.e. default
deny.

| Collection | read | create | update | delete | Validation |
|---|---|---|---|---|---|
| `users/{userId}` | `get`: owner or `isTeacher()`; **no `list`** | owner | owner | owner | — |
| `teachers/{id}` | `get`: self or admin; `list`: admin | self, `isAdmin`+`activated` locked | self (same locks) **or** any admin | — | field locks |
| `students/{id}` | `get`: self or teacher; `list`: teacher **and** `studentIsListableBy` | owner, blocked while a tombstone exists | same | `isTeacher()` | — |
| `deletedStudents/{id}` | `get`: self or teacher; `list`: teacher **and** `deletedBy == uid` | teacher | teacher | teacher (= Restore) | — |
| `sessions` | activated teacher matching `teacherUid` or admin | `auth`, own `userId` | `auth`, writer and ownership checks | — | `isValidSession()`, write-once stamps |
| `classSessions` | `auth` | teacher, `teacherId == uid` | teacher, owner or legacy-null, owner not reassignable | teacher, owner or legacy-null | ownership |
| `events` | activated teacher matching `teacherUid` or admin | `auth`, `isValidEvent()` | the same event again: own `userId`, nothing changed but `savedAt`, the server's time (immutable log) | — (append-only: no client, admins included; erasure runs on the Admin SDK) | — |
| `conditions` | `isTeacher()` | **`true`** | — | — | — |
| `interventions` | **`true`** | teacher | — | — | — |
| `writingSubmissions` | `isExistingAdmin()` | — | — | — | legacy, no live writer |
| `pendingSubmissions` | **`true`** | shape + `status=='pending'` | full valid overwrite **only while not `final`**, or a `{status,finalizedAt,finalizedBy}` diff that lands on `final` | **only while not `final`** (or no doc) | key-lock + caps |
| `teamDrafts` | **`true`** | shape | shape | teacher | key-lock + caps |
| `teamDecisions` | **`true`** | shape | shape; `optionId` and `submittedByRole` kept as first written | teacher | key-lock + caps |
| `teamSeats` | roster or team staff | roster, shape, `firstAt` and check-ins `== request.time` | same; a station's seat added once (an heir's role, `request.time`, only after the Recorder's 90 s of silence by `request.time`), never changed | team staff | key-lock + server time |
| `classLeaderboards/{classId}` | **`true`** | teacher, `classId.split('__')[0] == uid`, key-lock, ≤200 teams, `publishedBy == uid` | same | own-prefix teacher, or admin | id binding |
| `gradingDecisions/{eventId}` | teacher, own stamp (`teacherUid == uid`), or admin, **or** a student whose token email is in `teams/{doc.teamId}.roster` | teacher, `teacherUid == uid`, not for a colleague's team (`mayGradeTeam`) | teacher, own or legacy-null `teacherUid`, kept or set to `uid`, a changed `teamId` as on create | teacher, own or legacy-null `teacherUid` | owner stamp + team owner + roster scope |
| `customScenarios` | **`true`** | teacher, `ownerUid == uid` | owner or admin | owner or admin | owner stamp |
| `assets/{uuid}` | **`true`** | teacher, `ownerUid == uid` | owner or admin | owner or admin | owner stamp |
| `subjects/{id}` | **`true`** | teacher, id not `hvac-refrigeration`/`tourism`, `name.en/el` strings, `shortCode` 2–6, `trackColor` `#RRGGBB` | same | teacher, non-reserved id | shape |
| `customScenes/{id}` | **`true`** | teacher, id matches `^cs__<uid>__.*`, `createdBy == uid`, `image` < 400 000 chars, ≤8 hotspots | same | own id **or** `createdBy == uid`, or admin | id + field ownership |
| `teams/{id}` | owning teacher, any teacher for legacy unowned teams, admin, or verified roster member | teacher, `createdBy == uid` | owning teacher (admin or class teacher for legacy teams) or verified roster member joining, leaving, updating their own role or marking a full team | teacher-owner | affected keys and `studentMembershipOk` |
| `roleRotationHistory` | `auth` | `auth` | teacher, or `auth` with `roles` `changedKeys() == 0` — an existing holder cannot be rewritten, but adds **and removals** pass | teacher | map diff |
| `teamShares` | `auth` | `auth` | teacher, or `auth` with `changedKeys()==0` **and** `removedKeys()==0` | teacher | map diff |
| `diagnosticQuizzes` | **`true`** | teacher | teacher | teacher | — |
| `diagnosticResults` | `isExistingAdmin()` | — | — | — | — |
| `learnerProfiles` | `isTeacher()` | admin | admin | admin | never populated |
| `consents` | `isExistingAdmin()` | — | — | — | — |
| `consentRecords` | the account itself, or admin | the account itself (signed-in person, fixed shape, server time) | the account itself, same shape | admin | a student's own consent choice; kept through an erasure |
| `pretest_surveys` | `isExistingAdmin()` | — | — | — | — |
| `posttest_surveys` | `isExistingAdmin()` | — | — | — | — |
| `paper_micro_surveys` | stamped teacher or admin | signed in, seven fields plus optional `teacherUid` | signed in, identical retry at the response id | — | key-lock, owner stamp |
| `questionnaires` | `ownsResponseOrAdmin()`: the stamped teacher, or admin; unstamped admin-only | `auth` and `isValidQuestionnaire()` | `auth` and identical document only | — | required wave items, owner stamp |
| `paperProgress/{docId}` | `get`: teacher, legacy bare id or `docId.split('__')[0]==uid`; `list`: teacher **and** `teacherUid == uid`, or an admin | teacher, same id rule, `teacherUid == uid` if present | same | same | id + stamp |
| `aggregates` | `auth` | teacher | teacher | teacher | — |
| `team_metrics` | `auth` | `auth` | — | — | writer removed |
| `session_flags` | `get` by session owner or admin, `list` by admin | session owner or admin | session owner or admin | session owner or admin | `sessions/{sessionId}.teacherUid` |
| `schools` | `auth` | teacher | teacher | teacher | — |
| `classes` | `auth` | teacher | teacher | teacher | legacy |
| `teacherClasses/{uid}` | **`true`** | owner teacher, or admin; per-class `deliberationSeconds` (int 10–60), `infoMode` (`role`/`shared`), `leaderboardWeights` (`default`/`writing`/`collaboration`) and `cefrLevel` (`A1`/`A2`/`B1`/`B2`) checked on entries 0..9 | same | owner teacher, or admin | doc id == uid; settings range check |
| `teacherConditions/{uid}` | owner teacher, or admin | owner teacher, or admin | same | same | doc id == uid |
| `settings/{id}` | **`true`** except `conditionAssignments`, which is `isTeacher()` | teacher | teacher | teacher | — |
| `pseudonymised_ids/{id}` | `get`: `auth`; `list`: teacher | `auth` **and** `pseudonymMapValueIsOpaque()` | teacher, or `auth` touching only `assignedAt`/`updatedAt` | teacher | shape allowlist |
| `pseudonymised_ids_meta/{id}` | `auth` | `auth`; `studentCounter`: int `next` in 1..501 | `auth`; `studentCounter`: int, 1..501, strictly forward **or** healing a value > 500 | teacher | bounds |
| `secureSettings/{id}` | `isNonAnonymousAccount()` **and** no `students/{uid}` doc | admin (`teachers/{uid}.isAdmin`) | admin | admin | — |
| `deletionRequests/{id}` | `isExistingAdmin()` | `auth` + 7-key lock + caps + `status == 'pending'`; `teacherUid` only the filer's own, a teacher's, on a `P_` code with no `authUid` | **`false`** | **`false`** | key-lock |
| `erasureAudit/{id}` | `isExistingAdmin()` | **`false`** | **`false`** | **`false`** | Admin-SDK only |
| `hints` | **`true`** | teacher | teacher | teacher | — |
| `nudges` | **`true`** | teacher | teacher | teacher | — |
| `help-requests` | `isTeacher()` | 9-key lock + caps incl. `note.en`/`note.el` under 1024 chars (**no auth**) | teacher | teacher | key-lock |
| `client_errors` | admin, or the teacher the report names (`teacherUid`) | 10-key lock + caps, `teacherUid` through `ownerUidOk`, `timestamp` deliberately uncapped (**no auth**) | **`false`** | **`false`** | key-lock |

Collections with no match block fall to default deny. Two are named in the file
as deliberately removed: `sessionControl` and
`messages` (both noted in `firestore.rules`).

### Recurring patterns worth knowing

**`request.auth != null` is not a check here.** Students sign in for real, so
that predicate is true for the whole cohort. Nine blocks in the file record a
rule that was written as though it meant "a staff member": `users`,
`sessions`/`events` (`firestore.rules`), `conditions`,
`gradingDecisions`, `learnerProfiles`, `secureSettings`, `pseudonymised_ids`,
`client_errors`, `help-requests`. A further note in the file covers the
research response collections — `diagnosticResults`, `consents`,
`pretest_surveys`, `posttest_surveys`, `paper_micro_surveys`, `questionnaires`
(the RESEARCH RESPONSE COLLECTIONS note in `firestore.rules`). A session flag follows
the owning session's teacher stamp for individual reads and writes. Only admins
can list flags or access flags for missing or unstamped sessions.

**The teacher-scoped read model.** `sessions` and `events` carry `teacherUid`,
stamped at write time from the `classSessions` doc resolved at class-join
(`ar-app/js/session-join.js` `join()` stores it; `la-module.js` /
`firebase-service.js` stamp it). The stamp is write-once on `sessions`
(`match /sessions/{sessionId}` in `firestore.rules`), and the update rule on `events` takes
only the same event again, stamp included.
Rules are not filters, so non-admin list queries **must** carry
`where('teacherUid','==',uid)`; unstamped legacy/solo docs (`teacherUid` absent
or `null`) are admin-only by construction, because the owner comparison errors
and a raised rule denies.

**The survey collections follow the same model** (owner decision, 30 October
2026: records are isolated per teacher, questionnaires included).
`questionnaires` and `paper_micro_surveys` were readable by any activated
teacher; each answer now carries `teacherUid` and `ownsResponseOrAdmin()` lets
only that teacher, or an admin, read it. The writers stamp the owner when the
answer is built, so a queued retry keeps it: `research-questionnaire.html`
(`owningTeacherUid`) takes a signed-in student's class-session link
(`marsvet-active-class-session.teacherUid`, the value `la-module.js` stamps on
their sessions and events) and nothing else; at a kiosk (no sign-in) it, and
`components/paper-micro-survey.js` (`pmsOwningTeacherUid`), take the teacher
signed into the hub on the device (`marsvet-classes-owner-uid`) first, then the
class-session link. No owner means no field (never `null`), so the answer is
admin-only like every answer written before the stamp. The readers scope on
the stamp: the hub's CSV/JSON export through `scopeResearchQuery`, the analysis
export through `_surveyCollection` (`FirebaseService._scopedCollection`); an
admin reads unscoped and so still reaches the older answers. The stamp is
written by a student's device and the rules cannot verify it against a class
(any anonymous session may create), so it governs who may READ, not who may
write: a forged stamp can put junk in a teacher's view, as any open-create
collection can, but cannot open another teacher's answers. Pinned on the
emulator by `tests/firestore-rules/survey-teacher-scope.test.mjs`, which also
records the questionnaire create's expression-budget headroom before and after
the stamp.

**Colliding device-local class ids.** `C01` is minted per device, so two
teachers' first classes share an id. Every collection that could be scoped by
`classId` is instead bound to the owning uid: `teams.createdBy`,
`classSessions.teacherId`, `paperProgress/{uid}__{classId}`,
`classLeaderboards/{uid}__{class}`, `teacherClasses/{uid}`,
`teacherConditions/{uid}`, `customScenes/cs__{uid}__…`,
`customScenarios/{uid}__{baseId}`.

**Legacy escapes are explicit.** `teams` and `classSessions` keep an unowned-doc
escape (`createdBy` missing / `'teacher'`, `teacherId` null) so pre-ownership
classes stay manageable. For `teams` writes the escape is narrowed to the admin
and a teacher whose class list holds the team's `classId`; class ids collide
across teachers, so `scripts/adopt-legacy-teams.mjs` gives such teams their
real owner, and no new team is made without one. `deletedStudents` deliberately has **no** escape —
`deletedBy` has been written since the first commit.

**Deletes that stay open.** `pendingSubmissions` delete stays open to anyone
while the doc is not `final`, because the 30-second undo strip is a delete and
the actor is anonymous; a `final` doc cannot be deleted, which closes the
delete-then-recreate rewrite of a finalised report (the comment above
`allow delete` in the `pendingSubmissions` block). `teamDrafts` and
`teamDecisions` had their deletes closed to `isTeacher()`; their *writes*
remain unbindable to a team, and the file says so out loud: "The delete rule
closes destruction, not forgery."

**Coverage.** `tests/firestore-rules/` holds the emulator suites — one file
per collection, sharing `helpers.mjs`, beside topical suites such as
`adversarial.test.mjs`, `students-scoped-list.test.mjs`,
`students-scoping-feasibility.test.mjs` (a feasibility probe that runs a
hypothetical scoped `students` list rule against the emulator, not a guard on
the shipped rules), `student-readable-secrets.test.mjs`,
`undo-and-revision.test.mjs`, `student-reads-own-grades.test.mjs` — run
by `cd tests && npm run test:rules`, which spawns its own emulator.
`tests/audit-production-rules.mjs` (`npm run test:prod-rules`) asks the **live**
database what an unauthenticated, untokened client can read and compares it
against the rules file, deriving the expectation from the rules themselves
(a collection is expected public iff its read condition is literally `true`).
Once App Check is enforced for Cloud Firestore, those untokened probes are all
refused before the rules run; the audit then reports the public collections as
not checkable from outside, still fails on anything readable, and checks the
deploy by comparing the released ruleset with the rules file instead.
It exists because a push-triggered, path-filtered rules deploy died at runner
allocation three times and left three security fixes green on `main` while
Firestore enforced the previous rules.

`.github/workflows/firebase-rules.yml` deploys `firestore:rules` and
`firestore:indexes` only, on pushes touching `firestore.rules`,
`firestore.indexes.json` or `firebase.json`, plus a self-healing
`workflow_run` trigger on a successful `Tests` run. **No workflow deploys
`storage.rules`.**

### Where the model doc and the rules disagree

| The security model says | The code says |
|---|---|
| lists `teams` among the team-scoped writes | `teams` create is `isTeacher()` only (`match /teams`). Students get the update branch, restricted to six membership fields and to a caller whose token e-mail is on that team's roster. |
| `docs/APPCHECK.md` (opening paragraph) lists `writingSubmissions` as an ingest collection that must accept anonymous writes | `writingSubmissions` has only `allow read: if isExistingAdmin()` (`match /writingSubmissions/{submissionId}` in `firestore.rules`). No create rule; the collection has no live client. |
| "Collections that only the teacher console writes are gated to `isTeacher()`: `classSessions`, `interventions`, …" | Additionally: `classSessions` writes are owner-scoped and the owner cannot be reassigned (`match /classSessions/{sessionId}`); `interventions` allows create only (`match /interventions/{interventionId}`); `hints`, `nudges` and `interventions` are **publicly readable**. |
| "Keep the two processor implementations in sync." | There is one processor, `scripts/process-deletion-requests.mjs`; the repository holds no Cloud Function. On a mark failure it leaves the request `approved` for retry, and it acts only on an approved request. |
| The erasure section names four `keyField` mappings (`participantId`, `studentId`, `pseudoId`, "`pseudonym` elsewhere") | `help-requests` uses `studentId`. At purge `redactReportField` strips author identifiers from `pendingSubmissions` and `teamDrafts` while keeping both copies of the report. |

One more gap the rules file names about itself (`help-requests` update and
delete used to be `request.auth != null`, so any signed-in student could
resolve or delete another class's help request; they are `isTeacher()` now,
matching the block's own comment):

- `secureSettings` read is explicitly **not** a boundary
  (`match /secureSettings/{docId}` in `firestore.rules`): sign-up is open, so a second account holding no
  `students` doc reads the PIN hash. Closing it (the rules-side PIN check
  above) is a recorded project decision, not implemented.

---

## storage.rules

Storage is dormant. No workflow deploys these rules.

```
match /teacher-uploads/{ownerUid}/{fileName} {
  allow read:   if true;
  allow write:  if request.auth != null
                && request.auth.token.firebase.sign_in_provider != 'anonymous'
                && request.auth.uid == ownerUid
                && firestore.get(/databases/(default)/documents/teachers/$(request.auth.uid)).data.activated == true
                && request.resource.size < 5 * 1024 * 1024
                && request.resource.contentType.matches('image/(png|jpeg|webp|gif)');
  allow delete: if request.auth != null && request.auth.uid == ownerUid;
}
match /{allPaths=**} { allow read, write: if false; }
```

Reads are public so students can display the images. Students also sign in
with e-mail or Google. Uploads require an activated teacher writing to their own
folder, which requires cross-service access to Firestore when Storage is enabled.
The separate delete rule allows the signed-in folder owner to delete files.
The `storage.rules` header recommends App Check before going public.

Nothing writes here today. `MARSVET_uploadImageAsset()`
(`ar-app/firebase-config.js`) returns the inline base64 data URL
unchanged unless `window.STORAGE_UPLOADS_ENABLED` is true, and that defaults to
false (`window.STORAGE_UPLOADS_ENABLED` in `firebase-config.js`). Any upload error also falls back to base64, so a
misconfiguration cannot block a teacher. The companion Firestore collection
`assets/{uuid}` is an owner-stamped provenance index (read-open, owner-write).

Teacher-authored AR scenes take the other path entirely: `customScenes.image` is
a client-downscaled JPEG data URL embedded in the document, capped at 400 000
characters by the rule. Deleting the scene doc deletes its image with it — the
rules file flags that as the retention story and asks for it to stay that way
(the comment above `match /customScenes` in `firestore.rules`).

---

## App Check: current enforcement posture

**Tokens minted, not enforced.**

`ar-app/firebase-config.js` sets `window.APP_CHECK_SITE_KEY` to the registered
reCAPTCHA v3 site key, and keeps the same value beside it as
`APP_CHECK_SITE_KEY_PARKED`, so parking it again (setting the active one to `''`)
is one line. `MARSVET_initAppCheck()` returns immediately on an empty key.

History: the key went live once and was rolled back on 2026-07-27. The token
exchange returned **403** and the reCAPTCHA console reported **0 total requests**,
because the secret stored in Firebase App Check did not match the key pair. An
activated key that cannot mint is pure cost: `activate()` runs with
`isTokenAutoRefreshEnabled = true`, so the SDK retries a call that cannot succeed
and every Firestore request waits on a 403 before proceeding untokenised. That
surfaced as the hub loading with "insane lag". On 2026-11-19 the secret was
pasted again, a real browser on the live origin got a token at once, and the key
was restored.

The condition that keeps it on is a command, not a judgement: the probe against
the deployed site (`node scripts/appcheck-traffic.mjs`, or `getToken(true)` in a
real browser there) must print `TOKEN: yes`. Enforcement is a separate, later
step, after a week of Console metrics close to 100% verified.

Even when the key is set, `MARSVET_initAppCheck()` **skips activation** on
`localhost`, `127.0.0.1`, `0.0.0.0`, `[::1]` and `::1` unless
`APP_CHECK_DEBUG_TOKEN` is set (`firebase-config.js`), because a
domain-bound key logs a reCAPTCHA error on every load and that turned the
`e2e-smoke` "page loads without console errors" gate red on three pages, which
stopped `Tests` concluding success, which made the deploy workflow skip.

Call site: `MV.fb.ensure` (`ar-app/js/fb/fb-init.js`), right after it makes
the app or finds it there, for every caller that passes `appCheck: true` (or
`'ifCreated'`, only when that call made the app):
`ar-app/analytics/firebase-service.js` `init()`, `ar-app/js/session-lock.js`,
`ar-app/js/ar-session-guard.js`, `ar-app/js/leaderboard-system.js`,
`ar-app/hub.html`, `ar-app/teacher-dashboard/dashboard.js`,
`ar-app/teacher-login.html`, `ar-app/student-login.html`,
`ar-app/scene-viewer.html`, `ar-app/analytics/teacher-dashboard.html`,
`ar-app/paper-survey.html`, `ar-app/research-questionnaire.html` (the pages'
code in `ar-app/js/pages/`). The full list is in
[APPCHECK.md](../APPCHECK.md), "Files involved".
`ar-app/js/demo-mode.js` forces the key to `''`.

The two operator scripts:

| Script | Does |
|---|---|
| `scripts/app-check.mjs` | Reads and sets `enforcementMode` (`OFF` / `UNENFORCED` / `ENFORCED`) via the `firebaseappcheck.googleapis.com` REST API — the Firebase CLI has no App Check commands. Default service `firestore.googleapis.com`; `--all` covers Storage and Identity Toolkit too. |
| `scripts/appcheck-traffic.mjs` | Drives a real browser at `https://ar-vet.web.app` (the key is domain-bound; other origins are refused) and reports whether a token minted. |

`--set ENFORCED` **refuses** unless the *deployed* `firebase-config.js` carries
a non-empty `APP_CHECK_SITE_KEY` — `liveSiteKeyConfigured()` fetches production,
not the repo (`scripts/app-check.mjs`), and the guard in its `main()`
prints the recovery steps and exits 1. `--set OFF` and `--set UNENFORCED` are
never gated, because the fastest recovery from a bad enforce must not depend on
the check that is failing.

`--force` overrides that refusal: the guard condition carries `&& !args.force`,
so a forced run skips the refusal and falls through to the warning branch that
follows it — `[app-check] --force: enforcing with NO live site key. Expect
total outage.` — before applying ENFORCED. The help text and the refusal
message both say so; it is the wrong answer during a live session (pinned by
`tests/unit/app-check-force.test.mjs`, which executes the guard).

The traffic generator is **structurally read-only**: its only Firestore call is
`.doc(id).get()`, against a sentinel id (`__appcheck_probe_does_not_exist__`) in
the `subjects` collection, which holds curriculum content and nothing about a
student. `tests/unit/appcheck-traffic-readonly.test.mjs` asserts the absence of
every Firestore write verb so the property survives editing. The stated reason:
the study's subjects are minors, and "fake traffic" must never become
"fake data".

Three unit tests pin the inert state: `app-check.test.mjs`,
`app-check-readiness.test.mjs`, `app-check-enforcement-guard.test.mjs`.

**What the inert state costs.** App Check is the named defence for the
collections rules cannot close. `tests/audit-production-rules.mjs` (`KNOWN_EXPOSED`) lists
three as known-exposed and reports them on every run rather than waiving them:
`pendingSubmissions`, `teamDrafts`, `teamDecisions` — students' in-progress and
submitted writing, answering an unauthenticated read carrying no token. Their
doc ids are deterministic — `{teamId}__{scenarioId}__loc{N}` for
`pendingSubmissions` and `teamDrafts`, `{teamId}__{scenarioId}__{decisionId}`
(no location segment) for `teamDecisions` — so any client that
knows a team's id can also overwrite. A successful anonymous read of those three
is also the most direct evidence available, without console access, that App
Check enforcement is still off.

---

## The consent model

### The wall

`ar-app/index.html` ships `#consent-screen` as the active screen. A head script
(in `index.html`) defines `MARSVET_hasDecidedConsent()` — true when either
`marsvet_research_consent` or `marsvet_guest_mode` exists in localStorage — and
stamps `html.consent-already-given` so the form is never painted for someone who
has already decided. `checkConsentOnLoad()` in `ar-app/app.js` is
authoritative: a stored record **or** guest mode advances to the landing screen;
otherwise `ConsentManager.initConsentScreen()` runs and the wall stands.

Two checkboxes are required — `consent-data-collection` and
`consent-anonymized-publication` (results published without the student's
name). The notice says the data is pseudonymised, lists the device details a
session keeps, says that a parent or guardian of a student under 18 also
consents on paper, and points to the study's information sheet for contacts and
retention. The Accept button
stays disabled until both are ticked, and is re-evaluated on `pageshow` because
Safari's back-forward cache restores ticked boxes without firing `change`
(`ConsentManager.initConsentScreen()` in `app.js`).

`acceptConsent()` (`app.js`) stores the record, clears guest mode, sets
`FirebaseService.guestMode = false`, mints the participant's `S###` at the moment
of first consent, and persists the pseudonym mapping to Firestore **after**
ensuring an auth session — the `pseudonymised_ids` rules require
`request.auth != null`. It first restarts the clocks of the story, the station
and its phase (`_restartClocks`), so a consent given in the middle of a lesson
records no time from before it.

`declineConsent()` (`app.js`) asks for confirmation (saying that the
student can still work with the class team, and that nothing is collected for
research), then stores
`{ dataCollection:false, anonymizedPublication:false, declined:true }`, sets
`LA.isActive = false` and `FirebaseService.guestMode = true`, and lets the
student into the app.

### The choice follows the account

For a signed-in student every consent, decline and withdrawal is also written to
`consentRecords/{uid}` (`js/consent-record.js`). When the student signs in on
another device, a refusal held by the account is adopted there: the device gets
the same stored state a decline or withdrawal leaves, and collection stops
(`ConsentRecord.sync`, the `marsvet:consent-adopted` listener in `app.js`).
Consent itself is not adopted; it is given on each device, because giving it also
mints the device's pseudonymised id. A change made offline stays pending
(`marsvet_consent_sync`, kept by the withdrawal sweep) and is pushed later, so an
older account record never overwrites it. "Delete my data" waits up to three seconds
for this write before it clears Firestore's copy on the device, which would cut the
write off.

### Guest mode

The rule lives in `ar-app/js/guest-mode.js` with no dependencies, so pages that
do not load `app.js` can ask the same question. `ConsentManager.isGuestMode()`
delegates to it (`ConsentManager.isGuestMode()` in `app.js`). It is true when
`localStorage['marsvet_guest_mode'] === 'true'`, or the consent record carries
`declined === true` or `dataCollection === false`. It **fails false**: absent or
unreadable storage is "has not decided", not "is a guest" — the wall, not
`isGuestMode()`, is what stops collection before a choice is made.

That file exists because four analytics guards were shaped
`if (window.ConsentManager && ...isGuestMode())`, and `ConsentManager` lives in
`app.js`, which `scene-viewer.html` — the AR surface where most of a lesson
happens — does not load. Measured with a declined student in storage:
`index.html` blocked writes; `scene-viewer.html` did not, and had already
recorded three research events.

What guest mode stops: `FirebaseService._isWriteBlocked()`
(`ar-app/analytics/firebase-service.js`) short-circuits `saveSession`,
`saveEvent` and `saveEventsBatch`, and
`ensureAuth()` returns `null` outright. `LA.isActive` is set false.

The team's records are written directly by `session-lock.js`, `app.js` and
`decision-system.js` and never pass through that module, so each asks for itself:
the device of a student who declined or withdrew sends no report or draft
(`_collectionWithdrawn` in `app.js`, `_consentWithdrawn` in `session-lock.js`) and
no team answer, vote or suggestion (`_researchWithdrawn` in `decision-system.js`).
The Recorder's seat passes to a teammate who takes part, so a team where nobody
takes part sends no report. What the student shares for the team is published
without their code (`by: null` in `_publishTeamShares`). Do Not Track is honoured
on the `FirebaseService` gate only (the `MARSVET_doNotTrack` check): it leaves the
student's own work alone.

A guest is not signed in at all: `continueAsGuest()` signs the browser out, runs
`MARSVET_clearStudentState()`, calls `MARSVET_setGuestMode()` to store the guest
flag and declined consent in localStorage, and sets
`sessionStorage['marsvet-entered'] = '1'` so the login gate lets them through,
and only then awaits `MARSVET_clearFirestoreCache()` before
`location.replace('index.html')`. The sweep runs before the guest decision
so the app skips the consent screen. Guests are never rostered — the landing
copy and the tour's last step swap to guest variants
(`app.js`, `tour.s5.body.guest`).

The questionnaire kiosk carries its own copy of the rule because it loads no
`app.js`: `consentWithdrawn()` in
`ar-app/js/pages/research-questionnaire/questionnaire.js`
reads the same two keys directly, and answers `false` on anything it cannot
read, because a paper-arm student has no app consent record and must not be
turned away. A refusal shows its reason in place of the questions
(`showNotInResearch()`), and `submitQuestionnaire()` refuses too.
`ar-app/paper-survey.html` loads `js/guest-mode.js` and asks it
(`pmsConsentWithdrawn()` in `ar-app/components/paper-micro-survey.js`): the page
says why and does not open the questions, and Submit refuses too.

On both pages the refusal speaks for the student whose device it is. On a device
where a teacher is signed in to the hub (`marsvet-classes-owner-uid`; on the
questionnaire page also with no research code of a student on it) it was left by
a student who used the app there before, so the kiosk stays open to the class.
A kiosk knows a student only by the class and name they type. That code is not
linked to an account, so neither page can tell that a student who types their
name on the teacher's device has refused in the app.

Waiting answers stay on the device while the refusal is there, and are neither
sent nor deleted. At a teacher's kiosk that holds for the answers given in the
app or on the student's own phone (an `S###` code in the questionnaire queue,
`_ownPhone` in the micro-survey queue), and the kiosk's own are sent.

### Withdrawal

`handleRevokeConsent()` (`app.js`) asks one question with explicit
button labels — "Delete my data" / "Keep my data". Cancel, Escape and
click-outside all resolve to keep; nothing is deleted unless the destructive
button is chosen.

The button stands on Team Setup, which a student of a paper class never sees:
`_routeToPaperLanding()` sends them to their profile. A signed-in one has it in the
profile's Research tab (`showPaperConsent()` in
`ar-app/js/pages/student-progress/progress.js`). It opens `index.html?consent=1`,
where the notice of a paper class stays on screen with the same buttons
(`_paperConsentView()`, `maybeShowPaperNotice()` in `app.js`), so the question, the
request and what leaves the device are the same for every student.

`ConsentManager.revokeConsent(clearData)` (`app.js`) then, in order:

1. Sets `marsvet_guest_mode = 'true'` **first**, so analytics stop before
   anything else runs.
2. Writes a revocation record (`declined:true, revoked:true, revokedAt`,
   `previousConsentTimestamp`) over the consent key.
3. Sets `LA.isActive = false`.
4. If `clearData`, attempts each deletion request while the ids still exist.
   If any request lacks both server confirmation and a saved retry, the sweep
   stops here. `handleRevokeConsent` keeps Firestore persistence and the retry
   button available and asks the student to try again online.
5. With `clearData`, `_dropOwnEntriesFromSharedQueues()` removes the student's
   answers from `marsvet_questionnaire_queue` and `marsvet-paper-micro-surveys`.
   It also filters `marsvet-fb-offline-queue` in memory and on disk. Sign-out
   keeps unsent sessions and events, so the queue can span several students.
   The filter keeps only rows with a different participant ID.
6. The localStorage sweep keeps the consent record and its sync marker, the
   guest flag, `marsvet-erasure-queue`, the two answer queues and any filtered
   analytics queue with classmates' work. It keeps `marsvet-owner-uid` too: the
   student stays signed in and on their team, so the reload reads the pseudonym
   and the team's report again, and the next account to sign in on the device
   clears them only if the mark names somebody else. It then clears
   sessionStorage.
7. Calls `RoleCompliance.clearState()`, because a module
   holding an in-memory copy writes it straight back on the next save.

**What withdrawal stops:** all analytics collection (LA and every
`FirebaseService` write path), immediately and before the erasure request is
even filed, and the team's report, draft, answer, votes and suggestions from this
device (see Guest mode). **What it does not stop:** the student keeps working with
the team, and the teammates who take part send the team's work. A help request
and the claim of a role are still written, since the lesson needs them.
Server-side data is not removed by withdrawal alone; it is removed by the
erasure pipeline, and only if the student chose "Delete my data".

`handleGrantConsent()` (`app.js`) is the reverse: clear both keys, clear
`FirebaseService.guestMode`, remove the `consent-already-given` class and re-show
the wall.

---

## The GDPR erasure pipeline

### Filing a request

`ar-app/js/data-erasure.js` files a `deletionRequests` document. It cannot
execute the cascade itself — rules deny client deletes on the research
collections by design.

`ConsentManager.revokeConsent(true)` resolves the id set first
(`ConsentManager.revokeConsent` in `app.js`). The identifier actually stamped on `events`/`sessions` is
the LA module's spec-format `participantId` (localStorage
`marsvet-participant-id`), and one id is not enough: a device that could not
reach the central reservation logs under a **provisional** id (`S001-k3f9x2q`)
and keeps those rows when the final `S###` lands. So
`PseudonymisedIds.getDeviceStudentIds()` returns every id the device has
stamped, and **one request is filed per id**, each carrying the same `authUid` —
one request per id rather than an `aliases` array, because the
`deletionRequests` rule key-locks the shape and the processor already cascades a
single pseudonym correctly. Each filing is awaited, so "filed or durably
queued" is true before anything is wiped.

`fileRequest()` (`data-erasure.js`) signs in directly rather than through
`FirebaseService.ensureAuth()`, which returns `null` once guest mode is set —
and guest mode is set first. Both the sign-in and the `add()` are raced against
timeouts (6 s and `FILE_TIMEOUT_MS = 6000`), because an offline Firestore write
never resolves nor rejects, and everything the student is waiting for happens
after that await: the local wipe of the on-device identity map, and the
confirmation. Clearing Firestore persistence can discard a timed-out write.
`enqueue` reports whether `writeQueue` saved the retry in localStorage
(`marsvet-erasure-queue`). `drainQueue` runs on `online` and 5 s after load.

The document shape, matching the rule's `hasOnly` lock exactly:

```js
{
  pseudonym: <spec-format id> | null,
  authUid:   <auth uid> | null,
  requestedAt:    serverTimestamp(),
  requestedAtIso: <ISO string>,
  status: 'pending',
  source: 'client-revoke-consent' | 'client-drain-queue'
}
```

**For the answers of a paper student at the shared computer** nobody is signed in
who could ask. They stand under a `P_` code made from the typed class and name, and
there are two ways to them:

- The student has also signed in, and typed their class and name in a questionnaire
  there: that row's `paperStudentId` names the code, and the processor follows it from
  the student's own request (below).
- The teacher asks, in the class's Grading tab, "Delete a paper student's answers"
  (`mcPpdFind` in `ar-app/js/pages/hub/controller.js`). The hub makes the code from the
  class and the name as they are typed at the survey (`PseudonymisedIds.paperCodesFor`,
  which only reads), counts the teacher's own answers under it, says that everybody who
  wrote exactly that name in that class loses theirs, and files `{pseudonym: <the code>,
  authUid: null, teacherUid: <the teacher>, …, source: 'hub-paper-answers'}`. The typed
  name is in no record, no storage and no log.

No PII flows through `deletionRequests`. Create requires `request.auth != null`
because the cascade keys off `pseudonym` and no rule can prove a caller owns
one; the queue pairs pseudonyms with auth uids, so reads are admin-only
(`match /deletionRequests/{requestId}` in `firestore.rules`). An admin can
approve or reject a pending request in the hub. Only the processor advances
an approved request.

### The processor

`scripts/process-deletion-requests.mjs` is the only processor: the project is on
the Spark plan, which runs no Cloud Functions.

Three modes, all idempotent, all needing Google credentials (keyless federation in CI; gcloud's application-default sign-in locally, no key file):

| Mode | Command | Effect |
|---|---|---|
| MARK (default) | `node scripts/process-deletion-requests.mjs` | tag matching docs `_erasurePending` / `_erasureRequestId` / `_erasureMarkedAt`, write an `erasureAudit` record, move the request to `status:'marked'` with a `purgeAfter` deadline |
| PURGE | `… --purge` | `purgeExpired` repeats `markRequest` for each expired request using its original id and deadline. It redacts shared documents, deletes tagged records and the learner's account, then sets `status:'done'` and drops the request's identifiers. The audit loses them after `ERASURE_KEEP_PAIR_DAYS` (35 days by default). Until then `purgeLateRows` deletes, on every run, what a second phone of the learner still sends under the old pseudonym; never for a paper code, or for a number that an account holds now. |
| CANCEL | `… --cancel <requestId>` | strip the three tags from every doc marked for that request, put the held team reports back (`releaseHeldReports`), do the same for the requests that followed the student's paper codes, `status:'cancelled'` |

`--dry-run` works in all three. `ERASURE_GRACE_DAYS` defaults to 7.

For an approved `S###` without `authUid`, `markRequest` looks up
`studentIdClaims.pseudoId`. Exactly one match supplies the account uid for the
request, audit and purge. Zero or multiple matches are logged by request id
and only the pseudonym is processed. This lookup runs after approval.

A phone files one request for each id it has had, all with its account. The
purge of one waits while another of them is `pending`, and the output names
both by request id: the reports of both can stand under one session, which the
purge would take. A cancel leaves the team's session while a report kept for
another request still stands under it (`releaseHeldReports`).

For `P_` codes, `markWhere` collects `teacherUid` across every matching page of
the cascade before any batch commits. A missing teacher counts as its own value.
If values differ, `markRequest` returns the request to `pending` for an admin.
The same check at purge catches collisions that arrived during the grace period.
`unmarkRequest` releases earlier tags for that request. The entry of the code in
`pseudonymised_ids` is made on the device and names no teacher, so it does not count.

Two students of one class who type the same name share a code, so a code is erased
without a person's decision only when `paperCodeHeld` finds every row under it, in every
collection, to be of one teacher:

- `autoReview` approves a request with `teacherUid` when that teacher owns every row. Else it
  stays `pending` with the reason in `lastError` and `autoReview.reason`.
- `followPaperCodes` runs when an approved request of a signed-in student is marked, while
  their questionnaires are still there. Each code they name becomes a request of its own,
  `<requestId>-paper-<n>` with `fromRequest`, its own grace week, purge and audit. It
  starts as approved if the rows are of the teacher of the questionnaire that names it
  and no other student's questionnaire names it, else as `pending` with the reason in
  `lastError`. The student's own request never waits for it, and a repeated run files no
  second one. Cancelling the student's request cancels these too.

Both are checked again at every mark until the purge, which also removes
`questionnaires.paperStudentId` where a remaining row still names the code.

The GitHub Actions workflow `.github/workflows/erasure-processor.yml` runs
REVIEW + MARK then PURGE daily at 03:15 UTC, with a `concurrency` group so two
runs cannot interleave, and `workflow_dispatch` inputs `dry_run` and
`skip_purge`. REVIEW approves the pending requests that prove the filer owns
the pseudonym (`ownershipOf`); the rest wait for an admin in the hub. It signs in
to Google through `scripts/ci-google-auth.sh`: keyless only (Workload Identity
Federation, accepted from `main` only; the key secret it fell back to was
deleted on 2026-11-19), and it fails loudly when the federation is missing or
refuses, because the previous state was silence. CANCEL is manual.

### Every collection the cascade touches

**Keyed cascade** (`CASCADE`) — queried by `where(keyField,'==',pseudonym)`,
marked, then hard-deleted:

| Collection | keyField |
|---|---|
| `events` | `participantId` |
| `sessions` | `participantId` |
| `consents` | `pseudonym` |
| `questionnaires` | `studentId` |
| `paper_micro_surveys` | `studentId` |
| `diagnosticResults` | `pseudonym` |
| `writingSubmissions` | `pseudonym` |
| `help-requests` | `studentId` |
| `erasureHeld` | `participantId` |
| `pseudonymised_ids` | `pseudoId` |

The field names are **not** uniformly `pseudonym`, and once were: the cascade
queried a field `events` and `sessions` never had, so the two collections
holding all the research data were silently skipped.

**Uid-keyed** (`UID_KEYED`) includes `users`, `students` and `studentIdClaims`. `students` matters most
— it is the only collection reached by *key* that holds a real identity (name +
email) rather than a pseudonym. Two more carry identity and are reached only by
the redactors below: `teams.roster` (emails, `redactTeamMembership`) and `deletedStudents`
(name + email, `scrubDeletedStudentTombstone`).

`TAGGED_COLLECTIONS` is **derived** from both lists (`TAGGED_COLLECTIONS`), not repeated: a
collection named in only one place would be MARKed and never purged, which is
an erasure that reports success and leaves the data behind.

**Purge-time redactors** — documents that are shared, or hold the pseudonym in
an array element or a map key/value where no `where()` can reach it. Such
documents are **never marked**, only redacted at purge, and the document is kept:

| Function | Collection | What it removes |
|---|---|---|
| `redactTeamMembership` | `teams` | the leaver's `members[]` entry and any roster e-mail matched from that entry. A teacher's roster-only e-mail stays. A team whose members all withdraw is left empty. |
| `redactPaperProgress` | `paperProgress` | the pseudonym from `students[]` and the `weeks.<W>.<pseudonym>` sub-map (attendance, grades, teacher's free-text note) |
| `redactRoleRotation` | `roleRotationHistory` | `roles.<role>` entries whose **value** is the pseudonym |
| `redactTeamShares` | `teamShares` | `shares.<role>` entries whose `by` is the pseudonym |
| `redactReportField` | `teamDrafts` | only `writerUid` matching the account. The team keeps the text. |
| `redactReportField` | `events`, `sessions` | After the participant's rows are deleted, purge removes their `userId` from any remaining rows they uploaded for a classmate on a shared device. |
| `redactReportEvents` | `events`, `erasureHeld` | In reports recorded, or taken back, on a teammate's device, the value of `data.recorderStudentId` becomes `erased`, and the writer's time on it goes (`data.timeSpentSeconds`, `data.recorderSubmittedAtMs`). The event stays the teammate's; the Grading card then names nobody as the sender. |
| `redactReportField` and `redactFinalizedBy` | `pendingSubmissions` | only `recorderStudentId` and `finalizedBy` values matching the pseudonym or uid. The team keeps the text and any other teammate's attribution. Purge and cancel also clear tags left by earlier processor versions. |
| `scrubDeletedStudentTombstone` | `deletedStudents` | `name` and `email`. The doc itself must survive — it is what blocks a re-registration. |

The `teams` cost is stated rather than hidden: for the seven-day grace window
the withdrawing learner stays visible in their team, because tagging the
document would make the team disappear for the three teammates who did not
withdraw.

**The team's reports stay the team's.** Grading and the grade file count a report
by the `writing_submission` event of the device that sent it, as a rule the
Recorder's. The mark step does not hide that event. It rewrites it in place as
the team's own record (`keepTeamReport`; `scripts/team-record.mjs` lists the
fields that may stay): the text, the counts made from it, the automatic mark, the
station and the team. The student's code, account, session and times are not on
it. Its document id stays, because the teacher's grade is kept under it, and it
gets a session of the team (`sessions/teamrecord_<hash>`, `teamRecord: true`)
that names no student and gives the lesson's hour. A teammate who wrote the
report stays named as its writer. The original event waits, tagged, in
`erasureHeld`, a collection that the rules open to nobody: the purge deletes it
and a cancel puts it back. The three writes are one batch, so a run that stops
half way leaves each report as it was or done. So the report, its automatic mark
and its hand grade stay through the seven days and after them. The team's session
does not count as a visit on the dashboard, and the research tables, whose rows
are students, leave it out. A report that a second phone sends after the purge
becomes the team's in the same way; when no earlier report left the team a
session, one is made from the report and the team's document (`sessionOfReport`).
A backup taken before the next run of the job does the same with the report it
finds (`teamReportSessions` in `scripts/backup-lib.mjs`), so it holds it too.
A report handed in without a team goes with its student, and the job's output
names one that arrives late. The part of the calculated grade that counts the actions of each student
is worked out from the students who remain.

**Deliberately excluded:** `learnerProfiles` — keyed by sanitised email, which
erasure-by-pseudonym cannot reach, and resolving pseudonym→email here would
defeat the pseudonymisation firewall. It has no reader and no writer. If it is
ever wired in, it must be re-keyed by pseudonym first (see the `learnerProfiles` note in `scripts/process-deletion-requests.mjs`).

### Mechanics worth knowing

**Cursor pagination over the raw page.** `markWhere` orders by
`__name__` and advances the cursor over the last **raw** doc of each page, then
filters. An earlier filter-and-refetch loop re-read the same first 500 docs (by
then all tagged), filtered them all out and stopped — so for any collection
holding more than 500 docs for one value, everything past the first 500 was
never marked, never purged, and exported as normal once the request read `done`.

**Partial failure does not advance.** `markRequest` keeps a
per-collection catch (so the failing collection is named) but collects
`failures`, and on any failure writes an `erasureAudit` record with
`phase:'mark-failed'`, bumps `attempts`, and **leaves the request `approved`** so
the next run retries. A failure during the repeat mark stops the purge and leaves
the request `marked` for retry. A failed operation records the collection
and a numeric error code when available. The processor keeps document paths
out of logs because a student document's path includes the account id.

**Audit.** One `erasureAudit/{requestId}` document per request. MARK writes it
with a plain `set()` — per-collection `counts`, `purgeAfter`, `graceDays`
(in `markRequest`); the later phases merge onto it — `purged` (`purgeCounts`),
`cancelled` (`cancelCounts`), `mark-failed` (`counts`, `failures`). Rules make it admin-read and `write: if false` — only the Admin SDK,
which bypasses rules, writes it (`match /erasureAudit/{auditId}` in `firestore.rules`).
The pseudonym and account id together re-identify the pseudonym, so a finished
erasure keeps them only as long as the backups need them to re-apply it
(`unlinkFinishedErasures`; docs/DEPLOY.md, "Monthly backup"); the request id, dates,
counts, phase and a `namedAccount` yes/no stay.

**Supervision: the hub's Erasure requests section.** The owner is the admin who
supervises the erasure, and the point is a kept record. The hub's Admin tab
carries an Erasure requests section (`ar-app/js/erasure-requests.js`, admins
only) that reads `deletionRequests` and `erasureAudit` and lets an admin review pending requests. For
a paper code it says who asked and, when one waits, why. It
lists the open requests (pending, marked, failed) with the date each becomes
final — the grace deadline `purgeAfter` once marked, an estimate (next 03:15
UTC run plus seven days) while still waiting, and a flag when a request has
waited past two days — and the completed ones from `erasureAudit` (purged,
cancelled). **Cancel** needs the Admin SDK to remove marks, so it shows and
copies the processor's own command, `node scripts/process-deletion-requests.mjs
--cancel <requestId>`, with the deadline to run it by. **Download the erasure
record** saves `erasure_record_<date>.csv` and `.json` (every request joined
with its audit document) and, when `analytics/export-seams.js` is on the page,
the discontinuity register as `erasure_record_seams_<date>.json`. Rows are
built from a fixed field list: the pseudonym (withheld when it is not in a
pseudonym shape), the request id, and a yes/no for whether the request named
an account. The account uid, which keys the `students` doc holding a real name
and e-mail until the purge, never reaches the section or the record.
The download withholds free-text failures. It keeps the processor's fixed
outcomes, collection names and error codes. See
`tests/unit/erasure-requests-panel.test.mjs`.

**Auth accounts.** The processor's purge deletes the learner's Firebase Auth
account as its last step (`scripts/erasure-auth-account.mjs`), and never a
teacher's: a pupil who signed in with e-mail or Google would otherwise keep
that address in Auth after the erasure. If the deletion fails, the request
stays `marked` and the next run retries it. The browser deletes no Auth
account. `scripts/purge-auth-accounts.mjs` is the separate Admin-SDK step that
deletes the Auth users behind removal tombstones, freeing their emails for
re-registration; it is a dry run unless `--confirm`, accepts both `--email addr`
and `--email=addr` (the mismatch silently meant "all of them"), and keeps the
tombstones as the audit record.

### Export-time erasure filters

Between MARK and PURGE the documents are still in Firestore, still answering
queries. `ar-app/analytics/erasure-filter.js` is the single predicate:

```js
MarsErasure.isErasing(doc)  // strict === true on _erasurePending
MarsErasure.keep(docs)      // drops the ones mid-erasure
```

It **must** stay a post-fetch filter. The tempting
`query.where('_erasurePending','!=',true)` matches only documents where the
field exists and differs — normal documents never carry it at all, so that
query returns an empty export.

Two readers fail **closed**, returning `[]` plus a console error rather than
unfiltered rows:

- `FirebaseService._visibleDocs()` (`ar-app/analytics/firebase-service.js`)
  — every research read in that module, which feeds the leaderboard, the LA
  dashboard tables and its live listeners. It also drops E2E probe fixtures
  (reserved `"E2E "` name prefixes). The module also keeps the events of
  finished sessions on the teacher's device (IndexedDB `marsvet-la-events`,
  the read bound in `06-research-analytics.md`), filtered when they were read.
  A kept copy is returned only for a session in the window, and the window is
  re-read and filtered on every pass; MARK tags a learner's `sessions` with
  their `events` (both on `participantId`), so a session mid-erasure drops out
  and its copy is never served again. The copy itself stays on that device
  until sign-out (`MARSVET_clearFirestoreCache` deletes the database with the
  Firestore cache) or until newer sessions push it out, the same as the
  Firestore cache's copy of the same reads.
  The same database holds the research exports' copy of the events
  (`ar-app/analytics/events-copy.js`): pseudonymous research data of the students
  on the computer an administrator or a teacher exports from. It is bound to the
  account that read it and leaves out the senders' account ids. It is deleted at
  sign-out, when another account opens the hub or the dashboard, and after seven
  days (when either page next opens). An export that finds a kept learner tagged
  or deleted drops the whole copy before it makes a file; until that export, or
  the seven days, the data of a learner who left stays on that computer.
- `keepVisible()` in `ar-app/teacher-dashboard/attention-queue.js` —
  every snapshot the attention rail consumes, including the `client_errors`
  listener in the same file, a collection not in the cascade today; the rule the
  module obeys is "every read is filtered", so it cannot rot when a collection
  joins the cascade later.

Other call sites: `ar-app/hub.html` (the research CSV and analysis-bundle
exports, plus the Students panel, grading and leaderboard
reads), `ar-app/analytics/research-analytics-export.js` (every Firestore read),
`ar-app/js/leaderboard-system.js`, and
`ar-app/teacher-dashboard/dashboard.js`. Pages load
`analytics/erasure-filter.js` **before** `firebase-service.js`; that ordering is
asserted by `tests/unit/firebase-service-erasure.test.mjs` ("every page loading
firebase-service loads the filter first"), and the
ordering against the other consumers (`leaderboard-system.js`, `data-export.js`,
`dashboard.js`, `attention-queue.js`) by
`tests/unit/consumer-erasure-filter.test.mjs`.

---

## Trust boundaries

Three levels, matching the security model's trust boundaries, with the
qualifications the code adds.

**1 — The student app** (`index.html` + `app.js`, `js/*`, `scene-viewer.html`,
`student-progress.html`). Trusted for nothing that matters. A hostile client can
do anything a signed-in student can do, and every student is signed in. What
the client *is* relied on for, honestly stated:

- Stamping `teacherUid` on `sessions` and `events` at write time. The rules make
  the stamp write-once on `sessions` and immutable on `events` (an update may move
  `savedAt` alone),
  so a stamp cannot be *changed* — but the first stamp is the client's word.
  Unstamped data is admin-only, which is the fail-safe direction.
- Stamping `teacherUids` on its own `students` doc at class-join
  (`_stampOwningTeacher` in `session-join.js`) — a self-write on a doc the student already owns.
- Writing its own pseudonym into `pseudonymised_ids`. The rules cannot bind an
  anonymous or student session to a specific `S###`, so `pseudonymMapValueIsOpaque()`
  constrains the *shape* instead: a fixed key set, and both id fields must match
  one of nine minted patterns. That guard is what makes an open `get` on
  enumerable ids (`student_S001`, `student_S002`, …) safe.
- Claiming a role in `roleRotationHistory`. Rules can stop a student rewriting
  an existing holder, but a hostile client could release and re-add in two
  writes — accepted for a supervised classroom app
  (the comment above `match /roleRotationHistory` in `firestore.rules`).
- Grading its own work locally. Answer keys ship to the client in
  `scenarios-*.js` as a recorded, accepted trade-off, because the teacher's
  hand grade is the grade of record.

**2 — The teacher console** (`hub.html`, `teacher-dashboard/`,
`analytics/teacher-dashboard.html`). The real boundary, and it is enforced
server-side by `isTeacher()`, never by the page. Every gate on those pages fails
open on a read error precisely because the rules hold regardless: a revealed hub
whose user is not an activated teacher can read and write nothing a non-teacher
could not. The console is trusted to *scope its own queries* — rules are not
filters, so a non-admin query missing `where('teacherUid','==',uid)` is denied
outright rather than silently widened.

**3 — Admin.** `isExistingAdmin()`, bootstrapped only from the `admin` custom
claim on the auth token, never from a self-asserted Firestore field. Destructive operations
(`sessions` deletes, `secureSettings`, reading `deletionRequests` and
`erasureAudit`) require it. One thing needs more than any admin: the research
archive and its stage layout (`researchArchive`, `researchStages`) answer to
`isDesignatedAdmin()` alone, the owner's account with the claim, so an admin
the owner promotes cannot read them; and no client writes the archive at all.

**Outside all three — the Admin SDK.** The scripts that can reach the
research project import `firebase-admin` and so **bypass rules entirely**:
`scripts/process-deletion-requests.mjs`, `purge-auth-accounts.mjs`,
`repair-pseudonym-ids.mjs`, `set-teacher-pin.mjs` (the `--write` path),
`set-admin-claim.mjs`, `adopt-legacy-teams.mjs`, `backup-firestore.mjs`,
`wipe-firebase.mjs`, `wipe-firestore.mjs` and `import-research-archive.mjs`,
the only writer of the research archive, which no client writes and only the
designated admin reads. The PX sandbox tools that
connect (`px-provision`, `px-reset`, `px-teardown`, `px-sim`) import it too,
through `px-lib.mjs`, which refuses every project except `ar-vet-px` and the
emulators. Their access control is who may sign in
as the deploy service account: the workflows on `main`, and the Google accounts
granted Service Account Token Creator on it (docs/DEPLOY.md, "Admin scripts
without a key file").

**Where enforcement is missing, and what stands in for it.** Anonymous and
shape-only writes on `pendingSubmissions`, `teamDrafts`, `teamDecisions`,
`events`, `sessions`, `conditions`, `paper_micro_surveys`, `questionnaires`,
`help-requests` and `client_errors` cannot be bound to a person or a team,
because there is no identity to bind them to — and on the three team
collections the doc ids are deterministic as well, so an attacker does not even
have to guess.
Rules provide key locks and size caps — defence in depth, provably safe against
the current client, and no defence at all against a hostile one. App Check is
the layer that would close it, and it is currently off. The gap is measured on
every deploy by `tests/audit-production-rules.mjs`, which prints those three
writing collections as an exposure rather than waiving them.

Additional non-rules controls, for completeness:

- **Transport and browser headers** — `firebase.json` (the `**/*.html` and `/` header blocks): HSTS,
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`,
  `Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy`
  that grants nothing (`camera=()` among the rest), and an enforced
  `Content-Security-Policy`: a `script-src` without `'unsafe-inline'` (the
  site, the two import maps by hash, `'unsafe-eval'` for three.js's
  MeshoptDecoder, which compiles WebAssembly, and the named script origins),
  `worker-src 'self' blob:` (the camera's MindAR tracker runs in a `blob:`
  worker), `object-src`, `base-uri`, `form-action` and `frame-ancestors`. The rest
  of the policy (`default-src`, `style-src`, `img-src` and so on) ships as
  **`Content-Security-Policy-Report-Only`**, with the same `script-src`
  (`docs/OPERATIONS.md`, §Deliberate product decisions); every header goes out
  on every path. The pages hold no inline script and no `on…=` handler: each
  page's code is in `ar-app/js/pages/`, and markup names its handlers in
  `data-on-<event>` attributes that `ar-app/js/event-actions.js` runs from a
  registry (`tests/unit/csp-no-inline-code.test.mjs`). With no server to
  receive reports, `ar-app/js/csp-report.js` sends each violation (directive,
  blocked origin, file and line, page path; no query strings, no code sample)
  through the error reports, `client_errors`.
- **Supply chain** — no bundler, and no script from a CDN: the CSP names
  none. `ar-app/vendor/` self-hosts `qrcode.min.js` and one versioned folder
  per library: Chart.js 4.4.1, Lucide 0.469.0, three.js 0.160.1 and MindAR
  1.2.5, copied byte for byte by `scripts/vendor-libs.mjs` from the npm
  packages `scripts/vendor-libs/package.json` pins (checked against its
  lockfile), with a `manifest.json` of SHA-384 hashes and each package's
  licence (MIT, or ISC for Lucide). The Chart.js and Lucide tags carry their
  hash as `integrity`; three.js and MindAR are ES modules, loaded through the
  pages' import maps and `import()` (`tests/unit/vendor-libs.test.mjs`). The
  Firebase compat SDK (12.14.0, the last release that parses as ES2020, the
  floor of the supported browsers) is self-hosted too, in
  `ar-app/vendor/firebase/<version>/`: the published build byte for byte,
  copied by `scripts/vendor-firebase.mjs` with a `manifest.json` of SHA-384
  hashes, and every tag carries its `integrity` (pinned by
  `tests/unit/firebase-sdk-vendored.test.mjs`). The only script still taken
  from `www.gstatic.com` is reCAPTCHA's, and the CSP lets that host in only
  under `/recaptcha/`.
- **XSS** — the teacher console renders student-authored team names and free
  text; every interpolation into `innerHTML` must go through
  `escapeHtml`/`_escapeHtml` or `textContent`, and untrusted data is never
  serialised into an inline `on*` attribute.
- **Vulnerability reporting** — GitHub private reporting, per `SECURITY.md`.

---

[← Architecture index](../ARCHITECTURE.md) · [Firestore data model](../DATA_MODEL.md)
