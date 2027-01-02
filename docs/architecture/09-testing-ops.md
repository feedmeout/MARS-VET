# Testing, deployment and operations

Everything runnable by hand lives in two places: `tests/` (the suites and the
audits) and `scripts/` (the operational tools). There is no build step for the app —
`ar-app/` is served as-is — so "build" here means only the scenario split
(`scripts/build-scenarios.mjs`) and the deploy stamp
(`scripts/bump-version.mjs`).

Commands below are written for the directory they must run from.
`tests/package.json` scripts run from `tests/`; `scripts/*.mjs` run from the
repo root.

---

## Test architecture

`tests/package.json` declares five layers behind these npm scripts:

```json
"test":             "npm run test:unit && npm run test:adversarial && npm run test:rules && npm run test:e2e",
"test:unit":        "node --test unit/*.test.mjs",
"test:copy":        "node audit-copy.mjs",
"test:rules":       "firebase emulators:exec --only firestore --project=demo-test \"node --test --test-concurrency=1 firestore-rules/*.test.mjs\"",
"test:e2e":         "playwright test",
"test:live":        "node audit-live-surfaces.mjs",
"test:drift":       "node audit-deployment-drift.mjs",
"test:prod-rules":  "node audit-production-rules.mjs",
"test:deployed":    "npm run test:drift && npm run test:prod-rules",
"test:e2e:install": "playwright install --with-deps chromium",
"test:adversarial": "node adversarial-mirror.mjs && node adversarial-grade-agreement.mjs",
"test:px":          "node px-rig.mjs",
"test:flows":       "node flows-rig.mjs"
```

`test:px` is not part of `npm test` and CI never runs it: it boots its own
Firestore and Auth emulators as `demo-ar-vet-px` and runs only the PX specs
(below).

`test:flows` is not part of `npm test` either, but CI runs it (the
`emulator-flows` job). It is the one browser run on the real Firebase SDK; see
"The class flows on the real SDK" below.

Dev dependencies are `@axe-core/playwright`, `@firebase/rules-unit-testing`,
`@playwright/test`, `acorn`, `eslint`, `firebase`, `js-yaml`, `minimatch` and
`firebase-tools` — the last is why the emulator is available on `PATH` from
`tests/node_modules/.bin` without a global install (`docs/OPERATIONS.md` shows
that invocation). `acorn`, `js-yaml` and `minimatch` are declared because unit
suites import them.

Some are held below their latest release; check these before bumping them:

- `@playwright/test` stays on 1.62.x (Chromium 151). Chromium 152 and later
  have `DeviceOrientationEvent.requestPermission`, as Safari does; the
  `e2e/camera-depth*.spec.mjs` tests pass on both, so run them on both
  (`PW_CHROMIUM_PATH`) when you bump it.
- `@axe-core/playwright` stays on 4.13.x. axe 4.14 turns on
  `label-content-name-mismatch`, which flags the language buttons (visible
  "ΕΛ", accessible name "Ελληνικά") and fails the `a11y/` specs.
- `firebase` stays on 12.x and `@firebase/rules-unit-testing` on 5.x: the next
  majors need Node 24.12, and the repository runs on Node 22 (`.nvmrc`).
- `js-yaml` stays on 4.x: 5.x has no default export, which
  `unit/set-admin-claim.test.mjs` imports.
- `minimatch` stays on 3.x, whose default export
  `unit/root-url-security-headers.test.mjs` and `unit/camera-ar-switch.test.mjs`
  import. Undeclared, it resolved to the copy firebase-tools and ESLint hoist,
  a major without that export.

### The unit layer — `tests/unit/`

