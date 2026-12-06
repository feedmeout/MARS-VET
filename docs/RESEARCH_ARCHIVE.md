# Research archive

The master platform (Firebase project `ar-vet`) keeps, beside its own data, the
research records of finished studies that were collected elsewhere: on another
deployment, on paper, or in a survey tool. They live in one Firestore
collection, `researchArchive`, as a read-only historical record, and are not
merged into the platform's collections. The designated admin sees them on the
hub's Admin tab, under **Research programme**, beside the studies the platform
runs itself, in an order they choose; nobody else sees them.

The first study in it is **PX**, the teacher evaluation for MIPRO 2027. Its
manifest gives 18 practising teachers, codes PX01 to PX18, and one online
session each between 5 and 23 October 2026.

## What is stored

```
researchArchive/{studyId}                study document
researchArchive/{studyId}/{sub}/{docId}  one document per row of the study's files
```

The study document holds the manifest's study block (title, venue, researcher,
design, session dates, protocol and consent versions, the personal-data note),
its corrections, updates, known data flags and what was left out, each file's path,
table, primary key, columns, row count and SHA-256, the document count and hash
of every subcollection, `schemaVersion` (1) and `importedAt`.

For PX:

| Subcollection | Documents | Document id | From |
|---|---|---|---|
| `participants` | 18 | `PX01` | `data/PX_participants.csv` |
| `tasks` | 108 | `PX01_T1` | `data/PX_tasks.csv` |
| `openResponses` | 18 | `PX01` | `data/PX_open_responses.csv` |
| `taskCoding` | 108 | `PX01_T1` | `data/PX_task_coding.csv` |
| `q1Coding` | 18 | `PX01` | `data/PX_q1_coding.csv` |
| `codebook` | 68 | `001` (row number) | `data/PX_codebook.csv`, plus a `row` field |

Every value is as it is in the file. Times, counts, ratings, AR familiarity,
`done_before_first_help` and the two phone-rule flags are stored as whole
numbers; codes, dates (`YYYY-MM-DD`), times (`HH:MM`) and text are stored as
strings, `teach_exp` ranges such as `1-3` included; an empty field is `null`,
never `0` or an empty string. The data contain participant codes only, no names
or e-mail addresses, though free text (observer notes, open answers) may mention
a teacher's school.

## Seeing it in the platform

Hub → **Admin** → **Research programme** (`ar-app/js/research-archive.js`).
The section shows each study of the research programme as a numbered card,
written for a reader who was not there (an examiner, a reviewer): what the
study was, when it ran and with how many people, and its records. Internal
bookkeeping stays out of the page and lives here and in the study document
instead.

The programme's four studies have fixed ids and names (`PROGRAMME` in
`research-archive.js`). A paper's number may change before publication; the id
and the name do not.

| Id | Name on the page | Paper | Records |
|---|---|---|---|
| `teacher-evaluation` | Teacher evaluation | PX | the archive (`researchArchive/PX`) |
| `formative-evaluation` | Formative evaluation (experts and learners) | P3 | the platform |
| `classroom-evaluation-1` | Classroom evaluation 1 | P4 | the platform |
| `classroom-evaluation-2` | Classroom evaluation 2 | P5 | the platform |

The paper code is the owner's shorthand: **Arrange studies** shows it beside
the name, and the page never does.

- Every card carries a status from its days: **Completed**, **Under way** or
  **Planned**, against today's date. A programme study with no days yet reads
  **Planned**, with the days booked for it (`planned` in `PROGRAMME`, from
  [PROJECT_MANAGEMENT.md](PROJECT_MANAGEMENT.md)), or "Dates to be set" when
  none are booked. Booked days never make a study Under way or Completed; the
  days set in **Arrange studies** do, and they replace the booking on the
  card. Arrange shows the booking under a programme study's day fields.
