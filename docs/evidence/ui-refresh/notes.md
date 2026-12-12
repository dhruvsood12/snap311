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
