# Known unknowns

Questions the architecture reference cannot settle from the code. Most are
questions about the *live* project — console settings, whether a collection
holds documents in production, whether a workflow is succeeding — which no
amount of reading the repository can answer. The rest are product decisions
the code leaves open.

They are listed so that a reader knows exactly where the reference stops being
authoritative.

## Student flow

- The in-page #ar-camera-screen (a `<video id="ar-camera-feed">` that nothing feeds, since ar-app has no getUserMedia call, plus populateARContent) is legacy: no `showScreen('ar-camera-screen')` exists anywhere in ar-app, both openers (openARCameraView, launchARMarkerScanner) navigate to scene-viewer.html, and populateARContent has no caller — the screen and its helper functions are unreachable. They are retained, annotated as legacy in app.js, rather than removed.
- CEFR adaptation runs at CLASS level only: the educator sets a class's level in the hub (classes[i].cefrLevel), every scenario declares `cefrVariants`, and the writing supports follow the class's variant. Per-learner adaptation is specified in the content model and not implemented: nothing under ar-app/ defines window.CEFRContentAdapter or CEFRLearnerModel, and index.html loads no per-learner module (see also Bilingual content below).

## Teacher flow

- Field-by-field parity between an authored scenario and its printed case mats. generateCaseMats (ar-app/hub.html) builds the sheets, labels and print subset; a comment above generatePrintKit names tests/e2e/case-mat.spec.mjs as the guard for the parity mapping, which the reference does not restate.
- Whether any deployment still carries live legacy docs the migration paths expect (settings/classes, settings/conditionAssignments, bare-id paperProgress docs, the legacy global customScenes id) cannot be established from code — the code handles both presence and absence.
- The CEFR management block in dashboard.js is inert on the shipped page (nothing under ar-app/ defines window.CEFRLearnerModel, and teacher-dashboard/index.html has no #cefr-panel element, so renderCEFRPanel returns at its element guard; initCEFRManagement returns before logging or registering its cefr-* window listeners when neither a module nor the panel is present, and startDiagnosticQuiz refuses to share a diagnostic.html link: none ships in the hosting root, and the firebase.json catch-all rewrite to /index.html answers every path with 200, so the page cannot be probed for). Whether those modules exist outside ar-app/ is not documented.
- Dashboard demo mode (loadDemoData, ar-app/teacher-dashboard/dashboard.js) seeds sample content that the reference does not catalogue.
- Whether the deployed Firestore rules and indexes match the repo copies cannot be established from the repo — every rules and index citation here is to the tree's firestore.rules and firestore.indexes.json.

## AR runtime

- Whether marker-based AR (MindAR/A-Frame) was ever deployed. The evidence is contradictory but all of it is design-time or vestigial: ar-overlay-spec.js's `meta.buildTarget` names MindAR + A-Frame and its `scene.role` calls the illustration a "Static MindAR image-tracking target"; ar-hotspots.js carries A-Frame code paths; 24 of 28 location records carry a `markerId`. Whether marker-based AR was built and removed or only ever planned is not recorded in the tree.
- What the 26 `*_target.svg` neutral redraws actually look like versus their `<id>.svg` siblings. Both exist for all 26 locations and ensureTarget() swaps to the target; whether each redraw follows the "faults removed" convention the playbook describes is a property of the artwork, not of the code.
- Whether any teacher-authored `customScenarios` / `customScenes` documents exist in the live `ar-vet` project. Every converter and both client read paths handle them, but the frequency of the bare-scene and lazy-register code paths in real use is not knowable from the repo.
- How often the bare-scene path is exercised at all. All 26 built-in locations have full scene configs, so in the shipped catalogue it should be unreachable except for a role whose visible set is empty; whether any of the 26 x 4 location/role pairs makes `buildFaults` return empty is not documented.
- The exact behaviour of the 11 animation primitives beyond their names, anchors and the fields `buildFaultVisual`/`renderFault` read. The AR runtime page describes what each primitive is wired to, not what each draws; the ~400 lines of per-primitive drawing maths are not documented.
- Whether `location.keyDiscovery` and `location.transitionHook` are consumed anywhere. Nothing in `ar-app/`, `functions/` or `scripts/` reads them; an analysis notebook outside the repository could, but none is in the tree.
- Whether `cases-framework.exportResearchData()` and `living-story.exportData()` are called from anywhere outside `ar-app/` (a notebook, an operator script, the browser console during a study session). Inside `ar-app/` neither has a caller.
- Why `ar-app/index.html` retains the complete `#ar-camera-screen` markup and `closeARCameraView()`. It is unreachable (see above) and is marked legacy in app.js; whether it is kept as a deliberate placeholder for a future camera surface or is simply un-removed is not recorded anywhere.
- Whether `js/ar-overlay-spec.js`'s `faults[]` and `overlays[]` arrays are read by anything. The engine reads only `scene.coordinateSpace`, `motionParams.directionA` and `meta.chosenDirection`, and `tests/unit/ar-overlay-spec.test.mjs` does not pin those arrays either.

## Research and analytics

- Whether any Cloud Function counterpart to scripts/process-deletion-requests.mjs is deployed. firebase.json declares only firestore, storage, hosting and emulators — no functions block — so the deploy pipeline never ships functions/index.js; the script names it as the thing to keep in sync and is the operational path. What is (or is not) deployed out-of-band is not knowable from the repo.
- Whether the legacy global settings/conditionAssignments doc is still read anywhere. saveConditionAssignments writes it 'for one release'; the comment in ar-app/js/condition-system.js calls it hub-side bookkeeping that no student code reads, and no other reader is documented.
- Whether the live project holds any documents in the legacy `classes` collection. No client writes one, and the research export no longer reads it: getClasses builds the classes table from the hub's teacherClasses class lists and teacherConditions pins, with explicit columns (class_id, teacher_id, school_id, condition, medium, mechanism), as getTeachers and getTeams select explicit non-identifying fields and getSchools is built from the teachers' SCH# stamps.
- Whether anything ever populates the students collection's classId/teamId/teacherId/schoolId/condition/gender/age/cefrLevel/yearsEnglish/priorArExperience fields that getStudents() reads — student-login.html writes only name, email, uid, role, createdAt/lastSeen and teacherUids, and research-analytics-export.js states they were never populated (which is why exportStudents() was deleted).
- Whether the S-FLCAS and WTC item sets are complete published instruments or study-specific short forms — the page cites variable codes matching 'the analysis workbooks', which are not in the repository.
- The denominator behind rashomon_sharing.story_completeness: the column is RashomonNarrative._calculateCompleteness().percentage / 100, rounded to 2 dp (js/rashomon-narrative.js); what that percentage is a share *of* is not documented at the emit site.
- Whether a teacher-facing control for ar_technical_issue / used_backup_paper is planned. setSessionFlags() has no caller, so those two protocol-fidelity columns are empty in every session_log; the export deliberately writes null rather than false, but the capture side is an open product decision recorded in data-export.js.

## Security and privacy

- Whether App Check enforcement is currently OFF or UNENFORCED in the Firebase Console. The client mints tokens with the live site key (APP_CHECK_SITE_KEY in ar-app/firebase-config.js), and scripts/app-check.mjs reads the mode live, but the console state is not in the repo.
- The real-world processing latency of an erasure request. MARK runs daily and PURGE waits ERASURE_GRACE_DAYS (default 7), so the nominal window is ~8 days. As of 22 November 2026 no request had been filed, so there is no actual run to measure. (The scheduled erasure workflow itself succeeds daily, and its account holds the Firebase Admin and Firebase Authentication Admin roles.)
- Whether any legacy unstamped (teacherUid-less) sessions/events documents exist in production. The rules make them admin-only by design and mention a possible Admin-SDK backfill, but no backfill script exists in scripts/.
- Whether secureSettings/teacherActivation is currently populated in the live project. teacher-login.html distinguishes an 'unconfigured' verdict, so the first-run state is handled, but the deployed state is not in the repo.
- Whether the CSP Report-Only header is generating violation reports anywhere. firebase.json sets the header but names no report-uri/report-to, so where (or whether) reports are collected is not documented.
- Whether any documents remain in the legacy collections the rules deliberately leave read-only or unmatched — writingSubmissions, users, learnerProfiles, sessionControl, messages, settings/classes. Each is described in the rules as empty or legacy, but live data is not visible from the repo.
- Whether the erasure cascade covers every collection that can carry a pseudonym. The two implementations enumerate 10 keyed collections, 2 uid-keyed and 6 redactors, and both name learnerProfiles as a deliberate exclusion; whether some write path in ar-app/ carries a pseudonym-bearing field that neither list reaches is an open question.

## PWA and offline

- Whether the CI deploy path actually runs the hosting.predeploy hook. firebase.json declares `predeploy: node scripts/bump-version.mjs`, which a `firebase deploy --only hosting` runs; .github/workflows/firebase-deploy.yml instead uses FirebaseExtended/action-hosting-deploy@v0 (channel deploy) followed by `firebase hosting:clone`. Nothing in the repo states whether that action invokes the predeploy hook. The only indirect evidence is tests/audit-deployment-drift.mjs failing when no page carries a build stamp.
- Firebase Hosting's default Cache-Control for the images. No header rule in firebase.json matches `**/*.svg` or `**/*.png`, so the 60-odd scene SVGs and the icon PNGs take Hosting's default; that default value is not stated anywhere in the repo.
- Which Cache-Control rule wins for /index.html, /hub.html and /. Both the `**/*.html` rule (`no-cache, must-revalidate`) and the path-specific rules (`no-cache, no-store, max-age=0, must-revalidate`) match. Firebase Hosting's precedence between overlapping header entries is platform behaviour, not repo code, and is not documented in the repo.
- Whether the `waiting` state is ever reached in practice. sw.js calls skipWaiting() on install and clients.claim() on activate, and offline-manager.js keeps `registration.waiting.postMessage({SKIP_WAITING})` explicitly as dead-but-insurance code. No evidence either way about a browser that defers the skip.
- Real-device offline behaviour on the pilot tablets — whether a cold offline install of the 96-file shell actually succeeds — is not documented. The evidence in the repo is unit tests that run the handlers in a VM against fakes, and tests/e2e/third-party-outage.spec.mjs, which blocks third-party origins against a live server rather than testing an offline profile.
- Whether any deployed device still holds entries in the legacy `marsvet-offline-queue` cache. Nothing writes it any more, activate deletes it on every new CACHE_NAME, and processOfflineQueue drops malformed entries — but the installed-base state is not knowable from the repo.

## Testing and operations

- The rules, e2e and a11y suites need Java or Playwright browsers, and audit-live-surfaces.mjs, audit-deployment-drift.mjs and audit-production-rules.mjs reach the live ar-vet project. Everything stated about them in the reference comes from their source and the workflows that invoke them, not from observed runs.
- Whether the .stamp-backup/ round-trip behaves as described on a real `firebase deploy`. docs/DEPLOY.md and firebase.json describe the hosting predeploy/postdeploy hooks and the ALLOW_STALE_DEPLOY override; only a deploy exercises them.
- Which IAM roles the deploy service account (the one CI signs in as through Workload Identity Federation) holds today. firebase-rules.yml's header claims Firebase Rules Admin / Cloud Datastore Index Admin / Firebase Admin were granted; erasure-processor.yml says the same account additionally needs roles/datastore.user and will fail loudly without it; app-check.mjs notes the deploy account usually lacks firebaseappcheck.services.update. None of the three claims is verifiable from the repo.
- Whether the `full-ci` pull-request label is actually applied in practice (it gates the firestore-rules and e2e-smoke jobs on pull requests) cannot be established from the repo.
- storage.rules exists and firebase.json declares the storage target, but no workflow deploys it and docs/OPERATIONS.md says the bucket is dormant on the Spark plan. Whether the currently-deployed storage rules match the file is not knowable from the repo.

## Bilingual content

- Whether the Greek of the teacher side (hub-i18n.js, teacher-dashboard/dashboard-i18n.js, the analytics dashboard's TD_I18N) has since been reviewed by a native speaker. It is shown to teachers since 2 Dec 2026; the hub table still marks it as AI-drafted and awaiting review, and the review status itself is not recorded in code.
- Whether the catalogue's per-term `pronunciation` field is intended to be used. Grep across all of ar-app/ finds no consumer — only vocab-spec.json's `ipa` reaches the popover — but nothing in code says whether the field is legacy, redundant, or awaiting a reader.
- Whether `collaborativeRoles`, `groupSizeAdaptation`, `languageFocus`, `targetLevel`, `templateType`, `narrativeFlow`, `scaffoldingLevel`, `keyDiscovery`, `transitionHook` and `location.markerId`/`marker` are intentionally documentation-only. All are authored throughout scenarios-data.js and read by nothing in ar-app/ (verified by grep); `collaborativeRoles` even uses a `titleEl`/`descriptionEl` suffix convention that no reader implements.
- Whether the drafted CEFR tiers hold. Every vocabulary entry carries a tier (`"cefr": "A2" | "B1" | "B2"`) and every scenario a `cefrVariants` mapping, both drafted and awaiting an EFL specialist's review; nothing in the tree records that review.
- Why hvac-refrigeration-05 and -06 author no HIGH scaffolding template while tourism-05 and -06 do, even though both are LOW-scaffolding weeks. Hence the pinned high-template count is 24 rather than 28; whether the HVAC omission is deliberate or an authoring gap is not recorded in code.
- Whether `location-targets` in vocab-spec.json is meant to grow beyond the extension stations. It has 14 entries against 30 shipped locations (the four extension stations' entries added by the owner's decision of 30 October 2026, the ten seed entries unchanged), its own `$how-to-use` describes it as the per-location target-word declaration, but the only consumer (analytics/la-module.js `_getSectorVocabulary`) pools it by sector prefix and ignores the per-location grouping entirely.
- Whether the inert authoring affordances should be removed or completed: `loadTemplate()` in hub.html (defined, never called, and its genre/tone/hook/conflict/stakes fields have no matching form elements), and `window.currentTemplate` (written twice, never read). (The `data-i18n-keep` / `key + '_prefix'` branch in login-i18n.js, which had neither an attribute nor a key anywhere in the repo, has been removed.)
- Whether the story wizard is expected to produce Greek. It writes `el: ''` for every content field, and `getText` falls back to English on an empty string — so a wizard-published scenario is monolingual with no warning on screen. Nothing in code says whether teachers are expected to fill the Greek in afterwards, and if so, through which surface (the scenario editor exposes only English name/description/instruction/definition fields).
- How the print kit's `deAR` rewrite list is expected to be maintained. It is a fixed list of EN and EL substitutions (`deAR` inside `generateCaseMats` in hub.html); nothing tests it against the authored corpus, so new "AR view" phrasing in a scenario would reach the paper arm untranslated.

## Firestore data model

- Whether anything ever appends to classSessions.submissions[] — it is initialised as [] by both writers (ar-app/hub.html `startClassSession()`, ar-app/teacher-dashboard/dashboard.js `startNewSession()`) and no push or arrayUnion into it exists in either file.
- Whether any Firestore reader consumes the cloud copy of session_flags — ar-app/analytics/data-export.js writes it (`setSessionFlags()`) but the only read-back found is from its localStorage mirror marsvet_session_flags_<sessionId>.
- What other docs exist under settings/{settingId} in the live database beyond 'classes' and 'conditionAssignments' — only those two are referenced anywhere in code.
- The live production state of App Check — the repo shows APP_CHECK_SITE_KEY set in ar-app/firebase-config.js (live since 19 November 2026) and enforcement off, but the Firebase console state cannot be established from the repo.
- Whether diagnosticQuizzes or diagnosticResults hold any documents in production — neither has a collection() call anywhere in ar-app/; the rules and wipe script treat quizzes as hand-authored templates set up out-of-band.
- The exact per-eventType shape of events.data — it varies across the logEvent call sites and is not enumerated here; ar-app/analytics/data-export.js and ar-app/analytics/research-analytics-export.js are the authoritative consumers.

## Deferred until after PX data collection

Confirmed defects left as they are while the live study and the PX usability
study run on the current build (after 15 Nov). Each entry gives where it is and
the agreed fix.

None open: every entry listed here was fixed before the pilot (October 2026),
with the PX task glitches noted in `docs/px/PX_TASK_MAP.md`.

---

[← Architecture index](../ARCHITECTURE.md)
