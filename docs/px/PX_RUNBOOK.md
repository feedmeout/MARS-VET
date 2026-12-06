# PX usability sandbox — runbook

> **Retired, 24 October 2026.** The `ar-vet-px` project the runbook sets up
> went live on 23 October 2026 and was deleted at the owner's request on 24
> October, so nothing below runs any more. The PX records, which the study's
> manifest dates 5 to 23 October 2026, are in MARS-VET's research archive
> (`researchArchive/PX` in `ar-vet`; see [RESEARCH_ARCHIVE.md](../RESEARCH_ARCHIVE.md)).
> Kept as the record of how the sandbox worked.

The usability study (PX) runs on its own Firebase project, `ar-vet-px`, which
holds no research data. The hub at `https://ar-vet-px.web.app` talks only to
that project (`ar-app/firebase-config.js` selects it by hostname, and every
page there carries `data-mv-project="ar-vet-px"`). Each participant gets one
generic teacher slot (`PX01` … `PX25`) with a seeded **Demo class (Tourism)**
in which four simulated teams work while the participant does the tasks.

For running the sessions themselves, `PX_STUDY_DAY_CARD.md` is the one-page
short form of the runbook.

Every command runs in a terminal in the repo folder. They are given for
Windows **cmd** first (the folder used here is `D:\AR\MARS-VET`; use your own
path), then for bash where it differs. The scripts are `scripts\px-*.mjs`;
each refuses to start (exit 2) unless the target is exactly `ar-vet-px`, or
the local emulators.

## Update the repo folder

Run the update before the one-time setup, and again whenever Claude says a
change is merged:

```cmd
cd /d D:\AR\MARS-VET
git fetch origin
git checkout -f main
git reset --hard origin/main
```

`git checkout -f` and `git reset --hard` **discard every local change** to
the repo's files in the folder, so edit nothing here that you want to keep.
Installed tools (`node_modules`) stay, and the key and passwords below live
outside the folder. bash:
`git fetch origin && git checkout -f main && git reset --hard origin/main`.

## One-time setup

You need Node.js 20 or later and Git (both already used for the repo folder),
and the Google account that will own `ar-vet-px`.

1. **Update the repo folder** (above).
2. **Install the Firebase CLI and sign in.** `npm ci` takes a few minutes;
   `npx firebase login` opens the browser, where you sign in with that
   Google account (whether you answer Y or n to its usage-data question
   makes no difference here).
   ```cmd
   cd tests
   npm ci
   npx firebase login
   cd ..
   ```
3. **Create the project.**
   ```cmd
   node scripts\px-setup.mjs create --location eur3
   ```
   Each resource is created only if it is missing, so running the command again
   is safe: the project `ar-vet-px` ("MARS-VET PX", on the free Spark plan),
   its web app, the Firestore database in `eur3` (the Europe multi-region; a
   location cannot be changed later) and the Hosting site
   `ar-vet-px.web.app`. It ends by printing the two console steps below and
   the web app's config between two dashed lines. If the project ID
   `ar-vet-px` is taken, it stops and says so: if it is a Google Cloud
   project of your own, it prints the command that adds Firebase to it;
   if it is someone else's, tell Claude (the code, the scripts and the runbook
   all name `ar-vet-px`). Add
   `--dry-run` to see the exact commands without running them;
   `node scripts\px-setup.mjs check` shows what exists so far.
