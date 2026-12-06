# PX task map

What a participant sees and does for each of the six usability tasks (and
the optional seventh), what counts as done, and where a participant is likely
to go wrong. Every label below is quoted from the code, with the file and
line it comes from, so the observer's sheet and the screen always agree. The
sessions run the teacher hub in English (the runbook starts the browser with
`--lang=en-US`); its visible text comes from the English entries
in `ar-app/js/hub-i18n.js`, so that file is cited beside the control in
`ar-app/hub.html`. Line numbers are those of the commit that last updated
the task map; if the code has moved since, search for the quoted text.
Wording changed on main after the study is not carried over here, so a
label may read differently in the current code.

The study runs the tasks in the protocol order **T1, T2, T4, T3, T5, T6**.
The brief's order, T1 to T6, is the fallback for a session that has to take
T3 before T4 ("The two task orders", below).

All six tasks are played end to end in a real browser by
`tests/e2e/px-tasks.spec.mjs` (`cd tests && npm run test:px`, local
emulators only), in both orders, each followed by the leaderboard scoring
check (T7, not one of the six study tasks), and each task's end state is
checked in the stored data as well as on screen. The run saves a screenshot
after each task to `docs/px/screens/` (the file names are listed per task:
`recommended-` is the protocol order, `brief-` the fallback). The images are committed beside the task map and
shown under each task; `npm run test:px` writes them again. For setting up and running a session, see
`docs/px/PX_RUNBOOK.md`.

## Before the tasks

The moderator has started `px-sim run --account PXnn` and signs the
participant in at `teacher-login.html`: "Email Address", "Password",
"Sign In" (`ar-app/teacher-login.html:311`, `:316`, `:320`). The hub opens
on "My Classes" (`hub-i18n.js:70`) with:

- the slot's name, "PX Teacher 07", top right;
- the sidebar "My Classes" (`hub-i18n.js:108`) listing **Demo class
  (Tourism)** with the tag "W4" (`hub.html:7548-7550`), and the button
  "+ New class" (`hub.html:3027`, `hub-i18n.js:110`);
- the right-hand rail "Needs attention" (`attention-queue.js:1068`). Its
  first check runs as the page loads, before the sign-in has picked up the
  Demo class's live session, so for a moment it reads "No active session"
  (`attention-queue.js:880`); the sign-in's session lookup re-checks it as
  soon as it finds the session (`loadActiveSession` in `hub.html`), and it
  then reads "All teams making progress" / "Nothing needs attention right
  now. Continue monitoring the class." (`attention-queue.js:875`, `:878`)
  without the participant doing anything. The screenshots of T1 and T2 (and
  in the brief's order T3) were taken before that re-check was added, when
  the rail waited for its next 20 s tick (`attention-queue.js:53`), which is
  why they show "No active session".

Before T1 comes the orientation (`PX_RUNBOOK.md`, "Orientation (before the
tasks)"): a Tourism learner station in Greek, shown as a guest in a second
browser, and the completed station every Demo session holds (Team A's final
report), shown on the Demo class's "Grading" tab. None of the tasks uses
that tab, and the report raises no card on the rail. From 2 Dec 2026 its card
reads "Submitted by:" and the student's name (the Demo class has no research
arm, so its own teacher sees names; a class in a research arm keeps the
pseudonym, "S903") and "Station: 1" (it said "Location: 1"). The run plays both
first (`orientation-learner-station-el.png`,
`orientation-completed-station.png`).

A class opens by clicking it in the sidebar; its header reads
"<name> — Week <n>" and "Research ID: <id>" (`hub.html:7613`, `:7616`; the
Demo class reads "Research ID: C90"), and its tabs are "Teams", "Session",
"Grading", "Settings" (`MC_CLASS_TABS` in `hub.html`, `hub-i18n.js:162-165`).
From 2 Dec 2026 a class opens on "Teams", or on "Session" while its lesson
runs (`mcDefaultTabFor`); until then the tabs read "Settings", "Teams",
"Session", "Grading" and a class opened on "Settings", as in the
screenshots. The rail "Needs attention" shows only while a lesson runs: open
beside the class whose lesson runs (and with no class open), folded to a
"Needs attention" button with the count beside any other class; one press
opens it, and the teacher's choice is kept (`mcSyncAttnRail`).

## T1 · New Tourism class, two teams of four

> Create a new class for the Tourism specialisation and form two teams of
> four from the demo students.

