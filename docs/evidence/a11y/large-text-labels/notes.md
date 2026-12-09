# Large text: card labels, pin badge, check mark, Android pin anchor (D3c)

Checked on 2026-12-09 with Expo Go on the iOS Simulator (iPhone 17 Pro, iOS 26.3) and the fixline_talkback Android emulator (1080×2400, 420 dpi).

- **iOS:**
  - the default text size ("large");
  - AX5, the largest accessibility size ("accessibility-extra-extra-extra-large").
- **Android:**
  - font scale 1.0;
  - font scale 2.0.

The app ran on its mock API (no API URL), so Identify made no model or Claude call. The live map was only read; nothing was added or +1'd.

## Commits

- **236e94b:**
  - card rows and the evidence table share `labelWidth`;
  - the pin badge grows;
  - the SecondaryButton icon and check mark scale.
- **68765b9:** both markers anchor at their centre on Android.
- **94582ee:** review fixes.
  - On iOS the pin box stays 48 pt.
  - On Android, three-digit counts widen the box.
  - The PrimaryButton icon scales.

## Map card rows ("LOCATIO / N")

Before: `card-ax5/ios-card3-ax5-scrolled.jpg` (from an earlier PR) shows "LOCATIO" over "N" at AX5.

- `ios-04-card-default.jpg`: at the default size the 72 pt label column is unchanged.
- `ios-05-card-ax5-top.jpg`, `ios-06-card-ax5-location.jpg`: at AX5 each label sits on its own line above its value. LOCATION and MODEL are whole.
- `android-04-card-2x-location.jpg`: the same at Android font scale 2.0.

## Result evidence table ("CONFIDENCE")

This was already fixed on main by 3e0bd43. D3c only moves the rule into `src/textScale.ts`, with the same numbers (the tests check 92 pt at 1.0, 106 at 1.15, 114 at 1.235, and stacked from 1.3).

- `ios-07-evidence-default.jpg`: one line per signal at the default size.
- `ios-08-evidence-ax5.jpg`: at AX5 CONFIDENCE is whole and sits above "0.38 below 0.55 floor".

## Pin count badge

Before: `map-markers/map-pins-ax5.jpg` (from an earlier PR) shows the AX5 count cut off inside a fixed 20 pt badge.

- `ios-01-map-default.jpg`: the default size.
- `ios-13-badge-default-vs-ax5.jpg`: a close-up of the same pin at the default size (left) and AX5 (right). At the default size the badge is 20 pt, as before. At AX5 it is 40 pt with the whole number, its lower-left corner still on the dot centre.
- `ios-03-map-ax5-final.jpg`: AX5 with the final code. Measured against the single-report pins, whose box never changes, the counted dot is where it is at the default size: about (51, −22) pt from the blue single pin in both `ios-01` and `ios-03`.
- `ios-02-map-ax5-box-grown-drifts.jpg`: AX5 at 68765b9, when the iOS box still grew to 96 pt. The counted dot sat about 24 pt down and right of its place, about (75, 3) pt from the same pin. The drift was the same after a full reload.
  - The cause is not established. The drift was (box − 48) / 2 on both axes. That fits a 96 pt pin laid out from the corner of a marker view centred as if it were 48 pt, which points at react-native-maps or Fabric sizing rather than MapKit. Only 96 pt was tried. The commit message for 94582ee blames Apple Maps and `reactSetFrame`. That is stronger than this evidence, because `reactSetFrame` only moves a view up.
  - The fix: 94582ee keeps every iOS marker view at 48 pt. iOS doesn't clip a marker view, so the larger badge draws past the box.
  - Known limitation on iOS: only the 48 pt box takes taps. Above about 1.2x part of the badge draws outside it (about 65% at 2x). A tap on that part goes to the map, which closes an open card, or to a pin underneath. VoiceOver is not affected, because it uses the 48 pt view.
- `android-03-anchor-after-2x.jpg`: at Android font scale 2.0 the badge has grown and the number is whole. Android draws a marker as a bitmap of its box, so on Android the box grows with the badge.

## Android pin anchor (68765b9)

For these four screenshots only, `map.tsx` was temporarily changed. The map opened zoomed in on Mission St, and a red 18 m `Circle` overlay was drawn at each report's exact coordinate.

- The "before" build used map.tsx from 02cffda plus that overlay. The "after" build used the D3c map.tsx plus the overlay.
- The overlay was removed with `git checkout HEAD -- 'mobile/src/app/(tabs)/map.tsx'`. Afterwards `git status` showed only this evidence folder.

The screenshots:

- `android-01-anchor-before.jpg`: with the default (0.5, 1) anchor, the counted dot sits above its red ring, about 24 dp north of its report.
- `android-02-anchor-after.jpg`: with anchor (0.5, 0.5) the dot is centred on its ring.
- `android-03-anchor-after-2x.jpg`: at font scale 2.0 the box has grown, and the dot is still centred on its ring.
- `android-06-anchor-crops.jpg`: close-ups of the three, left to right. Each crop is centred on its ring, because the camera moved slightly between loads.

## Check mark and icons

- `ios-09-check-default.jpg`: the selected ENGLISH chip shows a 15 pt check at the default size.
- `ios-10-check-ax5.jpg`: at AX5 the check is 30 pt and grows with its label.
- `ios-11-photo-buttons-ax5.jpg`: TAKE PHOTO and CHOOSE PHOTO with their larger icons still fit inside the photo box at AX5. The labels wrap.
- `android-05-photo-buttons-2x.jpg`: the same at Android font scale 2.0.

## Area rings (not changed)

`ios-12-area-ring-ax5.jpg`: zoomed out, the "7" ring at AX5. The number fits inside the ring, but only just. Two- and three-digit area counts were not seen, because the live map has 7 reports.

## Not checked

- VoiceOver and TalkBack. D3c changes sizes and positions, not names or focus.
- A pin with 100 or more reports. Only the unit test covers the wider box.
- Changing the text size while the map is open on Android. Changing the font scale restarted the Expo Go activity.
- Android 14+ nonlinear font scaling on a real device. The emulator scales linearly.
- Whether the larger 2x pin boxes on Android take taps meant for a nearby pin or the map.
- iOS pin positions against a true-coordinate overlay. Only Android had the red rings. iOS was compared with the single-report pins.
- Where an iOS tap on the overflowing badge lands on a real device.
