# Area rings at large text, and Android's 2x pin boxes (F-D3c)

Two of #115's follow-ups in STATUS, and one found on this check.

- **Rings hold their count.** An area ring kept a fixed 27 to 44 pt circle, sized by its report count alone, so at AX5 a 2- or 3-digit count could spill out. `areaGeometry` in `mobile/src/textScale.ts` now also fits the count's digits at the current text size (capped at 2x). At default text the sizes are unchanged.
- **Android groups by its bigger pin box.** Android draws a marker view as a bitmap of its box, so its counted pins grow to 96 pt at 2x, while places were still grouped in 56 pt cells. A box could cover a nearby pin and take its taps. `areaCell` grows the cell with the text on Android (112 pt at 2x), so such pins group into a ring. The ring's own box grows too, so its bitmap isn't clipped. iOS keeps 48 pt boxes and 56 pt cells.
- **The count sits in the middle of the ring.** Found on this check: with a line height of 17 on the 15 pt count, iOS drew the digit low. With the line height equal to the font size it is centred.

Checked on 2026-12-10 against the live map, which was only read.

## iOS at AX5 ("accessibility-extra-extra-extra-large")

Expo Go on the Simulator (iPhone 17 Pro, iOS 26.3), zoomed out until the places formed one ring of 7.

- `ios-01-ring-ax5-before.jpg`, `ios-01b-ring-zoom-before.jpg`: at 3f5e271. The ring is 31 pt and holds the 7, but the digit sits 3.3 pt below the ring's centre, 1 px from its bottom border.
- `ios-02-ring-ax5.jpg`, `ios-02b-ring-zoom.jpg`: with 9f797d7's line height, served live by Metro before the commit. The digit is 0.7 pt from the centre.

The offsets are measured from the screenshots' pixels (3 px per pt): the ring's border on each side, against the digit's bounding box.

## Android at font scale 2.0

fixline_talkback (1080×2400, 420 dpi), with `font_scale` 2.0, at the default camera.

- `android-01-ring-font2.jpg`, `android-01b-ring-zoom-font2.jpg`: with 9f797d7's line height. The SFMTA pin by City Hall and the SFPUC pin on Market Street now form a ring of 2, with the whole ring and its border inside the marker bitmap.
- Before: `../pin-letters/android-01-map-font2.jpg`, taken for F-D1 on main at the same camera and font scale. Those two pins show as separate dots there.
- On Android the digit sat about 1.5 pt below the ring's centre at a line height of 17, and about 1 pt at 15 (2.6 px per pt). Android doesn't push the digit down the way iOS does.

## Not checked on a device

- Default text after the line-height change. adb can't pinch-zoom the emulator to form a ring at 1x, and the Simulator was already shut down. At 1x the ring sizes are unchanged (`mobile/scripts/rings.test.mjs`), and the line box shrinks by 2 pt instead of 4.
- Counts of 10 or more: the live map has 7 reports. Widths for 2 to 4 digits are covered by `mobile/scripts/rings.test.mjs`.
- Tapping a ring at 2x on Android, and TalkBack or VoiceOver on rings. The ring's accessible name and its tap handler are unchanged.
- Rings that sit on either side of a cell edge can still overlap, at 1x as before. That is a separate follow-up.

## Restored

- The Simulator's text size was set back to "large", and the Simulator was shut down.
- fixline_talkback was left with:
  - TalkBack off (it wasn't turned on for this check);
  - Expo Go and TalkBack force-stopped;
  - adb reverse removed;
  - font_scale 1.0;
  - the emulator shut down.
- This branch's Metro was stopped.
