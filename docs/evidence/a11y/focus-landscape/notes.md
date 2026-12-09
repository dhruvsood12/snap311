# Focus after Retry check, Report it too and a ring zoom; the map at large text (PR 1)

Checked on 2026-12-09 with Expo Go.

- **iOS:** the Simulator (iPhone 17 Pro, iOS 26.3), at f46bcae. `ios-11` and `ios-12` were taken after 3b0c227, which covers a thin map strip too.
- **Android:** fixline_talkback (1080×2400) with TalkBack and VERBOSE logging, at fede8bb (main 7fb5544 merged in).

The live map was only read. Nothing was tapped that writes: no +1, no Add to map, no sf311.org. "Report it too" was tapped once, with Civic's OK. Its handler only calls `arriveAt('report')` and `router.navigate('/')`.

## iOS: the map with a card open (review item 5)

The Dec 9 review found that in landscape at 200% text the card covered the Summary's last line and its body scrolled in about one line (`../chrome-text-200/ax5-l-map-card.jpg`). It also found that in List mode the list could have no height at all.

### Portrait at default text: unchanged from main

- `ios-01-portrait-default-map-card.jpg`: the whole Summary, a map strip, and the card at its 60% share.
- `ios-02-portrait-default-list-card.jpg`: List mode with two rows above the card.
- `ios-12-portrait-default-map-card-after-3b0c227.jpg`: the same after 3b0c227.

### AX5 ("accessibility-extra-extra-extra-large")

The full Summary reaches the card's share, so while a card is open:
- the Summary collapses to the San Francisco heading and the Map/List toggle;
- the card covers everything below it;
- the covered map or list is hidden from screen readers.

- `ios-03-portrait-ax5-list-card.jpg`, `ios-04-portrait-ax5-map-card.jpg`: portrait, List and Map.
- `ios-05-landscape-ax5-map-card.jpg`, `ios-06-landscape-ax5-list-card.jpg`: landscape. The card header and two body lines show, against about one line before.
- `ios-07-landscape-ax5-list-card-scrolled.jpg`: the card body scrolls (its scroll bar shows).
- `ios-08-landscape-ax5-list-closed.jpg`: after Close, the full Summary and the list come back, and the list starts at the full-Summary line.

### Landscape at default text

The Summary stays whole. With less than 72 pt of list or map above a 60% card, the card covers it instead of leaving a sliver.

- `ios-09-landscape-default-list.jpg`: List mode, no card.
- `ios-10-landscape-default-list-card.jpg`: List mode with a card; the card covers the list.
- `ios-11-landscape-default-map-card.jpg`: Map mode with a card, after 3b0c227.
  - Before that commit, a map strip a few points tall showed above the card, and its pins stayed in the screen reader tree.
  - main has the same sliver. That is why 3b0c227 applies the 72 pt rule to the map too.

## TalkBack: Report it too, and Back (review item 4 and the gate's Back note)

- `android-01-report-it-too-heading-focus.jpg`: double-tapping "Report it too" on a card switches to Report, and focus lands on the Fixline heading (green box). TalkBack's log, in order:
  - `"REPORT"` (TYPE_VIEW_SELECTED), twice;
  - `"Fixline SF"` (TYPE_VIEW_FOCUSED);
  - `ttsOutput= Fixline SF. Heading` (TYPE_VIEW_ACCESSIBILITY_FOCUSED). It interrupted the tab and focus utterances, and `utterance completed for "talkback_8"` shows it was spoken in full.
- `android-02-back-returns-to-map-card.jpg`: Android Back right after that returns to the Map with the card still open. TalkBack said `"MAP"`, then focused `"San Francisco"`.
- `android-03-back-closes-card.jpg`: the next Back closes the card, and focus stays on San Francisco.
- `android-04-back-from-map-to-report.jpg`: the next Back goes from the Map to Report (`"REPORT"`, then `"Fixline SF"`), as on main.
- The next Back, on Report with nothing armed, leaves the app, as on main. The window in front became the TalkBack settings screen underneath.
- `android-05-welcome-from-about.jpg`, `android-06-back-closes-welcome.jpg`: from About, "How Fixline works" opens the welcome with focus on its heading. Back closes the welcome first and returns to About (`"ABOUT"`).
- `android-07-back-from-about-to-report.jpg`: Back from About goes to Report (`"Fixline SF"`, `"Heading"`), as on main.

## Not checked on a device

- **Ring zoom focus and speech.** No ring forms at the starting zoom with the five places on the live map today, and the map could not be zoomed out on the emulator:
  - SELinux denies `sendevent` to the touchscreen;
  - console multi-touch events and zoom keys had no effect;
  - only a double-tap (zoom in) registered.

  `zoomInto` calling `focusBack(null, zoomedText(area.places))` is covered by a runtime test in `mobile/scripts/refocus.test.mjs`. `focusBack` is the map's existing focus-then-speak helper.
- **Retry check focus (review item 2) on TalkBack.** The run used a local fake API that fails the first duplicate check, and wrote nothing. The host's load reached 65 (macOS Spotlight indexing). The emulator's system then restarted and kept showing "not responding" dialogs, so the Result screen was never reached in the time box.

  The behaviour is covered by tests that run the real `retryCheck`, `tell` and duplicate-check effect from `result.tsx` with fakes, for both outcomes and both ways a check can fail.
- **Android at its largest font in landscape.** Not run, for the same reason. The layout rule is pure and tested (`mobile/scripts/mapLayout.test.mjs`), and iOS shows it at AX5.
- **VoiceOver.** Not run: the Simulator has no VoiceOver.

## Restored

fixline_talkback was cold-booted once after the soft restart. It was then left with:
- TalkBack off;
- log level ERROR, with node-tree debugging off;
- adb reverse removed;
- font_scale 1.0;
- the emulator shut down.

The Simulator's text size was set back to "large".
