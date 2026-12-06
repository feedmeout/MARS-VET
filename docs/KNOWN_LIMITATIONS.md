# Known limitations

Known debt in the code, the data model and the operations of MARS-VET. It is
written for a developer or funder who picks the project up after the study.

Each item says what the limitation is, where it lives (by file and function or
section name), what would fix it and when. The timing values are:

- **Now**: safe while the study runs. It changes no behaviour that students,
  teachers or researchers see.
- **After data collection**: it changes the rules, the data written or the
  structure of the code, so it waits until the study's data collection ends.
- **Record only**: it is a design choice or a risk that is accepted. It is
  listed so that nobody is surprised by it.

Questions that depend on live Firebase settings or live data, which the
repository cannot answer, are in
[architecture/known-unknowns.md](architecture/known-unknowns.md).

## Security and privacy

**Research data is asserted by the pupil's device.**
Browsers write research data (events, sessions, questionnaires) directly to
Firestore. `firestore.rules` checks the shape of these documents but not who
they belong to. A signed-in pupil can file rows under another teacher, leave
the writer's ID empty and change the recorded study arm (`condition`) of an
existing session. The `session_flags` collection can be read by any signed-in
account. The questionnaire and paper-survey collections accept writes with no
sign-in.
Fix: require the writer's ID to equal the signed-in user on create, require
sign-in for the questionnaires, make `condition` and the writer's ID
write-once, take the `_erasure*` markers out of the client-writable fields and
limit `session_flags` to teachers.
When: after data collection. Now, in the analysis: flag rows whose writer never
joined the class, remove duplicate questionnaires per student and time point,
and state in the methods that device-written data is self-reported.

**One script can use up the free daily database quota.**
The Spark plan gives the whole project one daily allowance of reads and writes.
Any signed-in account, including the anonymous one every pupil gets, can create
`events` documents in a loop. The rules cap the number of fields in an event
but not its size, and clients cannot delete events. When the allowance runs
out, lessons stop in every school until the daily reset. App Check enforcement
would stop scripts that run outside a browser, but not a loop typed into the
real app.
Fix: cap the size of event data in `firestore.rules`.
When: the size cap after data collection. Now: keep a short runbook for
"database stopped mid-lesson" and check usage in the Firebase console on
lesson days.

**Teacher accounts are weakly gated.**
Any signed-in account, anonymous included, can create a teacher profile in the
rules for `teachers`. The approval list in `ar-app/hub.html` shows the name and
e-mail the requester typed, not the ones from their sign-in. An approved teacher
can list pupils who have not joined a class, with name and e-mail. Any teacher
can change teams that were created without an owner, and
`ar-app/js/team-manager.js` can still create such teams. The activation PIN is
one shared secret with no attempt limit. The PIN hash itself is readable by the
admin only.
Fix: require a non-anonymous account and the verified e-mail from the sign-in
token for teacher profiles, limit the unclaimed-pupil list and stop creating
unowned teams.
When: after data collection. Now: confirm who a teacher is outside the app
before approving them, and change the PIN after onboarding.

**Admin rights hang on one e-mail address.**
The admin check near the top of `firestore.rules` grants admin to one verified
e-mail address. There is no second admin and no way to hand admin over without
a rules deploy. The address is also in old git history.
Fix: replace the address check with a custom claim that a keyless admin script
sets. The rules then hold no personal data.
When: after data collection. The address has already been removed from the
docs and the tests, so `firestore.rules` is the only file that holds it.

**App Check issues tokens but is not enforced.**
The site key is live (`ar-app/firebase-config.js`, see
[APPCHECK.md](APPCHECK.md)). Enforcement is off, so any script with the public
web configuration can use the database as the app does. Turning it on could lock
out pupils on school networks where the reCAPTCHA check fails. It would not stop
a pupil using the developer tools inside the real app.
Fix: follow the staged plan in [APPCHECK.md](APPCHECK.md). The maintainer has
decided not to change App Check during the study.
When: record only during the study.

