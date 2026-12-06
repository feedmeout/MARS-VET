# Item 6: the dyad option (teams of two)

## Where it shows

"Narrator – Dyad" is not a label in the code. What a student sees is:

- **Team size question.** The first student of a team (the captain) picks a size on Team Setup:
  "2 Students (Dyad): one student is Navigator + Narrator, the other Recorder + Critic",
  "3 Students: one student is Navigator + Narrator, the others Recorder and Critic; the pair moves
  to another student each week", or "4 Students (Standard)".
- **Role picker suffixes.** In a team of two or three, the Navigator and Narrator options read
  "— together with the Narrator role" / "— together with the Navigator role"; in a team of two the
  Recorder option reads "— together with the Critic role" and the Critic option is greyed out with
  "— held with the Recorder in a team of 2".

The size question as a student sees it: `review/before/phone/25-student-team-size.jpg`.

## How it works today

- Seats (js/team-composition.js `seatsFor`): team of 4 = four single roles; team of 3 =
  Navigator + Narrator, Recorder, Critic; team of 2 = Navigator + Narrator, Recorder + Critic.
  All four roles operate in every team.
- A student on a paired seat gets both roles' briefing ("Secret Info (Combined Role)", header
  "Navigator + Narrator", "Small team — you hold both roles for the session"), both roles' AR
  hotspots, and the Recorder's writing rights if the seat includes the Recorder.
- Weekly rotation (js/role-rotation.js) moves the pair to another student each week.
- Gates (decision hold, consensus quorum, "waiting for" messages, the Story Timeline) are sized for
  the students present or assigned, whichever is larger (js/team-size.js `forGating`).
- Analytics record the role the student picked; the paired role is worked out from the team size.
- The study design allows teams of 2, 3 or 4 in every arm (`TeamManager.getAllowedSizes`), so a
  class with absences still runs every scenario.

## A bug found on the way

The Critic option is greyed out with "held with the Recorder in a team of 2" whenever the team
counts fewer than three students. The count is the larger of the students who joined and the
students on the team's roster (js/team-size.js `forGating`; `usesStandaloneCritic` is
`forGating >= 3`). So a team the teacher filled with three or four students shows the Critic to its
first student; the label is wrong only for a team of four with fewer than three students on its
roster, such as the first student of a team formed on the students' side, or a team the teacher
has not filled yet. There, a lone student cannot pick Critic. In the demo this is avoided by giving
the visitor's team three sample teammates on its roster (item 1). Fixing the rule itself for real
classes would change who may pick Critic, so it is listed as an open question rather than changed.

## Proposal: keep it

Keep the dyad and triad options. Small teams are normal in vocational classes (absences, odd class
sizes), the study design counts on them in every arm, and the seats, rotation, briefing, gates and
analytics all depend on them. Dropping the option would leave a class of 9 or 10 students with
nowhere to put the last one or two.

What changes in this branch:
- Demo: the visitor never sees the size question (the demo team is already set up as a team of
  four), so the option does not distract in a partner call. Checked on 2 Dec at 390 px and at
  desktop width: Team Setup shows no size question, and all four roles can be picked.
- Nothing changes for real classes. Plain-language labels for the size options ("2 students: each
  holds two roles", "3 students: one student holds two roles", "4 students: one role each") are
  proposed as an open question, because the wording reaches research classes.
