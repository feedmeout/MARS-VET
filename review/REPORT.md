# MARS-VET demo fix: report

Brief: `review/BRIEF.md` (word for word). Branch `claude/demo-for-partners` of
feedmeout/AR_STORYTELLING, worked on in `D:\AR\AR_CLEAN-demo` on this PC. On 2 Dec, on Thanos's
instruction, it was pushed with pull request
[#1041](https://github.com/feedmeout/AR_STORYTELLING/pull/1041) and merged into main by Claude once
its CI passed (decision 4); merging deploys to the live site through CI.

**Demo:** https://ar-vet.web.app/demo.html once the deploy after the merge has run, and the preview
https://ar-vet--demo-partners-nrv3jjls.web.app/demo.html (Firebase Hosting preview channel
`demo-partners`, until 1 Jan 2027). On the preview use demo.html and the pages it opens only:
outside demo mode a preview talks to the real project. Before the merge the live site was not
touched.

**The repo is the demo's code.** The live site runs build `ed0632f` (its version.json), which is
origin/main of feedmeout/AR_STORYTELLING, and its demo.html, js/demo-mode.js and
js/demo-walkthrough.js are byte for byte the repo's at that commit (checked at the start and again
at the end). The branch was cut from that commit and still merges into main without conflicts.

No irreversible or bulk step was taken but the merge, which Thanos asked for: no data deleted, no
account setting changed, and every deploy before the merge went to a preview channel.

## Items and the reviewer's verdicts

The reviewer is `.claude/agents/demo-reviewer.md` on Claude Fable 5.2 (`claude-fable-5-2`) at max
effort; Fable 5.2 was available, so no fallback to Opus was needed. Claude Code loads project
subagents only when a session starts, and the file was written in this session, so every review ran
as the built-in read-only Plan agent on Fable 5.2 at max effort, with that file as its instructions
(read-only tools plus the built-in browser). It reviewed the plan before any code (point a), each
item's diff and screens on a preview at 1280 and 390 px (point b, repeated after every fix), and
this report against the brief (point c). Round 3 of point b ran on build `f5ded85`; the final check
(point c) ran on `8f8060b` and re-opened item 7's teacher side; its findings were fixed in `b2d7c70`
and re-checked there, and the re-check's leftovers were fixed in `817d1c9` and `74013ba` and checked
again on the preview. Full history, round by round: `review/VERDICTS.md`.