**The Content Security Policy is report-only and weak.**
`firebase.json` sends `Content-Security-Policy-Report-Only` with
`'unsafe-inline'` and `'unsafe-eval'`, and names no report endpoint, so it
neither blocks nor reports. The security headers apply only to `.html` files
and the root path. (The hosts that no page loaded have already been removed
from the allowlist.)
Fix: send the headers on every path, enforce the directives that break nothing
(`object-src`, `base-uri`, `frame-ancestors`, `form-action`), add a report
endpoint and then tighten `script-src`. Removing `'unsafe-inline'` needs the
inline event handlers moved into scripts. A change to `firebase.json` also
redeploys the rules.
When: after data collection.

**Error reports carry the full page address and every teacher can read them.**
`ar-app/js/error-reporting.js` sends the full URL, the message, the stack and
the session ID. The rules let any approved teacher read all reports. The session
IDs in them are what make session edits possible (first item above).
Fix: strip the query string and limit reads to the admin or the owning teacher.
When: after data collection.

**The web API key works from any website, and old credentials linger.**
The two Firebase web keys in `ar-app/firebase-config.js` are public by design.
The `ar-vet` key is limited to Firebase services but has no website
restriction, so any site can use it. The `ar-vet-px` key could not be checked:
the maintainer's Google account cannot see that project. The deploy service
account still has four old key files. They are disabled, not deleted, and
nothing uses them, because deploys sign in without a key. GitHub also keeps the
commits of old pull requests, after the history of `main` was rewritten. They
include a removed admin secret and an old browser-side PIN check.
Fix: restrict the `ar-vet` key to the app's sites (`ar-vet.web.app`,
`ar-vet.firebaseapp.com` and the staging channel addresses), then test sign-in
on the live site. Ask the owner of `ar-vet-px` to check its key. Delete the
disabled key files. At handover, share a fresh repository created from `main`,
or ask GitHub Support to purge the old references.
When: delete the key files a few weeks after they were disabled (22 November
2026) if nothing broke. The website restriction after data collection, because
a missed address would stop pupils signing in. History at handover.

## Research-data integrity

**The export takes the study arm from the session or the questionnaire.**
`ar-app/analytics/research-analytics-export.js` reads each pupil's arm from the
session or the questionnaire, not from the teacher's records. Combined with the
first item above, a changed arm is not detected.
Fix: take the arm from the teacher's records, or cross-check the two.
When: the cross-check now in the analysis, the rule changes after data
collection.

**The CSV export writes some numeric columns without escaping.**
In `ar-app/analytics/data-export.js`, score, duration, location index and
similar columns are written as stored. A tampered value could carry a
spreadsheet formula or a comma that shifts the later columns. The escaping
function with the formula guard also turns negative numbers into text. The
archive writer in `ar-app/js/research-archive.js` has no formula guard, probably
to keep the archive's hashes stable. This is not documented in the code.
Fix: write numeric columns as numbers or blanks and let the escaper leave real
numbers alone. Add a comment on the archive writer.
When: after data collection, as a separate fix pull request.

**Consent, timers and locks are enforced only in the browser.**
Consent is kept in browser storage (`acceptConsent` in `ar-app/app.js`). The
`consents` collection has no create rule. No rule checks a class session's
timer, so the server accepts late submissions. The paper consent forms are the
record of consent.
Fix: none planned. State this in the methods and in the privacy notes.
When: record only.

## Erasure and retention

**Traces of an erased pupil remain in some places.**
- The erasure records and the identity backup files keep the pseudonym and the
  account ID together (`process-deletion-requests.mjs`, `scripts/backup-lib.mjs`).
- A team's `captainId` keeps the pupil's pseudonym (`ar-app/js/team-manager.js`).
  The erasure step clears only members and roster.
- Team-written text (`teamDrafts`, `teamDecisions`) cannot be erased per pupil.
- Backups keep erased data until `--apply-erasures` of
  `scripts/backup-firestore.mjs` is run again.
- The research archive is outside the erasure process.
- The database cache on the device is cleared at sign-out, not when consent is
  withdrawn (`ar-app/firebase-config.js`).

Fix: clear the pseudonym and account pair from the erasure records after purge,
clear `captainId` in the erasure step, and run `--apply-erasures` after each
completed erasure. Team text and the research archive need a design decision.
When: the script changes as a separate fix pull request or after data
collection. Until then, state the gaps in the privacy notes.

