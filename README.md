# MARS-VET

MARS-VET is a mobile augmented-reality storytelling app for collaborative
language learning in Greek vocational schools. Small teams of students work
through a scenario on their own phones. Each student holds a different piece
of the story, and the team writes a joint report. The teacher runs the lesson
live from a browser.

The app is bilingual (English and Greek) and covers two specialisations: HVAC
and Refrigeration, and Tourism and Hospitality. It is the research instrument
of a PhD study.

## Open the app

| Page | For |
|---|---|
| [Student app](https://ar-vet.web.app) | Students: sign in, join a class, work through a scenario, submit a report |
| [Teacher hub](https://ar-vet.web.app/hub.html) | Teachers: manage classes and rosters, run live sessions, grade, author scenarios |
| [Analytics](https://ar-vet.web.app/analytics/) | Researchers: the learning-analytics dashboard and the data export |
| [Teacher evaluation](https://ar-vet.web.app/teacher-evaluation) | Teachers taking part in the evaluation |
| [Demo](https://ar-vet.web.app/demo.html) | Anyone: try the app as a student or as a teacher, on sample data |
| [Camera AR demo](https://ar-vet.web.app/camera-demo.html) | Anyone: the camera view on the station cards, on sample data, with no account |

## Status

The app is in use in a live study, and the participants are minors. Every
merge to `main` that passes the tests deploys to the live app, documentation
included, so read [CONTRIBUTING.md](CONTRIBUTING.md) before you change
anything. The backend is Firebase on the free Spark plan (project `ar-vet`).
What that plan rules out, and the other known weaknesses, are listed in
[Known limitations](docs/KNOWN_LIMITATIONS.md).

## Repository

| Path | Contents |
|---|---|
| `ar-app/` | The web app: static files served by Firebase Hosting, with no build step except the generated scenario files |
| `scripts/` | Node scripts for deployment stamps, the scenario build, backups, erasure and account administration |
| `tests/` | Unit tests, Firestore rules tests, Playwright browser tests and audits |
| `docs/` | How the system works, how to run it and how it is secured |
| `firestore.rules` | Firestore security rules. This file is where authorisation lives. |
| `firebase.json` | Hosting, headers, emulator and rules configuration |
| `functions/`, `storage.rules` | Cloud Functions and Storage rules. Neither is deployed: erasure runs as a scheduled script in GitHub Actions instead. |

## Documentation

**Start here**
- [Getting started](docs/GETTING_STARTED.md): install the tools, run the tests, view the app locally
- [Contributing](CONTRIBUTING.md): the working rules while the study is live

**How it works**
- [Architecture](docs/ARCHITECTURE.md): the map of the system, with one reference file per area
- [Data model](docs/DATA_MODEL.md): the Firestore database
- [AR scene playbook](docs/AR_SCENE_PLAYBOOK.md): how the AR observation scenes are built

**Running it**
- [Operations](docs/OPERATIONS.md) and [Deployment](docs/DEPLOY.md)
- [Known limitations](docs/KNOWN_LIMITATIONS.md): known debt and when it can be fixed

**Security**
- [Security model](docs/SECURITY_MODEL.md) and [App Check](docs/APPCHECK.md)
- [Security policy](SECURITY.md): how to report a vulnerability

**Research**
- [Project management](docs/PROJECT_MANAGEMENT.md): when each study collects data
- [Research archive](docs/RESEARCH_ARCHIVE.md): the records of finished studies collected elsewhere
- [Evaluation walkthrough](docs/WALKTHROUGH.md): the teachers' evaluation session, replayed

## Licence

All rights reserved. Copying, modification, distribution or use needs written
permission from the copyright holder. See [LICENSE](LICENSE).