| # | Item | Final verdict | What changed |
|---|---|---|---|
| 1 | Teams tab | CONFIRMED WITH NOTES (round 3) | The demo's eleven sample students arrive placed in three balanced teams of four (Team Demo: the visitor and Students A-C; Team Phoenix; Team Odyssey). For real classes: tick boxes, "Select all not in a team", "Move to [team]" and "Form teams of 4 / 3 / 2" (new teams in sizes that differ by at most one, never above four, checked against the server before writing, one action at a time), with the students grouped as in this class, not in a team yet, new sign-ins, and in other classes. Each student's own menu still works, and a student left on a deleted class's team can be taken off it. |
| 2 | Settings tab | CONFIRMED WITH NOTES (round 3) | Research controls (research condition, research ID, condition labels, research exports, the live feed's condition lines) sit behind one research-mode switch, in a class's Settings and in Help; markup and logic unchanged, only hidden. The open demo has no research arm, so Information, Deliberation time and Leaderboard scoring can be changed. |
| 3 | Scenario dropdown | CONFIRMED WITH NOTES (round 3) | Grouped: Training, the class's own sector first, the other sector, Library; one pattern "Week N · Title"; the whole choice named under the field; a pick kept only for its week. |
| 4 | Class names | CONFIRMED WITH NOTES (round 3) | One pattern ("Demo · HVAC & Refrigeration"), the sector always visible, never cut off (it wraps), the same capitals, and the same week badge in the class list and every header. |
| 5 | Student view | CONFIRMED WITH NOTES (round 3) | In the open demo a student sees only their own piece, perspective and tasks; three simulated teammates share theirs through the app's own sharing, so the Story Timeline fills as in class. "Team brief" with the role as a chip, not "Narrator" as a heading; Navigator/Narrator/Recorder/Critic info labels; the contradicting training line reworded; vocabulary folds with a word count; the Week 0 station on a phone is 2,325 px long (5,116 before). |
| 6 | Dyad option | CONFIRMED (round 3) | Explained in review/DYAD.md (seats, briefing, rotation, gates, analytics), with the proposal to keep it. Nothing removed. |
| 7 | Sweep of every screen | CONFIRMED WITH NOTES (teacher and student together, second re-check on 74013ba; the student side was confirmed in round 3) | review/SWEEP.md lists 53 problems found on the teacher and student screens, each fixed, a question, or left as it is; review/STUDENT-PATH.md walks every role at both widths to "Scenario Complete" and fixes the demo's blockers (a writing task nobody else types, station 2's sharing state). The final check found more, fixed in b2d7c70, 817d1c9 and 74013ba: the Story & Content Editor and the LA dashboard (tables, tabs) at 390 px; the live feed (its ×N rows never ran; now a team's arrival is two rows ×4, every event the sample teams log has a plain name, and the newest events come first, which on load they did not, in every class); "Continue →" under the undo strip on a phone (the strip now spans the screen, 72 px tall instead of 143); a label. |

## Before and after

- `review/before/desktop|phone/NN-*.jpg`: every teacher and student screen of the open demo at
  1280 px and 390 px, on origin/main before the work (`review/capture.mjs`).
- `review/after/desktop|phone/NN-*.jpg`: the same screens on the final build (`74013ba`).
- `review/before/student-path/`: three screens of the Navigator at 390 px on the build before the
  work (Team Setup, the writing task as it opens, the review dialog).
- `review/after/student-path/<role>-<width>/`: the student path of each of the four roles at both
  widths to "Scenario Complete" on build `817d1c9` (the one commit after it changes only the
  teacher's live feed), with a log of every step (`review/walk-student.mjs`).
- `review/SWEEP.md` (every screen: problem, fix or question), `review/STUDENT-PATH.md` (each role to
  "Scenario Complete"), `review/DYAD.md` (item 6), `review/PLAN.md` (the plan the reviewer approved).

## How it was checked

- Unit tests on the final build: 6,251, of which only the 18 that also fail on main on this Windows
  PC fail (on CI's Linux all pass).
- The copy check (`npm run test:copy`, part of CI) is clean. CI's first run on the pull request failed
  on it: 19 new texts used "this"/"these" where the house style names the thing; they now say "the
  class", "the team" and so on.
- The PX rig (`npm run test:px`: the PX tasks against local emulators) passes 3 of 3 on this PC
  (orientation, PX01, PX02). It needed two fixes first: the rig's own quoting on Windows
  (`tests/px-rig.mjs`), and the research-mode switch's name, whose help text made it a second
  control answering to "Research condition".
- On the final build, desktop Chrome, every spec except the camera ones: 188 passed, 5 skipped.
- End-to-end (Playwright, Chrome, local server), every spec except the camera ones. On `b2d7c70`
  and `817d1c9`: 367 passed, 19 skipped, none failed. On the final build `74013ba`: 366 passed, 19
  skipped, 1 failed under load (a Scene Builder test on the phone profile that compares two pictures
  half a second apart), which passes on both profiles when run alone; the branch does not change
  the Scene Builder, and its one change to scene-viewer.html acts only in the open demo.
  The whole suite, camera specs included, last ran on `f5ded85`: 402 passed, 44 skipped, 4 failed,
  all camera tests. Two (camera-depth) fail the same way on the build before this work; the other
  two (camera-ar) pass when run on their own (machine load). No camera code changed on this branch.
- The demo saves nothing to the real system: the reviewer read the network requests at every round
  (same-origin files, the Firebase SDK scripts from www.gstatic.com, and the Google Fonts stylesheet
  and font files from fonts.googleapis.com and fonts.gstatic.com only; nothing to Firestore or
  another Google API; `review/after/*/network-and-errors.txt`), and every key the demo writes sits in
  its own browser namespace.
- Real classes: research data, arms, pins, research IDs, exports, logging and `firestore.rules` are
  unchanged; research controls are only hidden behind research mode. Display-only changes that
  also reach real classes are listed in decisions 6 and 33.

## Decisions

On 2 Dec Thanos asked Claude to decide every open question instead of asking him, and to hand the
follow-up to the Second account. The rule used: in study classes (a class with a research arm) the
arms keep giving the same information, the conditions work as before and the study records the same
things while the study runs; wording that contradicted itself and layout fixes are allowed (decision
6). The two exceptions are the faults below, because they record wrong data. Classes without an arm
and the demo get the improvements. Who does each step, and in what order: "Handover to the Second
account" below.

### Before merging
1. **Fault 1, real classes, AR + Asymmetric arm.** After a station's report, "Continue →" does not
   move the narrative engine to the next station (Next and Previous do), so until the next page load
   the station shows the previous one's sharing state, and a share made then is recorded with the
   previous station's number (details: `review/STUDENT-PATH.md`, P6). **Decision: fix it**, in its
   own pull request after this one: the one call Next makes (`RashomonNarrative.advanceLocation`),
   with a test. It corrects wrongly recorded data; it does not change the design. Note in `docs/px`
   the date the fix goes live, so the analysis treats shares at stations 2+ before that date with
   care. Not a blocker for this merge: main has the same fault today. The open demo already has the
   fix, for the demo only.
2. **Fault 2, real classes, not from this branch.** After a reload or a return from AR View the
   student app starts before the session lock has its database, so the listener for pending
   submissions is not armed: no "Response sent · undo" strip, the Submit button stays grey, the
   report stays "pending" instead of becoming final after 30 s. **Decision: confirm it on main with
   the emulator, then fix it** in its own pull request with a test (arm the listener once
   `js/session-lock.js` has its database, instead of skipping it). First of the follow-up fixes,
   because it touches every class's submissions. Not a blocker for this merge: main has it today.
3. **The PX study papers.** **Decision: run PX sessions in research mode (decision 8 makes that
   automatic for study teachers), and before merging update `docs/px/PX_TASK_MAP.md` and
   `PX_STUDY_DAY_CARD.md` for the texts this branch changes in every view:** the roster line ("8
   logged in · … to place"), the created-teams message, the Session dropdown ("Week 4 · Title"), the
   Grading card's scenario name. The print tab keeps its research name in research mode, so that line
   stays. Then run `tests/e2e/px-tasks.spec.mjs` once on the PX rig. **Done 2 Dec:** both papers
   updated (and the day card switches research mode on at the start of a study day); the PX rig
   passed 3 of 3.
4. **Merging deploys live** through CI, with no further step. **Decision (2 Dec, Thanos asked Claude
   to decide and to fix the failing check): merge pull request
   [#1041](https://github.com/feedmeout/AR_STORYTELLING/pull/1041) as soon as its CI is green**, the
   papers being updated and the PX rig passed. Claude merges it and checks
   https://ar-vet.web.app/demo.html and version.json. The preview stays up until 1 Jan 2027
   (Firebase's 30-day maximum); after the merge the demo lives on the live site for good.

### Study design and real classes
5. **Dyad: keep it** (review/DYAD.md). The rule that, in a team of four with fewer than three
   students on its roster, the first student cannot pick Critic **stays as it is while the study
   runs**; revisit it after. **Plain-language size labels: yes** (for example "Pair", "Team of 3",
   "Team of 4"), display only.
6. The wording and display changes that reach study classes (the four info labels, the "Team brief"
   header in the shared arm, the reworded symmetric training line, the vocabulary toggle and its
   count, a role chosen earlier no longer leaving its block behind, the feedback and "Continue →" in
   view after Submit, the undo strip spanning a phone's screen; on the teacher side the live feed's
   plain names and ×N rows and the phone layout of the hub, the editor and both dashboards):
   **approved**. They change no information an arm gives and nothing the study records.
7. Vocabulary folded by default in real classes: **no**. It stays open in real classes (vocabulary is
   a learning aim of the course); it is folded only in the demo.
8. Research mode on by itself for teachers with an armed class: **yes**. A teacher with a class in a
   research arm sees the research controls from the first page load, on any browser; everybody else
   keeps the switch, which stays at the top of Help. Display only.
9. Analytics > Data Collection and the "Paper micro-survey" line: **behind research mode too**.
   Display only; study teachers see them through decision 8.
10. Week 0 in classes without an arm: **keep the study's rule** (everyone sees everything); it is a
    recorded decision for every class. The demo keeps following the class's Information setting.
11. Shared information on a phone (4,700-5,500 px): **fold "All perspectives" and "Team tasks" in
    classes without an arm and in the demo, not in study classes**, where the shared arm means all of
    it in view. The line "Your torn piece … Share this with your team." in the shared brief:
    **reworded for classes without an arm**, unchanged in the study arm.
12. Teacher-formed teams asking their first student for a team size: **no longer**. When the teacher
    formed the team its size is known, so the question is skipped (every class; no condition is
    involved).
13. The pool of 150 team ids: **keep "Form teams" making new teams** (an empty team may carry another
    group's data). Watch the pool and raise it when fewer than 30 ids are free; teams made earlier
    with "+ Add Teams" are left alone.
14. Deleting a class: **offer "Take all off"** for the deleted class's teams (own teams only), next
    to the one-at-a-time option. Rosters are never emptied automatically.
15. One set of names: **"Training" for Week 0 in every ordinary screen** (the subject "The Ministry of
    Augmentation" stays the scenario's title), **"Subject"** where screens say Specialization or
    Subject / Track, **"Scenario editor"** for the tab and its page, **"Station"** where Grading says
    Location. Done in one pull request with the PX papers' update (decision 3). Grading: **the
    student's name to their own teacher in classes without an arm; study classes keep the
    pseudonym**, because the grading may be part of the study.
16. The AR View share panel from "Maria Papadopoulos, Senior HVAC Technician" in the training
    mission: **fix it**. The panel uses the scenario's own guide (Inspector Pixel in training). Every
    class; it changes who presents a share, not what is shared.

### Demo
17. **Yes**: the simulated teammates' pieces appear in the Story Timeline, as a real team's would.
18. **Yes**: four unplaced sample students, so "Form teams" can be tried at once.
19. **Yes**: the Tourism class's sixteen simulated members get student records, so its Teams panel
    counts them.
20. **Yes**: the simulated teammates appear on the Scenario Complete card.
21. **Yes**: a "What students agree to" link on demo.html, to the consent text.
22. **Point the demo's QR code at the demo's student link**, so a partner who scans it stays in the
    demo.
23. **Yes**: the Leaderboard's and the LA dashboard's sample data use the demo classes' teams and
    scenario names, with no "3/2 submitted".
24. **Yes, in the pull request of decision 15**: Print Materials reads "Week 4 · Title", and its
    Information options read "Role-divided" and "Shared" in the ordinary view (research mode keeps
    "asymmetric" and "symmetric"). Every class.
25. Scenario dropdown order (Training, the class's own sector, the other sector, Library): **keep**.
26. The walkthrough's sector line under "Demo class (Tourism)": **keep**.
27. On a phone: **compact the Teams tab rows** (about 60 px a row, every class), and **move the
    student's own role card up the station page in the demo and in classes without an arm**; study
    classes keep the page as it is.
28. **Say so in the demo**: one line on demo.html that the student demo shows the full role-divided
    view used by the study's AR + Asymmetric classes. Ordinary classes keep their view (study
    design).
29. One live session at a time: **keep** (the prompt that ends the other class's session explains
    it).
30. Print Materials: **show the three print buttons only once a scenario is chosen, and label the
    base-URL field**. The "Set your school" tooltip: **keep** (a privacy notice to every teacher).
31. **Yes**: sweep the Camera AR demo and the Scene Builder with `review/capture.mjs` once the camera
    and scene work there is merged.
32. Live feed rows: **show the team's name** (the dashboard already maps the students' sessions to
    team names) **and the station's title**, and give plain names to the remaining event types
    ("vocabulary interaction", "decision made", "content interaction", "rashomon sharing", "session
    end"). Every class, display only.
33. Feed order: **keep ordering by the events' own times**, but place an event stamped more than a
    minute ahead of its arrival at its arrival time, so a fast device clock cannot pin it on top.
34. The "Team A-D joined the session" rows: **give them the session's start time**.

## Handover to the Second account

MARS-VET is the Second account's primary project; from 2 Dec it takes the follow-up over. Pull
request [#1041](https://github.com/feedmeout/AR_STORYTELLING/pull/1041) (branch
`claude/demo-for-partners`) is merged; preview `demo-partners` until 1 Jan 2027. Claim the MARS-VET
row of the CLAUDE BRIDGE sheet before each step, as usual.

1. **Done 2 Dec by Claude (Main):** decisions 3 and 4: the PX papers, the PX rig (3 of 3), the
   merge of #1041 and the check of the live demo.
2. **From main, one pull request each, in this order:** decision 2 (confirm, then fix the submission
   listener); decision 1 (the station fault, with its date in docs/px); decisions 8 and 9 (research
   mode for armed classes, Data Collection behind it); decisions 32-34 (the live feed); the demo
   (17-23, 28); the every-class display changes (the size labels of 5, 11, 12, 14, 16, 27, 30);
   decisions 15 and 24 with the PX papers; decision 31 once the camera and scene work has landed.
3. **Not to change:** 7, 10, 13 (watch the pool), 25, 26, 29, and the Critic rule of 5.

Practical notes: test in an LF checkout (a CRLF checkout fails some unit tests falsely; main's
baseline is 18 Windows-only failures). Preview deploys: `ALLOW_STALE_DEPLOY=1 firebase
hosting:channel:deploy <channel> --project ar-vet --expires 30d`, never `firebase deploy`; the live
site changes only by merging to main. Tools in `review/`: `capture.mjs` (every screen at both
widths), `walk-student.mjs` (each role to "Scenario Complete"; `STOP_AFTER_SUBMIT=1` stops at the
first report), and the reviewer's brief `.claude/agents/demo-reviewer.md`. The PX rig runs on
Windows since 2 Dec (`npm run test:px` in tests/, with firebase-admin at the repo root). Thanos asked
Claude to decide rather than ask: decide the same way, and tell him what was decided.

## For your information
- The Scene Builder still says "AR animation (optional — AR condition only)" in the ordinary view;
  the other account is building that screen, so it was left for them.
- Small things left as they are: the Story Timeline stays in English after a switch to Greek until
  the next share; three demo keys stay in the demo's own storage after "exit" from a running
  station; "Grading for" sits 2 px above the class name; the review before sending says "Recorder"
  to a student who took over the writing; the live dashboard's map legend says "Team slot 1-4"; on
  a phone the live dashboard's buttons show icons only; on a station page scrolled to its end at
  390 px the "Response sent · undo" strip covers the bottom 12 px of "AR View" and "Next →" for its
  30 s; at 390 px Story Basics' two selects cut their text ("HVAC & R", "Week 1 (H"); a feed with
  folded rows shows fewer than 50 rows (the cap counts events); in the demo the live feed's
  "Collaboration Only" filter finds nothing, because every sample event is classed as progress
  (from before this branch).
- The two camera-depth end-to-end tests fail on main too.
- The CLAUDE BRIDGE sheet's MARS-VET row (Now tab) was held by this session from 1 Dec 23:56 to
  2 Dec 06:36, and again on 2 Dec from 08:08 for the push and the pull request; it was then released
  with the handover to the Second account in its history column and a line in the Log tab.
