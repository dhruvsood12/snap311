# Agency letters on the map pins and the legend (F-D1, WCAG 1.4.1)

The `9083088` review, item 1: a pin's agency was shown by hue alone, on the pin and on the legend's dot. With deuteranopia simulated, Public Works and SFPUC looked alike. Dhruv didn't decide. Under his "you do all work", Civic made the call: a letter per agency, keeping the colours. Dhruv can veto it.

- **Letters:** D, M, P and O, the first letter of the code the legend already shows (DPW, MTA, PUC, OTH).
- **Colours:** unchanged. The letter is dark asphalt (#161513), at 6.6:1 to 7.5:1 on the four agency colours.
- **Screen readers:** the letter is hidden from them. Each pin's accessible name and each legend item's label already give the agency in words.

Checked on 2026-12-10 with Expo Go on the Simulator (iPhone 17 Pro, iOS 26.3), against the live map, which was only read. `ios-01` and `ios-02` are at 04c76c7, `ios-03` and `ios-04` at f17e03c.

## Default text

- `ios-01-map-default.jpg`: the map with lettered pins and the lettered legend.
- `ios-01b-pins-zoom.jpg`: single pins (D, M, P) and the counted pin, with its count badge beside the D, not over it.
- `ios-01c-legend-zoom.jpg`: the legend, "D DPW 4", "M MTA 2", "P PUC 1", "O OTH 0".

## AX5 ("accessibility-extra-extra-extra-large")

- `ios-02-map-ax5.jpg`, `ios-02b-pins-zoom-ax5.jpg`: dots and letters double with the text, as the badge already did: single pins 18 to 36 pt, counted pins 24 to 48 pt. The legend wraps to two rows, and the badge still clears the letter.

## A selected pin

- `ios-03a-ring-over-badge-before-fix.jpg`: found on this run, at 04c76c7. Selecting a counted pin drew its white ring and dot over the yellow count. The ring view mounted only on selection, and react-native-maps adds a marker child that mounts later on top of the others. The selection ring in main has the same structure, so this is likely older than this change; the letters made it easier to see.
- `ios-03-selected-pin-card.jpg`, `ios-03b-selected-zoom.jpg`: at f17e03c, after a fresh launch. The ring always renders, with a transparent border until selected, and the count stays on top.
- `ios-04-closed-default.jpg`: after Close, the unselected pins look as in `ios-01`.

## Android at font scale 2.0

fixline_talkback (1080×2400), at f17e03c, with `font_scale` 2.0.

- `android-01-map-font2.jpg`: the lettered legend wraps to two rows, and the pins carry their letters.
- `android-01b-pins-zoom-font2.jpg`: the counted pin's box is 96 pt at 2x. The whole badge shows beside the enlarged D, with its dark border intact, so nothing is clipped from the marker bitmap.

## Not checked on a device

- VoiceOver: the Simulator has none. The letter is hidden with `accessibilityElementsHidden`, and the pin's label is unchanged.
- TalkBack on the pins: Android draws marker views as bitmaps, so the letter is never a separate node, and the marker's title is unchanged.
- A 2- or 3-digit badge at Large or Largest text on Android: the live map today has no place with 10 or more reports. The 1 pt of room is covered by `mobile/scripts/pinletters.test.mjs`.
- Taps on a selected ring or badge outside the 48 pt marker view at 2x on iOS go to the map, as before (#115's follow-ups).

## Restored

- The Simulator's text size was set back to "large", and the Simulator was shut down.
- fixline_talkback was left with:
  - TalkBack off;
  - log level ERROR;
  - adb reverse removed;
  - font_scale 1.0;
  - the emulator shut down.
