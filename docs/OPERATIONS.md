# Operating & Contributing Guide

How to run, test, and change MARS-VET without breaking what the classroom
depends on. Deployment, database resets and account administration are in
[DEPLOY.md](DEPLOY.md); App Check in
[APPCHECK.md](APPCHECK.md); AR scene authoring in
[AR_SCENE_PLAYBOOK.md](AR_SCENE_PLAYBOOK.md).

---

## Test rig

```bash
# static server: serve the copy with the API key disabled (GETTING_STARTED.md),
# not ar-app/ itself, whose pages talk to the live project
cd /tmp/marsvet-site && python3 -m http.server 8085 --bind 127.0.0.1
# emulators, FROM REPO ROOT:
PATH="$PWD/tests/node_modules/.bin:$PATH" \
  firebase emulators:start --only firestore,auth --project=demo-test
# PX sandbox rig: its own emulators (demo-ar-vet-px), provisioning, the
# simulator and the PX specs; needs firebase-admin installed with `cd scripts && npm ci`. Not part of `npm test`.
cd tests && npm run test:px
```

Never `pkill -f "firebase emulators"` — it kills more than yours. The
client app reaches the emulators only when a page on `127.0.0.1` or
`localhost` is opted in (`window.MARSVET_USE_EMULATOR` set before
`firebase-config.js` runs, or `sessionStorage['px-emulator']`), and then
always as project `demo-ar-vet-px`; nothing else selects them. Without the
opt-in, and with the key left in the served files, e2e drives the real project:
never run it so. Its probes use reserved `"E2E "` name prefixes. The LA dashboard
(`FirebaseService._isE2eProbe`, applied on every service read) and the hub's
Admin export drop them; the hub's and orchestration dashboard's other reads
are scoped `where('teacherUid','==',uid)` for non-admins, and the probes
that reach the project are seeded student-side with no class joined, so
they carry no owning `teacherUid` and never match — an admin's unscoped
reads do return them, which is why the export filter exists. (The
`fake-teacher-uid` fixtures live only in the in-page
`fixtures/fake-firebase.js` stub and never reach the project.)

## CI suites

```bash
cd tests && npm ci                    # fresh checkout: dev deps first
cd tests && npm run test:unit
cd tests && npm run test:copy
cd tests && npm run test:adversarial
node scripts/build-scenarios.mjs --check       # from repo root
cd tests && npm run test:rules        # spawns its own emulator
# e2e (~45 min), against the copy with the key disabled: BASE_URL=http://localhost:8085 \
#   PW_CHROMIUM_PATH=<chromium> npx playwright test e2e/
```

Do not edit `ar-app/` while e2e is running. `npm run test:drift` and
`npm run test:prod-rules` audit the *deployed* site against the repo.

The camera AR mode's browser tests (`e2e/camera-ar.spec.mjs`) feed Chromium's
fake camera a rendered station card and turn the mode on for their own tab
only. `CAMERA_AR_SWEEP=1` adds a run over every station that reports each
lock time and flags any above 2 s (one browser per station, so it is not in
the default run). After a target SVG changes, recompile its camera target:
`node scripts/compile-mind-targets.mjs --only=<scenarioId>_<locationId>`
(from the repo root, after `cd tests && npm ci`); the unit check
`camera-ar-targets.test.mjs` fails until you do.

## Engineering conventions

- **Deliberate behaviours are pinned by tests.** Before changing any
  behaviour, grep `tests/unit/` for a test that pins it; the pin's header
  explains the decision. Overturning one is an explicit project decision and
  is done by rewriting the pin, never by deleting it.
- **A new regression test must fail against the pre-fix tree.** Prove it by
  mutating the code, and record the count in the test header ("Fails
  against the unmodified tree: N of M"). When a test lifts a method out of
  a source file, brace-match — never use byte offsets.
- **`scenarios-data.js` is canonical.** `scenarios-hvac.js`,
  `scenarios-tourism.js` and `scenarios-shared.js` are build outputs: edit
  the canonical file and run `node scripts/build-scenarios.mjs`, or the
  `--check` step in CI fails.
- **An offline Firestore write never settles.** Any write that gates UI
  must be raced against a timeout.
- **Editor and line-ending settings are in the repo.** `.editorconfig` sets
  indentation, charset and trailing whitespace; `.gitattributes` stores text
  files with LF line endings.
- **Lint with a pinned ESLint.** From `tests/` run `npm run lint`, which runs
  the ESLint in `tests/package-lock.json` over `ar-app`, `scripts` and `tests`.
  The `unit` job of the Tests workflow runs it too and fails on errors. The
  rules in `eslint.config.mjs` are correctness checks at warning level;
  `no-undef` is off because the pages share globals across classic scripts.
  The pages hold no inline script (the Content-Security-Policy refuses it), so
  all of their code is linted.
- **Prettier is configured but ignores every file.** `.prettierignore` lists `*`
  because many unit tests match the exact layout of the source text. Opt a file
  in with a `!path` line once the tests that read it no longer depend on its layout.
- **Class spec ids are device-local** (`C01` collides across devices) —
  never scope a query by classId alone; scope by `teacherUid`.
- `ConsentManager`, `SessionLock`, `TeamComposition` are object literals;
  `LearningAnalytics`, `RashomonNarrative`, `LivingStory` are classes.
- Success toasts live 3.2 s, error toasts 7 s.
- No dead code presented as live, no comment describing behaviour the code
  does not have, no test that cannot fail.
- One branch per change, reset from `origin/main` after each merge.

## What a lesson costs

The database is on the free plan: 50,000 reads and 20,000 writes a day for the
whole app, counted from 10:00 to 10:00 Athens time. When either is used up, no
page has data and no lesson can run until 10:00.

Measured on 31 December 2026 on the emulators, with one team of four at a real
pace and the teacher's live page open, and calculated for a class of 28 (seven
teams), 45 minutes and two stations:

| | Reads | Writes |
|---|---|---|
| The students' phones | 8,050 | 5,280 |
| The teacher's live page | 4,750 | 12 |
| **The lesson** | **12,800** | **5,300** |
| The hub open beside it on another device | 3,950 more | 3 more |

- **How many fit in a day**: three such lessons, with room for the rest of the
  day's use. A fourth would take all that is left of both limits. For classes of
  another size, count the teams: a team of four costs about 1,850 reads and
  760 writes, so plan for no more than 20 teams a day.
- **What the writes are**: six in ten are the research events, one document
  each, and the live page reads each of them once. The rest are the Recorder's
  check-ins (`teamSeats`), the session records and the report's drafts.
- **When more are planned**: put them on different days, or on the two sides of
  10:00, since a lesson that ends before 10:00 counts with the day before. Keep
  one teacher page open for each lesson. Leave the Analytics page, exports,
  backups and erasure runs for a day without lessons: they read thousands of
  documents from the same allowance.
- **What is used so far today**: Firebase console, Firestore Database, Usage.
- **New accounts**: Firebase takes 100 sign-ups an hour from one network
  address, and the phones of a school share one address. Three classes of 28 can
  sign up in the same hour; the limit can be raised for a while in the console
  (Authentication, Settings, Sign-up quota). Signing in has no such limit.
- **What a phone downloads**: 2.75 MB in its first lesson, measured on
  1 January 2027 with 28 phones in the first refrigeration lesson, so 77 MB for
  the class. Every deploy makes each phone download the app again. Firebase's
  pages name two free amounts for hosting, 360 MB a day and 10 GB a month; past
  the limit the site is off on the free plan.
- **Before a change adds a listener, a timer or a write to every lesson**,
  multiply it: a write that the team follows costs a write and up to five
  reads, for each team, each time. These tests hold the counts:
  `tests/unit/recorder-seat.test.mjs` (the check-ins),
  `tests/unit/role-week-from-id.test.mjs` (the role claims) and
  `tests/firestore-rules/team-read-cost.test.mjs` (what a rule looks up).

## Deliberate product decisions (do not "fix")

- **The printed set is four sides of A4 for each station and team** (the owner,
  23 December 2026; seam `PAPER-FOUR-SIDES`): two sheets printed on both sides,
  and one sheet for the teacher. A new text goes on one of the four sides, which
  make room for it (`cmFitKit`); it never opens a page of its own. See
  `docs/architecture/02-teacher-flow.md`, "The printed set".
- **The printed set asks the AR loupe's judgement** (owner decision, 3 December
  2026): no printed sheet carries a clue's expected finding (seam
  `PAPER-KIT-LOUPE`). Paper classes print their sets again before the March 2027
  study; a kit printed earlier still prints the findings.
- **Teacher surfaces are bilingual, on one layer** (the owner, 2 Dec 2026,
  reversing the earlier English-only rule): every teacher page resolves its
  language through `js/i18n-core.js` (stored choice, else the browser's
  first language, nothing stored on a first visit), and the student app
  keeps English until a choice is made. Do not give a teacher page its own
  language rule. See `docs/architecture/10-i18n-content.md`, "The teacher
  language layer".
- **Role compliance measures only what is actually logged.** The recorder's
  `submit_writing` and `type_response` are the declared *and* logged action
  set; navigator/narrator/critic process compliance is deliberately
  unmeasured, because instrumenting some roles better than others would
  bias a between-roles comparison. Pinned by
  `tests/unit/role-compliance-erasure-and-stream.test.mjs`.
- **The AR clue-ring tap target stays 40 px**, and there is no global
  `#8A95A1` grey recolour. Both were proposed and declined. (Text in that
  grey that failed WCAG AA contrast on the teacher pages and in the student
  styles was moved to `#57626E`, the hub's `--text-muted`, after the user
  test of 2 December 2026; decorative uses keep it.)
- **Answer keys ship to the client** — accepted, because the teacher's hand
  grade is the grade of record.
