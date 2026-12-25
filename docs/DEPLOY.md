# Deploying MARS-VET

The app is a Firebase project (`ar-vet`): static Hosting (`ar-app/`) plus
Firestore rules/indexes and Storage rules. `DEPLOY.md` is the reference for
pushing changes live.

A merge to `main` is a deploy. Every push to `main` deploys Hosting to the
`staging` channel and promotes it to `ar-vet.web.app` (see
`firebase-deploy.yml`), and `firebase-rules.yml` ships rules/indexes when
they change. The deploy waits for the whole `Tests` run, so a merge is live 20
to 30 minutes later, not at once. You normally never need to deploy from your
computer: merge, wait until **Deploy main to staging + auto-promote to live** is
green in the Actions tab, and verify (below).

---

## Updating your local folder (no deploy needed)

```bash
git pull
```

If `git pull` aborts with *"Your local changes … would be overwritten"* on
`sw.js` / `hub.html` / `index.html` etc., those are leftover stamps from an old
local deploy — discard them first:

```bash
node scripts/restore-stamps.mjs              # if a .stamp-backup/ folder exists
git checkout -- ar-app/sw.js ar-app/hub.html ar-app/index.html ar-app/scene-viewer.html ar-app/student-progress.html ar-app/student-login.html
git pull
```

---

## Manual deploy from your computer (emergency path only)

Use the manual deploy only when Actions is down or out of minutes:

```bash
# one-time setup
npm install -g firebase-tools
firebase login            # sign in with the Google account that owns ar-vet

# from an up-to-date clone of main:
git checkout main && git pull
firebase deploy --project ar-vet
```

`firebase deploy` (no `--only`) ships Hosting **and** Firestore rules/indexes
**and** Storage rules in one go. To scope it, see below.

The predeploy step **refuses to deploy a checkout that is behind
`origin/main`** (a stale local deploy once overwrote a newer CI build and
rolled production back). It prints the fix; to override knowingly,
set `ALLOW_STALE_DEPLOY=1`. After a successful deploy, a postdeploy step
restores the stamped files so your working tree stays clean for the next
`git pull`.

---

## What can be deployed

| Target | Command | What it does |
|---|---|---|
| **Hosting** (the app: HTML/JS/CSS in `ar-app/`) | `firebase deploy --only hosting --project ar-vet` | Publishes `ar-app/` to `ar-vet.web.app`. Runs `node scripts/bump-version.mjs` first (predeploy) to bump the service-worker `CACHE_NAME` + `version.json`, so students get the new build and see the "Update available" banner. |
| **Firestore rules + indexes** | `firebase deploy --only firestore:rules,firestore:indexes --project ar-vet` | Publishes `firestore.rules` and `firestore.indexes.json`. Project-wide (rules are not channel-aware). |
| **Storage rules** | `firebase deploy --only storage --project ar-vet` | Publishes `storage.rules`. |
| **Everything** | `firebase deploy --project ar-vet` | All of the above. |

Most code changes only need **Hosting**. Only deploy rules when you've edited
`firestore.rules` / `firestore.indexes.json` / `storage.rules`.

### Prerequisites
- **Node.js** (LTS) and **git** installed.
- **Firebase CLI**: `npm install -g firebase-tools`.
- Logged in (`firebase login`) as a Google account with access to the `ar-vet`
  project (e.g. the account that owns the project).
- A clone of the repo checked out to the commit you want live (usually latest
  `main`). The predeploy step shells out to `git`, so deploy from inside the
  git working tree.

---

## Verify a deploy actually landed

