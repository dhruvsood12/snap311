# Map card and place list: evidence

The app ran in Expo Go against the live map on the Convex deployment.
Nothing was written to it: no +1 and no new report.

## iOS Simulator

iPhone 17 Pro, iOS 26.3.

- `ios-01-list-selected-default.jpg`: list mode at the default text size,
  with "Graffiti" open. The selected row has a 3 pt yellow bar on its left
  edge and a yellow check mark, so the selection doesn't depend on colour
  alone. The card is open below the list.
- `ios-02-card-from-list-ax5.jpg`: the same flow at AX5. The card fills
  the space under the summary, as it did before this change.

Close was tapped at both sizes. The card closed, the row lost its bar and
check, and no error screen appeared.

Tapping a map pin in the Simulator doesn't open a card, either on this
branch or on main (f400174, checked the same way). Simulated taps don't
seem to reach MapKit's pins. The pin path was checked with TalkBack
instead, in the Dec 4 pass (`talkback-2026-12-04/talkback-pass.md`, #67).

## TalkBack, Android

- **Device:** the fixline_talkback emulator, Android API 36, TalkBack
  16.0.0.738667889.
- **App:** Expo Go running this branch.
- **Speech:** read from TalkBack's VERBOSE log. Lines below are its
  `Speaking fragment` text, the text it sent to text-to-speech.
- **Gestures:** real TalkBack touch and double-tap, sent as emulator
  touchscreen events. On API 36 a double-tap only registered with a 30 ms
  hold and a 60 ms gap.

| Step | Heard, in order | Result |
| --- | --- | --- |
| Touch the "Graffiti" row | "Graffiti, 1 report, near 500 Castro St, Public Works", "Button", "Double-tap to activate" | focus on the row |
| Double-tap it | "SF Public Works" | card opens, focus on its title |
| Touch the row while the card is open | "selected. Graffiti, 1 report, near 500 Castro St, Public Works" | the row reads as selected |
| Touch Close | "Close", "Button" | |
| Double-tap Close | "Graffiti, 1 report, near 500 Castro St, Public Works" (completed), then "Button", "Double-tap to activate" | card closes, focus is back on the row it was opened from |

Between Close and the row, TalkBack also started "San Francisco". Close
disappeared, so TalkBack moved its own focus to the heading. The app's
focus request reached the row 35 ms later and cut that off. The row's
announcement finished: TalkBack reported its utterance completed.

The table above was recorded at 0c3b15f. After the second review moved Close's focus code into `focusBack`, the Close step was run again at 86a7f42. Close is followed by "Graffiti, 1 report, near 500 Castro St, Public Works", spoken twice: the first from TalkBack's focus event and cut short by the second, which completed. Then come "Button" and "Double-tap to activate". "San Francisco" was not started this time. On iOS at 86a7f42, tapping the open place's row again kept the card open, and Close closed it.

`android-03-row-selected-talkback.jpg` shows the card open. TalkBack's
green focus box is on the selected row, which has the bar and the check.

This run also caught a crash before the PR opened. Close handed its press
event to closeCard, and Android's announce threw "Expected argument 0 …
to be a string, but got an object". closeCard now takes no arguments, and
a source guard requires that.

Afterwards: TalkBack was turned off, its log level set back to ERROR, the
port reverse removed, and the emulator shut down.

## What a screenshot can't show

- **The open card following its place.** That only happens when a new
  report lands near the open place, and adding one would mean writing to
  the live map. `mobile/scripts/map.test.mjs` covers it instead:
  - It regroups random maps of reports with a copy of the server's
    grouping and adds new reports. It checks that every open place is
    found in the cluster that now holds its report.
  - It covers two more cases: a place regrouped while the clusters were
    briefly missing, and opening B while A's card is open.
  - A guard compares the server's `clusters` query and distance formula
    with the client's.
- **The VoiceOver escape gesture.** VoiceOver can't run in the Simulator,
  and `onAccessibilityEscape` is iOS-only. A source guard covers it.