- **Only the script policy is enforced** (headers in `firebase.json`):
  `script-src` without `'unsafe-inline'`, with `worker-src` (the camera's
  tracker is a `blob:` worker), `object-src`, `base-uri`, `form-action` and
  `frame-ancestors`; the other directives ship Report-Only.
  No page may hold inline script or an `on…=` handler: put page code in
  `ar-app/js/pages/<page>/` and handlers in `data-on-<event>` attributes with
  their functions in `ar-app/js/actions/<page>.js` (or at the end of the module
  that writes the markup); `tests/unit/csp-no-inline-code.test.mjs` refuses
  anything else. A changed import map needs its new hash in both headers.
  `'unsafe-eval'` stays for three.js's MeshoptDecoder (WebAssembly on Safari
  before 16). The Firebase SDK is served from the site (`ar-app/vendor/firebase/`),
  so `www.gstatic.com` is let in only under `/recaptcha/`, for App Check's
  reCAPTCHA. Violations reach `client_errors` through `ar-app/js/csp-report.js`.
  All security headers go out on every path.
- **App Check mints tokens but is not enforced** (key restored 2026-11-19, after
  the secret was re-pasted). The condition that keeps it on and the enforcement
  step are in [APPCHECK.md](APPCHECK.md).
- **`storage.rules` deploys via no workflow** — the bucket is dormant on
  the Spark plan.
- **The camera AR mode is switched on** (owner decision, 27 November 2026,
  for the pilots; built and switched off on 26 November). `CAMERA_AR_ENABLED`
  in `js/camera-ar-config.js` ships `true`: camera is the only mode for every
  AR class at once, with the screen view as its automatic fallback, no class
  setting, no teacher override, no student toggle. Each station needs its
  printed card (the hub's "Station cards", A4 on matte paper); without one the
  camera looks for 10 s and then falls back to the screen view with a notice.
  Setting the switch back to `false` is a one-line pull request. What it does
  is in [architecture/05-ar-runtime.md](architecture/05-ar-runtime.md#camera-ar-mode-behind-its-switch).
  The **camera demo** (`camera-demo.html`, linked from `demo.html`) runs the
  mode whatever the switch says, for demonstrations such as a viva: its tabs are
  demo tabs (the in-browser backend, sample data, nothing saved, no account).
  Its stations are the same demo: the visitor joins Team Demo in the role they
  pick, and the Recorder writes the report, as in class (in another role the
  visitor watches the simulated Recorder write it and send it).
  The ordinary demo keeps the screen view.
  The seam `CAMERA-AR-ON` in `analytics/export-seams.js` records the switch in
  every export, since AR rows before and after it were collected in different
  views; `ar_overlay_activated`'s `view` says which view each station used.
- **The 3D room is on at every station** (owner's request of 27 November
  2026, Week 0 first; every station from 28 November 2026). In the camera
  view each station card is drawn as a small lit room, turning with the
  phone's tilt (`js/ar-depth.js`); while the camera sees the card, the room
  is cut from the camera's own picture of it, so the real printed card pops
  up. Its clues' own items move with them too (`js/ar-lively.js`, the lively
  clues: readings on the displays, a marker over the documents' lines, counts
  lighting up, water, lights and clocks; every station from 28 November 2026,
  seam `LIVELY-ALL`; `?lively=off` and the demo's "Lively clues" menu turn
  them off to compare). `DEPTH_ENABLED` in `js/camera-ar-config.js`
  ships `true`; setting it to `false` is a one-line pull request and leaves the
  camera view exactly as it was before. `?depth=off` on a station's address
  (and the camera demo's "3D room" menu) shows the flat card; a station's own
  `students: true` (in its scene config's `depth` block) opens it to
  students. The seams `DEPTH-WEEK0` and `DEPTH-ALL` record it;
  `ar_overlay_activated`'s `depth` says where it ran.
- **The hold is on** (owner's request of 28 November 2026). Once the camera
  has found a station card, the card stays on the screen when the camera
  loses it, with its clues and its 3D room, so students can move the phone
  freely; pointing at the card again shows it live (`js/camera-mode.js`).
  `HOLD_ENABLED` in `js/camera-ar-config.js` ships `true`; setting it to
  `false` is a one-line pull request and brings back the search when the card
  is lost. `?hold=off` on a station's address does the same for one tab. The
  seam `CAMERA-HOLD` records it; `ar_overlay_activated`'s `hold` says where it
  ran.
- **The station page is one page for every class** (owner's request of 2
  December 2026; `js/brief-model.js`, `js/briefing-v3.js`, seam `BRIEF-V3`).
  Top to bottom: the station line, the role card (no tabs; who you are, what
  to tell your team as a list, the key detail on the role's colour, your job)
  or the shared team brief, the scene doorway (the station's scene picture,
  frosted, into AR View), the team block ("Mark shared with my team", after
  the scene: read, see, tell; the four pieces with role and tick only in
  class) and the words as chips. The tone line and the AR overlay chips are
  not drawn (their data keys stay). This overturns decision 27's "a study
  class keeps its page": the card is first in every class. The printed slips
  are to take their text from `MARSVET_BriefModel`, so card and slip say the
  same (plan addendum 3.1b).