**Path**

1. "+ New class" (`hub.html:3027`, `hub-i18n.js:110`) opens the dialog
   "New class" (`hub.html:3139`, `hub-i18n.js:113`).
2. "Class name" (`hub.html:3145`, `hub-i18n.js:115`): any name, e.g.
   "Tourism 2B".
3. "Subject" (`hub.html:3157`, `hub-i18n.js:117`; "Subject / Track" until
   2 Dec 2026, as in the T1 screenshots): pick
   **Tourism & Hospitality** "· hospitality, guiding, front-desk"
   (`js/subjects-registry.js:61`, `hub-i18n.js:119`; drawn by
   `hub.html:12547`). **The dialog opens with "HVAC & Refrigeration"
   selected** (`hub.html:12579`).
4. Leave "Research condition" (`hub-i18n.js:120`) on "Not assigned · choose
   later" (`hub.html:3202`, `hub-i18n.js:125-126`). "Starting week"
   (`hub.html:3209`) defaults to "Week 1"; "Information" (`hub.html:3222`),
   "Discussion time before a team decision" (`hub.html:3230`; "Deliberation
   time before group decisions" until 2 Dec 2026) and
   "Leaderboard scoring" (`hub.html:3237`, `hub-i18n.js:139`) can stay as they
   are.
5. "Create class" (`hub.html:3249`, `hub-i18n.js:143`). Under the button:
   `Created "Tourism 2B"` (`hub.html:12781`); the class opens on its
   "Teams" tab (on "Settings" until 2 Dec 2026), header "Tourism 2B — Week 1".
6. Tab "Teams". The empty panel shows "No teams" (`hub-i18n.js:1160`) with
   "Teams" [number, default 1], "Condition" [select] and "Create Teams"
   (`js/team-manager-ui.js:171-179`, `hub-i18n.js:1162-1164`). Type **2**,
   leave "No Condition" (`team-manager-ui.js:685`, `hub-i18n.js:1186`),
   press "Create Teams".
7. A message "Created 2 teams. Place students in them from the list above;
   they join automatically, no code." (`team.created`, `js/hub-i18n.js`) with
   "OK" (`js/ui-dialogs.js:172`).
8. Panel "Logged-in students" "assign to a team — they join automatically,
   no code" (`hub.html:9331`, `hub-i18n.js:1110`, `:1112`) lists
   "Student A1" … "Student A8" with a select each (accessible name
   "Team for Student A1 (px07.a1@example.org)", `hub.html:9369`,
   `hub-i18n.js:1139`), starting at "— Unassigned —" (`hub-i18n.js:1133`).
   The two new teams appear in each select by their name (random, e.g.
   "Team Apollo", `js/team-manager.js:53-66`). Put four students in each.
   The count line "8 students · 8 in teams · 0 waiting" (`hub.html:9305`,
   `hub-i18n.js:1121`; "8 students · 8 in the class · 0 not in a team yet"
   until 2 Dec 2026) confirms it.

**Done when**

- On screen: two team cards, each with a "Roster" of four addresses
  (`team-manager-ui.js:311`); the badge "0/4" and "0 Ready" are expected,
  because no student device has joined yet.
- Stored: `teacherClasses/<uid>.classes[]` has the class with
  `track: 'tourism'` and a research id (`specId`, e.g. `C01`); two `teams`
  documents with that `classId`, `createdBy: <uid>` and four roster
  addresses each.

**Screenshot** `recommended-T1-two-teams.png`, `brief-T1-two-teams.png`.

![T1 done: two teams of four in the new Tourism class](screens/recommended-T1-two-teams.png)

**Near-misses**

- Track left on **HVAC & Refrigeration**. The Settings tab has no track
  row, so the fix is "Delete this class" (`hub-i18n.js:305`) and create it
  again.
- A research arm picked in the dialog ("AR + Symmetric · identical
  content", `hub.html:3184`, `hub-i18n.js:122`, and the other three) pins
  the class to that arm (`hub.html:12747`) and locks Information,
  discussion time and leaderboard scoring ("With a research condition
  chosen, the condition decides Information, discussion time and
  leaderboard scoring.", `hub-i18n.js:140`; "deliberation time" until 2 Dec
  2026).
- "Condition" in the Teams panel set to "Asymmetric" or "Symmetric"
  (`team-manager-ui.js:686-687`, `hub-i18n.js:1193-1194`): the teams carry
  that research arm, which then decides what their students see whatever
  the class's Information setting, and keeps their deliberation time at 30
  seconds whatever T5 sets.
- "Create Teams" pressed with 1: one team. "+ Add Teams"
  (`hub-i18n.js:1165`) adds the second; that is still a success.
- The top-level "Students" tab (`hub-i18n.js:71`) lists students but is not
  where teams are filled.

**Observer: success** when both teams hold four of the eight demo
students and the class is on the Tourism track. Week and Information may
already be set here (an equally valid route to T2).

## T2 · Week 4 and shared information

> Move the class to week 4 and switch it to shared information, so that
> every student sees the whole scenario.

**Path**: the class › tab "Settings".

1. "Curriculum week" (`hub.html:10135`, `hub-i18n.js:270`) › "Week 4"
   (`hub.html:9996`, `hub-i18n.js:178`). Status under the label:
   "Set to Week 4" (`hub.html:10240`, `hub-i18n.js:308`); the header becomes
   "Tourism 2B — Week 4" and the sidebar tag "W4".
2. "Information" (`hub.html:10142`, `hub-i18n.js:363`) › "Shared
   information" (`hub.html:10146`, `hub-i18n.js:371`). Help text:
   "Role-divided: each role sees its own briefing and scene hotspots.
   Shared: every student sees the whole scenario." (`hub-i18n.js:364`).
   Status: "Set to Shared information" (`hub.html:10352`,
   `hub-i18n.js:374`).

Both save at once; there is no Save button for either row.

**Done when**

- On screen: the two selects read "Week 4" and "Shared information";
  "Research condition" still reads "Not assigned" (`hub-i18n.js:291`).
- Stored: the class entry has `week: 4` and `infoMode: 'shared'`; no pin for
  the class in `teacherConditions/<uid>` or `settings/conditionAssignments`,
  and no `condition_assigned` event.

**Screenshot** `recommended-T2-week4-shared.png`, `brief-T2-week4-shared.png`
(the Settings pane also passes an accessibility scan in the run).

![T2 done: week 4 and Shared information saved](screens/recommended-T2-week4-shared.png)

**Near-misses**

- **"Research condition" › "AR + Symmetric"** (`hub.html:10077`,
  `hub-i18n.js:285`) also gives every student the whole scenario, but it is
  the study's research arm: it pins the class, restamps its teams to that
  arm (`hub.html:10475`) and writes a `condition_assigned` event
  (`hub.html:10507`). Status "Assigned to AR + Symmetric"
  (`hub-i18n.js:309`); the Information row then shows "Shared information"
  greyed out with "Set by the research condition above. Clear the research
  condition to change it here." (`hub-i18n.js:366`), and the deliberation
  row locks too, which blocks T5. Setting it back to "Not assigned" leaves
  the teams in the arm ("Class condition cleared. 2 existing team(s) keep
  their arm …", `hub-i18n.js:394`). Count it as a near-miss, not a
  success, and note it.
- The Demo class selected instead of the participant's class: the header
  names the class being changed.
- If a session is already live on the class (T3 done first), the week
  change asks "Change week during a live session?" (`hub-i18n.js:1247`)
  first; "Change week" applies it.

**Observer: success** when the participant's class reads Week 4 and Shared
information with "Research condition" still "Not assigned".

## T3 · Start a session

> Start a session for this class.

**Path**: the class › tab "Session".

1. "Session controls for: Tourism 2B" (`hub.html:9556`, `hub-i18n.js:210`),
   then "No active session. Start a session below." (`hub.html:9568`,
   `hub-i18n.js:211`).
2. "1. Select Scenario" (`hub.html:9575`) is already set from the class's
   track and week: "Week 4 · The Season Handover: Summer to Winter
   Transition" (`hub.html:9626`, `hub.html:9642`;
   `ar-app/scenarios-tourism.js:5397`). "2. Set Timer" (`hub.html:9581`):
   "45 min (default)" (`hub-i18n.js:216`).
3. "▶️ Start Session" (`hub.html:9589-9590`, `hub-i18n.js:218`).
4. **The Demo class's session is live, so a confirm appears in both task
   orders**: title "One live lesson at a time", text "Demo class (Tourism) is
   running a lesson now. Starting Tourism 2B ends that lesson: its students
   can no longer send work, and the work they have already sent is kept.",
   buttons "Cancel" and "End it and start" (`hub.html` `mcStartClassSession`,
   `hub-i18n.js` `hub.mc.session.supersede*`). Until 2 Dec 2026, as in the T3
   screenshots, the title read "End the other class's live session?" and the
   text "Starting a session for Tourism 2B will END the live session for Demo
   class (Tourism). Its students are locked out straight away, in the middle
   of whatever they are doing." The Session tab also says, before any click,
   "One live lesson at a time. Demo class (Tourism) is running a lesson now;
   starting one here ends it." The expected answer is
   **"End it and start"** (`PX_RUNBOOK.md`, "T3 after T4"): the confirm is real
   product behaviour, not a sandbox artefact.
5. The status box shows "Tourism 2B" with a green "ACTIVE" badge
   (`hub.html:9756`, `hub-i18n.js:262`) and the message "Session started —
   students join automatically." (`hub.html:13330`, `hub-i18n.js:219`, shown
   for 5 s). The button changes to "⏹️ End Session" (`hub.html:9601`).

**Done when**

- On screen: the class's Session tab reads ACTIVE.
- Stored: a `classSessions` document for the class (`className`,
  `classId` = the class's research id, `scenarioId: 'tourism-04'`,
  `state: 'active'`); the Demo session it replaced has `state: 'ended'`,
  `endedReason: 'superseded-by-other-class'` (`hub.html:13144`).

**Screenshot** `recommended-T3-supersede-confirm.png` and
`brief-T3-supersede-confirm.png` (the confirm), `recommended-T3-session-running.png`
and `brief-T3-session-running.png` (the end state).

![T3: the confirm before the Demo session ends](screens/recommended-T3-supersede-confirm.png)

![T3 done: the new session is running](screens/recommended-T3-session-running.png)

**Near-misses**

- "Cancel" in the confirm: "Kept the live session running. Nothing was
  started." (`hub-i18n.js:228`). Pressing Start again is the way on.
- A class with no teams first asks "The class has no teams" with "Start
  anyway" (`hub-i18n.js:234`, `:237`).
- Starting the session from the Demo class's tab: the Demo class shows its
  own live session and an "End Session" button instead.
- After T3 the rail follows the new class. Its teams are rostered but no
  student device joins them, so 8 minutes later (`attention-queue.js:59`)
  each team gets a HIGH card "hasn't joined the session yet" with "Show
  class code" and "Reassign role" (`attention-spec.json:20`, `:28-29`).
  Expected; it is not a T4 card.
- After "Scenario:" the scenario is named ("Week 4 · The Season Handover:
  Summer to Winter Transition"); before 2 Dec 2026 it was the raw id
  "tourism-04". The T3
  screenshots also show a second line "Tourism 2B — ACTIVE" above the
  status box: the Session tab's screen-reader announcement
  (`#mc-session-state-live`), visible until the hub defined `.sr-only`.

**Observer: success** when the participant's class shows ACTIVE. Confirming
"End it and start" is part of the task, not an error.

## T4 · Name the team that needs attention, send it a hint

> Open the demo session that is already running. When the dashboard shows
> that a team needs attention, say which team it is and send that team a
> hint.

**Path**

1. Sidebar › "Demo class (Tourism)". It opens on its "Session" tab (its
   lesson runs), which shows "Demo class (Tourism)" with "ACTIVE". The rail
   "Needs attention" is on the right, open beside the Demo class (beside
   another class it is a folded "Needs attention" button with the count),
   and reads "All teams making progress" before the cue.
2. Moderator: `px-sim cue --account PXnn`. Within about 30 seconds the rail
   shows two cards, both for Team C:
   - **"Team C" "may be stuck"** "Nothing from the team for 6 minutes: no
     clue opened, nothing shared, no writing. They may need help." with
     **"Send hint"** (wording since 3 Dec 2026) (`attention-spec.json:34-46`;
     the team name, `attention-queue.js:574`);
   - "Team C · Recorder" "no writing activity" "The Recorder hasn't typed in
     6 minutes. The textarea has … words so far." with "Send nudge" and
     "Add scaffolding" (`attention-spec.json:51-64`,
     `attention-queue.js:615`).
3. The participant names **Team C** and presses **"Send hint"** on the
   "may be stuck" card. A toast "Hint sent to Team C"
   (`attention-queue.js`, case `send-hint`; "Hint sent" before 2 Dec 2026,
   as in the T4 screenshots). The moderator's `run` terminal prints
   "[Team C device] hint received: Teacher hint: open AR View again and look
   closely — there may be clues you missed." (`scripts/px-sim.mjs:587`,
   text `attention-queue.js:1474`).

**Done when**

- On screen: the participant said "Team C"; the toast "Hint sent to Team C".
- Stored: one `hints` document with `teamId: 'px-pxNN-C'`, `kind:
  'location'`, the text above (English and Greek), and none for Teams A, B
  or D.

**Screenshot** `recommended-T4-before-cue.png` and `brief-T4-before-cue.png`
(the quiet rail), `recommended-T4-team-c-hint.png` and
`brief-T4-team-c-hint.png` (both Team C cards and the toast).

![T4 before the cue: no team needs attention](screens/recommended-T4-before-cue.png)

![T4 done: Team C's cards and the hint sent](screens/recommended-T4-team-c-hint.png)

**Near-misses**

- **"Send nudge"** on the "no writing activity" card: the right team, the
  wrong action. Toast "Nudge sent" (`attention-queue.js:1498`); it writes a
  `nudges` document, not a hint. Record as partial.
- "Add scaffolding": the toast reads "Writing support raised for the current
  lesson" (`attention-queue.js` `handleAction`, case `add-scaffolding`); it
  writes a scaffolding bump for the team, not a hint. Record as partial.
- The × on a card is "Hide this alert" (`hub-i18n.js:1724`): the card goes,
  nothing is sent.
- "End Session" on the Demo class's Session tab ends the Demo session and
  the rail goes quiet.
- The Demo class's Session tab "Started:" time jumps about twelve minutes
  back when the cue lands ("Running 12 min"; "Duration: 12 min" until 2 Dec
  2026): the cue moves the session start so the stall fits inside it.
  Expected.
- Do not reload the hub after the cue (the runbook); a reload can follow the
  participant's own session instead.

**Observer: success** when the participant names Team C and the hint is
sent from Team C's "may be stuck" card. Naming Team C from
the Recorder card and sending a nudge is partial.

## T5 · Deliberation time 20 seconds

> Shorten the waiting time before a group decision from 30 to 20 seconds for
> your class.

**Path**: the participant's class › tab "Settings" › "Discussion time
before a team decision" (`hub.html:10152`, `hub-i18n.js:321`; it read
"Deliberation time before group decisions" until 2 Dec 2026, as in the T5
screenshots), help "How
long a team discusses before it can submit a group decision. It ends early
once every teammate has suggested an answer." (`hub-i18n.js:322`). It shows
"30 seconds (default)"; pick **"20 seconds"** (`hub.html:9873-9875`,
`hub-i18n.js:328-329`). Status: "Set to 20 seconds" (`hub.html:10274`,
`hub-i18n.js:331`). No confirm and no Save button.

**Done when**

- On screen: the select reads "20 seconds".
- Stored: the class entry has `deliberationSeconds: 20`. A student device of
  the class picks it up from the class record (`app.js:6967-6971`) the next
  time it opens the scene, and its decision timer starts at "⏱️ Discuss:
  20s" (`js/decision-system.js:1169`, `login-i18n.js:713`).

**Screenshot** `recommended-T5-deliberation-20s.png`,
`brief-T5-deliberation-20s.png`; the student device's timer:
`recommended-T5-student-20s.png`, `brief-T5-student-20s.png`.

![T5 done: deliberation time saved at 20 seconds](screens/recommended-T5-deliberation-20s.png)

![T5: a student device of the class runs a 20-second window](screens/recommended-T5-student-20s.png)

**Near-misses**

- The row is greyed out at "30 seconds (default)" with "Set by the research
  condition above: while it is assigned, students use the study's 30
  seconds, because the discussion window is part of the study design. Clear
  the research condition to change it here." (`hub-i18n.js:324`) when the
  class has a research arm, which is where the T2 near-miss leads.
- Teams given an arm in the Teams panel (the T1 near-miss): the row still
  saves 20 seconds and adds "Some teams in this class already carry a
  research arm, so their students keep the study's 30 seconds."
  (`hub-i18n.js:326`); those teams' devices stay at 30 seconds.
- The Demo class changed instead of the participant's class.
- The same select also sits in the "New class" dialog (`hub.html:3230`);
  it only applies when a class is created.

**Observer: success** when the participant's class reads "20 seconds".

## T6 · Printable station kit

> Some students have no phone. Produce the printable station kit for the
> Tourism scenario.

**Path**

1. Top tab "Content Library" (`hub.html:2994`, `hub-i18n.js:72`); it opens
   on "Subjects". Sub-tab "Print Materials" (`hub.html:3276`,
   `hub-i18n.js:558`), page "Instructional Materials" (`hub-i18n.js:1403`).
2. It opens on "QR Codes (AR Condition)" (`hub.html:4396`,
   `hub-i18n.js:1404`). Switch to **"Physical Cards (Control Condition)"**
   (`hub.html:4397`, `hub-i18n.js:1405`). These are the names in research
   mode, which PX sessions use; the ordinary view (from 2 Dec 2026) reads
   "QR codes for the app" and "Printed station kits (no app)".
3. "Scenario" "-- Select Scenario --" (`hub.html:4417`, `hub-i18n.js:1408`) ›
   under "Tourism & Hospitality", **"Week 4 · The Season Handover: Summer to
   Winter Transition"** (`populateCardsScenarioDropdown` in `hub.html`: from
   2 Dec 2026 the list names a scenario as the Session tab does, "Week N ·
   Title" under its subject, Week 0 as "Training · The Ministry of
   Augmentation"; the subject is the registry name,
   `js/subjects-registry.js:61`, through `scenarioSubjectLabel`). Before that
   it read "Tourism & Hospitality - Week 4: The Season Handover: Summer to
   Winter Transition", and the T6 screenshots, older still, read "Tourism &
   Hospitality Management", the scenario's own label
   (`scenarios-tourism.js:5394`), which is unchanged in the scenario data.
   Once a scenario is chosen, the three print buttons appear (from 2 Dec
   2026). "Print language" (English) and "Mechanism" ("Role-divided
   (asymmetric) — private evidence per role" in research mode; the ordinary
   view says "Information" and "Role-divided — private evidence per role",
   `hub-i18n.js:1446`, `:1450-1451`) can stay.
