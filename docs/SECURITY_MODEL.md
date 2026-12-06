# Security model

Security model and operator checklist for the AR storytelling app. Update the
file when the auth model, third-party dependencies, or the data pipeline
change. For reporting a vulnerability, see [`SECURITY.md`](../SECURITY.md).

## Trust boundaries

There are three levels of trust:

1. **Student app** (`index.html`, `app.js`, `js/*`, `scene-viewer.html`,
   `student-progress.html`).
   Students run with either a credentialed sign-in (email/password or Google,
   via `student-login.html`) or anonymous Firebase auth as the fallback.
   Some student-side rules depend on the credentialed path: the `teams` read
   rule authorises students via `request.auth.token.email in roster`, which
   an anonymous session never carries. A hostile client can do anything an
   anonymous client can do, so anonymous auth is not a privilege boundary.
2. **Teacher console** (`hub.html`, `analytics/teacher-dashboard.html`,
   `teacher-dashboard/*`). Teachers sign in with email/password. The console is
   the real privilege boundary. Firestore rules express it as `isTeacher()`,
   meaning an authenticated user whose `/teachers/{uid}` doc carries
   `activated == true` (or who is an admin) — a `/teachers` doc alone is not
   enough until an admin activates it. Rules never use a bare
   `request.auth != null` as a teacher check.
3. **Admin.** A teacher whose `/teachers` doc has `isAdmin == true`. Admin is
   bootstrapped from the verified auth-token email (`isDesignatedAdmin`), not
   from any self-asserted Firestore field. Destructive operations
   (research-data deletion, `secureSettings`) require admin.

### Answer keys ship to the client — accepted (decided 2026-08-23)

The scenario catalogue (`scenarios-*.js`), including every writing task's
`scaffolding.high.answers` array, is a static asset served to every student
device. A student who reads the page source can read the expected answers.
The exposure is a **recorded, accepted trade-off**, not an oversight: on-device
grading is what makes the auto-grade suggestion and the offline-first design
work at all (the app must grade with the classroom wifi down), keys
server-side would require a server-mediated grading round-trip the
static-hosting architecture does not have, and the teacher's hand grade —
not the auto-suggestion — is the grade of record, so a student who cheats
the auto-check gains a suggestion, not a mark. Revisit only if the study's
integrity model changes.

## Firestore rules

`firestore.rules` is the authorization layer. The invariants below are covered
by the emulator suites in `tests/firestore-rules/` (`rules.test.mjs` plus the
adversarial, scoped-list and the other suites alongside it;
`cd tests && npm run test:rules`).

