# Map card and place list: evidence

iPhone 17 Pro Simulator (iOS 26.3), Expo Go, the live map read from the
Convex deployment. Nothing was written to it: no +1, no new report.

## iOS Simulator

- `ios-01-list-selected-default.jpg`: list mode at the default text size,
  with "Graffiti" opened. The selected row has a raised background, a
  3 pt yellow bar on its left edge and a check mark, so the selection no
  longer depends on colour alone. The card is open below the list.
- `ios-02-card-from-list-ax5.jpg`: the same flow at AX5. The card fills
  the space under the summary, as it did before this change.

Close was then tapped at both sizes: the card closed and the row lost its
selected look.

## What a screenshot can't show

- **The open card following its place.** That only happens when a new
  report lands near the open place, which would mean writing to the live
  map. It is covered by `mobile/scripts/map.test.mjs` instead. That test
  regroups random maps of reports with a copy of the server's grouping,
  adds new reports, and checks that every open place is found in the
  cluster that now holds its report. A guard checks that the server still
  groups that way.
- **The VoiceOver escape gesture.** VoiceOver can't run on the Simulator,
  so `onAccessibilityEscape` is covered by a source guard only.

## TalkBack

TALKBACK_RESULT
