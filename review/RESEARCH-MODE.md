# Research mode (item 2)

The ordinary teacher view no longer shows the study's controls. They sit behind one switch,
**Research mode**, for the MARS-VET research team.

## Where the switch is

- At the bottom of a class's **Settings** tab (the last tab since 2 Dec 2026), and in **Help**
  under "Your first lesson in 5 steps" (so a teacher with no class yet can reach it). The two
  switches move together.
- It turns on by itself for a teacher with a class in a research arm (decision 8, from the
  follow-up of 2 Dec): when the hub has the class pins after sign-in, and when a pin arrives later.
  It is then stored, so the next load paints in research mode at once. Teachers without an armed
  class keep the switch.
- It is kept per browser (`localStorage['mvet-research-mode']`, value `'1'`). A student's
  sign-out on a shared classroom device keeps it (the sweep's PRESERVE list); the demo's clean-up
  removes it.
- The hub, the analytics dashboard inside it and the live dashboard read it before they paint; an
  open dashboard follows the switch at once, in the hub or in a tab of its own.

## What it shows (hidden in the ordinary view)

- Settings: the **Research condition** row; the fixed rows' study notes ("Set by the research
  condition above …"). In the ordinary view a fixed row says "Fixed because this class is part of a
  research study. Research mode shows the study settings."
- The class header's **Research ID** (C##).
- New class dialog: the condition block and its locked note.
- Teams tab: the condition picker of "+ Add Teams" and the condition chips on the team cards.
- Help: "Research Conditions".
- Print Materials: the condition names of the two tabs ("QR Codes (AR Condition)", "Physical Cards
  (Control Condition)" become "QR codes for the app", "Printed station kits (no app)"), the
  "Mechanism" label (shown as "Information") and the print window's "(Paper Conditions)".
- The analytics dashboard's **Research Export** and the live dashboard's research export link.
- Analytics > **Data Collection**, and Print Materials' "Paper micro-survey" line (decision 9).
- The live dashboard feed's "Condition: …" lines.
- The research wording in a few help texts and confirmations (CEFR level, Delete class).

## What it never changes

The markup and logic of these controls are unchanged; research mode only shows or hides them
(`.mv-research-only` / `.mv-ordinary-only`, CSS on a body class). Arms, pins, research IDs, logging,
exports and `firestore.rules` behave exactly as before, with research mode on or off. A hidden
control never supplies a value: outside research mode the Teams-tab picker gives no condition and
the New class dialog sends none; a class's own pin still decides its teams' arm.

## In the demo

- The open demo (`demo.html`, "Try as a teacher") runs in the ordinary view and carries no research
  arm, so Information, Deliberation time and Leaderboard scoring can be changed.
- The teachers' evaluation walkthrough (`demo.html?walkthrough=teacher-evaluation`) opens in
  research mode, in its own storage, as the evaluation saw it.

## Decided

`review/REPORT.md`, decisions 3, 8 and 9: PX sessions run in research mode (the PX slots have no
armed class, so the study day card switches it on); research mode turns on by itself for a teacher
with an armed class; Data Collection and the micro-survey line sit behind it.
