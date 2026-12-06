# PX study day — one-page card

> **Retired, 24 October 2026.** The `ar-vet-px` project the card is for went
> live on 23 October 2026 and was deleted at the owner's request on 24
> October, so nothing below runs any more. The PX records, which the study's
> manifest dates 5 to 23 October 2026, are in MARS-VET's research archive
> (`researchArchive/PX` in `ar-vet`; see [RESEARCH_ARCHIVE.md](../RESEARCH_ARCHIVE.md)).
> Kept as the record of how the sandbox worked.

The short form of `PX_RUNBOOK.md` for running sessions. The one-time setup
is done: `ar-vet-px` exists, the site is deployed and the 25 slots are
provisioned. Each participant gets a slot of their own, **PX02 to PX23**, in
order, used once and never reused, so no reset is needed between people.
PX24 is yours for the orientation; PX01 (used for testing) and PX25 are
spares. If the slots run out (the pilot uses some too), window 2:
`node scripts\px-provision.mjs --count 30` adds PX26 to PX30 and leaves the
others untouched.

## Every black window starts with the same three lines

```cmd
cd /d D:\AR\MARS-VET
set FIREBASE_PROJECT_ID=ar-vet-px
set GOOGLE_APPLICATION_CREDENTIALS=%USERPROFILE%\keys\ar-vet-px-key.json
```

Keep two windows open: **window 1** runs the class simulator, **window 2**
is for everything else.

## Once at the start of each study day

In window 2, refresh your orientation slot, then sign in to it on your own
screen:

```cmd
node scripts\px-sim.mjs restart --account PX24
findstr /b "PX24," "%USERPROFILE%\.px-sandbox\px-accounts.csv"
start msedge --user-data-dir="%TEMP%\px24-profile" --no-first-run --lang=en-US "https://ar-vet-px.web.app/teacher-login.html"
```

The password is the 4th item of the `findstr` line.

In the hub, switch **Research mode** on (Help, under "Your first lesson in 5
steps"; or a class's Settings tab, the last of its tabs). From 2 Dec 2026 the study controls (condition, research ID, the
print tabs' condition names) show only in research mode.

Labels the tasks touch that read differently from the study's (2 Dec 2026,
in both views; `PX_TASK_MAP.md` has each): the New class dialog's "Subject"
(was "Subject / Track"); "Discussion time before a team decision" (was
"Deliberation time before group decisions", T5); Print Materials' "Week 4 ·
The Season Handover: Summer to Winter Transition" under "Tourism &
Hospitality" (T6), whose three print buttons appear once a scenario is
chosen; and on the Grading card of the orientation the student's name and
"Station: 1". A class opens on its Teams tab (Session while its lesson runs);
"Needs attention" shows only while a lesson runs, folded to a button beside a
class whose lesson is not running.

## For each participant (here PX07; use the next unused slot)

1. **Start the class**, in window 1, before the participant signs in:
   `node scripts\px-sim.mjs run --account PX07`
   (it prints `running for PX07` and a line a minute; leave it alone).
2. **Sign the participant in**, in window 2:
   ```cmd
   findstr /b "PX07," "%USERPROFILE%\.px-sandbox\px-accounts.csv"
   start msedge --user-data-dir="%TEMP%\px07-profile" --no-first-run --lang=en-US "https://ar-vet-px.web.app/teacher-login.html"
   ```
   Type `px07@example.org` and the password yourself; the hub opens on
   "My Classes" with "Demo class (Tourism)" and "PX Teacher 07".
3. **Orientation** (runbook, "Orientation (before the tasks)"):
   - the learner station in Greek, in its own browser:
     `start msedge --user-data-dir="%TEMP%\px-student-profile" --no-first-run "https://ar-vet-px.web.app/student-login.html"`
     → "ΕΛ" (top right) → "Συνέχεια ως Επισκέπτης" (twice, then confirm) →
     "Τουρισμός & Φιλοξενία", any role → "Ξεκίνα" → the
     week-1 scenario's station; then the week-4 station at
     `https://ar-vet-px.web.app/scene-viewer.html?scenario=tourism-04&location=0&role=navigator`.
     Do not press "Απόφαση". Close that window.
   - the completed station, on **your PX24 screen**: "Demo class (Tourism)"
     → "Grading" → the "Team A" card. Do not press "Grade team report".
4. **The tasks, in the protocol order** (`PX_TASK_MAP.md` has the screens and
   near-misses for each):

   | Task | Read to the participant | Success |
   |---|---|---|
   | T1 | Create a new class for the Tourism specialisation and form two teams of four from the demo students. | Two teams of four, Tourism track |
   | T2 | Move the class to week 4 and switch it to shared information, so that every student sees the whole scenario. | Week 4, Shared information, "Research condition" still "Not assigned" |
   | T4 | Open the demo session that is already running. When the dashboard shows that a team needs attention, say which team it is and send that team a hint. | Names Team C and presses "Send hint" (a nudge is partial) |
   | T3 | Start a session for this class. | ACTIVE, after "End it and start" |
   | T5 | Shorten the waiting time before a group decision from 30 to 20 seconds for your class. | "20 seconds" |
   | T6 | Some students have no phone. Produce the printable station kit for the Tourism scenario. | The print window opens |

   **At T4**, once the participant has the Demo class open, in window 2:
   `node scripts\px-sim.mjs cue --account PX07`. Within about 30 seconds
   Team C's cards appear on the right; nobody reloads the page. When the hint
   is sent, window 1 prints `[Team C device] hint received: …`.
5. **After the participant**, in window 2:
   ```cmd
   node scripts\px-sim.mjs stop --account PX07
   ```
   The participant clicks "Logout". Close the participant's Edge window (the
   learner-station window is already closed), then:
   ```cmd
   rmdir /s /q "%TEMP%\px07-profile"
   rmdir /s /q "%TEMP%\px-student-profile"
   ```

## After the last session (after 15 Nov)

The runbook's "After the study": `px-teardown` (preview, then `--confirm`),
delete `%USERPROFILE%\.px-sandbox\px-accounts.csv` and
`%USERPROFILE%\keys\ar-vet-px-key.json`, then delete the `ar-vet-px`
project in the Firebase console.

## Rehearsed

On 23 Oct 2026: the orientation and all six tasks, in both task orders,
passed end to end on the local emulators (`npm run test:px`), and on the
live `ar-vet-px.web.app` as PX01 the orientation, T1, T2, T3, T5 (including
a student device running a 20-second window), T6 and the optional T7 passed;
T4's cue needs the project key, which stays on the facilitator's PC, so
T4 was rehearsed on the emulators only.