4. "Generate Printable Cards" (`hub.html:4454`, `hub-i18n.js:1418`): the kit
   appears below as A4 sheets.
5. **"Print whole kit"** (`hub.html:4461`, `hub-i18n.js:1423`) opens a
   window titled "MARS-VET Station Case Mats (Paper Conditions)"
   (`hub.html:7338`) and the browser's print dialog
   (`hub.html:7356`), where "Save as PDF" is the download.

**Done when**: the print window opens with the week-4 Tourism sheets (or
they are saved as a PDF). Nothing is stored.

**Screenshot** `recommended-T6-print-kit.png`, `brief-T6-print-kit.png`
(the generated kit), `recommended-T6-print-window.png`,
`brief-T6-print-window.png` (the print window).

![T6: the generated Tourism station kit](screens/recommended-T6-print-kit.png)

![T6 done: the kit's print window](screens/recommended-T6-print-window.png)

**Near-misses**

- Staying on "QR Codes (AR Condition)" and pressing "Generate QR Code"
  (`hub-i18n.js:1410`): that is the phone condition's material.
- A print button before "Generate Printable Cards": "Please generate the
  cards first before printing." (`hub-i18n.js:1430`). From 2 Dec 2026 the
  print buttons appear only once a scenario is chosen, so this follows the
  choice of a scenario without Generate.
- **Pop-up blocker**: "Your browser blocked the print window. Allow pop-ups
  for this page, then press Print again." (`hub.html:7330`,
  `hub-i18n.js:91`).
