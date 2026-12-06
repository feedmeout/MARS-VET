# Shares at stations 2+ before the "Continue" fix

For the analysis of the AR + Asymmetric arm's sharing data (`rashomon_sharing` events).

## The fault

After a station's report, "Continue →" (`proceedAfterWriting`, `ar-app/app.js`) opened the next
station without moving the narrative engine there (`RashomonNarrative.advanceLocation`); Next and
Previous did. Until the next page load (a reload, or the return from AR View, which re-creates the
engine at the right station), the new station kept the previous one's sharing state:

- a share made there was logged with the **previous station's number** (`location_index`), with a
  `sharing_order` and `story_completeness` that continued the previous station's count;
- a role that had shared at the previous station showed "✓ Shared!" and logged **no row** at the
  new station if pressed again (the per-station guard took it for a repeat);
- the Story Timeline showed the previous station's pieces ("Full Story Assembled!").

Only the AR + Asymmetric arm keeps this table (`RashomonNarrative` is active only there). The open
demo was fixed first (PR #1041, live 2 Dec 2026); its data is not saved.

## The date

The fix for real classes is pull request
[#1045](https://github.com/feedmeout/AR_STORYTELLING/pull/1045) (decision 1 of
`review/REPORT.md`). It goes live on the day the pull request is merged: merging deploys the live
site within minutes, and `https://ar-vet.web.app/version.json` then names the merge commit. Take
the merge time shown on the pull request as the cut-off.

## Treating the data

For `rashomon_sharing` rows from before the cut-off, at stations 2 and later:

- A row whose `location_index` is a station whose team report (`writing_submission`) had already
  been submitted before the row's `sharing_timestamp` was most likely made at the next station.
- A missing row at station 2+ for a role that shared at the station before may be a share the
  fault swallowed, not a role that did not share.
- Rows logged after a reload or an AR View return at the same station are correct.
- Station 1 of every scenario, and every row after the cut-off, are not affected.
