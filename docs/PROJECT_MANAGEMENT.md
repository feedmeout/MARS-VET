# Project management

The research programme's calendar: when each study collects data, and the
days kept free of it. Planned dates are bookings, not records. When a study
runs, its actual first and last days go into **Arrange studies** on the hub
([RESEARCH_ARCHIVE.md](RESEARCH_ARCHIVE.md)), and its card then reads Under
way and Completed by those days.

Checked on 26 October 2026 against the Ministry of Education's school calendar
for 2026–27 and the public holidays of 2027. Check again once the election
date is set (below).

## The studies

| Study | Name | Paper | Status | Data collection |
|---|---|---|---|---|
| 1 | Teacher evaluation | PX | Completed | 5–23 Oct 2026, as the study's manifest dates it |
| 2 | Formative evaluation (experts and learners) | P3 | Planned | 11 Jan – 12 Feb 2027 |
| 3 | Classroom evaluation 1 | P4 | Planned | 1 Mar – 22 Apr 2027, reserve week 11–14 May 2027 |
| 4 | Classroom evaluation 2 | P5 | Planned | 1 Mar – 22 Apr 2027, reserve week 11–14 May 2027 |

Studies 3 and 4 are one data collection, reported in two papers. The hub's
cards show the planned days from `planned` in `PROGRAMME`
(`ar-app/js/research-archive.js`), and
`tests/unit/research-archive-view.test.mjs` fails when the table above and
`PROGRAMME` disagree, so change both together.

## Study 2: Formative evaluation (experts and learners)

| Dates (2027) | What |
|---|---|
| Mon 11 – Fri 22 Jan | Expert review |
| Mon 25 – Fri 29 Jan | Changes from the expert review; no data collection |
| Mon 1 – Fri 12 Feb | Learner sessions |
| Mon 15 – Fri 26 Feb | Changes from the learner sessions; no data collection. The platform is frozen for the classroom study at the end of the week. |

No holiday falls inside: the Christmas break ends on Thursday 7 January
(schools reopen on Friday 8 January), and 30 January (Three Hierarchs) is a
Saturday in 2027.

## Studies 3 and 4: Classroom evaluations 1 and 2

The sessions follow `ar-app/js/research-config.js`: a training session (week
0), then six intervention weeks of one 45-minute session each, with high
scaffolding in weeks 1 to 3 and low in weeks 4 to 6, between a pre-test and a
post-test. Each class holds the session in its own lesson that week. A class
whose lesson falls on a day off moves the session to another day of the same
week, or to the reserve week.

| Week | Dates (2027) | Session | Off |
|---|---|---|---|
| 0 | Mon 1 – Fri 5 Mar | Pre-test; training (Ministry of Augmentation) | |
| 1 | Mon 8 – Fri 12 Mar | Routine Check | |
| 2 | Tue 16 – Fri 19 Mar | Frozen Evidence | Mon 15 Mar, Clean Monday |
| 3 | Mon 22, Tue 23 or Fri 26 Mar | Three Sides | Wed 24 Mar, school celebrations; Thu 25 Mar, Independence Day |
| 4 | Mon 29 Mar – Fri 2 Apr | The Handover | |
| 5 | Mon 5 – Fri 9 Apr | The Ripple | |
| 6 | Mon 12 – Fri 16 Apr | The Confluence | |
| Post | Mon 19 – Thu 22 Apr | Post-test | Fri 23 Apr, kept free for a possible election on 25 April |
| | Mon 26 Apr – Mon 10 May | No data collection | Easter break |
| Reserve | Tue 11 – Fri 14 May | Only for a session lost to a closure, a strike or an absence | |

## Days off, January to June 2027

| Date | Why |
|---|---|
| Fri 1 Jan | New Year's Day |
| Wed 6 Jan | Epiphany |
| Until Thu 7 Jan | Christmas break; schools reopen on Fri 8 Jan |
| Sat 30 Jan | Three Hierarchs, a school holiday |
| Mon 15 Mar | Clean Monday |
| Wed 24 Mar | School celebrations for 25 March |
| Thu 25 Mar | Independence Day |
| Mon 26 Apr – Mon 10 May | Easter break: Good Friday 30 Apr, Easter Sunday 2 May, Easter Monday 3 May, and May Day moved from Holy Saturday to Tue 4 May |
| Mon 21 Jun | Whit Monday |

Two more to settle with each school:

- **The election.** The parliamentary election is due in spring 2027, by July
  at the latest, and 25 April and 9 May are the dates under discussion. Schools
  that serve as polling stations close on the Friday before and the Monday
  after. The plan keeps both weekends clear; once the date is set, check the
  Friday and the Monday around it, and around a second vote if one is needed
  (in 2023 it came five weeks after the first).
- **The patron saint's day** of the school's town, a local school holiday.
