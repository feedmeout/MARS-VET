# Plan — MARS-VET demo fix (branch `claude/demo-for-partners`)

Author: Claude Opus 5.5 (main session). Reviewer: `.claude/agents/demo-reviewer.md` (Fable 5.2, max).
Brief: `review/BRIEF.md`. Date: 2 Dec 2026.

## 0. Facts established before planning

- **Repo is the demo's source.** https://ar-vet.web.app/version.json reports build `ed0632f`, which is
  `origin/main` HEAD. Live `demo.html`, `app.js`, `js/demo-storage.js`, `scenarios-tourism.js` are
  byte-identical to the repo; `hub.html` and `index.html` differ only in the `marsvet-build` stamp.
- **How the demo works.** `demo.html` sets `sessionStorage['marsvet-demo-mode']`; `firebase-config.js`
  then loads `js/demo-storage.js` (own localStorage namespace `demo-open:`) and `js/demo-mode.js`
  (in-page Firebase stand-in, nothing reaches the real project). The teacher entry also seeds the
  walkthrough's "class at work" (`js/demo-walkthrough.js seedOpen`): class "Demo class (Tourism)",
  research ID C90, four simulated teams in a running session, plus 8 logged-in students A1–A8.
  `demo-mode.js seedSample()` seeds "Demo Class" (C00, AR_ASYMMETRIC, pinned), team T001 "Team Demo"
  (roster: the visitor's own demo student) and students A, B, C.
- **Item 5 root cause.** The Narrator saw the Week-0 training mission. `app.js _visibilityCondition()`
  returns `'PRACTICE_SHARED'` for the training scenario *before* looking at the arm or the class's
  Information setting ("the Week-0 training scenario is identical across conditions"), and
  `scene-viewer.html` (~line 1897) does the same for the AR markers. So every role gets the
  symmetric briefing (all four pieces, all perspectives, all task lists) even in an AR + Asymmetric
  class. Weeks 1–6 follow the arm. This is a deliberate study rule for classes **with** an arm.
- **Other account.** MARS-VET belongs to the second account. The CLAUDE BRIDGE row was free and is
  now claimed by this session. The other account's open branch `claude/scene-objects-more` touches
  `hub.html` only in the Scene Builder regions; this plan stays out of Scene Builder and out of the
  camera files (`camera-demo.html`, `js/camera-*.js`, camera parts of `scene-viewer.html`).
- **Testing set-up.** Local server: worktree `ar-app` on http://127.0.0.1:5070 with both Firebase
  apiKeys neutered on the fly (as CI's tests.yml does). Playwright 1.59 with the installed Chrome.
  Firebase CLI is signed in to the owner's account; the site has 2 of 50 channels in use.

## 1. Teams tab

1a. Demo seed (demo only): every sample student arrives placed in balanced teams.
- "Demo · HVAC & Refrigeration" (C00): three teams of four. T001 = the visitor's own demo student +
  Students A, B, C; T002 and T003 = Students A1–A8 (moved from the Tourism walkthrough seed, where
  they were unplaced and unused by the open demo). Count line becomes "11 logged in · 11 placed".
- The Tourism class keeps its four simulated teams of four (already balanced).
- Done in `js/demo-mode.js seedSample()` and, for A1–A8, in `js/demo-walkthrough.js` (open demo
  only; the teacher-evaluation walkthrough keeps its own seed if a step depends on them).

1b. Real classes: one-click team forming, multi-select, manual changes kept (hub.html, the
"Logged-in students" panel, ~lines 10641–10900).
- The panel is scoped to the selected class: students on this class's teams, then students on no
  team ("to place"); students placed in another class go into a collapsed "In other classes (n)"
  group, still movable. Count line is per class: "n in this class · m to place".
- "Form teams of [4 ▾]" button (sizes 2–4, the allowed sizes): places every unplaced student. It
  first fills this class's existing teams up to the size, then creates the extra teams the rest
  need through the same code path as "+ Add Teams" (so a research class's arm is applied exactly as
  today), and splits them so team sizes differ by at most one (10 students, size 4 -> 4, 3, 3). A
  single leftover student joins the smallest team instead of forming a team of one. A confirmation
  line says what it will do before it writes ("Place 10 students in 3 teams?").
- Multi-select: a checkbox per student, "Select all to place", and "Move selected to [team ▾]".
- The per-student dropdown stays, so every placement can still be changed by hand.
- Writes go through the existing roster update the dropdown uses (no new Firestore fields).

## 2. Settings tab and research mode

- New **research mode**, off by default, a per-browser switch (`localStorage 'marsvet-research-mode'`),
  shown as a small "Research mode" card at the bottom of the class Settings tab with one line on what
  it shows. No data change: it only shows or hides controls.
- With research mode **off** (the ordinary teacher view) these are hidden: the Research condition
  row, "Research ID: C00" under the class header, condition chips and labels ("AR · Asymmetric ·
  class condition", "AR · ASYMMETRIC" on team cards, the "No Condition / Asymmetric / Symmetric"
  switch in Teams), the condition choice in the "+ New class" dialog, and the research-conditions
  section of Help. Texts that mention them ("Its research ID and condition are preserved") get an
  ordinary-view wording.
- Information, Deliberation time and Leaderboard scoring: logic unchanged. A class **without** an arm
  can change them (as today). A class **with** an arm keeps them fixed (as today); in the ordinary
  view the note says "Fixed because this class is part of the research study. Research mode shows
  the study settings." instead of pointing at a hidden control.
- Demo: the demo classes carry **no research arm** (seed without the AR_ASYMMETRIC pin and team
  condition), so the teacher can try all three settings, and the student demo follows them.
- Real classes keep their arms, pins, research IDs, exports and logging exactly as they are.

## 3. Scenario dropdown (Session tab, hub.html ~11120)

- `<optgroup>`s: the class's own sector first, then Training, then the other sector(s), then
  Library. Groups: "Training", "HVAC & Refrigeration", "Tourism & Hospitality", teacher-created
  subjects by their name, "Library".
- One label pattern, "Week N · Title" ("Week 0 · The Ministry of Augmentation" in Training). Library
  items have no week, so they read "Sector · Title" in the same shape.
- The class's sector comes from `class.track`, else `mcV2InferTrack(name)`; the demo classes get an
  explicit `track`.
- Field always matches the selection: find why the shown value and the highlighted option differed
  (suspects: the 30-second refresh rebuilding the panel and re-applying the week pre-selection over
  the teacher's choice; duplicate "Week 1" labels; the pre-selection falling back to HVAC for a class
  with no track). Fix the cause, keep the teacher's choice across refreshes, and pre-select within
  the class's own sector.

## 4. Class names

- Demo seeds: "Demo · HVAC & Refrigeration" (W1) and "Demo · Tourism & Hospitality" (W4), with
  `track` set. Everything keyed on the old names in demo code, walkthrough text and tests follows.
- One display rule for every class, everywhere it is shown (class list, class header, "Session
  controls for", "Grading for", live dashboard header, analytics class filter): the full name, never
  truncated (wraps instead of an ellipsis), plus the sector when the name does not already contain
  it, plus one week badge style ("W1") reused in the list and the header (the header's "— Week 1"
  goes). Class records are never renamed; names stay keys.

## 5. Student view

- Visibility rule: the training scenario shows every role's information only when the team has a
  **research arm** (study protocol unchanged for research classes). With no arm, Week 0 follows the
  class's Information setting like every other week, so a role-divided class gives each student only
  their own piece, perspective and tasks. Same one-condition change in `app.js
  _visibilityCondition()` and `scene-viewer.html` (practice rule guarded by "has an arm"), so the
  briefing and the AR markers agree. The demo (no arm) then shows the jigsaw.
- Teammates' pieces appear only through the app's existing share step; check that the role-divided
  briefing (js/briefing-v2.js) offers it in Week 0 and that shared pieces show up for teammates.
- Contradiction: the Week-0 "how the session works" line follows the mode ("Each role has a
  different piece: read yours, then tell the team" when role-divided; "Everyone sees all four pieces:
  each role reads theirs aloud" when shared), and the key-information line agrees with it.
- "Narrator" only as a role: the section that now uses "Narrator" as a heading gets a different
  heading (e.g. "The story so far"); the role card keeps the role name.
- Information labels match role names: "Navigation / Context / Documentation / Quality Info" become
  "Navigator's piece / Narrator's piece / Recorder's piece / Critic's piece" (EN and EL), everywhere
  those keys are used.
- Vocabulary becomes a collapsed `<details>` ("Vocabulary · 4 words"), open on a tap.
- Phone length: measure the station page height at 390 px before and after; target well under half
  of today's length for a role-divided student.
- Logging code untouched. The content-delivery event keeps logging what is shown ('role-specific'
  for a no-arm Week-0 run instead of 'shared', which is now what the student sees).

## 6. Dyad option

- Explain in the report how teams of 2 and 3 work today (TeamComposition seats: in a team of two
  one student holds Navigator + Narrator and the other Recorder + Critic; in a team of three the
  Navigator + Narrator pair moves to another student each week), where "Narrator – Dyad" shows up,
  and what it changes in briefing, AR markers and logging.
- Propose keep or drop with reasons. Nothing removed. Obvious wording bugs found on the way (e.g.
  "Critic … held with the Recorder in a team of 2" shown in a team of four) are fixed or listed.

## 7. Sweep of every screen

Teacher: hub My Classes (Settings, Teams, Session, Grading), Students, Content Library (Subjects,
Scenarios, Print Materials; Scene Builder only looked at), Analytics (LA Dashboard, Leaderboard, Data
Collection), Help, live dashboard. Student: consent, team setup, waiting room, scenario list, station
page, AR view, writing task, decisions, completion, progress/leaderboard. Fix obvious repetition,
locked or unexplained controls, inconsistent names, overload and contradictions; list design
questions. Already seen: the student demo says "Current week: 6" while the class is on Week 1; the
consent page is long for a demo visitor; the Critic option's team-of-2 note in a team of four.

## KEEP

- Demo: sample data in the browser only; verified by network capture (no requests to Firestore or
  other Google APIs beyond the static SDK and font files).
- No change to research data, arms, pins, research IDs, exports, `firestore.rules` or logging calls
  for real classes. Research controls are only hidden behind research mode.
- No deploy except `firebase hosting:channel:deploy demo-partners --project ar-vet --expires 14d`.
  Never `firebase deploy`. No other repo, no account settings. No merge until the owner approves.

## Testing and evidence

- `review/capture.mjs` (Playwright, installed Chrome) walks every teacher and student screen at
  1280×800 and 390×844 and saves `review/before/*.png` (now, on `origin/main` code) and
  `review/after/*.png` (final code).
- Unit tests (`node --test tests/unit/*.test.mjs`) compared with a baseline run of `origin/main`
  (18 known Windows-only failures). Related e2e specs (demo, walkthrough, sandbox class, narrow
  viewport) run against the local server. New unit tests for the team-forming split and the
  Week-0 visibility rule.
- After each item: commit, deploy to the preview channel, reviewer checks diff + screens.
- `review/VERDICTS.md` keeps the reviewer's verdict per item.

## Order

1 → 2 → 4 → 3 → 5 → 6 → 7 (4 before 3 because the scenario grouping needs the class sector).

---

# Revision 1 (after review point (a), 2 Dec 2026)

The reviewer's verdict on the first version was NOT APPROVED (blocking B1 item 5, B2 items 2+5,
B3 item 1b). Items 3, 4, 6, 7, testing and deploy were approvable with changes R1–R8. This
revision replaces sections 1, 2 and 5 above and answers R1–R8. Where it and the text above
differ, this revision wins.

## R1. Returning browsers: a demo seed version

- `DEMO_SEED_VERSION` (one constant, read by demo.html and js/demo-mode.js). When the open demo's
  namespace (`demo-open:`) holds an older version, both entries wipe that namespace once before
  seeding (demo.html before `seedOpen`; demo-mode.js before `seedSample` on the student path).
  Only the isolated namespace is ever wiped; a tab on shared storage never wipes.
- Test: a unit test from a stored old-version namespace (old names, pin, unplaced students, arm)
  and a Playwright run in a profile that opened the old demo first.

## Item 1 (revised)

1a. Demo seed (open demo only; `seed()` of the walkthrough and px-fixtures untouched).
- "Demo · HVAC & Refrigeration" (C00): twelve sample students (Students A–L) with the demo
  teacher's uid, rostered in three teams of four ("Team 1", "Team 2", "Team 3"). Roster only, no
  joined members, so nothing pretends a student is online.
- The visitor's own student account keeps its own team, "Team Demo" (roster = the visitor only,
  pre-configured `maxSize: 4`, `isConfigured: true`, no captain), so a solo visitor is never
  asked for a team size and every gate is sized for the one person present (TeamSize.forGating =
  max(present 1, assigned 1)). Shown in the teacher view as the visitor's team.
- `seedOpen` no longer copies the walkthrough's eight unplaced students A1–A8 into the open demo
  (they belong to the walkthrough's Task 1, where `seed()` still makes them).
- The Tourism class keeps its four simulated teams of four.

1b. Real classes: multi-select and one-click team forming, safe by construction.
- A checkbox on every row of a student who has not joined a team, and "Select all shown"
  (all rows visible after the search filter). Joined members keep the existing per-row dropdown
  and its confirm-and-strip path; they are never bulk-moved.
- Actions on the ticked students only: "Move to [team ▾]" and "Form teams of [2|3|4 ▾]".
- Before either action writes: every team of every class of mine is read from the cloud
  (`refreshClassTeamsFromCloud` per class, all must succeed). If any read fails, nothing is
  written and the teacher is told to retry ("fail closed").
- Form teams uses only empty teams of this class (no roster, no members) and new teams; it never
  tops up a team with members or roster, never makes a team above 4 or below 2, never moves a
  student who is already on a team in any class. Sizes differ by at most one (10 ticked, size 4 ->
  4, 3, 3); a ticked set of one, or a dyad split that would leave one, is refused with a reason.
- The confirmation lists the names, the number of teams and their sizes, and how many of the
  ticked students no teacher has claimed yet ("3 of them are not yet in any of your classes").
- Disabled until `window.__mcConditionsHydrated === true`. New teams get their arm from the same
  expression "+ Add Teams" uses (factored into one helper both call; no logic change), with a unit
  test "pinned class: every new team carries the pin".
- Every write that fails is reported by student name.
- The panel's count line and sections: "in this class" (with their team), "to place" (on no team
  of any of my classes), and a collapsed read-only "In other classes (n)" group naming class and
  team. The 150-team platform-wide id pool is owner question 7.
- Also fixed: "Created {n} teams! Share the codes with your students." contradicts "no code";
  it becomes "Created {n} teams. Place students in them from the list above." (EN + EL).

## Item 2 (revised): research mode as one body class

- CSS: `body:not(.mv-research-mode) .mv-research-only { display: none !important; }` and the
  mirror `body.mv-research-mode .mv-ordinary-only { display: none !important; }`. The research
  controls keep their markup and logic; they only gain the `mv-research-only` class, so the diff
  shows "only hidden".
- Switch: a "Research mode" card at the bottom of the class Settings tab (and in Help), stored in
  `localStorage['mvet-research-mode']`. The key is added to the PRESERVE list of the student
  sign-out / handover sweep (firebase-config.js) so a shared classroom device keeps it, and to the
  demo residue sweep. Default off (owner question 4: on by itself for accounts with an armed
  class?).
- Inventory hidden in the ordinary view: Settings "Research condition" row; "Research ID: C00"
  under the class header; Teams-tab condition picker and team-card condition chips; the
  New-class "Research condition" block and its locked note (hub.html ~3728); Print Materials
  condition wording ("QR Codes (AR Condition)", "Physical Cards (Control Condition)") and the
  Mechanism select (hub.html ~4928); Analytics "Data Collection" sub-tab; the LA dashboard's
  "Research Export"; Help's research-conditions section; "Condition not set" labels; the CEFR,
  rename and delete help sentences that mention research get an ordinary-view variant; the "Set
  your school" tooltip if it mentions the study. Final list in review/RESEARCH-MODE.md.
- Rows fixed by an arm (a real research class): in the ordinary view their note reads "Fixed
  because this class is part of a research study. Research mode shows the study settings." In
  research mode the existing note stays.
- Demo: the demo classes carry no arm and no pin, so Information, Deliberation and Leaderboard
  can be changed; the HVAC demo class is seeded with Deliberation 10 s (a value the teacher can
  see and change). The teacher-evaluation walkthrough's seed switches research mode on, so its
  "Research ID: C90" and condition row stay as the teachers saw them.
- Every new string in EN and EL.

## Item 5 (revised): demo-scoped, real classes unchanged

Real classes: no change to the Week-0 rule, to any arm-gated logic, or to what is logged. The
general Week-0 rule and the lighter no-arm view are owner questions 1–3.

Demo only (all logic in js/demo-mode.js, plus one guarded line at each of the two Week-0 sites):
- The class's Information setting decides the demo student's experience, through a shim that
  demo-mode.js installs on `ConditionSystem` when the device has **no real arm**:
  - Role-divided (the default): `isAsymmetric()` true, `isSymmetric()` false. The full jigsaw UI
    of the AR + Asymmetric arm runs: the role card with "Your job" and "Read" (own report piece
    and own perspective), Key detail, "Mark shared with my team", Story Timeline, Living Story.
  - Shared: `isSymmetric()` true: the shared brief, as in the AR + Symmetric arm.
  - `getCondition()` is not touched, so the deliberation and leaderboard resolvers keep following
    the teacher's settings, and the demo never claims an arm in what it records.
- Week 0 follows that setting in the demo: `app.js _visibilityCondition` and `scene-viewer.html`
  skip the training rule only when `window.MARSVET_DEMO_FOLLOWS_CLASS_INFO === true`, a flag only
  demo-mode.js sets, and only when the device has no arm.
- What a Narrator sees in the demo, Week 0, role-divided: own card (Your job: three tasks; Read:
  the Narrator's torn piece and perspective "09:05 — The Beeping"; Key detail), the AR view with
  the Narrator's own hotspots, and the Story Timeline, which ticks each role when its piece is
  shared. Teammates' pieces are never shown; the app shows that a teammate shared (a tick), as
  it does in research classes, because sharing is spoken (owner question 3). The visitor is
  alone, so the other three ticks stay open; the demo's team panel says so in one line.
- Contradiction: `train.s1.sym` (EN + EL) is reworded so it agrees with "Each role has its OWN
  report piece" ("Everyone sees all four report pieces below; read yours aloud when it is your
  turn"). Scenario text and the generated scenario files are not edited.
- "Narrator" as a heading: the framed card header over the shared brief (app.js ~9400) becomes
  "Team brief", with "Your role: Narrator" as a chip; the role-divided card keeps the role name
  (it is that role's card).
- Labels: "Navigation / Context / Documentation / Quality Info" become "Navigator info / Narrator
  info / Recorder info / Critic info" (EN + EL), matching the role names in every scenario.
- Vocabulary: a collapsible section with the word count in its header. Open by default in real
  classes (no change in what students are shown); collapsed by default in the demo (owner
  question 5 for real classes).
- Phone length: measured at 390 px for Week 0 and Week 1, before and after.
- Student-facing changes that also reach classes with an arm, listed in the report: the reworded
  `train.s1.sym` line, the four info labels, the "Team brief" header, the vocabulary toggle.

## R3. The student demo path (specified, then tested per role)

demo.html -> "Enter as a student" -> (demo only) the consent form is skipped with a one-line note
that real students see it -> Team Setup: subject fixed to the class's sector (teacherClasses is
seeded, so both entry orders behave the same), "Team Demo" already verified, role picker with the
four roles -> Start -> scenario list for the class's week (Week 1; Week 0 training open) -> station.
Item 7 records, per role (Navigator, Narrator, Recorder, Critic) and width, every screen through to
"Scenario Complete" in review/STUDENT-PATH.md, with what blocks a solo visitor and the fix or
question. Simulating teammates is owner question 6.

## R6. Deploy

- Each item gets its own preview channel (`demo-item-N`, 3 days) so the reviewer tests a fixed
  build while the next item is built; the final build goes to `demo-partners` (14 days).
- `ALLOW_STALE_DEPLOY=1` is set for the `hosting:channel:deploy` command only (scratchpad
  wrapper; it refuses to run with uncommitted changes in ar-app).
- The report tells the owner: on a preview URL use demo.html only (outside demo mode the preview
  talks to the real project); merging to main deploys live through CI with no further approval.

## R7. Tests

Unit suite and the e2e specs demo-walkthrough, px-tasks, sandbox-class, student-shell-i18n,
narrow-viewport-layout and the camera specs run after each item against the local server; every
failure is compared with the baseline (18 known Windows failures). A test that pins a research
rule is never edited; a test that pins a demo string or seed is updated in the same commit, and
each such edit is named in the item's review request.

## R8. Item 7 method

One table, review/SWEEP.md: screen, width, problem type, what was fixed or the question, and the
screenshot. Screens include demo.html, the Students tab, the LA dashboard iframe and
student-progress. The camera demo and Scene Builder are looked at, not changed.

---

# Revision 2 (after the follow-up review, 2 Dec 2026)

Verdict on Revision 1: APPROVED WITH CHANGES (C1–C16). All of them are adopted; where Revision 1
and this list differ, this list wins.

Where R2, R4 and R5 are answered: R2 under "Item 2 (revised)" (the walkthrough seed switches
research mode on; `seed()` and px-fixtures untouched; names are keys, display only) and in commit
b2d3423; R4 under "Item 2 (revised)"; R5 under "Item 5 (revised)". The first review's text is
filed in review/VERDICTS.md.

Item 5 (demo shim)
- C1 Installed from a `readystatechange` listener that demo-mode.js registers before app.js does,
  inside try/catch, patching `window.ConditionSystem` in place.
- C2 Decided per call: the original answer whenever a real arm exists (live `currentCondition` or
  the stored condition); otherwise `marsvet-class-info-mode` read at call time.
- C3 Open demo only: `MARSVET_DEMO_STORAGE.prefix === 'demo-open:'`, never the walkthrough or the
  camera demo, for the shim and for the Week-0 flag.
- C4 Decision: the open demo simulates the visitor's three teammates sharing their pieces. When the
  visitor's station opens, the stand-in writes the other roles into that station's `teamShares`
  record one by one (about 15, 30 and 45 seconds later; "by" = a sample teammate). The app applies
  them through its own cross-device path (no research logging), so the Story Timeline fills and
  Living Story's sharing score rises as it would in class. Recorded in review/STUDENT-PATH.md.
- C5 The flag is read as `window.MARSVET_DEMO_FOLLOWS_CLASS_INFO === true` and is the first
  operand; in scene-viewer the demo test goes in front so the pinned lines stay byte-identical;
  "no arm" includes the team record; living-story.js's own Week-0 check stays; condition-system.js
  is not edited for labels.

Item 1a
- C6 + C7 "Team Demo" = the visitor plus three named sample teammates on the roster (not joined),
  `captainId` = one of those teammates (a sentinel, so the visitor is never asked for a size),
  `maxSize` 4. All four roles can be picked; decisions hold for the class's deliberation time. Unit
  test: joining the seeded team with no size succeeds and `maxSize` stays 4. The other eight sample
  students fill "Team 2" and "Team 3". All sample students are placed, so "Form teams" has no one
  to place in the demo (owner question: add a few unplaced new students to try it?).

Item 1b
- C8 `TeamManager.syncTeamCounterFromCloud()` before minting, and it must return true.
- C9 Cross-class check from one owned-teams read (fails closed) plus a refresh of the target class
  whose `.ok` must be true; legacy-owned teams that read can miss are named in the report.
- C10 `teacherConditions/{uid}` is re-read before any write; failure stops the write.
- C11 "Move to" refuses a move that would take roster plus members above 4.
- C12 "Select all shown" never includes unclaimed students unless a search filter is active; they
  are listed in their own group; the confirmation shows names and e-mails.
- C13 All teams are created first; if fewer could be made, or a team's cloud write failed, nobody is
  rostered into the missing ones and the teacher is told why.

Item 2
- C14 In the ordinary view a hidden research control never supplies a value: the shared helper uses
  the pin or null (ignores `#tm-condition`), and the New-class dialog sends no condition.
- C15 The print "Mechanism" select stays visible, reworded in the Settings vocabulary
  ("Role-divided" / "Shared"); "Data Collection" stays visible (hiding it is an owner question);
  the live dashboard's research-export link joins the research-only inventory.
- C16 `mv-research-only` goes on wrappers, never on elements a test pins. The demo-arm tests in
  demo-seed-team-range (pin, one-team) are replaced by "the seed writes no arm anywhere", each named
  in the item 2 request; the residue sweep of the pin key stays.

Owner questions added: wording changes that reach study classes (unevenly, the symmetric arm sees
the info labels and the "Team brief" header in Weeks 1–6); the demo's full role card versus the
lighter no-arm view of ordinary real classes; teacher-formed teams still ask their first student for
a size.