- **A study in the archive**: its name (the programme's, else the admin's, else
  the import's title), the import's own title when it differs, the venue, "{n}
  participants · data collected {first–last day}", the admin's note, a button
  per table, and **About the study** with the design, the researcher and the
  supervisor. Participant codes, protocol versions, the folder, the
  corrections, the data flags and the file hashes are not shown: they are in
  the study document (`researchArchive/{study}`) and in the import's manifest.
- **The teacher evaluation** also has **Re-create the evaluation session
  (sample data)**, which opens the hub as the teachers found it, with their six
  tasks, on sample data in a new tab ([WALKTHROUGH.md](WALKTHROUGH.md)). It is
  a re-creation, not a recording, and its note says no participant data is
  shown. `REPLAYS` in
  `research-archive.js` maps the programme id to the walkthrough.
- **A study run on the platform**: its first and last days and a note. Its data
  stay in the platform's own collections; once it has started, the card points
  to Analytics and to Data Export.

Opening a table shows its rows, with the codebook's label and values as a hint
on each column, and checks them against the import's record: the document count
and hash the study document keeps for that table, and the SHA-256 of the
original file. When all of it holds, the page says "✓ Verified: the {n} rows
match the original data file." (or "complete and unchanged" when the original
file's hash is not part of the record). If a row were missing or changed, it
would say so in red instead. **Download CSV** rebuilds the file from the stored
rows in its own format (UTF-8 without a byte-order mark, LF line ends, RFC 4180
quoting, an empty field for a missing value). For PX that gives back every
original file byte for byte, and the "match the original data file" line appears
only when the SHA-256 proves it. The Download button's tooltip carries the Excel
caution. Every read comes from the server, never from the browser's cache, so
with no connection the section says it could not load the programme rather
than showing a programme with nothing imported, or a damaged table.

**Arrange studies** sets which studies show, their order, a note for each, the
days of a study run on the platform, and which tables an archive study shows.
It also adds, names and removes the studies the admin runs on the platform
beside the programme's. A programme study keeps its name and can be hidden but
not removed, and so can a study in the archive while its records are there.
Removing a study takes only its card; no research data is deleted. A study
imported later appears at the end, shown, until it is arranged. The layout is
saved in `researchStages`, one document per study: the study's id in the
archive (`PX`), a programme id (`formative-evaluation`,
`classroom-evaluation-1`, `classroom-evaluation-2`), or `stage-` and letters
and digits for a study the admin adds, holding the kind, name, note, order,
whether it shows, the tables it hides or its days, and who saved it when. A
card the admin made for a programme study before the names existed, one whose
name starts with the paper code (such as "P3 pilot"), shows as the programme
study, and the next save files it under the programme id and deletes the old
document. While a save is on its way the list is locked; if the connection
drops, the page says the layout is not saved yet, keeps it queued, and confirms
once it lands.

## Who can read it

Only the designated admin's own account (the address `firestore.rules` names in
`isDesignatedAdmin()`, with a verified sign-in), as the owner asked: not a
teacher, and not a teacher the owner makes an admin. `firestore.rules`:

- `researchArchive/{document=**}`: `read` by the designated admin, `write` by
  no client, the admin included. A collection-group query matches no rule and
  is refused for everyone.
- `researchStages/{stageId}`: read, written and deleted by the designated admin
  only, and every write in the one shape `isValidResearchStage` allows (fixed
  keys, a name of at most 120 characters, a note of at most 2,000, an order from
  0 to 999, the id the kind requires (for a study run on the platform,
  `stage-…` or one of the three programme ids), days only on a study run on
  the platform and hidden tables only on an archive study, `updatedAt` the
  write time and `updatedBy` the writer).

`tests/firestore-rules/research-archive-access.test.mjs` pins it for a
stranger, a student device, a teacher, a promoted admin, a token with the
owner's address that is not verified, and the owner;
`tests/unit/research-archive-view.test.mjs` and
`tests/e2e/research-archive.spec.mjs` pin the page. The production rules audit
that runs after every rules deploy checks that a stranger is refused. The Admin
SDK also reaches the archive, which means the import script and the people with
access to the `ar-vet` project in the Firebase console.

Like the rest of the hub's data, what the page reads stays in the browser's
Firestore cache until **Logout**, which clears it. On a shared or borrowed
computer, sign out when you finish.

## What keeps it

The layout goes wherever the records go, so "the archive" below means both
`researchArchive` and `researchStages`.

- `scripts/wipe-firestore.mjs` never deletes it. It lists both in
  `PRESERVED_BY_DEFAULT`, keeps them in the demo preset, and refuses an `--only=`
  that names either or a path inside one (`researchArchive/`,
  `researchArchive/PX/tasks`, `researchStages`), and refuses `--include-archive`.
- `scripts/wipe-firebase.mjs --firestore` and `--all` delete every root
  collection *except* the two, and `--collections` refuses either or any path
  inside one, unless `--include-archive` is passed. That is the one deliberate
  way to delete the archive, and it deletes recursively:
  `node scripts/wipe-firebase.mjs --collections researchArchive,researchStages --include-archive`
  (a dry run; add `--confirm` to delete).
- The erasure processor (`scripts/process-deletion-requests.mjs`) works on
  named platform collections and never names either: PX teachers are not
  platform users, and the layout holds names and notes, no personal data.

