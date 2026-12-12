# U-D1 UI refresh: Simulator evidence

iPhone 17 Pro Simulator, iOS 26.3, Expo Go, Dec 11 2026. The branch was feat/ui-refresh-foundation, run on its own Metro (port 8086). The API base URL was set empty, so the app ran in mock mode: no model call and no Claude call. The live map was read-only. No +1, Add to map or Open sf311.org was tapped.

## The photo

The Report and Result shots use one SF 311 case photo, val case 101000929224. It is a streetlight report; the graffiti is incidental.
- The case is in `data/val.csv` (label streetlight) and not in `data/train.csv`. The sealed test split was not opened.
- In the Simulator's photo library it is the copy imported as `gps_val_streetlight_101000929224.jpg`.
- That copy matches `data/images/streetlight/101000929224.jpg` in size (373 × 768) and in pixels, to within JPEG re-encoding (mean difference 0.3 of 255).
- Its GPS (37.7397, −122.4081) is the case's own location in `val.csv`. That is the address the shots show.

## Light, default text (`ios-l-*`)

| Shot | What it shows |
|---|---|
| l-01-report | Report, empty. Secondary buttons have the icon beside the label; Identify is disabled. |
| l-02-about | About: sentence-case section labels, hairline rules, dark amber link. |
| l-03-welcome | Welcome card 1 of 3, opened from About. |
| l-04-map | Apple Maps in light style; pins in the light agency tones with white letters. |
| l-05-card | A pin's card. |
| l-06-report-photo | Report with a photo; dark amber Change links. |
| l-07-result-pick | Mock data and "isn't sure" labels in `accentText` (not the fill yellow). |
| l-08-result-selected | Selected category: amber tint row and dark amber radio. |
| l-09-result-route | Routing card and signals. |
| l-10-result-dedupe | Selected secondary button: amber tint, dark amber border, check beside the label. |
| l-11-result-report | Mock report with Copy report, Add to map and Open sf311.org. |

## Dark, default text (`ios-d-*`)

The same screens in dark. d-11, d-10 and d-08 were taken after switching the phone to dark with the app open. The app followed the switch without a reload. d-10 is the dark counterpart of l-10.

## Large text (`ios-ax5-*`, Accessibility Extra Extra Extra Large)

| Shot | What it shows |
|---|---|
| ax5-welcome-dark | Welcome in dark at AX5. Text wraps, and Close and Next stay large. |
| ax5-about-light | About at AX5; tab bar icons and labels scale up to their cap. |
| ax5-report-before-fix | Before the fix: "Choose photo" broke inside a word ("Choos / e"). SF Pro is wider than Barlow Condensed. |
| ax5-report-light | After the fix: the icon moves above the label, and "Choose photo" breaks only between words. |

The fix wraps `buttonRow`, so a label that doesn't fit beside its icon takes its own line at the button's full width. A selected button keeps its check beside the label (`markRow`), so selecting it does not change its height. After the fix, the default-size Report and the selected dedupe button were checked again and look the same as l-01 and l-10.

## Seen once, not reproduced

`ios-dark-map-after-switch-once`: the first time the phone switched light to dark while Result was open, the map tiles stayed light when I went back to the map. The pins and chrome had switched. Four later tries did not reproduce it:
- dark to light and light to dark;
- with the map tab visible, hidden, or behind Result;
- after a fresh launch in light.

On a fresh launch the map always follows the phone. react-native-maps 1.29.11 applies `userInterfaceStyle` changes after mount (`RNMapsMapView.mm`).

## Not covered here

- Android (Google Maps dark style, Roboto metrics).
- VoiceOver passes. The roles, labels and states are unchanged from main and pinned by the source guards.

# U-D2: Simulator evidence (`ios-ud2-*`)

Same device and setup as above: iPhone 17 Pro, iOS 26.3, Expo Go, mock mode (API base URL empty), live map read-only. No +1, Add to map, Open sf311.org or Write my report was tapped. The Report shots use the same val photo, case 101000929224.

| Shot | What it shows |
|---|---|
| l-01-map | Summary card: legend chips with lettered dots, a List control, totals on their own line, a pill count badge. |
| l-02-map-area-ring | Zoomed out, all places form one ring. Its count is centred: measured with Pillow from the full-size PNG, the digit ink is 0.0 pt off the ring centre on both axes. Before the iOS ink shift it sat 1.33 pt high. |
| l-03-list | List view: hairline rows with chevrons. |
| l-04-list-selected-sheet | A selected row (tint, bar, check) and the card as a bottom sheet with its grabber. |
| l-05-list-after-pull | After a downward pull on the sheet's header, the card closed and the selection cleared. |
| l-06-sheet | The sheet over the map in light, right after the phone switched from dark with the sheet open. The tiles followed. |
| l-07-address-keyboard | Address field: 8 pt radius, focus border, and a light keyboard in light mode. |
| l-08-address-suggestion | The suggestion in its own card. |
| l-09-language-selected | A selected "Tiếng Việt" chip wraps between its words, beside the check, at default text. |
| l-10-about, l-11-welcome | About, and the welcome with progress segments. |
| d-01-map, d-02-sheet, d-03-welcome-2 | Dark: the map, the sheet, and welcome card 2 of 3. |
| ax5-map-dark | AX5: the legend chips wrap, the List control fits, and the iOS count badge is fully visible beside its dot. |
| ax5-about-dark | AX5: 01 and 02 line up, using tabular figures. |
| ax5-language-dark | AX5, switched while the app was running: the selected chip stacks its check above "Tiếng Việt", and the unselected chips keep the check's slot, so all share one height. The grid stayed at 3 columns and broke unselected labels inside words, although index.tsx (App's) makes chips full width from a font scale of 1.75. That points to a stale font scale in that screen after a runtime text-size change. App is checking a cold launch at AX5 against a runtime switch. |

## Seen, not fixed in U-D2

`ios-ud2-rings-overlap` and `-2`: when zoomed out, places either side of a grouping-cell edge can form two rings that overlap. The grid logic predates the refresh; `rings.test.mjs` records that the grid "does not prevent every overlap". A merge pass for marks closer than a cell is proposed as a follow-up.

# Copy pass: map totals (`ios-copy-*`)

Same device, mock mode. `ios-copy-l-map-totals` and `ios-copy-d-map-totals` show the map summary reading "7 reports in 5 places" in light and dark, with no middle dot.
