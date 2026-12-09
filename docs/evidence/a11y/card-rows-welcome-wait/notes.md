# Card rows, the welcome on first open, the live map waiting note and the data copy (PR 2)

Checked on 2026-12-09 with Expo Go on the Simulator (iPhone 17 Pro, iOS 26.3), at 83a0e1d (main 51c1b05 merged in). `ios-11` was retaken at 5196619 for the new offline text. Metro ran with the mock API. For `ios-10` to `ios-13`, the live map address pointed at a host that does not resolve, so nothing could be read from or written to the live map.

Nothing was tapped that files or writes for real: no +1, no "Same issue · add mine", no sf311.org. "Write my report" and "Add to map" were tapped once each, in mock mode, with the live map unreachable.

## The welcome on first open (review item 10)

Before, the tabs mounted first and then pushed the welcome, so a screen reader could start on Report behind it. Now the tabs layout renders a redirect to the welcome instead of the tabs when the welcome should show.

To get a first open, the welcome flag's file name was changed in `welcomeStore.ts` for the run and changed back before any commit.

- `ios-01-first-open-welcome-only.jpg`: first open. Only the welcome ("1 of 3", Skip), with no tab bar behind it.
- `ios-03-get-started-lands-on-report.jpg`: Get started on card 3 lands on Report.
- `ios-04-deeplink-skip-lands-on-report.jpg`: a cold start straight into the welcome route (a deep link), then Skip. It lands on Report and the welcome does not show a second time. The end screen is the same as `ios-03`, and the two files are byte-identical.
  - Before 08d4690 this showed the welcome twice. The welcome now marks itself as opened when it mounts, so the tabs layout behind it doesn't redirect to it again.
- `ios-06-from-about-close.jpg`, `ios-07-close-back-to-about.jpg`: "How Fixline works" in About opens the welcome with Close, and Close returns to About.
- With the welcome as the first screen, closing it on first open slid the tabs in like a push. In fff9b9c the tabs screen fades in instead, as the welcome did before. A screenshot can't show an animation, and this wasn't recorded.

## What happens to the photo, the location and the note (gate 11)

Civic approved the copy. Card 3 is now two paragraphs.

- `ios-02-card3-new-copy.jpg`: card 3 at the default text size.
- `ios-08-card3-ax5-top.jpg`, `ios-09-card3-ax5-end.jpg`: card 3 at AX5 ("accessibility-extra-extra-extra-large"), top and end. The body scrolls, and Back and Done stay on screen.
- `ios-05-about-photo-line.jpg`: About, "What it does not do". The photo line says the same as card 3.

## The live map can't be reached (gate 4, 5 and 8)

- `ios-10-map-connecting.jpg`: the Map tab right after opening: "Connecting to the live map…".
- `ios-11-map-offline-after-8s.jpg`: after 8 s without data, the map shows "Can't reach the live map", at 5196619. The body now reads "The map loads by itself once it can connect. If you're offline, check your internet connection." The map now goes offline after 8 s even on an open socket, so the old "Check your internet connection" could be wrong on a slow link. Civic approved the new text, and it is also what gets spoken.
- `ios-12-add-saving-2s.jpg`: Add to map, about 2 s after the tap. The app had never connected, so the 1.5 s grace does not apply: the button shows a spinner and there is no note yet.
- `ios-13-add-waiting-note-after-8s.jpg`: about 9 s after the tap, the note shows under the button: "Can't reach the live map yet. Keep Fixline open, and it's added once the connection is back."

The 1.5 s note after a connection drops, and the 8 s note when a connected save stalls, are covered by tests that run the real effect from `AddToMap.tsx` with a fake clock (`mobile/scripts/a11y.test.mjs`).

## Card rows (review item 8): TalkBack

Nothing changes on screen. Each card row is now one screen reader stop, read as "Label: value". Times and distances are spelled out.

Checked on fixline_talkback (1080×2400) with TalkBack and VERBOSE logging, at fff9b9c, against the live map. The map was only read. One card ("Pothole or street pavement damage", 3 reports) was opened from the List.

Touching a row's label and its value gave the same single utterance. Swiping right from the top of the card, TalkBack said, in order:
1. "3 reports within 75 meters, first 46 days ago" (on screen: "3 REPORTS WITHIN 75 M" and "FIRST 46 D AGO")
2. "Close", Button
3. "SF Public Works"
4. "Plus 1 open city report nearby"
5. "+1 added once on this map"
6. "Issue: Pothole or street pavement damage, resident's pick"
7. "Unit: Street and Sewer Repair"
8. "Why: The usual agency for this category in SF's own 311 history. Picked by the resident. …"
9. "Location: Address the resident typed, 1995 Mission St" (the visible "·" is read as a pause)
10. "Model: Seeded demo report, report in English"

No row's label or value was reached as a stop of its own.

- `android-01-count-focus.jpg`: focus on the count and time line.
- `android-02-issue-row-focus.jpg`, `android-03-model-row-focus.jpg`: the focus box covers the whole row, label and value.

`mobile/scripts/cardrows.test.mjs` also evaluates every row's spoken value next to its visible text, for five kinds of report.

## Not checked on a device

- VoiceOver: the Simulator has none.
- The 1.5 s note after a real connection drop, and a stall on an open socket. The runs had no live map to drop. Runtime tests in `mobile/scripts/a11y.test.mjs` cover both.

## Restored

- The Simulator's text size was set back to "large", and the Simulator was shut down.
- fixline_talkback was left with:
  - TalkBack off;
  - log level ERROR;
  - adb reverse removed;
  - font_scale 1.0;
  - the emulator shut down.