`tests/unit/research-archive-protection.test.mjs` pins all of it.

## Importing a study

The study folder holds `<STUDY>_import_manifest.json` and the CSV files it
lists. It stays **outside the repository**, which may be public; the script
refuses a folder inside it, and the data are never committed. Do not open the
CSV files in Excel and save them: Excel turns `teach_exp` values such as `1-3`
into dates.

`scripts/import-research-archive.mjs` reads the manifest, then checks every
file's SHA-256, header and row count against it and stops at the first
mismatch. It then checks every row against the codebook (every column must have
an entry, and a value in a column whose entry lists its values must be one of
them) and against the study's protocol. For PX: codes C0, C1, NC or empty;
ratings 1 to 5 or empty; times between 0 and each task's cap (T1 240, T2 120,
T3 180, T4 240, T5 120, T6 120 s); NC at the cap; C0 with no help request and
C1 with at least one; order GP for every teacher (version G after the background
items, version P after the tasks, with no counterbalancing); dates and
times valid and within the manifest's session dates; one row per code (and per
task where there are tasks); the same codes, times and help counts in
participants and tasks; the coding consistent with them; and, where the folder
has them, a final code for open question 1 for every teacher, the coders' code
wherever the two coders agreed. It lists every
problem and writes nothing if there is one. A run never changes a value and
never deletes anything.

On Windows, in a **new** black window (one set up for the PX sandbox carries
`FIREBASE_PROJECT_ID=ar-vet-px`, which the script refuses), from the
repository folder:

```cmd
cd /d D:\AR\MARS-VET
npm install --no-save firebase-admin@13
gcloud auth application-default login --impersonate-service-account=firebase-adminsdk-fbsvc@ar-vet.iam.gserviceaccount.com
node scripts\import-research-archive.mjs "<full path of the study folder>" --keyless
```

That is the dry run. It prints each subcollection's document count and hash,
one document of each as it would be stored, and what the archive holds for the
study now. If everything is as expected, write:

```cmd
node scripts\import-research-archive.mjs "<full path of the study folder>" --keyless --confirm=archive-px
```

It writes in batches of at most 500, with the study document last, then reads
every document back and compares each subcollection's count and hash with the
folder's; the hashes are the ones the dry run printed. A second run with the
same folder overwrites the same documents and changes nothing but `importedAt`.

`--keyless` signs in through gcloud (the `gcloud auth application-default
login` line above, once per computer), as the `ar-vet` deploy service account,
so no key file is needed; see `docs/DEPLOY.md`, "Admin scripts without a key
file". A service-account key in `GOOGLE_APPLICATION_CREDENTIALS` still works
instead (drop `--keyless`): keep it outside the repository, never send it to
anyone, and delete it once the import is done, the file and the key itself in
Google Cloud console → IAM & Admin → Service accounts → the `firebase-adminsdk`
account → Keys. The script checks that a key belongs to `ar-vet`, and accepts
no other project; to try it out, use the
Firestore emulator (`FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`, a `demo-`
project, no key).

## If the data change

The master copy of the PX data is the PI's spreadsheet. If it changes,
regenerate the CSV files from it in the same format, check that only the
intended cells differ, update the manifest's hashes and row counts with the
owner's OK, and run the import again: it overwrites the documents the folder
has. A row that was removed leaves its old document behind; the read-back
reports it, and removing it is a deliberate, separate step for the owner.

## Adding another study

A study the platform itself ran (such as a pilot on `ar-vet`) needs no import:
its sessions, events and questionnaires are already in the platform's
collections. A study of the programme already has its card; any other gets one
from **Arrange studies** → **Add a study run on the platform**. The archive is
for records kept outside the platform, for example P3's observation notes or a
paper questionnaire.

1. Prepare its folder like PX's: a manifest (`manifest_version` 1, a
   `study.id` such as `P3`, and a `files` entry per table with its path, table,
   primary key, columns, row count and SHA-256), the CSV files, and a codebook.
2. Add an entry for it to `STUDIES` in `scripts/research-archive-lib.mjs`: each
   table's subcollection, document id, whole-number columns and codebook tab,
   and a `validate` function with the study's own protocol checks.
3. Pin the new checks in `tests/unit/research-archive-import.test.mjs`, with
   synthetic rows and clearly fake codes (TEST01 and so on), never study data.
4. Run the import as above, with `--confirm=archive-p3`.

It lands in `researchArchive/P3`, beside PX, under the same rules and the same
protection, and appears in the Research programme section as a card of its own,
at the end, until it is arranged.
