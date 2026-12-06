# The owner's brief for this branch (1 Dec 2026)

Copied word for word from the owner's request. The reviewer (`.claude/agents/demo-reviewer.md`)
checks the work against this text. Verdicts are in `review/VERDICTS.md`.

---

Fix the MARS-VET demo (repo feedmeout/MARS-VET, live demo https://ar-vet.web.app/demo.html). First confirm that this repo is the code behind that demo. Work on a new branch. Deploy only to a Firebase Hosting preview channel, never to the live site, and give me the preview URL. Merge only after I approve.

GOAL
A demo I can show prospective Erasmus+ partners in an online call. A teacher or a student must be able to try it in one click, with sample data, no setup and no confusion.

SUPERVISION (do this before anything else)
- Set up a reviewer subagent that runs on Claude Fable 5.2 (model claude-fable-5-2) at max effort, as the Claude Code subagent docs describe (a project subagent in .claude/agents/). Give it read-only tools plus the browser testing tools. If Fable 5.2 is not available on this account, use claude-opus-5-5 at max and tell me.
- Use the reviewer at three points:
  (a) It reviews your plan against this brief before you change any code.
  (b) After each numbered item below, it reviews your diff and tests the screen in the preview.
  (c) Before you report to me, it checks that every item in this brief is either done or listed as an open question.
- Do not mark an item as done until the reviewer has confirmed it. My final report must show the reviewer's verdict for each item.
- Test every teacher and student screen in a real browser (Playwright or similar) at desktop width and at phone width (390 px). Save screenshots in the repo under /review, before and after.

WHAT TO FIX (as seen in the demo today)

1. Teams tab. The teacher has to move every logged-in student from "Unassigned" to a team, one dropdown at a time ("11 logged in · 1 assigned · 10 to place"). In the demo, sample students must arrive already placed in balanced teams. For real classes, add one-click team forming (e.g. "Form teams of 4") and selecting several students at once. Keep manual changes possible.

2. Settings tab. "Information", "Deliberation time before group decisions" and "Leaderboard scoring" are greyed out with "Set by the research condition above … Clear the research condition to change it here", so a teacher cannot try them. Research controls (research condition, Research ID such as "C00", condition labels such as "AR + Async") must not appear in the ordinary teacher view. Put them behind a research mode. In the demo, the teacher must be able to change these settings.

3. Scenario dropdown. Two six-week sequences (HVAC & Refrigeration, Tourism & Hospitality) are listed without headings, so "Week 1 … Week 6" appear twice with no sector. "Week 0 (training): The Ministry of Augmentation" has no group. The Library items use a different label pattern ("HVAC & Refrigeration — The Commissioning: New Cold-Room Installation"). The highlighted option did not match the value shown in the field. Fix:
   - Group the options (Training, HVAC & Refrigeration, Tourism & Hospitality, Library).
   - Use one label pattern ("Week N · Title").
   - Show the class's own sector first.
   - Make the value shown in the field always match the selection.

4. Class names. "Demo Class" (W1) next to "Demo class (Touri…" (W4, truncated), with the header "Demo Class — Week 1". Use one pattern with the sector always visible and never truncated (e.g. "Demo · HVAC & Refrigeration"), the same capitals everywhere and the same week badge style everywhere.

5. Student view, the worst problem. A student who picks Narrator sees all four torn report pieces, all four perspectives and every role's task list on one page. The class is set to "Role-divided information", so this is a bug. It also breaks the jigsaw design, since nobody needs their teammates any more, and it overloads the student. Fix:
   - Each student sees only their own report piece, perspective and tasks. Teammates' pieces appear only as the team shares them in the app.
   - Remove the contradiction between "everyone gets the same brief" and "Each role has its OWN report piece".
   - Stop using "Narrator" both as a role and as a section heading.
   - Match the information labels (Navigation, Context, Documentation, Quality Info) to the role names (Navigator, Narrator, Recorder, Critic).
   - Make the vocabulary list collapsible.
   - Keep the station page short enough to work on a phone.

6. Dyad option ("Narrator – Dyad"). Explain how it works now and propose whether to keep or drop it. Do not remove it without asking me, because it may be part of the study design.

7. Go through every teacher and student screen of the demo for the same kind of problems: manual repetition, locked or unexplained controls, inconsistent names, text overload, labels that contradict each other. Fix the obvious ones and list the design questions for me.

KEEP
- The demo runs on sample data in the browser and saves nothing.
- Do not touch the research data, conditions or logging of real classes, beyond hiding them from the ordinary teacher view.
- Do not touch the live site, other repos or any account settings.

REPORT
- The preview URL.
- What changed, one line per item, each with the reviewer's verdict.
- The before and after screenshots in /review.
- The open questions.

Ask me only before irreversible or bulk steps.