`curl` bypasses the service-worker cache, so use it to check what's *really*
live (don't trust a normal browser tab — the SW caches aggressively):

```bash
# 1. The service-worker cache name should equal the commit you just deployed:
curl -s https://ar-vet.web.app/sw.js | grep CACHE_NAME
#   -> const CACHE_NAME = 'marsvet-<short-sha>';

# 2. Spot-check a marker from your change is present, e.g.:
curl -s https://ar-vet.web.app/index.html | grep -c "<something-you-added>"
```

Then open `ar-vet.web.app` in a **fresh incognito window** (no SW, no cache) and
click through the change.

Hub tabs that were open across the deploy keep running the build they loaded
until they reload: their build badge turns red ("⟳ Update — … available"), and
clicking it reloads. Have teachers reload them before the next lesson. A hub
built before the research-arm pins synced class by class writes
`teacherConditions/{uid}` whole on its next pin save, so until every such tab
has reloaded, one can put back arms cleared on the teacher's other browsers
(the updated tabs follow the cloud).

---

## One-click option (GitHub Actions)

Both deploy workflows can also be run manually (Actions tab → *Run workflow*),
e.g. to re-deploy the current `main` after a bad manual deploy:

- **Deploy main to staging + auto-promote to live** (`firebase-deploy.yml`) —
  deploys Hosting to the `staging` channel and clones it to `live`.
- **Deploy Firestore rules and indexes** (`firebase-rules.yml`).

> If runs die at runner allocation within a few seconds and show no logs, the
> repo has run out of GitHub Actions minutes (GitHub → Org Settings → Billing →
> Actions spending limit). Use the **Firebase CLI** above until minutes are
> restored, and re-comment the trigger blocks in the two workflow files
> (`workflow_run` in both, plus `push` in `firebase-rules.yml`) so pushes
> don't show a red cross for a non-code reason.

---

## Automatic deploys

`firebase-deploy.yml` fires on `workflow_run` — after the `Tests` workflow
completes on `main` — and deploys Hosting (staging → live) only when that run
succeeded (it has no `push` trigger; pinned by
`tests/unit/deploy-gate.test.mjs`). A manual `workflow_dispatch` of it deploys
only a commit with a passing full Tests run (a push to `main` or a manual run of
Tests on the commit). `firebase-rules.yml` fires on a
path-filtered `push` to `main` (rules/indexes/config) **and** on the same
`workflow_run`, so a missed rules deploy heals on the next green merge. Both
also accept `workflow_dispatch`. If Actions minutes run out (runs
failing at allocation), comment out the `workflow_run` blocks in both files
and the `push` block in `firebase-rules.yml`, and deploy manually until
minutes return.

---

## Wiping the database (test reset / pre-go-live)

Server data (Firestore documents + Auth accounts) is **separate** from a
browser's cache/cookies — wiping one does nothing to the other.

**The standard reset is `scripts/wipe-firestore.mjs`.** It clears study data
but preserves what a fresh start still needs — `secureSettings` (the teacher
PIN), `diagnosticQuizzes`, `customScenarios`, `settings`, `sessionControl`,
`subjects`, `assets` — and never touches Auth accounts, so teachers keep
their sign-ins. The admin signs in first (as after the workflow below: the
account needs the `admin` claim), and the teachers then send the PIN again and
wait for the admin's approval. The one document of `settings` that
goes is `conditionAssignments`, the older copy of the classes' research arms, so a
new class never takes the arm of an earlier class with the same name:

```bash
(cd scripts && npm ci)   # once; installs firebase-admin
gcloud auth application-default login --impersonate-service-account=firebase-adminsdk-fbsvc@<id>.iam.gserviceaccount.com   # once; no key file (see below)
node scripts/wipe-firestore.mjs --project=<id> --dry-run          # shows what would go
node scripts/wipe-firestore.mjs --project=<id> --confirm=wipe-it  # actually delete
```

Every destructive script needs the project named (`--project=<id>`, or
`FIREBASE_PROJECT_ID`) and refuses a key from any other project: there is no
default, so a run never lands on the live project by accident
(`scripts/project-guard.mjs`).

See its file header for the targeted flags (`--only=<collection>`,
`--preset=demo`, `--include-secure`).

**The scorched-earth option is `scripts/wipe-firebase.mjs`** — it can wipe
*every* Firestore collection (including the preserved ones above) and delete
*every* Auth user. Use it only when that is genuinely what you want. Both scripts
keep the research archive (`researchArchive`, and its stage layout `researchStages`):
`wipe-firestore.mjs` never deletes it,
and `wipe-firebase.mjs` deletes it only when you add `--include-archive`:

```bash
node scripts/wipe-firebase.mjs --project <id> --all                     # DRY RUN — shows what would go
node scripts/wipe-firebase.mjs --project <id> --all --confirm=<id>       # wipe Firestore + every Auth user
node scripts/wipe-firebase.mjs --project <id> --collections teachers --confirm=<id>   # targeted: e.g. reset teacher activations only
```

Both are **dry runs unless you pass the confirm flag** (for `wipe-firebase.mjs`,
`--confirm=<id>` repeating the project), and both are
irreversible. Wiping `teachers` removes teacher activation: every teacher sends
the PIN again at the next login and waits for the admin's approval (expected).
Admins made in the hub are ordinary teachers afterwards. Only an account with
the `admin` claim is an admin again by itself, so check that yours holds it
(Actions > Admin claim) before either script runs.

The live project can also be wiped without a local sign-in, from the
**Wipe live data** workflow (Actions > Wipe live data > Run workflow, from
`main`). It runs `wipe-firebase.mjs --all --keep-admin`: every Firestore
collection, and every Auth account except those holding the `admin` claim,
so the owner keeps their account. Leave `confirm` empty for a dry run; type
`ar-vet` to delete. Tick `include_archive` to delete the research archive too.
Afterwards the admin signs in at the teacher login and lands in the hub (the
claim activates the account with no PIN), then sets the teacher PIN again in
the hub's Admin tab. "Every collection" includes the teachers' own stories,
scenes and subjects: each teacher registers again, and publishes again what is
to stay in use.

The run stops before it deletes anything when no account holds the `admin`
claim. An admin made in the hub (Make Admin) holds none: grant it first with
Actions > Admin claim.

A wipe clears the project, not the browsers that used it, and codes start again
from S001. So:

- **After a merge, wait** until its deploy, and its rules workflow if one ran,
  are green (20 to 30 minutes, above). Until then the site still serves the
  build before it, and whoever opens the app after the wipe works on the old one.
- **Before it**, take a backup, which also re-applies the finished erasures
  whose record the wipe deletes, and wait until it says "is complete": a first
  backup may need more than one day (Monthly backup, below). Close the app in
  every browser. A page that stays open writes its lesson back for up to an hour,
  until its sign-in runs out.
- **The free plan deletes 20,000 documents and reads 50,000 a day**, from 10:00
  to 10:00 Athens time. Add up the counts of the dry run (the rows inside the
  research archive are not in them): a larger wipe stops halfway with a message,
  and the accounts stay. Run it again the next day. Once the reads are used up,
  the app has no data for anybody until 10:00.
- **The run ends** with what Firestore holds. It is red, and names the
  collections, when an open page wrote back while it ran: close it and run it
  again. A dry run an hour later shows whether anything came back after it.
- **Open erasure requests** (the hub's Admin tab, Erasure requests) have no
  record after the wipe, and no later run applies them to the backup. Let them
  become final before you take the backup, or keep no backup of before the wipe.
- **After it**, delete the site data of `ar-vet.web.app` in every browser used
  before, on computers, phones and tablets, before anyone signs in again. A
  browser keeps answers and events it could not send and sends them at the next
  sign-in, under old codes that new students are given again.
- **After it**, start a new backup folder. One that goes on would hold the old
  and the new learners' events together, under the same codes. The monthly run
  on the new folder does not prune the old one, and `--prune` never deletes the
  newest backup of a folder, so delete the old folder yourself, with its
  identity folder, 92 days after its last backup.

## Freeing a removed student's email

Removing a student in the hub (Students tab) blocks their sign-in with a
tombstone, but the browser cannot delete the Firebase **Auth** account itself —
so re-registering with the same email fails with "The email you entered is
already registered". To free those emails, delete the Auth accounts behind
the tombstones:

```bash
gcloud auth application-default login --impersonate-service-account=firebase-adminsdk-fbsvc@<id>.iam.gserviceaccount.com   # once; no key file
node scripts/purge-auth-accounts.mjs --project=<id>                                   # DRY RUN — lists what would go
node scripts/purge-auth-accounts.mjs --project=<id> --confirm=<id>                    # delete ALL removed students' Auth accounts
node scripts/purge-auth-accounts.mjs --project=<id> --email student@example.org --confirm=<id>   # just one
```

A uid with a `teachers/{uid}` document is never deleted, whatever its
tombstone says: any activated teacher can write a tombstone, so a tombstone
alone does not prove the account is a student's.

A new registration afterwards gets a fresh account immediately (the old
tombstone only ever blocked the old account).

---

## Don'ts
- **Don't enable App Check enforcement** in the Firebase console until every
  surface sends App Check tokens. The site key is live since 19 November 2026,
  but enforcement is still off: Firestore would reject every request that comes
  without a token. The order of the steps is in `APPCHECK.md`.
- **Don't hand-edit Firestore rules in the console.** The source of truth is
  `firestore.rules` in the repo; console edits silently drift from it. Edit the
  file and deploy it.

---

## Admin scripts without a key file

The admin scripts (`wipe-firestore`, `wipe-firebase`, `purge-auth-accounts`,
`repair-pseudonym-ids`, `set-teacher-pin --write`, `process-deletion-requests`,
`import-research-archive --keyless`, `backup-firestore`, `adopt-legacy-teams`,
`px-provision`, `px-reset`, `px-teardown`, `px-sim`) sign in through gcloud, so
nobody needs to download a service-account key. Use the Google Cloud CLI
to sign in for `ar-vet` with the following command.

```bash
gcloud auth application-default login \
  --impersonate-service-account=firebase-adminsdk-fbsvc@ar-vet.iam.gserviceaccount.com
```

For PX, sign in with the command printed by `px-setup create`. (The `ar-vet-px`
project was deleted on 24 October 2026, so the PX scripts have no project now.)

```bash
gcloud auth application-default login --impersonate-service-account=firebase-adminsdk-fbsvc@ar-vet-px.iam.gserviceaccount.com
```

The scripts then act as the deploy service account, with its roles and no
more, and each run logs "Signing in without a key". Your Google account needs
**Service Account Token Creator** on that service account (granted once, in
Google Cloud console → IAM & Admin → Service accounts → the account →
Permissions). Leave `GOOGLE_APPLICATION_CREDENTIALS` unset. The project is
always named (`FIREBASE_PROJECT_ID=ar-vet-px` for PX, `--project=<id>` otherwise),
and a live destructive run repeats it
(`--confirm=<id>`; `wipe-firestore` takes `--confirm=wipe-it`): those credentials
work on any project the account can reach, so the name is the guard. A
service-account key still works, and must belong to the named project, but should
not be needed; delete any you create afterwards.

`process-deletion-requests`, `set-admin-claim` and `app-check` are the exceptions:
they act on `ar-vet` unless `FIREBASE_PROJECT_ID` names another project, and take
no `--project` (the erasure processor ignores one). Run the erasure processor with
`--dry-run` first.

## Monthly backup

Nothing else backs the database up: the Spark plan cannot run managed
exports, so a wipe or a loss is permanent without this. Once a month, on your
own computer, signed in as above and with firebase-admin installed
(`cd scripts && npm ci` from the repository root):

```bash
node scripts/backup-firestore.mjs --project ar-vet --out "<backup folder>" --prune
```

- **What it writes.** Every collection but `secureSettings` (the PIN hash;
  set it again with `set-teacher-pin.mjs` after a restore), as JSONL,
  encrypted on this computer (AES-256-GCM) with a passphrase you type. The
  passphrase is never stored: lose it and the backup is unreadable, so keep it
  where the study keeps its other secrets. The folder must be outside the
  repository (the script refuses one inside it). Identity data (students,
  users, studentIdClaims, deletedStudents, teachers, the pseudonym registry,
  the erasure records, consent records, the teams' members and rosters,
  student account IDs on sessions, events and drafts, and condition records
  with teacher e-mails) goes to separate files. The event identity files
  live under `events/identity-*` and the others under each set's `identity/`.
  Use `--identity-out "<folder>"` to put both somewhere tighter.
  If you use that option, pass the same folder on every run, including a
  resumed backup and `--apply-erasures`. A missing identity file stops the run
  before it records an erasure or prunes a backup.
  Only new files use this split. Keep older research files as private as
  identity files because they can still contain account IDs and e-mails.
  A restore with `--no-identity` filters those fields as it reads them and
  leaves the originals untouched. It still includes study codes and
  classroom writing. Erasures and retention still apply to older backups.
- **When to run it.** After school, never before a lesson day. The read quota
  day runs 10:00 to 10:00 Athens time, and a run may use 20,000 of the 50,000
  reads (`--budget`). If the budget runs out it stops (exit code 3) and the
  same command carries on from where it stopped on another day. The first
  backup reads `events` in full and may take a few days; after that each month
  reads only the events written since, plus the other collections.
- **Where to keep it.** Only in the place the ethics approval names, in the
  EU. Not GitHub (no repository, no Actions artifact, no log), and not a
  personal cloud drive.
- **Retention: about three months.** `--prune` deletes backups older than 92
  days, never the newest. The event files are shared by every backup and
  shrink only through erasures.
- **Erasures.** Every run re-applies each finished erasure (`erasureAudit`,
  phase `purged`) to every backup kept, the way the purge applied it to
  Firestore, so a restore never brings a withdrawn learner back. Between
  runs the backups still hold what a purge erased, so after each completed
  erasure (the erasure workflow's run summary says when one completed), run
  this on the computer that keeps them, the same day or the next (a few
  reads):

  ```bash
  node scripts/backup-firestore.mjs --project ar-vet --out "<backup folder>" --apply-erasures
  ```

  The backups find an erased learner's documents by the pseudonym and account
  id on the erasure's record. `erasureAudit` keeps those for 35 days after the
  purge (`ERASURE_KEEP_PAIR_DAYS`) and then drops them, so a backup not
  brought into line within those 35 days keeps the learner's data until it is
  pruned.
- **Test a restore** once after the first backup and then every few months.
  It writes only to the Firestore emulator, as a `demo-` project:

  ```bash
  firebase emulators:start --only firestore --project demo-restore
  ```

  ```bash
  FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/backup-firestore.mjs --out "<backup folder>" --restore latest --project demo-restore
  ```

  It reads every collection's count back and says whether it matches.
  `--list` shows the backups a folder holds.