**The Cloud Function for erasure is not deployed and lags the script.**
`functions/index.js` is meant to mirror the script and is "kept in sync by hand".
It lacks one clean-up step that the script has. Deploying it later would weaken
erasure. `firebase.json` has no functions block.
Fix: bring it level with the script before any deploy, or delete it.
When: before any deploy of `functions/`.

## Architecture and code

**Very large files and one global namespace.**
`ar-app/hub.html` and `ar-app/app.js` are each many thousand lines. The student
app is one class, `MARSVETApp`, with a few hundred methods. Names are put on
`window`, and the order of the script tags in `ar-app/index.html` is the
dependency graph. There is no build step by design
([ARCHITECTURE.md](ARCHITECTURE.md)).
Fix: document the load order and the main globals now. Split the code into
modules after data collection.
When: documentation now, the split after data collection.

**Helpers are copied between files.**
HTML-escaping, safe JSON parsing, CSV cell writing, Firebase initialisation and
small translation helpers exist in many copies, and some copies behave slightly
differently. The CSV writers do not all have the formula guard.
Fix: merge them into shared files. This adds script tags and changes load
order, so it is a refactor.
When: after data collection.

**Dead code remains.**
The CEFR block in `ar-app/app.js` uses `window.CEFRContentAdapter` and
`window.CEFRLearnerModel`, which nothing defines. Some methods in
`ar-app/analytics/la-module.js`, `ar-app/analytics/firebase-service.js` and
`ar-app/js/condition-system.js` have no caller. `REVISION_PUBLISH_ENABLED` in
`ar-app/hub.html` is never switched on. (The unused file
`ar-app/analytics/realtime-aggregator.js` and the comments that cited a missing
test have already been dealt with.)
Fix: delete unreferenced methods together with the text-only tests that read
them, with proof in the pull request that nothing uses them.
When: untested methods now. Items that tests pin, after data collection.

**Old Firebase SDK.**
Every page loads the Firebase JS SDK 9.22.0 in its compat style. Third-party
scripts carry integrity hashes.
Fix: move to the current modular SDK.
When: after data collection.

**Comments tell the history of bugs.**
Many comments narrate a past incident instead of explaining the code as it is.
The comments in `firestore.rules` and the workflow files have already been
rewritten this way. Comments in the app code and the long headers of the test
files still tell the history.
Fix: rewrite them as short notes on why the code is as it is, and leave the
history in git.
When: now.

**Production code knows about the tests.**
Filters for end-to-end probe names are built into `ar-app/analytics/firebase-service.js`
(`_isE2eProbe`), `ar-app/analytics/research-analytics-export.js` and
`ar-app/analytics/teacher-dashboard.html`.
Fix: remove them once no test touches the live project.
When: once no test has touched the live project for some time.

**Small hygiene items.**
Production pages write many `console.log` calls (for example `ar-app/js/ar-hotspots.js`
logs every tap). The print windows in `ar-app/hub.html` insert teacher-written
text without escaping and open without `noopener`. Only the teacher's own text
reaches them.
Fix: remove the logging, keep warnings and errors, escape the text and add
`noopener`.
When: now.

**Naming and style are mixed.**
Collection names mix snake_case (for example `pretest_surveys`), kebab-case
(`help-requests`) and camelCase. The code uses both `var` and `let`/`const`, and
three object patterns (IIFEs, literals, classes). Collection names are part of
the data model.
Fix: none for collection names. Follow the surrounding style in new code.
When: record only.

## Tests

**The unit tests mostly check source text.**
Most files under `tests/unit/` read source files as text and match patterns, or
cut a function out by its indentation and run it. Changing only indentation or
quote style breaks many of them. Some cases only check that something is absent,
so they pass if the feature is removed.
Fix: keep the tests during the study, because they guard the running app.
After data collection, replace text pins with behaviour tests as code moves
into modules, delete the absence-only pins and then run the formatter.
When: after data collection.

**Most browser tests use the real Firebase connection.**
`tests/playwright.config.mjs` defaults to the local server
(`http://127.0.0.1:5050`) and refuses any other address unless
`E2E_ALLOW_LIVE=1` is also set. Even locally, most specs start the real
Firebase connection; CI disables the API key so that they cannot reach it.
Only some specs use the in-page fake in `tests/e2e/fixtures/fake-firebase.js`.
Some specs use fixed waits.
Fix: move more specs onto the fake and replace fixed waits with web-first
assertions.
When: after data collection.