4. **The two console steps** (the CLI cannot do them; leave everything else
   in the console as it is, App Check included):
   1. Sign-in: open
      <https://console.firebase.google.com/project/ar-vet-px/authentication/providers>,
      "Get started" if it shows, then Email/Password → Enable (leave "Email
      link" off) → Save. Then its **Settings** tab → User actions → untick
      "Enable create (sign-up)" → Save, so only provisioned slots can sign
      in.
   2. Service-account key: open
      <https://console.firebase.google.com/project/ar-vet-px/settings/serviceaccounts/adminsdk>,
      "Generate new private key" → "Generate key". The browser downloads a
      `.json` file; move it **outside the repo** and never send it to anyone,
      Claude included (if Downloads holds more than one such file, keep the
      newest and delete the rest first):
      ```cmd
      mkdir "%USERPROFILE%\keys"
      move "%USERPROFILE%\Downloads\ar-vet-px-firebase-adminsdk-*.json" "%USERPROFILE%\keys\ar-vet-px-key.json"
      ```
      bash: `mkdir -p ~/keys && mv ~/Downloads/ar-vet-px-firebase-adminsdk-*.json ~/keys/ar-vet-px-key.json`
5. **Send the config to Claude.** Copy everything between the two dashed
   lines that step 3 printed and send it to Claude, who puts it into
   `MARSVET_PX_FIREBASE_CONFIG` in `ar-app/firebase-config.js` and opens a
   pull request. The values are public identifiers, like the `ar-vet` ones
   beside them; the key from step 4 is the secret. Once the change is merged,
   **update the repo folder** again (above). `node scripts\px-setup.mjs config`
   prints the block again if you lose it. The merge redeploys
   `ar-vet.web.app`, as every merge does; the new values are used only on
   `ar-vet-px` addresses.
6. **Deploy** the Firestore rules, the indexes and the site:
   ```cmd
   node scripts\px-setup.mjs deploy
   ```
   It refuses until step 5's config is in the repo folder, and it runs exactly
   `firebase deploy --only firestore:rules,firestore:indexes,hosting --project ar-vet-px --non-interactive`.
   The indexes take a few more minutes to build. If it stops with "DEPLOY
   BLOCKED: this checkout is not at the latest origin/main", update the
   repo folder and run it again. If it says there is no Hosting site ("Unable to
   deploy to Hosting as there is no Hosting site"): open
   <https://console.firebase.google.com/project/ar-vet-px/hosting>, press
   "Get started" (it provisions the default site `ar-vet-px.web.app`; skip
   the install and deploy steps it shows), then run it again. `create`
   prints the same advice if it cannot create the site.
7. **Provision the slots.** `firebase-admin` goes in at the repo root, not in
   `tests` (the quotes stop cmd from swallowing the `^`). The two `set` lines
   take no quotes and no spaces around `=`:
   ```cmd
   npm install --no-save "firebase-admin@^13.0.0"
   set FIREBASE_PROJECT_ID=ar-vet-px
   set GOOGLE_APPLICATION_CREDENTIALS=%USERPROFILE%\keys\ar-vet-px-key.json
   node scripts\px-provision.mjs --init-sandbox --dry-run
   node scripts\px-provision.mjs --init-sandbox
   ```
   bash:
   ```bash
   npm install --no-save firebase-admin@^13.0.0
   export FIREBASE_PROJECT_ID=ar-vet-px GOOGLE_APPLICATION_CREDENTIALS=~/keys/ar-vet-px-key.json
   node scripts/px-provision.mjs --init-sandbox --dry-run   # preview
   node scripts/px-provision.mjs --init-sandbox             # 25 slots, PX01..PX25
   ```
   Provisioning writes the sandbox marker, 25 activated teachers
   ("PX Teacher 01" …, `px01@example.org` …), eight demo students each
   ("Student A1" … "A8") and each slot's Demo class with its teams. Running it
   again later (for example `--count 30` to add slots) leaves existing slots
   untouched (password, Demo class, condition pins and anyone signed in) and
   only creates the missing ones; `px-reset` (below) returns a slot to its
   provisioned state.

## A PX window

`set` lasts only as long as its window. Every cmd window you run a PX script
in starts with the three lines below (a "PX window"):

```cmd
cd /d D:\AR\MARS-VET
set FIREBASE_PROJECT_ID=ar-vet-px
set GOOGLE_APPLICATION_CREDENTIALS=%USERPROFILE%\keys\ar-vet-px-key.json
```

bash: `cd` to the repo, then the `export` line of step 7.

## Credentials

Passwords exist only in **`%USERPROFILE%\.px-sandbox\px-accounts.csv`**
(bash: `~/.px-sandbox/px-accounts.csv`), with the columns
`account, uid, email, password, updated_at`. The file sits in your own user
folder (on macOS and Linux the folder is mode 0700 and the file 0600). The
scripts never print a password and refuse a `--out` path inside the
repository. Emulator runs use `px-accounts-emulator.csv` beside it. Look up
one slot's password when you need it, and do not copy it into notes or chat:

```cmd
findstr /b "PX07," "%USERPROFILE%\.px-sandbox\px-accounts.csv"
```

bash: `grep '^PX07,' ~/.px-sandbox/px-accounts.csv`. Delete the file once
the study is over. If it is lost before then, running `px-provision` again
gives every slot a new password (and signs out anyone using one). If one
slot's password in the file stops working (it was changed outside the PX
scripts), `node scripts\px-reset.mjs --account PX07 --confirm` resets that
slot with a fresh one; running `px-provision` again does not.

## Before each participant

1. Pick the slot, e.g. `PX07`, one per participant. If anyone has used it
   before (a pilot), reset it first (below) and take the new password from the
   CSV.
2. Start the class, in a PX window you keep open:
   ```cmd
   node scripts\px-sim.mjs run --account PX07
   ```
   It ends any earlier Demo session, publishes a fresh one and then moves the
   four teams on once a minute. Start it **before** the sign-in: the hub picks
   up the newest live session when it loads.
3. Open a **fresh browser profile** (no sign-in to the browser, no
   extensions) on the sign-in page. A reused profile can also keep an older
   copy of the attention rail's wording after a redeploy, because the hub
   caches it. In a cmd window (`msedge` works the same way):
   ```cmd
   start chrome --user-data-dir="%TEMP%\px07-profile" --no-first-run --lang=en-US "https://ar-vet-px.web.app/teacher-login.html"
   ```
   Elsewhere, create a new browser profile by hand and open
   `https://ar-vet-px.web.app/teacher-login.html`.
   The sessions run in English. Since 2 Dec 2026 the teacher pages are in
   Greek too and, on a first visit, follow the browser's language;
   `--lang=en-US` keeps the browser of a Greek computer in English. If the
   sign-in page still shows Greek, press "EN" in the «ΕΛ | EN» switch at the
   top right before signing in; the choice holds on every page of the profile.
4. Sign in as `px07@example.org` with the CSV password ("Email Address",
   "Password", "Sign In"). The hub opens on "My Classes" with "Demo class
   (Tourism)" in the sidebar and "PX Teacher 07" in the header. There is no
   PIN step.

## Orientation (before the tasks)

Two things to show once the participant is signed in, before T1. Neither is
a task, and neither changes what the tasks find.

**A learner station, in Greek (the student side).** Use a second fresh
browser profile, never the participant's:

```cmd
start chrome --user-data-dir="%TEMP%\px-student-profile" --no-first-run "https://ar-vet-px.web.app/student-login.html"
```

No student account is needed, and a guest's browser signs nobody in and
writes nothing to the sandbox.

1. "ΕΛ" in the language switch "ΕΛ | EN", top right
   (`student-login.html:338-339`): the page turns Greek.
2. "Συνέχεια ως Επισκέπτης" (Continue as Guest; `student-login.html:399`,
   `login-i18n.js:91`). The app opens on its research-consent page.
3. At the bottom of that page, "Συνέχεια ως Επισκέπτης" again
   (`index.html:197`, `login-i18n.js:471`), then in the dialog
   "Συνέχεια ως επισκέπτης;" the button "Συνέχεια ως επισκέπτης"
   (`app.js:642-643`).
4. "Επίλεξε το μάθημά σου:" → "Τουρισμός & Φιλοξενία"; "Επίλεξε τον ρόλο
   σου:" → any role, e.g. "Πλοηγός - Οδηγεί την ομάδα στους σταθμούς";
   then "Ξεκίνα" (`login-i18n.js:866`, `:870`, `:871`,
   `:873`, `:930`).
5. A guest is in week 1, so of the Tourism scenarios only the week-1 one is
   open (the later weeks are locked): "Το VIP Check-In: Πρωτόκολλο Άφιξης
   Πελάτη Ξενοδοχείου" (`scenarios-tourism.js:1354`). Clicking it opens its
   station 1, "Άφιξη και Υποδοχή Πελάτη" (`:1609`), in Greek; "Προβολή AR"
   (`login-i18n.js:743`) opens that station's AR view.
6. The study's own scenario (week 4): in the same tab, open
   `https://ar-vet-px.web.app/scene-viewer.html?scenario=tourism-04&location=0&role=navigator`.
   It shows "Σταθμός 1/2" (`login-i18n.js:749`) and "Παράδοση Ρεσεψιόν και
   Κρατήσεων" (`scenarios-tourism.js:5680`) with the scene and its tabs in Greek. The
   guest choice still holds, so the scene viewer writes nothing either.
   Do not press "Απόφαση" here: it opens a group decision with its
   30-second "⏱️ Συζήτηση" countdown, the setting T5 asks the participant to
   change.

Close that window afterwards and delete its profile
(`rmdir /s /q "%TEMP%\px-student-profile"`).

![A Tourism learner station in Greek, as a guest](screens/orientation-learner-station-el.png)

**A completed station (the teacher side).** Every Demo session holds one:
Team A's final report for station 1, written by `px-sim` with the seed,
with each fresh session of `run` and `restart`, and with `reset`, so a slot
provisioned earlier has it from its next `px-sim run` on (`run --resume`
adds it to the session it keeps, when that session lacks it). Show it on
your own screen, signed in to a spare slot (for example PX24, provisioned
like the others), not in the participant's hub: the participant should meet
the Demo class for the first time in T4. In that
hub, click "Demo class (Tourism)" in the sidebar, then its
"Grading" tab (`hub.html:12482`, `hub-i18n.js:164`), which none of T1 to
T6 uses. Under "Grading for Demo class (Tourism)" and "Pending"
(`hub-i18n.js:433`, `:435`) is one card, "Team A", with "Submitted by:"
(`:1800`) and "Scenario: tourism-04 | Location: 1 | 126 words"
(`:452-453`; from 2 Dec 2026 "Submitted by:" and the student's name, and
"Scenario: Week 4 · The Season Handover: Summer to Winter Transition |
Station: 1 | 126 words"), and the team's text under "Team's report"
(`:476`). Do not
press "Grade team report" (`:1814`): that records a grade. The report is
inside the length the attention rail expects, so it raises no card. In a
session from `run` or `restart` the card's time is the session's start
(the report is written with the session), while it reports nine minutes'
work; in the seeded session it is two minutes before the seed. If asked,
the team handed it in earlier in the lesson.

![The Demo class's completed station on the Grading tab](screens/orientation-completed-station.png)

## During the tasks

The protocol order is **T1, T2, T4, T3, T5, T6** (decided for the PX study).
`docs/px/PX_TASK_MAP.md` gives, for each task, the exact screens and labels,
what counts as done, and the near-misses to watch for. It also documents the
class's leaderboard scoring setting under "T7"; that is not one of the six
study tasks, and it needs no moderator step.

**T4 (cue the stall).** Once the participant has the Demo class in front of
them, in a second PX window:
```cmd
node scripts\px-sim.mjs cue --account PX07
```
Within about 30 seconds the "Needs attention" rail (right-hand column of My
Classes) shows a "may be stuck" card for Team C with **Send
hint**, and a "no writing activity" card for its Recorder. Each card is headed
by the team's name, or, on a build whose rail heads cards with the team
code, by Team C's code, which `cue` prints (`MARS-C` and three more
characters). When the participant sends the hint, the `run` window prints
`[Team C device] hint received: …`.
`node scripts\px-sim.mjs uncue --account PX07` puts Team C back to work and
clears its cards. Do not reload the hub after a cue.

**T3 after T4 (the protocol).** "▶️ Start Session" for the participant's own
class asks "End the other class's live session?"; "End it and start" ends the
Demo session. That dialog is real product behaviour; the simulated teams then
wait quietly.

**T3 before T4 (fallback: the brief's order, T1, T2, T3, T4, T5, T6).** Use it
only if a session has to take T3 first. T3 ends the Demo session as above.
Before T4, in the second PX window:
```cmd
node scripts\px-sim.mjs restart --account PX07
```
then reload the hub, open "Demo class (Tourism)" and its "Teams" tab once
(that loads its teams at once; otherwise the rail takes up to a minute), and
cue as above. `restart` ends any Demo session that is still live before it
publishes the new one, so the slot never has two; it never touches the
participant's own class sessions. The `run` window picks the new session up
at once ("new Demo session …: teams start afresh"), so all four teams are
active again before the reload; wait for that line before you cue.

## After the participant

1. Stop the class: `node scripts\px-sim.mjs stop --account PX07` (or Ctrl+C
   in the `run` window, then `stop`). `stop` ends the Demo session too.
2. The participant clicks "Logout". Close the browser window and delete its
   profile: `rmdir /s /q "%TEMP%\px07-profile"`.
3. Reset the slot (the first line previews, the second applies):
   ```cmd
   node scripts\px-reset.mjs --account PX07
   node scripts\px-reset.mjs --account PX07 --confirm
   ```
   Everything the slot produced is deleted (classes, teams, sessions, events,
   hints, condition pins including its entries in the legacy shared pin map),
   the teacher, students and Demo class are re-created, and the password is
   **rotated** (new one in the CSV) with the old sign-in revoked, so the former
   participant cannot come back to the next person's work. An already-open tab
   keeps working for at most an hour. `--keep-password` skips the rotation.

After the study, in a PX window:

```cmd
node scripts\px-teardown.mjs
node scripts\px-teardown.mjs --confirm
del "%USERPROFILE%\.px-sandbox\px-accounts.csv"
del "%USERPROFILE%\keys\ar-vet-px-key.json"
```

The first line previews; `--confirm` deletes every slot, its data and Auth
user, the unscoped `client_errors` and `classLeaderboards`, and the marker.
Then, if nothing else is needed, delete the `ar-vet-px` project itself
(<https://console.firebase.google.com/project/ar-vet-px/settings/general>,
"Delete project").

## Anonymity

Slots are numbered accounts, never people: no participant's name, email or
other identifier goes into the system. Give participants made-up class and
team names to type (or let them invent obviously fictional ones), and sign
them in yourself so they never type a personal address. Every seeded address
is on `example.org`.

What the `ar-vet-px` project still records, and how to keep it minimal:

| Record | Where | Minimise |
|---|---|---|
| Account created / last signed in times | Authentication → Users | Reset after each participant; teardown deletes the accounts |
| Client IP addresses and user agents | Cloud Logging, **if** Authentication's Cloud Logging, Hosting's Cloud Logging integration or Firestore Data Access audit logs are switched on (all off by default) | Leave them off; set the `_Default` log bucket retention to its minimum; delete the project after the study |
| The slot's own work | Firestore | `px-reset` after each participant |
| Browser state (local storage, cookies) | The participant's browser profile | A fresh profile per participant, deleted afterwards |

## Never

- Run `wipe-firestore`, `wipe-firebase`, `purge-auth-accounts`,
  `set-teacher-pin`, `process-deletion-requests`, `repair-pseudonym-ids`,
  `app-check` or `appcheck-traffic` for PX: they default to the research
  project `ar-vet`.
- Run `npm run test:drift`, `test:prod-rules`, `test:deployed` or `test:live`
  (they probe production), or `npm test` / `npm run test:e2e` without a
  loopback `BASE_URL` (the default is the live site).
- Run `firebase use`, a bare `firebase deploy`, or any deploy without
  `--project ar-vet-px --only …`; `px-setup deploy` is the one deploy the
  runbook needs. Keep no `.firebaserc` in the repo folder (`px-setup` refuses
  one that sets a project).
- Put the service-account key inside the repo folder, or send it to anyone.
- Create a Hosting preview channel on `ar-vet` for the PX branch, or try the
  new class settings with a real class on any `ar-vet` address.
- Create the designated admin account in `ar-vet-px` (it would see every slot;
  `px-provision` refuses a project that has it). Signing in to the Firebase
  console with that Google account is fine: the rule is about an Authentication
  user inside `ar-vet-px`.
- Keep `FIRESTORE_EMULATOR_HOST` / `FIREBASE_AUTH_EMULATOR_HOST` set, or an
  `ar-vet` key in `GOOGLE_APPLICATION_CREDENTIALS`, in the window you use for
  PX (the scripts refuse both, with the variable to change; in cmd,
  `set FIRESTORE_EMULATOR_HOST=` clears one).

## Rehearsing locally

`cd tests && npm run test:px` boots the emulators as `demo-ar-vet-px`,
provisions PX01 and PX02, runs the simulator for both, plays the orientation
above (the guest station in a fresh browser, and on PX01 the completed
station before T1) and all six tasks in a real browser, once in the protocol order and once in the fallback order,
each followed by the leaderboard scoring check (T7), and it sets its own
environment, so the sandbox variables above do not affect it. It needs Java
and Playwright's Chromium, so it is a developer's check rather than a step of
the study. It saves a screenshot after each task to `docs/px/screens/` (or
`PX_SCREENSHOT_DIR`); `PX_TASK_MAP.md` shows them under each task.

To try the hub by hand (the commands here are bash), use a second terminal,
or first clear the sandbox variables
(`unset FIREBASE_PROJECT_ID GOOGLE_APPLICATION_CREDENTIALS`): the scripts
refuse an emulator run while `FIREBASE_PROJECT_ID` is `ar-vet-px` or a key
is set. Then start the emulators
(`PATH="$PWD/tests/node_modules/.bin:$PATH" firebase emulators:start --only firestore,auth --project=demo-ar-vet-px`),
run the scripts with `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080` and
`FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099`, serve `ar-app` on
`127.0.0.1`, and in the page's console run
`sessionStorage.setItem('px-emulator', '1')` before signing in.

## What participants see in the AR view

There is no camera and no marker tracking: the AR view is a 2D scene with
tap points (`docs/architecture/05-ar-runtime.md`, "What "AR" means in the
codebase"). Open questions about it are listed under "AR runtime" in
`docs/architecture/known-unknowns.md`. The paper's statements about the AR
view, CEFR levels, deliberation time, leaderboard weights and text size are
checked against the code in `P3_CLAIMS_CHECK.md`, next to the runbook.
