# MARS-VET architecture

MARS-VET is a mobile augmented-reality storytelling app for collaborative
language learning in Greek vocational education. Small teams of students work
through a scenario together on their own phones, each holding a different
piece of the story, and write a joint report; their teacher runs the lesson
live from a browser; the study behind it collects the research data.

Everything is bilingual EN/EL, and there are two specialisations —
HVAC & Refrigeration, and Tourism & Hospitality.

`ARCHITECTURE.md` is the map. Each section below is its own file, because the
whole reference is roughly half a megabyte and no one reads that in one page.

## Orientation

**No build step.** `ar-app/` is served as static files by Firebase Hosting;
what is in it is what runs in the browser. The one generated artefact is the scenario
catalogue (below). The large single files — `ar-app/hub.html`, `ar-app/app.js`
and `ar-app/analytics/teacher-dashboard.html` — are deliberately kept as one
file each rather than split into modules, so that each page is readable and
debuggable exactly as it is served, with no bundler or build step in between.

**Three audiences, three front doors.**

| Who | Enters at | Then lives in |
|---|---|---|
| Students | `ar-app/student-login.html` | `ar-app/index.html` + `ar-app/app.js`, `ar-app/scene-viewer.html` for the AR scene, `ar-app/student-progress.html` for their own results |
| Teachers | `ar-app/teacher-login.html` | `ar-app/hub.html` (classes, rosters, sessions, grading, authoring) and `ar-app/teacher-dashboard/` (live lesson monitoring) |
| Researchers | `ar-app/analytics/` | the learning-analytics dashboard and the export modules; instruments live in `ar-app/research-questionnaire.html` and `ar-app/paper-survey.html` |

**The backend is Firebase, and the client is not trusted.** Firestore holds
everything; students sign in anonymously; `firestore.rules` is where
authorisation actually lives. Cloud Functions exist in `functions/` but are
**not deployed** — the operational path is the scripts in `scripts/`, notably
`scripts/process-deletion-requests.mjs` for erasure.

**The scenario catalogue is generated.** `ar-app/scenarios-data.js` is
canonical. `scenarios-shared.js`, `scenarios-hvac.js` and
`scenarios-tourism.js` are build outputs produced by
`node scripts/build-scenarios.mjs`; every page that needs scenario data loads
all three. Editing an output instead of the canonical file is the most common
way to lose work — CI's `--check` step catches it.

**Behaviour is pinned by tests, and the pins carry the reasoning.** There are
several thousand unit tests in `tests/unit/` (see
[`architecture/09-testing-ops.md`](architecture/09-testing-ops.md)), plus a
Firestore-rules suite that runs against the emulator. Before changing a
behaviour, grep for the pin: its header explains why the behaviour is what it
is. See [`OPERATIONS.md`](OPERATIONS.md) for the conventions the repository
holds itself to.

## The sections

| Section | What it covers |
|---|---|
| [Student flow](architecture/01-student-flow.md) | Sign-in, consent and the research pseudonym, boot, the landing screen, the live-session gate, a scenario end to end, the AR handoff, writing and submission, completion — and where each piece of state lives |
| [Teacher flow](architecture/02-teacher-flow.md) | The hub gate and bootstrap, the live class-session model, every hub panel with the reads and writes it performs, the orchestration dashboard and the attention queue |
| [Collaboration and realtime](architecture/04-collab-realtime.md) | Team formation and healing, the shared clock, the realtime channels, the Rashomon and Living Story engines, the NPC dialogue system, and the listener topology behind them |
| [AR runtime and the scenario catalogue](architecture/05-ar-runtime.md) | `scene-viewer.html` and its boot, the overlay and hotspot engines, camera and permission failure paths, and the shape of a scenario object as the runtime actually reads it |
| [Research instrumentation and learning analytics](architecture/06-research-analytics.md) | What events are logged and with what payloads, every computed metric and its formula, the export modules and their columns, the instruments, and the study-arm machinery |
| [Security, privacy and the erasure pipeline](architecture/07-security-privacy.md) | The auth model, `firestore.rules` block by block, App Check's current posture, the consent model, and GDPR erasure end to end — with the trust boundaries stated explicitly |
| [PWA shell, caching and offline behavior](architecture/08-pwa-offline.md) | The service worker's caches and update flow, the offline write paths, the boot watchdog, third-party outage behaviour, and what a version bump must reach |
| [Testing, deployment and operations](architecture/09-testing-ops.md) | Every test layer and what it proves, the standalone audits, the deploy pipeline, and each script in `scripts/` with its safety gates |
| [Bilingual content and authoring](architecture/10-i18n-content.md) | How EN/EL works on each surface, the i18n invariants the suite enforces, and what an author must write to add a scenario |
| [Firestore data model](DATA_MODEL.md) | Every collection and subcollection: path, id scheme, fields, who writes it, who reads it, and the governing rules clause — plus the id crosswalk and the local-storage inventory |
| [Known unknowns](architecture/known-unknowns.md) | Behaviour that depends on live-project state the repository cannot show |

## Related documents

- [`OPERATIONS.md`](OPERATIONS.md) — how to run, test and change the app without breaking the classroom; the engineering conventions and the deliberate product decisions
- [`DEPLOY.md`](DEPLOY.md) — deployment, database resets, account administration
- [`SECURITY_MODEL.md`](SECURITY_MODEL.md) — the security posture, in prose
- [`APPCHECK.md`](APPCHECK.md) — App Check setup and its current parked state
- [`AR_SCENE_PLAYBOOK.md`](AR_SCENE_PLAYBOOK.md) — authoring AR scenes
- [`GETTING_STARTED.md`](GETTING_STARTED.md) — install, run the test suites and run the app locally without touching the live project
- [`../CONTRIBUTING.md`](../CONTRIBUTING.md) — maintainer handover: working rules while a study is live, test strategy, erasure pipeline and pull request checklist
- [`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md) — known debt, grouped by area, with the fix and when it can be done

## Keeping the document accurate

File paths are cited inline throughout so any statement can be checked
against its source. Where a question depends on live-project state the
repository cannot show — a Firebase Console setting, whether a collection
holds documents in production — it is recorded in
[Known unknowns](architecture/known-unknowns.md) rather than stated as fact.

It is a snapshot, not a live view. When it disagrees with the code, the code
is right; fix the document.