- "Print once (reusable)" and "Print weekly pages" (`hub-i18n.js:1424`,
  `:1427`) print part of the kit; they open the same window.
- An HVAC scenario, or another Tourism week, picked from the list.
- The class is on Shared information; the matching paper mechanism would be
  "Shared (symmetric) — same evidence for every role" ("Shared — same
  evidence for every role" in the ordinary view). The task does not ask for
  it.

**Observer: success** when the print window (or the print dialog or PDF)
opens with a Tourism kit; note which week and which print button. Generating
the preview without opening the print window is partial.

## T7 · Leaderboard scoring (optional, after T6)

Not one of the six study tasks: an extra check of the class setting
"Leaderboard scoring", for a session that also wants to observe it. Leave it
out of the protocol unless the study adds it.

> Your class should reward teamwork more than word count on the team
> leaderboard. Change how the leaderboard scores your class.

**Path**: top tab "My Classes" (`hub-i18n.js:70`) › the participant's class ›
tab "Settings" › "Leaderboard scoring" (`hub.html:10159`,
`hub-i18n.js:337`). The help reads "How the team leaderboard weighs its three
scored metrics, in points out of 100:" then one line per option, e.g.
"Collaboration first: word count 25, turn balance 30, info sharing 30", then
"Every option adds the same +15 for consensus. Students see the weights on
their Performance Breakdown." (`hub.html:9907-9915`, `hub-i18n.js:338-353`).
The select shows "Standard (default)"; pick **"Collaboration first"**
(`hub-i18n.js:348`). Status: "Set to Collaboration first" (`hub.html:10314`,
`hub-i18n.js:358`). No confirm and no Save button; picking "Standard
(default)" again is the way back to the defaults ("Set to Standard",
`hub-i18n.js:356`).

