# Item 7: the student path, role by role

Method: a Playwright driver (`review/walk-student.mjs`) in Chrome on the local build, each role at
1280 x 800 and at 390 x 844. It starts at `demo.html`, presses "Try as a student", picks the
role on Team Setup, opens the first scenario card (the training mission "The Ministry of
Augmentation", two stations) and takes, on every screen, the action a visitor would, until
"Scenario Complete" or a dead end. Every step is logged with what the screen showed.

## Before the fix (build 5e08198)

| Role | Width | Reached "Scenario Complete" | Time | What the visitor had to find on their own |
|---|---|---|---|---|
| Navigator | 1280 | yes | 2 min 20 s | "No Recorder in your team? Write the response yourself." |
| Navigator | 390 | yes | 2 min 20 s | the same link, below the writing supports |
| Narrator | 1280 | yes | 2 min 20 s | the takeover link |
| Narrator | 390 | yes | 2 min 19 s | the same link, below the writing supports |
| Recorder | 1280 | yes | 2 min 17 s | nothing |
| Recorder | 390 | yes | 2 min 17 s | nothing |
| Critic | 1280 | yes | 2 min 20 s | the takeover link |
| Critic | 390 | yes | 2 min 20 s | the takeover link, below the writing supports |

The driver found the takeover link because it looks for it. A visitor has no reason to: the demo's
three teammates are simulated, they share their pieces but never type, so for three of the four
roles the report waits for a Recorder who never comes. On a phone the link was 2,140 px down the
writing page when it opened; the screen is 844 px tall, so it sat about one and a half screens below
its bottom edge.

## The path, step by step

1. **Team Setup.** The first-run tour opens (skippable). The demo has passed the research consent
   form itself and says so ("Demo: in a real class, students first agree to the research consent
   form. Nothing here is saved."). Team Demo is already set: no team-size question, all four roles
   free. "Members: 1/4". Pick a role, "Start Learning Experience".
2. **Scenario list.** "Demo: every week is open"; the training mission is first.
3. **Station 1, The Calibration Office.** The student's own role card only ("Only you can see your
   briefing"). "Mark shared with my team". The three simulated teammates share at about 15, 30 and
   45 s, and the Story Timeline reaches 4/4. "Next →" stays disabled: "Finish the current
   location's writing task to move on."
4. **Writing task, Report 1 of 2** (a timer of 30 seconds a blank, at least five minutes). The Recorder types. For the other three
   roles the form is read-only under "The Recorder writes your team's response … you just can't
   edit it", and the takeover link sits below the word bank, sentence starters, worked example and
   hints.
5. **Review before sending.** "Used 0 vocabulary words · Only 1 of 4 role seats filled · Length
   below recommended (optional)". "Submit response".
6. **"Response sent · your team can still undo"** counts down 30 s. The feedback and its
   "Continue →" are on the page at once, but below the Submit button and off-screen; on a phone the
   undo strip covered the button (fixed in review round 3: the feedback now scrolls into view).
7. **Station 2, The Licensing Counter**, and Report 2 of 2: the same, except that station 2
   opened with station 1's sharing state (P6 below).
8. **Scenario Complete.** "2 locations · 2 minutes · 8 vocabulary words", the student's own role
   card, the route, "Great work, Team Demo!".

No console errors in any run.

## Blockers and confusions found

| # | Where | What | Fixed or question |
|---|---|---|---|
| P1 | Writing task, Navigator, Narrator, Critic | Blocker in the demo: nobody writes the report, and the only way on is a small link below the writing supports, off-screen on a phone | Fixed: a demo note under the progress strip says the teammates are simulated and do not type, with a "Write it yourself" button |
| P2 | Review before sending | "Only 1 of 4 role seats filled" while three simulated teammates shared their pieces | Fixed: the open demo counts its simulated seats |
| P3 | Team Setup | "Members: 1/4" with no word about the teammates whose shares arrive later | Fixed: "· 3 more are simulated in this demo" |
| P4 | After sending | The feedback and "Continue →" appeared off-screen, under the undo strip on a phone | Fixed (review round 3): the feedback scrolls into view, every class (display only); the 30 s undo window itself is unchanged |
| P5 | Scenario Complete | The team card lists only the visitor | Question: the simulated teammates are not team members; show them in the demo? |
| P6 | Station 2 (every station after the first) | Reached through "Continue →" after a report, the station kept the previous station's sharing state until the next page load (a reload, or the return from AR View, re-creates it at the right station): the Story Timeline at 4/4 with "Full Story Assembled!", "✓ Shared!" if the student had shared at the previous station, the role card's Read tab with the previous station's perspective; and a share made then was recorded with the previous station's number. The way on after a report (`proceedAfterWriting`, app.js) does not move the narrative engine (`RashomonNarrative.advanceLocation`) to the new station; Next and Previous do (`navigateLocation`) | Fixed in the open demo (the engine moves, the old timeline goes). **Real classes in the AR + Asymmetric arm have the same fault** and were not changed, because the fix changes what that arm records: owner decision (see the report) |
| P7 | A second role at the same station | Switching role after the simulated teammates had shared left the old role's piece unshared for good (their timers ran once per station per page) | Fixed (review round 3): the timers start again for the new set of roles |
| P8 | Team Setup | The first-run tour started by itself and could take a visitor's click on Start | Fixed (review round 3, open demo): it waits for "Show tutorial again" |

## After the fix (build 817d1c9; the one commit after it changes only the teacher's live feed)

| Role | Width | Reached "Scenario Complete" | Time | What the visitor had to find on their own |
|---|---|---|---|---|
| Navigator | 1280 | yes | 2 min 10 s | nothing: "Write it yourself" in the demo note at the top (y = 239 px of 800) |
| Navigator | 390 | yes | 2 min 10 s | nothing: the demo note's button at y = 317 px of 844 (the old link sits at 2,140 px) |
| Narrator | 1280 | yes | 2 min 9 s | nothing (the demo note) |
| Narrator | 390 | yes | 2 min 10 s | nothing (the demo note) |
| Recorder | 1280 | yes | 2 min 8 s | nothing (the Recorder writes; no note) |
| Recorder | 390 | yes | 2 min 8 s | nothing (no note) |
| Critic | 1280 | yes | 2 min 9 s | nothing (the demo note) |
| Critic | 390 | yes | 2 min 10 s | nothing (the demo note) |

On build f5ded85 the same walks took about 3 min 8 s each: the first-run tour then started by
itself on Team Setup (P8) and the driver had to close it. Station 2 starts with its own sharing
state: the visitor shares there too and the simulated teammates follow, as at station 1. In every
run Team Setup read "Members: 1/4 · 3 more are simulated in this demo", the review before sending
read "All 4 role seats filled", and after each of the two reports "Continue →" was in view above
the "Response sent · undo" strip (at 390 px: Continue at 509-559, the strip at 720-792; at 1280:
499-551 and 719-780). No console errors. Logs and three screenshots per run:
`review/after/student-path/<role>-<width>/`.

The driver does not open AR View. The reviewer did, at both widths and for several roles, with
round trips before and after sharing, and every path still reached "Scenario Complete". Also
checked by hand in Chrome (review round 2): an AR View round trip before sharing leaves the
visitor's share to make (B5.1), and a second role at the same station finds one share button, its
own piece unshared and the Story Timeline in sight at 3/4 (B5.2).
