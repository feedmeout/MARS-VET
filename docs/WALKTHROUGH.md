# The teachers' evaluation session, replayed

The evaluation with teachers ran on a hub prepared for each teacher: a Tourism
class in week 4 with a session already running, four teams at work in it
(simulated devices), eight sample students to place in a class of their own,
and one team's finished report to look at. The teachers then did six short
tasks. The walkthrough sets the same hub up in the demonstration environment,
on sample data in the browser, so the session can be shown again: to
examiners, reviewers or a new colleague. Nothing it does reaches the real
platform.

## Starting it

- From the platform: Hub → **Admin** → **Research programme**, then **Replay
  the teachers' session** on the Teacher evaluation card (it opens a new tab).
- Directly: `https://ar-vet.web.app/teacher-evaluation`, then **Start the
  walkthrough**. Anyone can open the link; it signs nobody in. Hosting
  redirects it to `demo.html?walkthrough=teacher-evaluation` (`firebase.json`,
  `redirects`), and the page keeps that one address however it was reached.

The exit link at the bottom left ends it and empties the demo's storage.

## What the presenter sees

The hub opens as the teachers found it, signed in as "Demo Teacher", with a
dark guide bar along the bottom. The bar has ten steps:

1. the session as the teachers found it;
2. before the tasks, a learner station in Greek (**Open the learner
   station** opens week 4's first station in a new tab);
3. before the tasks, a team's finished report (**Show the report** opens
   the Demo class's Grading tab, where Team A's report for station 1 waits);
4. to 9. the six tasks, in the order the teachers did them: Task 1, Task 2,
   Task 4, Task 3, Task 5 and Task 6, each with the words the teacher was
   given and where to find it in the hub;
10. the end, with **Start again**.

At Task 4 the button **Make a team need attention** does what the
moderator's cue did in the evaluation. Team C stops moving, and within a
moment the rail shows "Team C · may be stuck" with **Send hint**
and "Team C · Recorder · no writing activity". **Let Team C carry on** undoes
it. Everything else is the hub itself: classes, teams, settings, sessions,
grading and print materials all work as they do for a teacher.

**Hide** shrinks the bar to one line. The step and the alert are kept with the
walkthrough, so a reload, or a second hub tab, carries on where the presenter
is.

## How it works

| Part | File |
|---|---|
| Entry page: builds the starting store, then opens the hub | `ar-app/demo.html` |
| The demo's own storage namespace | `ar-app/js/demo-storage.js` |
| The Firebase stand-in, with live listeners | `ar-app/js/demo-mode.js` |
| The starting store, the simulated class, the alert and the guide | `ar-app/js/demo-walkthrough.js` |

**The documents are the evaluation's.** `demo-walkthrough.js` builds them in
the shapes the evaluation's scripts wrote: `scripts/px-fixtures.mjs` for the
class, students, teams, session and Team A's report, and `scripts/px-sim.mjs`
for what the teams write each minute and for the cue. Names and addresses are
demonstration ones ("Student A1", "Sim C2", `@example.org`). No slot,
participant code or real address appears.

**The class moves on.** Once a minute one teacher tab (the hub when one is
open) moves Teams A, B and D on, and Team C until the alert: hotspot taps,
draft lines, station moves and heartbeats, on the evaluation simulator's
schedule. A minute that comes late (a browser slows the timers of a tab in
the background) is a warm start, every signal fresh at once, so no team at
work reads as stalled. The teams wait while the session is not running;
starting a session for another class ends it, as in Task 3. Events older than
two hours leave the store.

**The listeners are live.** The stand-in's `onSnapshot` fires again whenever
a listener's result changes, after a write in the same tab or in another demo
tab. The rail and the classroom dashboard therefore follow the class as they
do on Firestore.

**The demo keeps to itself.** `demo-storage.js` gives every demonstration
tab a localStorage of its own: keys are stored under the prefix `demo-walk:`
(the open demo uses `demo-open:`, so the two never empty each other), and the
tab can neither see nor change a key without it. `js/boot-watchdog.js`, the
first script on every page, installs it, so even the scripts in a page's
head read the demo's keys. `storage` events are split the same way, and a
link that opens a platform page in a new tab keeps the new tab in the demo.
A presenter can run the walkthrough in a tab beside their own signed-in hub;
the real tab keeps every key it had, never sees the demo's session record,
and its clean-ups (a sign-out, "delete my data") cannot sweep the demo away.
A browser that will not let the property be replaced cannot keep the two
apart, so `demo.html` refuses to start there and asks for a private window
instead, and a walkthrough tab that finds itself without the namespace goes
back to `demo.html`.

## Tests

- `tests/unit/demo-walkthrough.test.mjs`:
  - compares the walkthrough's documents with the evaluation's builders,
    including Team A's report and its vocabulary figures;
  - runs the rail's real `evalTeamStuck` and `evalIdleWriter` over an hour of
    the class at work (no card), over the alert (both of Team C's cards, and
    only Team C's) and over "carry on" (none);
  - covers the ended session and the auto-lock.
- `tests/unit/demo-storage-isolation.test.mjs`: the namespace, the walk over
  keys, `clear()`, the relayed `storage` events, and the fallback.
- `tests/unit/demo-standin-live-listeners.test.mjs`:
  - repeat snapshots, with what changed;
  - document listeners, unsubscribing and another tab's write;
  - the brake on a page that writes on every snapshot of its own result.
- `tests/e2e/demo-walkthrough.spec.mjs`, the walkthrough in Chromium:
  - the start, beside a real session's keys;
  - the alert, the hint and "carry on";
  - the finished report and Start again.

When the evaluation's fixtures or the rail's thresholds change, the unit test
fails until the walkthrough follows.

## The open demo reuses the class

The open demo's "Enter as a teacher" on `demo.html` puts the same class at
work in the open demo's own namespace (`seedOpen`), beside its sample class
"Demo · HVAC & Refrigeration", so a reviewer without an account reaches the
live dashboard with four teams to watch: Demo · Tourism & Hospitality, the
Session tab, **Open live lesson**. The open demo names the class "Demo ·
Tourism & Hospitality" (`OPEN_CLASS_NAME`); the walkthrough keeps "Demo class
(Tourism)", the name the evaluation used, and opens its hub in research mode. There is no guide; a class whose session is
over starts again on the next entry. `tests/unit/demo-reviewer-reach.test.mjs`
pins it, with the dashboard the button opens (in the same tab, since 2 Dec 2026)
staying in the demo and the analytics dashboard's sample data.

Since the user test of 2 Dec 2026 the open demo's class tells a lesson's story
by itself (`tests/unit/demo-teacher-story.test.mjs`): the class is seeded
twelve minutes back and run to the visit, and Team C has done nothing for seven
minutes and never started its report (`stallOpen`), so the attention rail's
own evaluator raises its "may be stuck" card from the first check, the only
card (no draft, no writing card); help addressed to Team C after it stalled (a
hint, a nudge or more support, from the live dashboard or the rail) reaches it,
and it carries on half a minute later (`takeHelp`), which clears the card. The
class's sixteen members have student records, so the Teams tab counts them.
The DEMO bar at the top of the open demo's teacher pages offers **Restart the demo**
(`js/demo-mode.js`): the namespace is emptied (the visitor's language kept) and
seeded again as "Enter as a teacher" seeds it, and every open-demo tab reloads,
so a lesson the visitor ended comes back with its teams.