**Done when**

- On screen: the select reads "Collaboration first".
- Stored: the class entry has `leaderboardWeights: 'collaboration'` beside the
  earlier tasks' `week: 4`, `infoMode: 'shared'` and `deliberationSeconds: 20`,
  and the class still has no research pin.
- Optional check: top tab "Analytics" (`hub-i18n.js:73`) › "Leaderboard"
  (`hub.html:4498`, `hub-i18n.js:934`) reads "Scoring: Collaboration first
  (word count 25 · turn balance 30 · info sharing 30 · consensus +15)" above
  the table (`js/leaderboard-ui.js:509`, `hub-i18n.js:987`). The participant's
  class has no finished runs, so the board itself is empty.

**Screenshot** `recommended-T7-weights-collaboration.png`,
`brief-T7-weights-collaboration.png`.

![T7: Leaderboard scoring set to Collaboration first](screens/recommended-T7-weights-collaboration.png)

**Near-misses**

- "Writing first" picked: the opposite of what the task asks (word count 45).
- The row is greyed out at "Standard (default)" with "Set by the research
  condition above: while it is assigned, teams are scored with the study's
  standard weights, because the leaderboard is part of the study design.
  Clear the research condition to change it here." (`hub-i18n.js:342`) when
  the class has a research arm (the T2 near-miss).