Several hundred files and several thousand tests, run by Node's built-in test
runner: no emulator, no browser, no network. A full run of
`node --test unit/*.test.mjs` from `tests/` takes about a minute and ends with
the current totals (the runner's `tests`, `pass` and `fail` lines). This page
quotes no exact counts, because they change with every new test; the run
prints the current ones, and `ls tests/unit/*.test.mjs | wc -l` counts the
files.

**Most unit tests are static source pins.** Nearly all of the files call
`readFileSync` on repo source; the few that do not import or run the code
instead (for example `unit/wipe-preset.test.mjs` dynamically imports
`scripts/wipe-firestore.mjs`). Most of those read files under `ar-app/`; a minority read only repo tooling
(`.github/workflows/`, `scripts/`, `firestore.rules`) — `unit/deploy-gate.test.mjs`,
`unit/rules-deploy-ordering.test.mjs`, `unit/pseudonym-repair.test.mjs` and the
like. The suite does not mount the app; it reads the shipped source and
asserts properties of it. Four techniques recur, and many files use several of
them. The shares below are approximate; for a current count, run `grep -l`
over `tests/unit/*.test.mjs` for `readFileSync`, `node:vm`, `new Function(` and
the word `depth` (`grep -lw`, the brace-matcher's counter):

| Technique | Share of files | What it looks like |
|---|---|---|
| Read source text and assert on its shape | Nearly all | `read('ar-app/js/role-compliance.js')` then regex/structural assertions |
| Execute a module for real inside `node:vm` against fakes | About half | `unit/role-compliance-erasure-and-stream.test.mjs` runs `role-compliance.js` over a fake `localStorage` |
| `new Function(...)` to lift a module and return its global | About a quarter | `unit/attention-queue-erasure.test.mjs`; `tests/adversarial-mirror.mjs` uses the same trick for `AnswerKey` |
| Brace-matched extraction of one function/method body | About a third | a per-file depth counter (`methodBody`, `lift`, `extractFunction`, …) pulls one body out of a large file without byte offsets |

**One source reader.** `tests/unit/source.mjs` is where a test reads the app:
`appSource()` is the student app's code (`app.js` today; built from
`index.html`'s script tags, so the planned split into `ar-app/js/app/` changes
no test), `hubSource()` is `hub.html` with its `ar-app/js/pages/` code inline,
and `repoSource(rel)` maps any repository path to the same reads. `fn()` and
`method()` find a function or method in the syntax tree (acorn), not by its
indentation, and `loadFn()`, `loadMethod()` and `loadUmd()` hand back runnable
code. A new test uses these rather than a brace counter of its own.
The app's files call the shared helpers of `ar-app/js/shared/mv-core.js`
(`MV`, `safeParseStored`) by name, as every page loads it first, so a test
that runs one of them gives it those too: `withMV(ctx)` runs `mv-core.js` in
a vm context before the file, and `loadMV(globals)` returns an `MV` to pass
in the scope of `loadFn()`, `loadMethod()` or `new Function()`.
`tests/unit/goldens/` holds the byte-exact outputs of every HTML escaper and
CSV writer over one fixed set of inputs (`html-escapers-golden`,
`csv-writers-golden`); a change that merges those copies regenerates the files
with `UPDATE_GOLDENS=1` and lists what changed. Most of them now call
`MV.html.escape` and `MV.csv.cell` in `mv-core.js`, with options where a copy
had rules of its own, and the goldens keep each caller's output pinned. The research archive's writer
has a golden of its own (`research-archive-csv-golden`) that is never
regenerated: its output is checked against the study files' SHA-256.

The brace-matcher carries a limitation documented in `docs/OPERATIONS.md`: it
misreads regex literals containing braces or quotes (e.g. the `/"/g` in escape
helpers), so functions containing them must not be lifted.
`unit/role-compliance-erasure-and-stream.test.mjs`
also records why it is brace-matched rather than sliced — "a slice truncates the
moment a comment grows inside the method … That has bitten this suite twice."

**The house convention.** Three conventions hold across the layer, and a new test is expected to follow all
three.

1. **A narrative header.** Every file opens with a block comment that tells the
   story: what was broken, how it was observed, what was fixed, and — where
   something was deliberately *not* fixed — why. The headers are long. `unit/role-compliance-erasure-and-stream.test.mjs`
   spends ~60 lines explaining that eleven of twelve declared role-compliance
   actions are never logged and that instrumenting some roles better than others
   would bias a between-roles comparison, so the gap is pinned rather than
   closed. `unit/boot-watchdog.test.mjs` opens with a measured table (readyState
   after 9 s across 11 pages) and an explicit "WHAT THE FIX IS NOT".

2. **`Run via:` line.** Every file's header carries
   `Run via:  cd tests && npm run test:unit`, normally as its last line. The
   rules files carry the equivalent `npm run test:rules` line.

3. **"Fails against the unmodified tree: N of M."** `docs/OPERATIONS.md` states
   the rule — *"A new regression test must fail against the pre-fix tree. Prove
   it by mutating the code, and record the count in the test header."* Many
   of the files carry that line
   (`grep -l 'Fails against the unmodified tree' tests/unit/*.test.mjs | wc -l`
   counts them),
   in forms such as:

   ```
   Fails against the unmodified tree: cases 1 and 3 (2 of 4).
   Fails against the unmodified tree: every case (7 of 7).
   Fails against the unmodified tree: cases 1 through 6 (6 of 7).
   ```

   The count is deliberately not "all of them": a file typically mixes the
   cases that failed before the fix with sanity cases that always passed.
   `unit/vocab-coverage.test.mjs` says so explicitly — its case 2 exists
   only so case 1 cannot pass vacuously if the extraction regex rots.

Files are named for the behaviour they pin (`boot-watchdog`,
`teacher-gate-consistency`, `translate-fails-closed`, `writing-takeover-gate`,
…); no file carries a numbering or batch prefix, and every pin is equally
binding.

**Adding a pin.** One file per behaviour, named for that behaviour
(`<behaviour>.test.mjs`) and opened with the narrative header. Mutate the fixed
code to confirm the new cases fail, record that count in the header as the
"Fails against the unmodified tree" line, and end the header with the
`Run via:` footer. Do not delete an existing pin to make a change pass —
`docs/OPERATIONS.md`: *"Overturning one is an explicit project decision and is
done by rewriting the pin, never by deleting it."* The pin's own header is the
record of the decision it enforces, so a rewrite must carry the new reasoning.

Several unit files pin the *tooling* rather than the app:
`unit/deployment-audits.test.mjs` pins the parsers inside
`audit-deployment-drift.mjs` and `audit-production-rules.mjs` (both export their
parsing functions precisely to be pinned, and both refuse to run their network path on
import); `unit/drift-verdict-inconclusive.test.mjs` pins that a drift audit which
cannot tell which side is behind reports INCONCLUSIVE rather than blaming
production; `unit/wipe-preset.test.mjs` pins which collections each
`wipe-firestore.mjs` mode touches; `unit/appcheck-traffic-readonly.test.mjs`
asserts the absence of every Firestore write verb in `scripts/appcheck-traffic.mjs`;
`unit/pseudonym-repair.test.mjs` pins that `scripts/repair-pseudonym-ids.mjs`
derives its allowlist from `firestore.rules` rather than copying it.

### Firestore rules — `tests/firestore-rules/`

The rules suite runs against the Firestore emulator and prints its current
totals at the end of a run.
`npm run test:rules` boots the emulator itself via
`firebase emulators:exec --only firestore --project=demo-test` and tears it down
on exit. Java is required (the CI job installs Temurin 21).

`--test-concurrency=1` is mandatory and the npm script passes it. The reason is
recorded in `firestore-rules/student-readable-secrets.test.mjs`: every file
talks to one emulator database, and the files that clear it in `beforeEach`
wipe each other's fixtures when run in parallel — with the failures landing in
*other* files.

| File | Cases | What it guards |
|---|---|---|
| One file per collection, 40 in all (`sessions.test.mjs`, `teams.test.mjs`, `pending-submissions.test.mjs`, …) | 421 | The declared security boundaries of `firestore.rules`. One invariant per `test()`, verbosely named so a CI failure names what regressed. A few files hold collections that share one rule: `pseudonymised-ids` (with `pseudonymised_ids_meta` and `studentIdClaims`), `students` (with `deletedStudents`), `hints-nudges-interventions`, `research-responses` and `retired-collections` (`messages`, `sessionControl`). They share `helpers.mjs`: the emulator set-up (`useRulesTestEnv`, a project id per file, the database cleared before each test) and the account and seeding helpers. |
| `client-errors.test.mjs` | 15 | Error reports: any signed-in device files one, held to a fixed key set and per-field caps; only the admin and the teacher a report names (`teacherUid`) read it, through the attention rail's own query. |
| `research-ownership.test.mjs` | 13 | Research data belongs to the account that wrote it: `sessions` and `events` carry the writer's uid, a session's arm changes only to its team's, the erasure markers are the deletion script's, and `session_flags` are read by the owning teacher or an admin. |
| `events-size.test.mjs` | 13 | Event size caps, with every event the app writes still saving at its largest. |
| `teacher-gating.test.mjs` | 19 | A teacher profile and an access request need a verified sign-in e-mail; an unclaimed pupil is listable only while seen in the last 30 days; a team carries its creator's uid. |
| `admin-claim.test.mjs` | 6 | The designated admin is the account holding the `admin` custom claim; no e-mail address, verified or not, and no field an account writes counts. |
| `adversarial.test.mjs` | 25 | The attacker's side: given an anonymous student token, what is actually reachable. Where an attack succeeds and that is accepted, the test says so and names the decision. |
| `student-readable-secrets.test.mjs` | 10 | Two collections a rostered (non-anonymous) student could read — `secureSettings` (the activation PIN hash) and `client_errors` (the crash log). |
| `undo-and-revision.test.mjs` | 9 | Two writes the rules refused, so two features never worked — Team Undo's `retractedAt` merge against `isValidTeamDraft()`'s `hasOnly()` key set. |
| `student-reads-own-grades.test.mjs` | 12 | A student may read their own team's grades and nobody else's; the negative cases are the point. |
| `grading-teacher-scope.test.mjs` | 28 | Two activated teachers, an admin and a student over `gradingDecisions`: a teacher reads and writes only decisions stamped with their own `teacherUid`, and none for a colleague's team; an admin reads everything (legacy unstamped decisions included), and the two read shapes the clients used to issue (unfiltered, and by doc id over ungraded reports) are refused. |
| `students-scoped-list.test.mjs` | 12 | `/students` (the one collection holding a real name and email) is listable only when scoped by `teacherUids`, and an unclaimed student only while seen in the last 30 days. Guards the shipped rules. |
| `students-scoping-feasibility.test.mjs` | 5 | A feasibility probe that loads a **hypothetical** rules string, not `firestore.rules`. It is history, not a guard — kept because it settled a claim ("not fixable in rules") that was wrong and was blocking the work. |

The emulator suite proves the rules are *right*. It cannot prove they are
*deployed* — that is `audit-production-rules.mjs`, below.

### End-to-end — `tests/e2e/` (Playwright)

`tests/playwright.config.mjs` sets `testDir: '.'` and
`testMatch: ['e2e/**/*.spec.mjs', 'a11y/**/*.spec.mjs']`, so `playwright test`
runs the a11y suite too. Two projects: `chromium` (Desktop Chrome) and
`mobile-chrome` (Pixel 7) — "AR runs on phones; smoke-tests should cover the
mobile viewport". `timeout: 30_000` per test; `retries: 2` and `workers: 2` in
CI. `PW_CHROMIUM_PATH` overrides the browser executable for sandboxes that ship
a system Chromium.

**`baseURL` defaults to `http://127.0.0.1:5050`**, the local static server CI
uses. A non-local `BASE_URL` (the live site or a preview channel) is refused
unless `E2E_ALLOW_LIVE=1` is also set, because the specs that boot the page's
own Firebase config (below) could write to the real project.
`docs/OPERATIONS.md` puts the full local run at ~45 minutes and warns: do not
edit `ar-app/` while e2e is running.

All specs import `{ test, expect }` from `tests/fixtures.mjs` rather than from
`@playwright/test`. That fixture does two things: it injects
`window.APP_CHECK_DEBUG_TOKEN` when `APP_CHECK_DEBUG_TOKEN` is set (inert when
unset, which is today), and it pre-sets `sessionStorage['marsvet-entered'] = '1'`
so `index.html`'s student login gate does not bounce a spec mid-test. No spec
asserts that gate.

Many specs replace Firebase entirely with `tests/e2e/fixtures/fake-firebase.js`
(an in-page compat stub over `localStorage`, so a hub page and a
student page in the same browser context share one "Firestore"), among them
`clear-data-gate`, `print-set`, `sandbox-class`, `scene-builder`,
`subjects-registry`, the pre-scene events golden, `smoke`, the a11y audit,
the AR overlay, decision and camera specs and the student-shell specs. A spec
opts in with `test.use({ fakeFirebase: true })` (the fake's activated teacher
signed in) or `test.use({ fakeFirebase: { user: null } })` (nobody signed in,
as on a student's device); a spec that opens its own context calls
`installFakeFirebase(context, …)` from `tests/fixtures.mjs`. Both serve the fake
in place of `firebase-config.js` and refuse the SDK scripts (`vendor/firebase/`). The specs
that still boot the page's own `firebase-config.js` say why in a comment: the
demo specs (it is what switches a tab to `js/demo-mode.js`, and most of them
stub the SDK), `third-party-outage` (the real SDK is what it refuses and
hangs) and `px-tasks` (the local emulators).

The specs wait on what the page shows, not on a clock: a web-first assertion,
`expect.poll`, or `page.waitForFunction` on the state a step needs. A check
that reads a whole screen at rest (an audit, a layout measurement, a sweep for
English on a Greek page) first calls `settled(page)` from `tests/fixtures.mjs`,
which waits until the fonts are in, no finite animation is running and nothing
in the page has changed for half a second. A fixed `waitForTimeout` stays only
where a spec must show that something does not happen within a time, or must
let a clock run (a stay long enough to be logged, a tap the switch ignores
within 200 ms), and each one says so in a comment.

| Spec | What it guards |
|---|---|
| `smoke.spec.mjs` | Four pages (`/`, `student-login`, `teacher-login`, `hub`) load with no console errors; `version.json` shape; `vocab-popup.js` and `error-reporting.js` are served; `sw.js` no-cache headers; SW registration on root; the three student entry methods; the EN/EL toggle flipping static strings. Header/cache checks self-skip when `BASE_URL` is not a Hosting deployment. |
| `ar-overlay.spec.mjs` | The role-aware overlay engine, scene by scene. Starts at the Walk-in Cooler (`hvac-refrigeration-01`, location 0): activation, role-gated hotspots (navigator sees temp/ice/defrost, recorder sees the worn-gasket root cause), reduced-motion settled frame. Then 46 further `config-driven:` cases (of 63 in the file) across HVAC-01…06 and TOURISM-01/02 locations. The spec's own note records that every real (scenario, location) now has a scene config, so the feature-gate control points at an unregistered scenario id (`__unregistered-control__`) to prove an unregistered scene is left untouched. |
| `functional-flows.spec.mjs` | The surfaces the overlay spec does not cover: the header's findings count → complete + report CTA, the decision flow (trigger → choose → feedback → continue), and the vocab / info / NPC panels — against the scenario's own authored `decisionPoints`, not a fallback set. |
| `writing-prompt.spec.mjs` | `#task-instruction` shows the scenario's own authored `writingTask.instruction` and nothing added to it but, over the template, the task's own `languageAim` where it has one (seam `LANGUAGE-AIM`; the spec's tasks have none); in the asymmetric arm who has told is four role marks under the task (`#writing-told`), none in the symmetric arm (since 7 Dec 2026, seam `READING-LOAD`; before, a sharing nudge was appended). |
| `grading-integration.spec.mjs` | The integration rubric is derived from each role's own `roleExclusiveInfo` (EN + EL), not hardcoded HVAC keywords — so tourism locations register requirements and Greek writing is not depressed. |
| `research-export.spec.mjs` | `window.DataExport` is wired on the dashboard and the hub, and the exported columns match the measures the papers specify (including the Rashomon Stream-2 fields `sharing_order`, `sharing_method`, `story_completeness`). |
| `third-party-outage.spec.mjs` | Every page still parses to completion, stays visible and offers something to press with **every** third-party origin the CSP allows blocked — Google Fonts and Google's hosts included, and the self-hosted Firebase SDK refused or hung like one. Written against the webfont-freeze class: a stalled request blocks forever where a refused one fails in milliseconds. |
| `tour.spec.mjs` | Three first-run tour regressions: the language step spotlights the real toggle (re-shown via `ms-tour-lang-step`), the subject/role step spotlights both selects, and Done stays visible on the last step because Start is disabled until a team code verifies. |
| `exit-navigation.spec.mjs` | The banner's "← Scenarios" button returns from `ar-screen` to `scenario-screen` without a reload. |
| `student-shell-i18n.spec.mjs` | EN/EL parity across the student shell: landing → scenario list → writing → completion. Also asserts the removed QR-scanner surface stays gone. |
| `review-modal-reachable.spec.mjs` | The pre-submit review modal's "Submit response" is reachable on a short viewport. Layout is measured in a real browser; `unit/review-modal-reachable.test.mjs` pins the CSS contract on every PR. |
| `report-form.spec.mjs` | The report form on a 390 px phone (the open demo's training mission; the form is the same in every class): it flows in the page with no scroll box of its own, every blank is at least 44 px tall and a row of its own, each checkbox line is a 44 px target, the Submit bar stands in the page right after the form with "x of y blanks filled" and no report clock (the lesson clock is the one in sight), and "Help me write" follows it, folded in the demo; after sending, the "Response sent, undo" strip stands right after the bar, ahead of the feedback; the report the page sends is the serializer's text character for character; empty blanks are asked about ("8 blanks are still empty. Send anyway?") in a review that names no role; the result reads "Report check: 1 of 3 checked answers match" with each checked blank listed; «Γράψε στα αγγλικά» over the English form in Greek. |
| `words-at-the-blank.spec.mjs` | "Words" under the blank in use, on a phone and a computer, in the open demo in Greek: under every blank of every form with the word bank's words uncut and the report's text the same; the words in view over a phone's keyboard, a tapped word in the blank, the next blank where it was tapped; none for a teammate who watches, after sending, or when the help is taken back. |
| `one-letter-type.spec.mjs` | Every button and field has the letters of its page, hidden ones too: a student's pages, a teacher's area with the learning analytics and the live view, and the pages that stand alone. |
| `address-on-its-own-line.spec.mjs` | The confirm-your-e-mail notes of the two sign-in pages and the hub's question before a student changes team name the address on a line of its own, so no justified line is pulled apart before it; a very long address breaks inside the card on a 320 px phone. |
| `station-page.spec.mjs` | The station page in the open demo (a class without a research arm) on a 390 px phone: the student's own card heads the main column, after the training guide and the station line, and the page reads card, scene doorway, then the "Mark shared with my team" button in the team block; at the next station the guide is one folded line and the card starts on the first screen; with the class's Information set to Shared, the team brief folds nothing (four pieces and every job in view), each piece is worded for the team ("The torn piece of …", no "Share this with your team.") and there is no share button; in the AR View a teammate's share is a chip over the station's name, never a pop-up and never Maria, and a share already in the team's record when the view opens makes none. |
| `station-page-first-screen.spec.mjs` | The first-screen rule of the pre-scene plan, in a class at 390 x 844 with the fixed phone bar: for every role of each station in its `ALLOW` list (Thalassa station 1 to start), the clue list ends above the phone bar and the key detail starts above it, read from the element boxes at the top of the page. It applies to the rewritten texts, so it skips until the content branch's seam `PRESCENE-TEXT-V2` is in `analytics/export-seams.js`; `FIRST_SCREEN_ALWAYS=1` measures a candidate before then. Each scenario's stations join `ALLOW` when its texts land and pass; with every station listed, `ALLOW` becomes the whole catalogue (header of the spec). |
| `narrow-viewport-layout.spec.mjs` | Two measured layout findings: the hub not scrolling sideways at 360 px, and the writing header not clipping the EN/ΕΛ toggle. Measured, not string-matched over CSS. |
| `subjects-registry.spec.mjs` | Low-code authoring phase 1: teacher creates a subject → authors in the Content Editor wizard → publishes to `customScenarios` → the student picker lists it and the scenario is workable to the writing task. Also the offline contract (unconfigured Firebase → exactly the two built-ins). |
| `scene-builder.spec.mjs` | Low-code authoring phase 2: upload a photo → place hotspots (all-roles + navigator-only, with a recorder key detail) → save `customScenes` + scenario wiring → student viewer renders and role-gates them → the printed set's case carries the image and its points, and a gated point stands only on the card of the role that sees it. |
| `print-set.spec.mjs` | The printed set on its paper, for every built-in scenario in both languages and both versions: four sides for each station and the teacher's sheet, nothing past the edge of a side or a card, letters of 10 px or more, each answer on the other side from its question, each card's back behind its front, the picture loaded and in shape. The buttons and the browser's own print command give the same pages as PDFs (A4, no empty page), and the page is as it was afterwards. A screen at 125 or 150 % gives the very same sides (the browser is started that way: Playwright's `deviceScaleFactor` leaves the layout alone). A picture that does not come leaves the set whole and is named in the note. A teacher's long story still ends inside its sides, with a note about its small letters. The text of each set on the page equals what `tests/unit/print-set.mjs` makes without a browser, so the unit tests of the content (`print-set-four-sides`, `paper-kit-loupe`, `paper-kit-criticals`, `paper-slip-brief-parity`, `kit-vocab-chips`, `prescene-kit-golden`) hold for the page. |
| `prescene-events-golden.spec.mjs` | The research events the station page fires, against golden logs in `e2e/fixtures/prescene-events-golden/`: one role in a team of four (arrival, a word tapped, the share, the AR view and the way back), the EN/EL repaint, a revisit, a team of three, the symmetric arm, Week 0 and a guest. Recorded at `LA.logEvent`, the CASES and Rashomon calls and the `perspective-shared` event, with authored text replaced by the field it came from, so the texts and the station page can be rewritten without touching the logs. Calls from `js/briefing-v2.js`'s repaint, which logs `station_content_delivered` a second time on the way back from the AR view and for a shared brief on arrival, are left out of the logs, listed in the test's annotations and compared with a list pinned per case and step (`V2_LEFT_OUT`), these and no others, so a repaint that doubles another step's events fails; when the page does not load `briefing-v2.js`, the list must be empty. `GOLDEN_UPDATE=1` rewrites the logs. |
| `paper-answers-deletion.spec.mjs` | "Delete a paper student's answers" in a paper class's Grading tab: the count, the question, the request that is filed, and that the typed name is kept nowhere. Runs in the demonstration. |
| `paper-student-withdraws.spec.mjs` | A signed-in student of a paper class withdraws from their profile with the question and the request every other student has, and can give consent again. |
| `sandbox-class.spec.mjs` | The Default Class sandbox is a true replica of a live class: same Curriculum-week selector, header reads "Default Class — Testing sandbox", Settings offers "Reset sandbox" instead of the delete danger zone, and the retired dashboard/unlock copy renders for neither class kind. A second case saves Information, deliberation time and Leaderboard scoring on an open class (the class's Leaderboard pane then states its weights, and Standard removes the field again) and finds all three rows read-only on a research-pinned class, whose pane scores with the Standard weights. |
| `clear-data-gate.spec.mjs` | The LA dashboard's Clear Data button (which clears the device's copy only; the event stream is append-only) is hidden for regular teachers and revealed for admins by either path that `firestore.rules` recognises — the teachers-doc `isAdmin` flag or `isDesignatedAdmin` (the `admin` custom claim, which the hub stamps as the flag). |
| `px-tasks.spec.mjs` | The six PX usability tasks on the local emulators, in both task orders of the PX task map: PX01 in the study's protocol order (T1, T2, T4, T3, T5, T6) and PX02 in the brief's, the documented fallback (T1, T2, T3, then T4 after `px-sim restart` and a reload); each order then plays the optional T7 (Leaderboard scoring set to "Collaboration first", stored with no research pin and stated on the class's Leaderboard pane; not one of the six study tasks). Each slot signs in through `teacher-login.html`, drives the hub by the labels a participant reads, and each task is checked against the emulator's stored state as well as the page: a Tourism class with two rostered teams of four, week 4 and shared information with no research pin, the new session live and the Demo session ended by "End it and start", the cued Team C card (quiet rail before the cue) and a `hints` doc for that team only, 20 seconds saved and resolved by a student device of the class, and the week-4 scenario's printed sides, printed from the page. axe runs on the Settings pane after T2, T5 and T7. Before the tasks it plays the orientation of the PX runbook: a guest in a fresh browser reaches a Tourism station in Greek (the week-1 station by clicks, the week-4 one by address) with no Firestore write leaving the page, and PX01 opens the completed station every Demo session holds (Team A's final report, from `px-sim`) on the Demo class's Grading tab, checked against the stored pending submission and the one `writing_submission` event of the live session, with no attention card. Screenshots go to `PX_SCREENSHOT_DIR` (default `tests/test-results-px/screens/`). Skips unless `PX_EMULATOR=1` and `BASE_URL` is on loopback; run it through `npm run test:px`. |
| `emulator-flows.spec.mjs` | The core class flows on the real compat SDK the pages load (`vendor/firebase/`), against the Auth and Firestore emulators and the repository's `firestore.rules`: a teacher's e-mail sign-in, a class, a team and a session made in the hub; two students signed in, placed by the roster listener, joining the team (transaction) and claiming roles (the role-claim transaction); the Recorder's live draft reaching the other student's form (onSnapshot); the report sent and finalised; the hub grading it (a batch) and ending the session; the owner's JSON export. Also a teacher's school saved and removed (set-merge with `FieldValue.delete`), a research condition set and cleared on a class whose name has a dot (nested keys deleted, `saveConditionAssignments`), the research archive's check, byte-for-byte CSV download and Arrange save (a batch), and the questionnaire kiosk's anonymous sign-in. Skips unless `FLOWS_EMULATOR=1` and `BASE_URL` is on loopback; run it through `npm run test:flows`. |

**E2E and the live project.** `ar-app/firebase-config.js` picks the project by
hostname: `ar-vet-px` (the PX usability sandbox) on its own Hosting hosts, the
local emulators (`demo-ar-vet-px`) only on a loopback host with an explicit
opt-in, and `ar-vet` everywhere else. A spec that neither stubs the SDK nor
opts in therefore talks to the real project.
CI keeps specs off the real project by neutering the served `apiKey` (below).
The residue from before that fix is filtered on the analytics read path:
`FirebaseService._isE2eProbe` in `ar-app/analytics/firebase-service.js` drops
docs whose `teamName` is `e2e-team` or whose `teamName`/`className` starts with
`"E2E "`; `_visibleDocs` applies it on every service read, and `hub.html`'s
Admin export (`dropE2eProbesForExport`), which queries the collections itself,
applies the same predicate to its own rows. `ar-app/analytics/teacher-dashboard.html`
has a separate structural fixture filter (`isFixtureTeam`) shared by its KPI,
badge and team table.

**The class flows on the real SDK.** Every other browser test keeps the real
Firebase SDK out: e2e-smoke neuters the key, and the specs that need data stub
`vendor/firebase/` or load `fake-firebase.js`. `npm run test:flows` (`tests/flows-rig.mjs`)
is the exception, the safety net for a change under the pages' Firebase code
such as a new SDK. It copies `firestore.rules` and the emulator ports into a
temporary config and runs `firebase emulators:exec --only firestore,auth
--project=demo-ar-vet-px`, with the firebase-tools from
`tests/package-lock.json` and no Google credentials in the environment. Inside,
it serves `ar-app/` byte for byte on 127.0.0.1 (the real `apiKey` stays) and
runs `e2e/emulator-flows.spec.mjs` and `e2e/sdk-upgrade.spec.mjs` on chromium
with one worker. Each page is
opted in with `window.MARSVET_USE_EMULATOR`, so `firebase-config.js` makes it
`demo-ar-vet-px`, a project no Firebase backend serves, and wires both services
to the emulators; the spec checks that on every page it opens. Accounts, an
activated teacher, the students a teacher can place, the owner's `admin` claim
and the research archive are seeded over the emulators' REST APIs
(`e2e/fixtures/emulator-rest.mjs`, which refuses any host but loopback);
everything else goes through the pages. Every request a page makes off
loopback is aborted (the SDK is served from `ar-app/vendor/firebase/`), and a test fails if a
page tried a Google API or Firebase host at all (Google Fonts' stylesheet is
aborted but allowed). Ports: `FLOWS_FS_PORT`, `FLOWS_AUTH_PORT`,
`FLOWS_STATIC_PORT` and the rest of `FLOWS_*_PORT`, apart from the PX rig's.
The students of the lesson use e-mail accounts: the rules let only a verified
e-mail on the roster read or join a team, so anonymous sign-in is covered by
the questionnaire kiosk instead.

`e2e/sdk-upgrade.spec.mjs`, in the same job, checks a Firebase SDK upgrade
against a device that ran the previous SDK. Firestore's IndexedDB cache is
one-way (its schema version is 15 in 9.22.0 and 18 in 12.14.0), so the spec
runs the published 9.22.0 build, kept under
`tests/e2e/fixtures/firebase-sdk/9.22.0/` and served through a route, never
from the site, beside the vendored SDK in one browser context: a write queued
offline on 9.22.0 reaches the server from the 12.x analytics dashboard, the
teacher stays signed in and the hub opens without a new sign-in, and
`MARSVET_clearFirestoreCache` deletes the migrated cache; a rollback to 9.22.0
runs on a memory cache through the pages' catch while 12.x's queued write
waits for 12.x; on 12.x a cache it cannot open falls back to memory at the
first Firestore call; and a 12.x tab beside an open 9.22.0 tab waits until the
old tab closes, then migrates the cache and sends its writes. The SDK files
themselves are pinned by `tests/unit/firebase-sdk-vendored.test.mjs`: one
version directory equal to the exact `firebase` pin in `tests/package.json`,
every file byte for byte the npm package's and listed in `manifest.json` with
its SHA-384, every page tag carrying that hash, and the long cache header on
`/vendor/firebase/**`. The other libraries (Chart.js, Lucide, three.js,
MindAR) are pinned the same way by `tests/unit/vendor-libs.test.mjs`, against
`scripts/vendor-libs/package.json` and its lockfile, which also checks that no
page names a CDN and that the CSP lets none in.

### Accessibility — `tests/a11y/a11y.spec.mjs`

One file over the principal entry points: `/`, `/student-login.html`,
`/teacher-login.html`, `/hub.html`, the AR scene view
(`/scene-viewer.html` on the HVAC walk-in cooler, as a student sees it: rings
drawn in the settled frame a reduced-motion preference gives, then again with a
clue open in the findings card), `/research-questionnaire.html` and
`/demo.html`. Driven by `@axe-core/playwright` with tags
`wcag2a, wcag2aa, wcag21a, wcag21aa`. Severity policy is explicit: `critical`
and `serious` fail the build; `moderate` and `minor` are logged as advisory and
pass. Runs as part of `playwright test` because `testMatch` includes it, so the
e2e-smoke job of Tests runs it on every push to main and the deploy workflow,
which promotes a build only after Tests passes there, is gated on it
(`tests/unit/deploy-gate.test.mjs`); a manual `workflow_dispatch` of the deploy
workflow needs a passing full Tests run of the same commit too.

`tests/a11y/demo-touch.spec.mjs` goes further in, along the open demo as the
user test of 2 December 2026 walked it: the hub with the DEMO bar, a class's
Teams roster, the scenario editor's form, Print Materials, the Analytics tab,
the live dashboard and the analytics page; Team Setup, a station, the
progress page and its leaderboard. Each must have no critical or serious
violation. A third test opens a 390 x 844 touch phone: the DEMO bar is in the
page's flow and the page begins below it, Restart and Exit are 44 px, so are
the hub's tabs, sub-tabs, class tabs, attention filter and "+ New class", the
station's back link and the role card's tabs, and "Need help?" sits in the
page. The unit tests `demo-ribbon-taps`, `help-button-in-page`,
`a11y-contrast-names`, `touch-targets-coarse`, `teacher-text-floor` and
`scene-ring-names` pin the parts.

### Standalone audits

Six scripts in `tests/` that are not `node --test` files. Three are static
(no network, no browser); three reach outward.

**`audit-copy.mjs`** — `npm run test:copy`. A static copy linter over
user-facing strings in `ar-app/`. It extracts five things: `en:` values in
`js/hub-i18n.js` and `js/login-i18n.js`; HTML text nodes with `<script>`,
`<style>` and comments stripped, plus `aria-label`/`title`/`alt`/`placeholder`
attribute values; JS string/template literals assigned to
`innerHTML`/`textContent`/`innerText`/`placeholder` or passed to
`alert()`/`confirm()`, plus any template literal carrying an HTML tag; `text:`
and `en:` string values in the scanned JS files (the hint and nudge payloads
the student app renders verbatim); and, by a `JSON.parse` walk, the English
headline, detail and action labels of `teacher-dashboard/attention-spec.json`.
Surfaces scanned: `hub.html`, `index.html`, `student-login.html`,
`student-progress.html`, `scene-viewer.html`,
`teacher-dashboard/attention-queue.js`, `teacher-dashboard/dashboard.js`,
`teacher-dashboard/index.html`. Six rules: `backend-name`
(Firebase/Firestore), `storage-internal` (localStorage/sessionStorage),
`dev-console` ("see the console" and its phrasings), `casual`, `hype`
(seamless/leverage/delve/…), and `no-markers` (copy that describes marker
tracking or a camera — "AR marker", "point your camera", "camera access", "AR
camera view" — which the 2D AR view does not use). Exit 1 on any finding.
Currently CLEAN.
**Run:** on any change to user-facing copy; it also runs on every PR.

**`adversarial-mirror.mjs`** — half of `npm run test:adversarial`. Attacks the
teacher grading mirror's blank-reconstruction (`AnswerKey.reconstructBlanks`)
with values engineered to impersonate the template's own static prose — verbatim
prose, prose plus a colon, the blank marker itself, regex metacharacters, RTL
override, zero-width joiner, 5000 chars, emoji, HTML injection, quote soup. A
`null` return is fail-closed and acceptable; a **mis-alignment** (one blank's
answer shown against another blank's expected value, on the screen that decides
marks) is the failure. Each run prints its totals of aligned, refused and
mis-aligned cases. **Run:** after touching `ar-app/js/answer-key.js`,
`ar-app/js/answer-match.js`, or the authored `writingTask.scaffolding.high`
templates.

**`adversarial-grade-agreement.mjs`** — the other half. `answer-key.js#gradeBlank`
is a port of `CASESFramework#gradeAnswerBlank` in the student runtime the hub
does not load (`ar-app/js/cases-framework.js`, 1650 lines); the audit pushes both with values designed to fall in the
cracks between two normalisers (accent forms NFC/NFD, final sigma, comma
decimals, unit suffixes, negations, glued digits, tolerance edges). Any
disagreement means the teacher sees a green tick on a blank the auto-grade
counted wrong, or vice versa. Current run: 49,978 comparisons, 0 disagreements.
**Run:** with the mirror audit, whenever either grader changes.

**`audit-live-surfaces.mjs`** — `npm run test:live`. Browser-measured (launches
Chromium directly, not through the Playwright runner). Boots
`scene-viewer.html` for **every scenario × location** and exercises Decide, Talk
and Vocab, asserting each renders content that is non-empty, traceable to the
scenario's *own* authored data (decision ids, character names), and single-domain (an
HVAC scene never shows `reservation`/`concierge`/…; a tourism scene never shows
`evaporator`/`condenser`/…). A second phase, once per scenario, checks the Info
panel is role-blind (navigator and recorder see identical text, and neither
role's `roleExclusiveInfo` leaks into it) and that making a decision pulls no
other track's content in (`window.storyFlow` must stay undefined; the HVAC
mentor must not appear in a non-HVAC scene). The audit gates a named bug class —
"scenario-blind": a subsystem loaded and handed the scenario's data that reads
the wrong path and silently falls back to hardcoded HVAC-01. **Run:** needs a
server — `BASE_URL=http://localhost:8787 node audit-live-surfaces.mjs`. CI runs
it in the `e2e-smoke` job against the local static server.

**`audit-deployment-drift.mjs`** — `npm run test:drift`. Answers whether a
merged fix is actually *serving*. Enumerates every `.html`/`.js`/`.css`/`.json` file
under `ar-app/` at `REF` (default `origin/main`) via `git ls-tree`, fetches each
from `BASE_URL` (default `https://ar-vet.web.app`), and compares byte for byte.
The three things the deploy itself rewrites are **normalised, not skipped** —
`version.json`'s `v/build/sha/builtAt/ts`, `sw.js`'s `CACHE_NAME`, and each
page's `marsvet-build` meta — so a stale `sw.js` precache list is still caught.
Distinct failure modes, each with its own verdict:

- a 200 that is the rewrite fallback (`hosting.rewrites` sends unmatched paths
  to `/index.html`) is reported as **missing**, not as drift;
- `checkout-behind` — the live commit descends from `REF`; the clone needs a
  pull, production is fine;
- `stale-deploy` — `REF` descends from live, or they diverge; production really
  is older;
- `unknown` → **INCONCLUSIVE** — the clone does not contain the live commit, so
  the listed differences may just be its age. Still a failure (an audit that
  could not verify has not passed), but it does not accuse production.

It refuses to report CLEAN on fewer than 50 enumerated assets (`exit 2`), because
"a run that checked nothing must never be able to print CLEAN". Must be run from
inside the git tree; it anchors every `git` call at `git rev-parse --show-toplevel`
after an early version silently matched nothing when run from `tests/`.
`unstamp`, `stampedCommit` and `compareToLive` are exported so
`unit/deployment-audits.test.mjs` can pin them without fetching. **Run:** after
any deploy, or when a fix appears not to have landed. CI runs it as the "Verify
the live site is this commit" step, and again as the rules-deploy ordering wait.

**`audit-production-rules.mjs`** — `npm run test:prod-rules`. Asks the **live**
database, as an unauthenticated client with no App Check token, what a stranger
can read, and checks the answer against `firestore.rules`. The expectation is
*derived* from the rules file, not hand-maintained: a collection is expected to
be publicly readable iff some read clause is literally `true` (comments are
stripped first so a rule quoted in prose is not read as a rule). It probes one
page (`pageSize=1`) of each collection and **never prints document content** —
only whether documents came back. Only `PERMISSION_DENIED` and `UNAUTHENTICATED`
count as "the rules said no"; everything else is transient, retried three times
with backoff, and then reported as unreachable rather than scored either way (an
early version read a rate-limit as a security posture). Findings:

- **LEAK** — readable anonymously but the rules say otherwise: production is not
  enforcing the rules file;
- **MISMATCH** — the rules say public, production denies: drift the other way;
- **STALE WAIVER** — a `KNOWN_EXPOSED` entry production now denies: the list is
  describing a system that no longer exists;
- **OPEN BY RULE** — `pendingSubmissions`, `teamDrafts`, `teamDecisions`. Open
  by rule and closable only outside the rules file (students are anonymous; per-team
  listeners mean `list` cannot be narrowed). Printed on **every** run, never
  waived into silence. A successful read here is also the most direct evidence
  available without console access that App Check enforcement is still OFF.

**With App Check enforced for Cloud Firestore**, every tokenless probe is refused
before the rules run, so a denial says nothing about the rules. The audit reads
the enforcement mode through the App Check API (as `scripts/app-check.mjs` does)
with keyless Google credentials: the job's Workload Identity Federation file, or
gcloud's application-default sign-in on a computer. When the mode is `ENFORCED`:

- **NOT CHECKABLE FROM OUTSIDE** — a collection the rules make public that is
  denied. Reported, not a failure;
- **LEAK** still fails: nothing should be readable without a token;
- **RULESET** — the audit reads the ruleset production has released (Firebase
  Rules API) and compares it with the checkout's `firestore.rules`. A difference
  (**RULESET DIFFERS**) or a failed read (**RULESET UNVERIFIED**) fails the run.

Without credentials the mode is reported as unknown and the audit behaves as
before, with a note on MISMATCH. The probes never carry a token, and the audit
holds no App Check debug token or other secret.

Refuses to run on fewer than 30 parsed collections (`exit 2`). Requests are
serial and paced (120 ms apart). `stripComments` and `intendedReadability` are
exported for `unit/deployment-audits.test.mjs`, and the classification and the
credential and API helpers for `unit/prod-rules-audit-app-check.test.mjs`; the
network path fires only when the file is the process entry point. **Run:** after any rules deploy. CI runs it
in `firebase-rules.yml` as the "Verify production enforces these rules" step,
immediately after the deploy.

`npm run test:deployed` chains drift + prod-rules — the "is the live system what
the repo says" pair.

---

## Continuous integration

`.github/workflows/tests.yml` — "Tests". Triggers: `workflow_dispatch`,
`pull_request` on `main`, `push` on `main`. Concurrency group `tests-${{ github.ref }}`
with `cancel-in-progress: true`.

| Job | When | Steps |
|---|---|---|
| `unit` | every PR and push | `npm ci` → `test:unit` → `test:copy` → `lint` (ESLint; errors fail, warnings do not) → `test:adversarial` → `node scripts/build-scenarios.mjs --check` (run from the repo root) |
| `firestore-rules` | push to `main`, `workflow_dispatch`, or a PR labelled `full-ci` | Temurin 21 + `npm ci` → `test:rules` |
| `e2e-smoke` | push to `main`, `workflow_dispatch`, or a PR labelled `full-ci` | `playwright install --with-deps chromium` → local static server → `npx playwright test --project=chromium` → `node audit-live-surfaces.mjs` → upload `playwright-report/` on failure |
| `emulator-flows` | push to `main`, `workflow_dispatch`, or a PR labelled `full-ci` | Temurin 21 + `npm ci` → `playwright install --with-deps chromium` → `npm run test:flows` (the emulators, the unneutered app on loopback, `e2e/emulator-flows.spec.mjs`) → upload `test-results-flows/` on failure |

The `full-ci` label exists because Playwright and the emulator are the two
biggest Actions-minutes consumers; the always-on `unit` job is deliberately
cheap.

**The e2e job never touches production.** Its "Start local static server" step
runs `node scripts/bump-version.mjs` with `ALLOW_STALE_DEPLOY=1` (a PR merge
preview is never equal to `origin/main`, and `version.json` is gitignored so a
raw checkout would 404 the update-banner poll and trip the no-console-errors
gate), then `sed`s the real `apiKey` in the *served copy* of
`ar-app/firebase-config.js` to `"YOUR_API_KEY"` — which flips
`IS_FIREBASE_CONFIGURED` to false, the app's own supported local-only mode. The
`sed` is verified by a following `grep -q` that **hard-fails the job** if the
neuter missed. The header records why: before the neuter, CI runs wrote probe
sessions, teams and anonymous auth accounts into the live project, and an "E2E
Gate Team" turned up in a real gradebook.

---

## Deployment

### Targets — `firebase.json`

| Block | Source | Notes |
|---|---|---|
| `hosting` | `public: "ar-app"` | `ignore` drops `firebase.json`, all dotfiles (`**/.*`) and `**/node_modules/**`. `predeploy: node scripts/bump-version.mjs`; `postdeploy: node scripts/restore-stamps.mjs`. One rewrite: `**` → `/index.html`. |
| `firestore` | `firestore.rules`, `firestore.indexes.json` | Project-wide; rules are not channel-aware. |
| `storage` | `storage.rules` | `docs/OPERATIONS.md`: deploys via no workflow — the bucket is dormant on the Spark plan. |
| `emulators` | — | firestore `127.0.0.1:8080`, auth `127.0.0.1:9099`, UI disabled, `singleProjectMode: true`. |

No `functions` block: the project is on the Spark plan, which runs no Cloud
Functions, so `scripts/process-deletion-requests.mjs`, run by
`.github/workflows/erasure-processor.yml`, is the erasure processor.

Hosting headers set `Cache-Control: no-cache, must-revalidate` on
`**/*.html|js|css|json` and on `/`, and `no-cache, no-store, max-age=0, must-revalidate`
on `/sw.js` and `/version.json`; the versioned libraries and the 3D models are
`immutable`. Security headers on every path (`**`):
`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`,
`Referrer-Policy: strict-origin-when-cross-origin`,
`Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
(`camera=(self)` on `scene-viewer.html` and `test-3d-cooler.html`),
`Strict-Transport-Security: max-age=31536000; includeSubDomains`, and an
enforced `Content-Security-Policy` (`script-src` without `'unsafe-inline'`,
`worker-src`, `object-src`, `base-uri`, `form-action`, `frame-ancestors`) beside the
**`Content-Security-Policy-Report-Only`** policy, which still only reports the
other directives. The Playwright fixture (`tests/fixtures.mjs`) serves every
page with both headers, word for word, and fails a test on any violation.

### The deploy gate

`docs/DEPLOY.md`: *"A merge to `main` is a deploy."*
`.github/workflows/firebase-deploy.yml` no longer triggers on `push`. It triggers
on `workflow_run` of the **Tests** workflow, and the job runs only when
`github.event.workflow_run.conclusion == 'success'`. A `workflow_dispatch` starts
the job too, and its first step, "Require a passing Tests run for the dispatched
commit", stops it unless Tests passed on the same commit in a full run (a push to
`main` or a manual run of Tests; a pull-request run skips rules and e2e, so it does
not count). The header records why: the old `push` trigger raced
Tests, so a merge that broke a rule or a smoke test was cloned to live while its
tests were still running. `needs:` cannot span workflows, hence `workflow_run`.

Checkout pins `ref: ${{ github.event.workflow_run.head_sha || github.ref }}` —
on a `workflow_run` event, `actions/checkout` otherwise takes default-branch HEAD,
so a later merge could ride to live on an earlier commit's green run.

Then: `node scripts/build-scenarios.mjs --check` → deploy to the `staging`
channel (`firebase hosting:channel:deploy staging --expires 30d`, the CLI at a pinned version) →
`firebase hosting:clone ar-vet:staging ar-vet:live` → **"Verify the live site is
this commit"**, which runs `audit-deployment-drift.mjs` with `REF` set to the
tested SHA, retrying three times 20 s apart before failing. The comment is the
point: *"A promote step that exits 0 is not a shipped build."* The audit reads
from the REF rather than the working tree because a dirty tree was deployed once
and a check that trusted the tree would have agreed with it.

The promote and verify steps also run when the staging step *failed*
(`!cancelled() && (success() || steps.stage.outcome == 'failure')`): the CLI retries a
dropped connection and the retry dies with 400 "supplied version is the current
active version" while staging is in fact on the new build. Cloning staging→live
is safe in every branch of that race. The job still reports failure.

`firebase-promote.yml` ("Promote staging to live") is manual-only and requires
the exact phrase `promote-to-live` typed into a confirmation input.
`firebase-preview.yml` is manual-only, best-effort (`continue-on-error`), and
never posts a red check — Hosting caps preview channels at 50 and the deploy
frequently cannot get one.

### Rules-deploy ordering

`.github/workflows/firebase-rules.yml` deploys `firestore.rules` and
`firestore.indexes.json`. Three triggers:

1. `workflow_dispatch`;
2. `push` to `main` filtered to `firestore.rules`, `firestore.indexes.json`,
   `firebase.json`;
3. `workflow_run` on Tests completing on `main` — **self-healing**, added because
   the path-filtered `push` trigger fires exactly once per rules change: three
   consecutive rules deploys died at runner allocation during an
   Actions-minutes outage, and because no later merge touched the file, three
   security fixes sat merged, tested and green while Firestore enforced the old
   rules. Redeploying rules that are already live is a no-op, so the extra runs
   cost seconds.

A `workflow_run` deploy requires `conclusion == 'success'`; a push or dispatch
always deploys.

**The ordering problem, and why it is a wait rather than a gate.** A rule that
*tightens* what the client may ask for must ship **after** the client that asks
correctly, or the live app keeps making the old request against the new rule.
Measured, not theoretical: when `/students` reads were scoped, the rule went
live four minutes before the client — four minutes of `permission-denied` in
every teacher's Students panel. The cause is structural: `firebase-rules.yml` fires on
`push` the moment a merge lands, while `firebase-deploy.yml` waits for Tests.

The fix is the "Wait for the client that asks correctly" step: skipped on
`workflow_dispatch` (re-deploying after a rollback must never block on what
hosting happens to be serving), `continue-on-error: true`, and it loops
`audit-deployment-drift.mjs` up to 12 times 30 s apart. On timeout it deploys
anyway and emits a `::warning::`. The reasoning is recorded in the file: rules
landing four minutes early costs a visible, self-healing error; rules never
landing costs unenforced security rules with nothing red anywhere a person would
look. A final step writes into the run summary whether the client was confirmed
first.

After the deploy, "Verify production enforces these rules" runs
`audit-production-rules.mjs`, retried three times 20 s apart.

### Manual deploy (emergency path)

`docs/DEPLOY.md` scopes the manual deploy to "when Actions is down or out of minutes".

```bash
npm install -g firebase-tools
firebase login                       # the Google account that owns ar-vet
git checkout main && git pull
firebase deploy --project ar-vet     # hosting + firestore rules/indexes + storage rules
```

Scoped forms: `--only hosting`, `--only firestore:rules,firestore:indexes`,
`--only storage`. The predeploy hook refuses a checkout behind `origin/main`
(see below); `ALLOW_STALE_DEPLOY=1` overrides it knowingly.

Verify with `curl`, not a browser tab (the service worker caches aggressively):

```bash
curl -s https://ar-vet.web.app/sw.js | grep CACHE_NAME     # -> marsvet-<short-sha>
curl -s https://ar-vet.web.app/index.html | grep -c "<marker>"
```

Then open in a fresh incognito window. `docs/DEPLOY.md`'s two don'ts: do not
enable App Check enforcement in the console until every surface sends tokens, and
do not hand-edit Firestore rules in the console — the source of truth is
`firestore.rules`.

---

## Versioning — `scripts/bump-version.mjs`

Runs as `hosting.predeploy`. Node built-ins plus one `git` call, so it works on
macOS, Linux and Windows. It does four things, in order:

1. **Self-heals.** If `.stamp-backup/` exists from a deploy that died between
   predeploy and postdeploy, it restores those pristine files first and removes
   the directory, so stamping always starts clean.
2. **Refuses a stale checkout.** `assertNotStale()` compares `git rev-parse HEAD`
   against `git ls-remote origin -h refs/heads/main`. On a mismatch it prints the
   two SHAs, the fix (`node scripts/restore-stamps.mjs` then `git pull`), and
   exits 1. `ALLOW_STALE_DEPLOY=1` skips the check with a warning. Being unable
   to reach the remote (offline, no git) warns and continues. The check exists because
   a local deploy of an old commit overwrote the CI deploy that had gone out ten
   minutes earlier.
3. **Writes `ar-app/version.json`** —
   `{ v: "<ISO-19>Z-<sha>", build: "YYYY.MM.DD+<sha>", ts, sha, builtAt }`. `v` is
   the unique deploy id used for stale detection and must never be reformatted;
   `build` is the human-readable label shown in the UI.
4. **Stamps two kinds of tracked file**, backing each up to `.stamp-backup/` first:
   `sw.js`'s `const CACHE_NAME = 'marsvet-<sha>';` (so every deploy invalidates
   the previous SW cache), and the `<meta name="marsvet-build" content="...">` in
   `hub.html`, `index.html`, `scene-viewer.html`, `student-progress.html`,
   `student-login.html`. A missing pattern warns and skips rather than failing.

Backup keys encode the `ar-app`-relative path with `~~` for the separator, so a
stamped page in a subdirectory cannot collide with a root file of the same name.
Keep that encoding in sync with `restore-stamps.mjs`.

`scripts/restore-stamps.mjs` (`hosting.postdeploy`) copies the backups back and
removes `.stamp-backup/`, leaving the working tree clean so the next `git pull`
does not abort. Safe to run any time; exits quietly with nothing to restore.

`version.json` is gitignored — every real deploy regenerates it. That is why the
e2e CI job generates one before serving `ar-app/` locally.

---

## Operations — `scripts/`

`docs/OPERATIONS.md` covers running and changing the app; `docs/DEPLOY.md`
covers deploys, database resets and account administration. The operator
scripts (the `px-*.mjs` sandbox tools follow the table):

| Script | What it does | Destructive? | Safety gates |
|---|---|---|---|
| `bump-version.mjs` | Stamps `version.json`, `sw.js` `CACHE_NAME` and the `marsvet-build` metas. Predeploy hook. | No (edits the working tree; restored by postdeploy) | Refuses a checkout behind `origin/main` unless `ALLOW_STALE_DEPLOY=1`; backs up every tracked file it stamps (`version.json` is gitignored and regenerated, so it is not backed up); self-heals leftover backups. |
| `restore-stamps.mjs` | Puts the pristine stamped files back. Postdeploy hook. | No | Exits quietly if `.stamp-backup/` is absent. |
| `compile-mind-targets.mjs` | Compiles the camera AR mode's MindAR targets, one `ar-app/assets/mind/<scenarioId>_<locationId>.mind` per station, from each scene's `targetImg`, in a local headless Chromium (Playwright from `tests/`), and writes `assets/mind/manifest.json` with each art's and target's SHA-256 and feature counts. `--only=<key>` for one station, `--check` to verify without compiling (`mind-targets-lib.mjs` `checkTargets`, which `tests/unit/camera-ar-targets.test.mjs` runs on every pull request). | No (overwrites its own output) | Serves `ar-app/` on a loopback port only; writes nothing outside `ar-app/assets/mind/`; touches no Firebase project. |
| `build-scenarios.mjs` | Splits canonical `ar-app/scenarios-data.js` into `scenarios-shared.js`, `scenarios-hvac.js`, `scenarios-tourism.js`. | No (overwrites generated files) | `--check` writes nothing and exits 1 on drift; throws if a split marker cannot be located, or if a sector's end line is not `  },`/`  }`; exits 2 if the source is missing. |
| `prescene-lint.mjs` | Checks the texts a student reads at a station before the AR scene: a candidate `scenarios-data.js` against a base (`--candidate`; only the allowed fields may differ), or the catalogue as it stands (`--catalogue`); the owner's limits (at most 90 words before the scene, 150 in the shared brief, no sentence past 15 words, at most two numbers in a piece, the frames "My record shows" and "It does not show", short options), word budgets, sentence and line limits, the role marker, numbers in EN and EL, copy rules (Week 0's pinned frame, as `app.js` `_teamWordedPiece` words it, is exempt), the printed kit's handling, the grading terms `app.js` mines (unique to a role by the report check's own `usesDetail`; weak terms do not count; a number counts once in EN and EL), a fact ledger (`--facts`) and whether the writing-task answers can still be found (`--write-answerability` records a baseline). The app's own code is read from source by `prescene-sources.mjs`. Usage in its header; `unit/prescene-lint.test.mjs`, and `unit/prescene-budgets.test.mjs` holds the whole catalogue and every finding card text to the limits. | No (reads only) | Writes nothing unless `--json` or `--write-answerability` names a file; exits 1 on any error, 2 on a usage error (a `--scenario` that names no scenario included). |
| `set-admin-claim.mjs` | Grants or removes the `admin` custom claim that `isDesignatedAdmin()` checks, on one account named by uid. Run by the "Admin claim" workflow (keyless, from main). | Changes who is the designated admin | `--uid` is required (the workflow refuses an empty one); `--from-rules` is refused, since the rules name no address; prints neither an address nor a uid. |
| `set-teacher-pin.mjs` | SHA-256s a teacher activation PIN. Print mode gives console paste instructions; `--write` writes `secureSettings/teacherActivation`, signing in through gcloud (`--write=<key.json>` with a key). | No (a merge write of one field) | Rejects a PIN under 8 characters; `--dry-run` in write mode; rejects unknown flags and extra positionals; the plaintext PIN is never stored or transmitted. |
| `wipe-firestore.mjs` | **The standard reset.** Clears the study/ops collections listed in `WIPE_COLLECTIONS`; preserves `secureSettings`, `diagnosticQuizzes`, `customScenarios`, `settings` (but not its `conditionAssignments`, the copy of the wiped research arms), `sessionControl`, `subjects`, `assets`, `researchArchive`, `researchStages`. Never touches Auth. | **Yes** | Requires `--confirm=wipe-it`; never deletes the research archive: an `--only=` naming `researchArchive` or `researchStages` or a path inside one, and `--include-archive`, are refused; `--dry-run` counts only; signs in through gcloud, or with a key of the named project; an empty `--only=` is refused rather than falling back to a full wipe; `--preset` and `--only` are mutually exclusive; an unknown preset or argument exits 2; per-collection failures are collected and the process exits **1** so a half-finished wipe cannot read as a clean one. Deletes only when it is the process entry point, so importing it for tests is safe. |
| `wipe-firebase.mjs` | **The scorched-earth option.** `--firestore` recursively deletes *every* root collection; `--auth` deletes *every* Auth user; `--all` both; `--collections a,b` targets specific ones. Keeps `researchArchive` and `researchStages` unless `--include-archive` is passed, and with `--keep-admin` (always passed by the "Wipe live data" workflow) the accounts holding the `admin` claim. | **Yes, maximally** | Dry run is the default — `--confirm=<id>`, repeating the project, is required to delete anything. Signs in through gcloud, or with a key of the named project (`--key` or `GOOGLE_APPLICATION_CREDENTIALS`). Refuses to run with no target flag, and with `--keep-admin` when no account holds the claim. Exits 1 when an account could not be deleted. `--collections` naming either or a path inside one is refused without `--include-archive`, before a key is read; every reference is built before anything is deleted, so an invalid path stops the run first. Importing it runs nothing. |
| `import-research-archive.mjs` | Writes a finished study's records into `researchArchive/{study}` from a folder outside the repository, then reads every document back and compares counts and hashes. | Writes, never deletes | Dry run by default; `--confirm=archive-<study>` to write. Stops at the first file whose SHA-256, header or row count differs from the manifest, and writes nothing while any row breaks the codebook or the study's protocol. Accepts only `ar-vet`, signed in through gcloud (`--keyless`) or with a key whose own `project_id` is `ar-vet`, or the loopback emulator under a `demo-` project with no key; refuses a folder inside the repository and a stale `FIREBASE_PROJECT_ID`. |
| `backup-firestore.mjs` | **The monthly backup** (docs/DEPLOY.md, "Monthly backup"), run on the owner's computer: every collection but `secureSettings`, as AES-256-GCM-sealed JSONL in a folder outside the repository, identity data in separate files; `events` read once in full, then by server time. Re-applies every finished erasure to the backups kept; `--restore` writes a backup into the emulator to test it. | No for Firestore (reads only; restore writes only to the emulator). `--prune` deletes backups past 92 days. | The project is named (`--project`, no default); a read budget (default 20,000) with a saved cursor; the passphrase is typed at a terminal and never stored; a folder inside the repository is refused; restore accepts only a `demo-` project on a loopback `FIRESTORE_EMULATOR_HOST` and refuses a non-empty target; a count check reports events the time queries missed. `unit/backup-firestore.test.mjs`. |
| `adopt-legacy-teams.mjs` | Gives each team with no real owner (`createdBy` missing or the legacy `'teacher'`, which every teacher can read, and the admin or a teacher whose class list holds its class can write) to the teacher whose class sessions its analytics sessions name, when exactly one activated teacher does; lists the rest for a decision in the hub. | Writes `createdBy` only | Dry run by default; `--confirm=<project>` to write; the project is always named; each team is re-read in a transaction and changed only if still unowned; prints ids and counts, never a student's name or e-mail. `unit/legacy-team-owner-adoption.test.mjs`. |
| `purge-auth-accounts.mjs` | Deletes the Firebase **Auth** accounts behind `deletedStudents` tombstones, freeing removed students' emails for re-registration. The tombstones are kept as the audit record. | **Yes** | Dry run by default; `--confirm` required. Accepts both `--email addr` and `--email=addr` (the sibling scripts use `=`, and typing the wrong form silently meant "every tombstoned student"); an `--email` flag that resolves to nothing is refused; unknown arguments exit 2; deleting an email with no tombstone requires `--force`; a failed deletion exits 1. |
| `process-deletion-requests.mjs` | **The GDPR erasure processor.** After review, `markRequest` tags matching documents, writes `erasureAudit` and sets the grace deadline. `--purge` runs `purgeExpired` to repeat the mark, redact shared documents, delete tagged records and remove the learner's account. `--cancel <id>` removes the tags. `--check-review` flags overdue reviews. | **`--purge` is. MARK is reversible.** | `--dry-run` works in every mode. The grace window defaults to 7 days (`ERASURE_GRACE_DAYS`). Failed marks retry. Mixed `teacherUid` values for a `P_` code return it to admin review. Readers must exclude `_erasurePending == true` docs. |
| `repair-pseudonym-ids.mjs` | One-off pass collapsing identifying `internalId` values left in `pseudonymised_ids` by clients that predate the opaque-id rule — replaces a non-opaque `internalId` with the pseudonym. A repair, not a deletion: the mapping keeps working, it stops carrying a name. | **Yes, with `--apply`** | Dry run is the default *deliberately*, unlike its sibling `process-deletion-requests.mjs`, which runs on a schedule and therefore cannot. Parses the accepted shapes out of `isOpaqueToken()` in `firestore.rules` at run time and **refuses to run** if it cannot find them (`unit/pseudonym-repair.test.mjs` pins that). Never prints the value it found — a non-conforming doc id is reported by SHA-256 prefix, because a doc id is `<entityType>_<pseudoId>`. |
| `app-check.mjs` | Reads and sets App Check `enforcementMode` (OFF / UNENFORCED / ENFORCED) via `firebaseappcheck.googleapis.com` — the Firebase CLI has no App Check commands. | **Changes production posture** | Read-only with no `--set`. Before enabling ENFORCED it checks the site key in the **live bundle**, not the repo, and **refuses** if it is empty — `MARSVET_initAppCheck()` returns immediately on an empty key, so enforcing would reject every Firestore request from every student and teacher at once. It prints the correct five-step sequence instead. `--force` overrides with a loud warning. Distinguishes "can read but not write" (`firebaseappcheck.services.update`, in `roles/firebase.admin` but not in the deploy roles) from an obscure failure. Rollback is `--set OFF`. |
| `appcheck-traffic.mjs` | Drives a real browser at the live origin to generate App Check traffic so the console metrics populate before enforcement is turned on. | No — **structurally read-only** | The only Firestore call is `.doc(id).get()`; the id is the fixed sentinel `__appcheck_probe_does_not_exist__`; the collection defaults to `subjects` (curriculum content, no student data). `unit/appcheck-traffic-readonly.test.mjs` asserts the absence of every Firestore write verb in the file, so the property survives editing. Requires a real browser because the reCAPTCHA v3 key is domain-bound to `ar-vet.web.app` / `ar-vet.firebaseapp.com`. Exits 1 with "Enforcement must stay OFF" if no token is minted, and distinguishes a network refusal from an app failure. |

Every script that talks to the live project signs in without a key file:
gcloud's application-default credentials, best as the deploy service account by
impersonation (`docs/DEPLOY.md`, "Admin scripts without a key file"). A key in
`GOOGLE_APPLICATION_CREDENTIALS` still works and must belong to the named
project. The guarded scripts have no default project: name it with
`--project=<id>` (or `FIREBASE_PROJECT_ID`). `process-deletion-requests.mjs`,
`set-admin-claim.mjs` and `app-check.mjs` take only `FIREBASE_PROJECT_ID` and
act on `ar-vet` without it.

**The PX usability sandbox tools** (`px-provision.mjs`, `px-reset.mjs`,
`px-teardown.mjs`, `px-sim.mjs`, sharing `px-lib.mjs`, `px-fixtures.mjs` and
`px-sim-schedule.mjs`) invert that default: they have none. `px-lib.mjs`
accepts only the loopback emulators under a `demo-` project id with no key, or
`FIREBASE_PROJECT_ID=ar-vet-px` with a key whose own `project_id` is
`ar-vet-px`; anything else, `ar-vet` first, exits 2 before `firebase-admin` is
imported, and every run then needs the marker `pxSandbox/marker`, a path no
rules match covers. Pinned by `unit/px-scripts-refuse-production.test.mjs`,
which also spawns each entry script against `ar-vet` and proves it never asks
for `firebase-admin`. `px-setup.mjs` is the one-time setup of the `ar-vet-px`
project itself (`check`, `create --location <loc>`, `config`, `deploy`, each
with `--dry-run`) through the Firebase CLI in `tests/node_modules`. Its
project id is a constant: it refuses any `--project`, an argument or project
variable naming another project, a key for another project,
`FIREBASE_TOKEN`, the emulator variables and a `.firebaserc` that sets a
default project or an alias; it never runs `firebase use`, and its only
deploy is `--only firestore:rules,firestore:indexes,hosting --project
ar-vet-px`, refused while `MARSVET_PX_FIREBASE_CONFIG` still carries the
placeholder key or one of the research project's values.
`unit/px-setup-guards-and-commands.test.mjs` pins the guards and every
command with a fake runner. The `ar-vet-px` project was deleted on 24 October
2026, after the PX records were archived in `ar-vet`, so the PX tools are
dormant: a new sandbox would need a new project id (Google never reissues a
deleted one) in `px-lib.mjs`, `px-setup.mjs` and `ar-app/firebase-config.js`.

### Database resets

Server data (Firestore documents + Auth accounts) is separate from a browser's
cache and cookies — wiping one does nothing to the other.

```bash
(cd scripts && npm ci)   # installs firebase-admin
gcloud auth application-default login --impersonate-service-account=firebase-adminsdk-fbsvc@<id>.iam.gserviceaccount.com   # once, no key file

node scripts/wipe-firestore.mjs --project=<id> --dry-run                      # preview
node scripts/wipe-firestore.mjs --project=<id> --confirm=wipe-it              # standard reset
node scripts/wipe-firestore.mjs --project=<id> --preset=demo --confirm=wipe-it # fresh-demo reset
node scripts/wipe-firestore.mjs --project=<id> --only=events --confirm=wipe-it # one collection
node scripts/wipe-firestore.mjs --project=<id> --confirm=wipe-it --include-secure  # also drops the PIN hash
```

`--preset=demo` clears session / progress / team / orchestration state so every
demo class looks unopened, while preserving `teachers`, `users`, `students`,
`schools`, `classes`, `secureSettings`, config/templates, and the `consents` +
`deletionRequests` compliance records. Two deliberate non-obvious choices are
recorded in the file:

- `questionnaires` **is** in the default wipe set. It holds T1/T2/T3 (anxiety,
  WTC, cognitive load) keyed by the `S###` pseudonym that `pseudonymised_ids`
  mints. Deleting the registry while keeping the responses left orphaned
  psychometric rows under pseudonyms the next cohort would be reissued.
- `pseudonymised_ids` / `pseudonymised_ids_meta` are **preserved** by
  `--preset=demo`. The preset keeps identities so logins work, and a learner's
  `S###` derives from that identity; re-minting it while `consents` and
  `deletionRequests` (both keyed by pseudonym) survive would cascade a pending
  erasure filed against the old S001 onto whoever the new S001 turned out to be.

Wiping `teachers` removes teacher activation — every teacher sends the PIN again
on next login and waits for the admin's approval, and the account with the
`admin` claim is admin again at its own sign-in. That is expected. With `--include-secure`, re-run
`set-teacher-pin.mjs` afterwards or activation fails entirely.

### The erasure cron

`.github/workflows/erasure-processor.yml` runs `process-deletion-requests.mjs`
daily at `15 3 * * *` UTC: MARK, then PURGE (skippable via the `skip_purge`
dispatch input; both accept `dry_run`). `concurrency: erasure-processor` with
`cancel-in-progress: false` so two runs never interleave. It installs
`firebase-admin` with `npm ci` in `scripts/` (`scripts/package.json` pins 14.6.0,
an exact version), and signs in through `scripts/ci-google-auth.sh`
(keyless Workload Identity Federation from `main`, with no key fallback since
the key secret was deleted on 2026-11-19), failing loudly when the federation
is missing or refuses, because *"the previous state was silence"*.
Undo a request caught during its grace window with
`node scripts/process-deletion-requests.mjs --cancel <requestId>`.

---

## Command reference

Run from `tests/` unless noted.

| Command | What it proves | When to run |
|---|---|---|
| `npm ci` | Dev deps match the lockfile | Fresh checkout, before anything else |
| `npm run test:unit` | The static pins over the shipped source still hold — no behaviour has silently changed | Every change to `ar-app/` or `scripts/`. ~60 s; needs only `js-yaml` from `npm ci` |
| `npm run test:copy` | No backend names, storage internals, dev-console hints or hype/casual phrasing in user-facing copy | Any change to strings a teacher or student reads |
| `npm run test:adversarial` | The grading mirror aligns under prose-impersonation attacks, and its tick agrees with the auto-grade in the cracks between two normalisers | Any change to `answer-key.js`, `answer-match.js`, `cases-framework.js`, or authored scaffolding templates |
| `node scripts/build-scenarios.mjs --check` *(repo root)* | The three generated sector files match canonical `scenarios-data.js` | After editing `ar-app/scenarios-data.js`. Fix with the same command minus `--check` |
| `npm run test:rules` | `firestore.rules` enforces its declared invariants, including the adversarial pass | Any change to `firestore.rules`. Needs Java; spawns and tears down its own emulator |
| `npm run test:e2e` | The real pages, in a real browser, still do what students and teachers need | Before a risky merge, or when a change touches page wiring. ~45 min; defaults to the **live** site unless `BASE_URL` is set. Do not edit `ar-app/` while it runs |
| `BASE_URL=http://localhost:8085 PW_CHROMIUM_PATH=<chromium> npx playwright test e2e/` | Same, against a local static server | Local e2e; pair with `cd ar-app && python3 -m http.server 8085` |
| `npx playwright test a11y/` | No critical or serious axe violations on the principal entry points | Any change to markup or focus order on `/`, `student-login`, `teacher-login`, `hub`, `scene-viewer`, `research-questionnaire`, `demo` |
| `BASE_URL=http://localhost:8787 node audit-live-surfaces.mjs` | Decide / Talk / Vocab render non-empty, scenario-authored, single-domain content on **every** scenario × location; the Info panel stays role-blind; no cross-track bleed after a decision | After touching any scenario-data consumer (decision system, dialogue system, vocab panel, info panel) |
| `npm run test:drift` | Every text asset the live site serves is byte-identical to `origin/main` (deploy stamps normalised out) | After any deploy; whenever a merged fix appears not to have landed |
| `npm run test:prod-rules` | The live database enforces the rules in the local checkout, and the three known-open collections are still exactly those three | After any rules deploy |
| `npm run test:deployed` | Both of the above — "is the live system what the repo says" | Before a pilot session; after an Actions outage |
| `npm test` | unit → adversarial → rules → e2e, in that order | The full local sweep |
| `npm run test:px` | The PX sandbox tooling end to end on local emulators: provisioning, the simulator, and the six tasks in the real hub in both task orders | After changing `scripts/px-*.mjs`, the config switch, or the attention rail. Needs Java and `firebase-admin` installed with `cd scripts && npm ci`; ports via `PX_*_PORT` |
| `npm run test:flows` | The real Firebase SDK end to end on local emulators: sign-ins (e-mail, the owner's claim, anonymous), transactions, onSnapshot, batches and `FieldValue.delete` through the hub, the student pages and the kiosk | Any change to how the pages load or call Firebase, and before an SDK upgrade. Needs Java; ports via `FLOWS_*_PORT`. CI runs it in `emulator-flows` |
| `node scripts/app-check.mjs` *(repo root)* | Current App Check enforcement mode, plus whether the repo **and the live bundle** carry a site key | Before touching enforcement; read-only |
| `node scripts/appcheck-traffic.mjs` *(repo root)* | The live app actually mints App Check tokens, and produces the traffic that makes console metrics real | Between `--set UNENFORCED` and `--set ENFORCED` |
| `node scripts/wipe-firestore.mjs --project=<id> --dry-run` *(repo root)* | What a reset would delete, and what it would preserve | Always, before the `--confirm=wipe-it` run |
| `node scripts/process-deletion-requests.mjs --dry-run` *(repo root)* | What the erasure MARK pass would tag | Before a manual catch-up run; the cron runs the script daily |
| `node scripts/repair-pseudonym-ids.mjs` *(repo root)* | How many `pseudonymised_ids` docs still carry an identifying `internalId` — reports only, never prints values | Once, if legacy docs are suspected; `--apply` to repair |

---

## Known constraints

- **Local emulators.** `docs/OPERATIONS.md`: never `pkill -f "firebase emulators"` —
  it kills more than yours. The client app reaches the emulators only when a
  loopback page is opted in (`window.MARSVET_USE_EMULATOR` or
  `sessionStorage['px-emulator']`); `npm run test:px` does that for the PX
  specs only, through the `pxEmulator` option in `tests/fixtures.mjs`, and
  `npm run test:flows` for `e2e/emulator-flows.spec.mjs`, through its own
  init script.
- **`npm run test:rules` needs Java.** The emulator runs the Firestore service on
  the JVM; CI installs Temurin 21.
- **`playwright test` needs a local server.** `tests/playwright.config.mjs`
  defaults `baseURL` to `http://127.0.0.1:5050` and refuses any non-local
  `BASE_URL` unless `E2E_ALLOW_LIVE=1` is set: the specs that do not stub the
  SDK talk to whichever Firebase project the served page is configured for.
- **`storage.rules` has no workflow.** It ships only with a manual
  `firebase deploy --only storage` (or a full `firebase deploy`).
- **Only the script policy is enforced.** `firebase.json` enforces `script-src`
  (without `'unsafe-inline'`), `worker-src`, `object-src`, `base-uri`,
  `form-action` and `frame-ancestors`; the other directives ship as
  `Content-Security-Policy-Report-Only`. `'unsafe-eval'` stays while three.js's
  MeshoptDecoder compiles WebAssembly (Safari before 16 allows that only under
  `'unsafe-eval'`).
- **App Check is not enforced.** `ar-app/firebase-config.js` ships the registered
  site key again since 2026-11-19 (kept beside it as `APP_CHECK_SITE_KEY_PARKED`, so
  a rollback is one line), so pages mint tokens, but Firestore does not require
  them yet. `docs/APPCHECK.md` holds the condition that keeps the key on and the
  step that enforces it.

---

[← Architecture index](../ARCHITECTURE.md) · [Firestore data model](../DATA_MODEL.md)
