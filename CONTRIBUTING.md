# Contributing and maintainer handover

This file is for anyone who changes the repository: the maintainer, a
university team or a contractor. The app is in use in a live study with minors,
so some rules are stricter than usual. Set-up steps are in
[docs/GETTING_STARTED.md](docs/GETTING_STARTED.md).

## Working rules while a study is live

1. **Cleanup pull requests do not change behaviour.** One theme per pull
   request. If a change alters what a student, teacher or researcher sees or
   what is written to the database, it is a fix or a feature, not a cleanup.
   Label it that way and get the maintainer's approval first.
2. **Every merge to `main` deploys the live app.** A push to `main` runs the
   `Tests` workflow. If it passes, `firebase-deploy.yml` publishes the commit to
   the staging channel and then to the live site, with no manual approval.
   Documentation-only changes deploy too. Students with the app open see an
   "update available" notice. Merge outside lesson times.
3. **Rules and config changes redeploy the rules.** A change to
   `firestore.rules`, `firestore.indexes.json` or `firebase.json` also starts
   `firebase-rules.yml`, which deploys the rules after the new pages are live.
   Even a comment-only edit to `firestore.rules` does this. Keep such changes
   in their own pull request and merge them on a day with no lessons.
4. **Do not edit rules in the Firebase console.** `firestore.rules` is the
   source of truth. A console edit drifts from the file.
5. **Never create service-account keys.** Admin scripts sign in without a key,
   through gcloud application-default credentials. Setup is in
   [docs/DEPLOY.md](docs/DEPLOY.md), section "Admin scripts without a key
   file". Delete any key you create by accident.
6. **Name the project every time.** Admin scripts take `--project=<id>` (or
   `FIREBASE_PROJECT_ID`), and destructive runs repeat the name in
   `--confirm=<id>`. Run a script with its dry-run option first. Three act on
   the live project when nothing is named and take only `FIREBASE_PROJECT_ID`:
   `process-deletion-requests.mjs`, `set-admin-claim.mjs` and `app-check.mjs`.
7. **Do not run tests against the live site.** Set `BASE_URL` to a local server
   with the Firebase API key disabled, or use the emulator opt-in. See
   [docs/GETTING_STARTED.md](docs/GETTING_STARTED.md).
8. **Edit scenario content only in `ar-app/scenarios-data.js`**, then run
   `node scripts/build-scenarios.mjs`. The other scenario files are generated.
9. **Do not delete data or wipe the database** on the live project without
   the maintainer's decision. The study's data cannot be recovered except from
   the monthly backup ([docs/DEPLOY.md](docs/DEPLOY.md), section "Monthly
   backup").

## Branches and pull requests

- Branch from `origin/main` and target `main`. Use one branch per change.
- Add the `full-ci` label to a pull request that touches app code, rules or
  tests. Without it, only the unit job runs (unit tests, copy lint, ESLint,
  grading agreement and the scenario check). With it, the Firestore rules
  tests and the browser tests run as well. They run on every push to `main`
  regardless.
- The tests on a pull request run against a local server with the API key
  disabled. They do not write to the live project.
- Several merges in quick succession deploy once, because each new push
  cancels the test run of the previous one.
  Do not merge while "Deploy main to staging + auto-promote to live" is
  running. The deploy refuses a commit that is no longer the newest on
  `main`, so live stays on the old version until the tests of the new merge
  have passed (about 25 minutes).

## Test strategy

- The existing unit tests mostly read source files as text and match
  patterns. They guard the running app. Keep them during the study. Do not
  delete a test to make a change pass. If a test pins behaviour that you are
  changing on purpose, rewrite the test and say so in the pull request.
- Formatting changes (indentation, quotes) break many of these tests. Do not
  run a formatter over existing files.
- Write new tests so that they exercise behaviour: load a module and call its
  functions, or drive the page in a browser. Several modules already export
  themselves for this.
- Write Firestore rules tests per collection, with allow and deny cases.
  Deny cases matter most.
- A new regression test should fail on the code before your fix. Check this by
  running it against the unfixed code.
- Prefer web-first Playwright assertions over fixed waits.
- Details of each layer are in
  [docs/architecture/09-testing-ops.md](docs/architecture/09-testing-ops.md).

## Erasure pipeline

A student can ask for their data to be erased. The request is a document in
the `deletionRequests` collection. `scripts/process-deletion-requests.mjs`
handles it in three steps. The review step approves requests whose own fields
prove that the requester owns the pseudonym, and leaves the rest for an admin
to decide in the hub. For an approved `S###` without an account, `markRequest`
uses the uid only if exactly one `studentIdClaims` document matches. A `P_`
code spanning different `teacherUid` values goes back to `pending` for review.
A missing teacher counts as a separate value. The review approves a teacher's
request for a `P_` code only if every row under it is theirs, and marking an
`S###` files a request for each `P_` code its questionnaires name
(`followPaperCodes`).

The mark step tags the matching documents and starts a grace window (7 days
by default). When it expires, `purgeExpired` repeats the checks and marks
late arrivals under the same request before deleting tagged documents.
`redactReportField` keeps the team's text in `teamDrafts` and
`pendingSubmissions` and removes only matching author identifiers. A team
report's event stays in Grading as the team's own record, without the student
(`keepTeamReport`, `scripts/team-record.mjs`). A teacher's
roster-only e-mail stays. `.github/workflows/erasure-processor.yml` runs the
review, mark and purge steps every day on `main`, then checks whether any request has
waited more than 14 days for review and fails the run if so. It can also be
run by hand, with a dry-run option. Marked data still exists during the
window, so exports and dashboards must skip documents marked for erasure.

## Pull request checklist

- [ ] The change has one theme. A cleanup does not change behaviour.
- [ ] The branch starts from current `origin/main` and the pull request targets `main`.
- [ ] The `full-ci` label is set if the change touches app code, rules or tests.
- [ ] Unit tests pass locally (`npm run test:unit` in `tests/`). Any new failure is explained.
- [ ] If the change touches `firestore.rules`, the rules tests were run and cover the new cases.
- [ ] If `scenarios-data.js` changed, the generated files were rebuilt.
- [ ] No test or script was run against the live project.
- [ ] No keys, tokens, e-mail addresses or pupil data in the diff, the description or the logs.
- [ ] Documents that mention the changed behaviour are updated. Cite files and function names, not line numbers, and avoid exact counts.
- [ ] If the change touches rules or `firebase.json`, the description says so and the merge is planned for a day with no lessons.
- [ ] The description says what changed, why, and how it was checked.

## Other conventions

The engineering conventions and the product decisions that are not to be
reversed are in [docs/OPERATIONS.md](docs/OPERATIONS.md). To report a
vulnerability, follow [SECURITY.md](SECURITY.md).