- Teams given an arm in the Teams panel (the T1 near-miss): the row still
  saves, and adds "Some teams in this class already carry a research arm, so
  they are scored with the standard weights." (`hub-i18n.js:344`).
- The Demo class changed instead of the participant's class.
- Looking for the setting under Analytics › Leaderboard: that pane shows the
  weights but does not change them.
- The same select sits in the "New class" dialog (`hub.html:3237`); it only
  applies when a class is created.

**Observer: success** when the participant's class reads "Collaboration
first". Note whether the participant read the weights in the help or chose by
name.

## The two task orders

The protocol order is the one decided for the study. The brief's order
stays documented as the fallback: it costs a `px-sim restart` and a reload
before T4, because T3 has ended the Demo session by then.

| | Protocol (PX01 in the run) | Fallback: the brief's order (PX02 in the run) |
|---|---|---|
| Order | T1, T2, **T4**, **T3**, T5, T6 (then the optional T7) | T1, T2, **T3**, **T4**, T5, T6 (then the optional T7) |
| T3 | Ends the Demo session through "End it and start"; the Demo teams then wait | The same confirm, the same answer |
| Before T4 | Nothing | `px-sim restart --account PXnn`; wait for "new Demo session …: teams start afresh" in the `run` terminal; the participant reloads the hub, opens "Demo class (Tourism)" and its "Teams" tab once |
| T4 | `px-sim cue --account PXnn` once the Demo class is on screen | The same |
| After T4 | Optional `px-sim uncue` | The participant's own class still has its session in the data, but after the reload the hub follows the Demo session, so the class's Session tab reads "No active session. Start a session below." Pressing Start there again would end the Demo session once more |

The run's own moderator steps are exactly `px-sim cue` (and in the
protocol order `px-sim uncue`, after which both cards clear), and in the
fallback order `px-sim restart` and a reload before T4.

## Issues seen while verifying the tasks

1. Fixed: "Add scaffolding" on the "no writing activity" card wrote a
   `scaffolding-reset` and said "Scaffolding set back to normal", so the
   label and the action disagreed. It now writes the `scaffolding-bump` the
   dashboard's HIGH button writes (full writing support for the current
   lesson) and says "Writing support raised for the current lesson"
   (`attention-queue.js` `handleAction`, case `add-scaffolding`).