**The rules tests are one large file with gaps.**
`tests/firestore-rules/rules.test.mjs` holds most of the rules tests in one flat
file. It does not yet cover the cases that the rules fixes above would add:
oversized events, a teacher ID that belongs to another user, edits to an existing
session and anonymous teacher profiles.
Fix: split it by collection and add those cases together with the rules changes.
When: after data collection.

**Some unit tests fail on Windows.**
About twenty unit tests fail on Windows because they compare paths using `/`.
The Linux CI run is clean. (`.gitattributes` now keeps files in LF line
endings, which removed the failures caused by CRLF. A checkout made before
that change needs a fresh clone, or `git rm --cached -r . && git reset --hard`,
to pick it up.)
Fix: make the path comparisons portable.
When: now.

## Operations

**There is no manual gate on deploys.**
Every merge to `main` that passes `Tests` deploys the live app, documentation
changes included. `.github/workflows/firebase-deploy.yml` has no guard against
two deploys running at once, and the promote workflow
(`firebase-promote.yml`) can copy an older staging build to the live site.
Fix: add a concurrency group to the deploy workflow and check the staging build
in the promote workflow.
When: after data collection.

**Tool versions differ between parts of the repository.**
`tests/package.json` uses `firebase-tools` 13.x, while every deploy pins 15.35.0.
The rules are therefore tested with a different tool from the one that deploys
them. The root `package.json` is ignored by git, so the `firebase-admin` version
that scripts need is recorded nowhere except the workflows (13.10.0). There is
no `.nvmrc`. `.github/workflows/erasure-processor.yml` installs
`firebase-admin` without a lockfile. (Editor, line-ending, lint and format
configuration files have been added; lint runs by hand, not in CI.)
Fix: align the `firebase-tools` version, track a root `package.json` with a
lockfile and pin the CI installs.
When: after data collection.

**Supply-chain hygiene.**
GitHub Actions are pinned to version tags, not commit SHAs, and there is no
Dependabot configuration. `npm audit` on the test toolchain reports advisories
through `firebase-tools` 13. They affect development tools only.
Fix: pin actions to commit SHAs, add Dependabot and upgrade the test
toolchain.
When: after data collection.

**Storage rules and Cloud Functions are dormant.**
No workflow deploys `storage.rules`, and `functions/` is not deployed. The
Spark plan does not allow Cloud Functions.
Fix: decide whether to keep them. If the plan changes, add the deploy steps and
review the erasure item above first.
When: record only.

**Backups are manual and have not been test-restored.**
The Spark plan has no managed exports. The monthly backup
(`scripts/backup-firestore.mjs`) runs on the maintainer's computer and is
encrypted with a passphrase that the script never stores. A second trusted
person holds the passphrase. A restore test into the emulator is described in
[DEPLOY.md](DEPLOY.md) and should be run at least once.
Fix: test one restore.
When: now.

**Live settings are outside the repository.**
Firebase Console settings, App Check state, IAM roles, GitHub repository
settings and live data cannot be seen from the code. The list of open questions
is in [architecture/known-unknowns.md](architecture/known-unknowns.md).
Fix: review that list at handover.
When: at handover.

**The licence reserves all rights.**
`LICENSE` allows no copying, modification or use without written permission, so
a university team or funder needs that permission before reusing the code.
Fix: the copyright holder chooses a licence or grants permission in writing.
When: at handover.

## Checked and settled

Checked against the live project on 22 November 2026. Recorded here so that
nobody repeats the checks.

- **Pseudonym records hold no names.** `scripts/repair-pseudonym-ids.mjs`
  (dry run) found every `pseudonymised_ids` record clean, so there is nothing
  to repair.
- **No erased pupil has a sign-in account left.** No erasure request had been
  filed before `scripts/process-deletion-requests.mjs` began deleting the Auth
  account, and there were no teacher-removal tombstones for
  `scripts/purge-auth-accounts.mjs` to process.
- **The deploy account can erase.** It holds Firebase Admin and Firebase
  Authentication Admin, and the scheduled erasure run succeeds every day.
- **No key is stored in GitHub.** The repository has no Actions secrets; the
  old `FIREBASE_SERVICE_ACCOUNT` key secret is gone.
- **The backup passphrase has a second holder.**