The student app writes research data from signed-in sessions. `events`,
`sessions`, `conditions` and `pseudonymised_ids` take a create from any
signed-in caller, anonymous included, with the document's shape and sizes
validated (an event type cannot carry markup; `userId`, when present, must be
the writer). Team collaboration is scoped to the team: `pendingSubmissions`,
`teamDecisions`, `roleRotationHistory`, `teamShares` and the student branch of
`teams` need the caller's token e-mail on the team's teacher-written roster
(only e-mail and Google students are ever placed on a team), and the e-mail
must be proved: verified (Google, or the link `student-login.html` sends), or
an account from before verification existed (`verifiedPerson()`, keyed on the
`students` doc's server-set `createdAt`). `teamDrafts` is read by the team; a
draft is created or taken over by a roster member, and the same writer carries
on without a roster read (`writerUid`). One account reserves one student id
(`studentIdClaims/{uid}`, written in the reservation transaction), and only that
reservation may move the shared counter. The questionnaire and paper-survey
pages sign in before they write (anonymously, unless the device holds an
account: `js/kiosk-auth.js`), which also lets the kiosk's pseudonym mapping
through. `questionnaires` (create and the retry's update) and
`paper_micro_surveys` (create) need a signed-in caller, anonymous included,
and stay key-locked with every value type- and range-checked. A kiosk save the
rules refuse stays in the page's local queue and is retried. `help-requests`
and `client_errors` need a signed-in caller too (anonymous will do): the help
request signs a signed-out student in first, and the error reporter buffers a
report until its page has a user. Fully unauthenticated writes fall to deny.
Documents are the shape their writers
produce: `sessions`, `conditions`, `users` and a teacher's own doc hold only
their writers' keys (`tests/unit/session-writer-keys-match-rules.test.mjs`
pins the session and condition lists to the code), with the contents of lists
and maps capped; `events` keeps no key list, on purpose, but its server-time
fields must be the server's. What no rule can bind to
an identity (a student forging rows into their own teacher's stream, a kiosk
answer under someone else's pseudonym) is left to App Check, which is not
enforced yet (see below).

The teacher activation PIN is checked by the rules, not the browser. The
activation request carries `activationProof` = SHA-256(pinHash + ':' + uid),
which the `teachers/{uid}` rule recomputes from `secureSettings`; only an admin
can read `secureSettings`, so the hash never reaches a client. An account
holding a `students` doc cannot request activation.

Research data (`sessions`, `events`) is isolated per teacher. Every doc is
stamped with the owning teacher's uid (`teacherUid`, resolved from the
`classSessions` doc when the student joins a class session; the write path is
`session-join.js`, then `la-module.js` / `firebase-service.js`). Reads are
scoped server-side: a teacher reads only docs carrying their own stamp
(`request.auth.uid == resource.data.teacherUid`), and verified admins read
everything. The stamp is write-once: it can be set while absent and never
changed afterwards. Docs with no stamp (legacy data) are admin-only.
Anonymous students keep `create` but have no read access. Because rules are
not filters, non-admin list queries must carry
`where('teacherUid','==',uid)`; the composite indexes for those query shapes
are in `firestore.indexes.json`.

Grading decisions (`gradingDecisions`) are owned the same way, through the
`teacherUid` the hub stamps on every decision it writes. A teacher reads only
their own (an unfiltered list is denied, so the hub's Grading tab and the
analytics dashboard query `where('teacherUid','==',uid)`), and verified admins
read everything. Create must carry the caller's own uid; update and delete need
the caller's own decision or an unstamped legacy one, so re-grading a report
whose decision predates the stamp is not refused. A student reads their own
team's decisions through the team roster. Decisions written before the stamp
existed were not backfilled and are readable by admins only.

The survey collections (`questionnaires`, `paper_micro_surveys`) are isolated
the same way (owner decision, 30 October 2026). Each new answer carries the
owning teacher's uid: a signed-in student's class-session link, or at a kiosk
the teacher signed into the hub on the device. A teacher reads only her own
(the hub and analysis exports query `where('teacherUid','==',uid)`), verified
admins read everything, and answers written before the stamp, or with no owner
known, are readable by admins only.

Per-teacher class lists live at `teacherClasses/{uid}` (owner-or-admin write,
public read, which is the same exposure the old world-readable
`settings/classes` doc had). The old global doc remains as a read-only
hydration source. The hub no longer writes it, which ended the cross-teacher
clobbering of the shared array. The four optional per-class settings inside
a class entry (`deliberationSeconds`, an integer from 10 to 60, `infoMode`,
`role` or `shared`, `leaderboardWeights`, `default`, `writing` or
`collaboration`, and `cefrLevel`, `A1`, `A2`, `B1` or `B2`) are range-checked
on the first ten entries; nothing else
about the doc's shape is checked, so an older hub's writes are never refused.

Collections that only the teacher console writes are gated to `isTeacher()`
for writes: `classSessions`, `settings`,
`aggregates`, `session_flags`, `diagnosticQuizzes`,
`learnerProfiles`, `schools`, `classes`, and so on. A team's own records are
its teacher's, not every teacher's: `teamDrafts`, `pendingSubmissions`,
`teamDecisions`, `roleRotationHistory` and `teamShares` (read, delete,
rewrite), and the `hints`, `nudges` and `interventions` pushed to it, go
through `teamStaff(teamId)`: an admin, or the team's owner
(`teams/{id}.createdBy`), with the same legacy escape as `teams` (no owner, or
'teacher') and a legacy channel (non-T### id, no team doc) open to any teacher.
That costs a rules read of the team doc, so a teacher's `in` query covers at
most 9 teams (the attention queue chunks by 9). `hints` and `nudges` are read
by the team (rostered, or any signed-in session of a legacy channel), not the
world. `help-requests` are read by the teacher the student stamps
(`teacherUid`, from the joined class session), `students/{uid}` and
`deletedStudents/{uid}` are read on the same terms as deleting them, and a
legacy bare-id `paperProgress` doc only while unowned or the caller's. Identity-linked and
destructive collections are restricted further; see `deletionRequests` and
`secureSettings` in the rules file.

Lists must name what they look for. A `classSessions` list needs one class
code (joining), one teacher's sessions for a class id or sandbox (following the
live session), or the teacher's own sessions; a get by id stays open to the
signed-in. `classLeaderboards` is read by id (`{teacherUid}__{class}`, signed
out included for the paper arm) or one teacher's at a time; only an admin lists
it all. A teacher reads only their own `teams` and legacy unowned ones
(`createdBy` 'teacher'), since `members` hold students' names and e-mail
addresses; the T### counter counts the contentless id registry in
`pseudonymised_ids` instead of reading every team. Students read only their own
team, by the roster. The designated admin's address is in the rules only: the
pages ask the rules (`MARSVET_isDesignatedAdmin`), never compare an address.

## Cross-site scripting (XSS)

The teacher console renders student-authored data (team names, free-text
writing submissions). Any student-sourced value interpolated into `innerHTML`
must be escaped (`escapeHtml` / `_escapeHtml`) or rendered via `textContent`.
Never serialise untrusted data into an inline `on*` handler attribute; pass an
index or id and look the object up from a JS array instead.

## GDPR right to erasure

The client files a `deletionRequests` doc when a learner withdraws consent.
The processor (`functions/index.js` when deployed, otherwise
`scripts/process-deletion-requests.mjs`) cascades the erasure by the
learner's spec-format pseudonym. The cascade's `keyField` maps the
per-collection field that carries it: `participantId` on events/sessions,
`studentId` on paper_micro_surveys, `pseudoId` on pseudonymised_ids,
`pseudonym` elsewhere. The key fields were once uniformly (and wrongly)
`pseudonym`, which silently skipped the collections holding the research data.

Operational points:

- `create` requires `request.auth != null`, and `authUid`, which the cascade
  uses to erase `students/{uid}` (a real name and e-mail), must be null or the
  caller. Rules cannot prove pseudonym ownership and S### ids are sequential,
  so **nothing is erased until a request is approved**, and the processor acts
  on `approved` requests only. The daily run approves a pending request itself
  when its own fields prove the filer owns the pseudonym (`ownershipOf`: no
  pseudonym, or the filer's account holds the id's claim). Knowing a pseudonym
  proves nothing, and nor does research data written under it (any session may
  write an event naming any participantId), so anything else waits for an
  admin to approve or reject it in the hub (the one client update the rules
  allow, stamping `reviewedBy` and `reviewedAt`).
- `--check-review` fails the scheduled run once a request has waited 14 days
  for a decision (`ERASURE_REVIEW_ALERT_DAYS`), well inside GDPR's month, so
  GitHub emails the owner.
- Deletion requests are processed daily by `.github/workflows/erasure-processor.yml`
  (MARK then PURGE, 03:15 UTC, `workflow_dispatch` for a manual or dry run);
  `scripts/process-deletion-requests.mjs` is the script it runs and the
  manual fallback. Treat that daily cadence as part of the erasure SLA.
- The processor soft-deletes with a grace window. It tags matching docs
  (`_erasurePending` / `_erasureRequestId`), writes an `erasureAudit` record,
  and hard-deletes only after `ERASURE_GRACE_DAYS` (default 7), so a
  malicious or mistaken request is recoverable with `--cancel <id>`. Keep the
  two processor implementations in sync.
- The admin supervises the queue from the hub's Admin tab › Erasure requests:
  the open requests with the date each becomes final, the completed ones from
  `erasureAudit`, the `--cancel` command for a request, and a download of the
  erasure record (CSV and JSON, pseudonyms and request ids only) to keep
  offline. Its one write is Approve or Reject on a pending request; cancelling
  stays the processor's job.
- Processor logs name requests by id only: the pseudonym/uid pairing is the
  re-identification link, and Actions logs are readable by repository members.

## Third-party scripts (supply chain)

The shipped client has no bundler. Third-party libraries are self-hosted under
`ar-app/vendor/` (`chart.umd.min.js`, `lucide.min.js`, `qrcode.min.js`, and
the MindAR 1.2.5 image-tracking build in `vendor/mindar/1.2.5/` with its MIT
licence, which only the camera AR mode loads, by dynamic import, when its
switch is on; `tests/unit/camera-ar-vendor.test.mjs` pins its SHA-384s) and
ship with every deploy of `ar-app/`; the Firebase compat SDKs load from
`www.gstatic.com`, every tag (and the two loaded on demand in
`firebase-config.js`) with the SHA-384 of the published 9.22.0 build and
`crossorigin="anonymous"` (checked against both gstatic and the npm package;
`tests/unit/sdk-integrity.test.mjs` pins them). Policy:

- Pin exact versions, never a moving ref. (The AR runtime uses no AR library —
  no aframe or AR.js is loaded anywhere; an earlier AR.js `raw.githack.com`
  moving ref is gone with it.)
- Subresource Integrity on the CDN fallback `<script>` tags: the
  `document.write` fallbacks for chart.js@4.4.1 and lucide@0.469.0 (emitted
  only when the vendored copy failed to load) carry `integrity="sha384-…"`
  plus `crossorigin="anonymous"`.
- Prefer self-hosting. `qrcode` is served same-origin from
  `vendor/qrcode.min.js` only. It briefly had a `document.write` CDN
  fallback; the fallback URL went stale and the injection pattern is
  undesirable, so it was removed.

To regenerate an SRI hash:

```
curl -fsSL "<exact pinned URL>" | openssl dgst -sha384 -binary | openssl base64 -A
# prefix the output with "sha384-"
```

Verify the download is the full file (non-trivial byte count) before trusting
the hash. A 404 hashes to the empty-string digest and would silently break
the page.

## App Check (operator action)

App Check is the remaining defence for what the rules cannot bind to an
identity: the kiosk surveys and help requests that any anonymous session can
create, and the research streams (`events`, `sessions`, `conditions`) where a
signed-in student is the writer by design. **It is not enforced yet**: the site
key is live (`window.APP_CHECK_SITE_KEY` is set in `firebase-config.js` since
19 November 2026) but enforcement is still off (docs/APPCHECK.md). Enforcement follows the rollout sequence below:

1. Register a reCAPTCHA v3 site key (Firebase Console, App Check).
2. Set `APP_CHECK_SITE_KEY` in the app config.
3. Add the `APP_CHECK_DEBUG_TOKEN` repo secret so CI and e2e keep working.
4. Watch App Check request metrics in monitor mode for a few days.
5. Flip to Enforce once verified traffic looks clean.

## Firebase Storage (teacher uploads)

Storage is wired but dormant. Teacher image uploads (Scene Builder, course
assets) currently inline a downscaled base64 data URL into Firestore. The
`MARSVET_uploadImageAsset()` helper in `firebase-config.js` uploads to
Firebase Storage and stores a download URL instead, but only when
`STORAGE_UPLOADS_ENABLED` is true. It defaults to false, so behaviour is
unchanged until the project is upgraded.

- Enabling requires the Blaze plan (Storage is not on Spark). Steps: create
  the bucket (Console, Storage, Get started), run
  `firebase deploy --only storage`, set `STORAGE_UPLOADS_ENABLED = true`, and
  set a billing budget alert first. See `DEPLOY.md`.
- `storage.rules` is locked down: reads are public (students display the
  images), writes are limited to a non-anonymous owner of the
  `teacher-uploads/{uid}/…` folder and capped to PNG, JPEG, WebP or GIF under
  5 MB (no SVG, which can carry script). The rules do not read Firestore, so
  "is a teacher" is approximated by "not anonymous"; App Check is the intended
  companion guard before going public.
- The `assets/{uuid}` Firestore collection is an owner-stamped provenance
  index for uploaded files (read-open, owner-only write).
