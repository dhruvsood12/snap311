# #112 smoke runs: latest Expo SDK 58

These are the Expo Go smoke runs for #112: expo 58.1.2, react-native 0.88.1, react-native-screens 4.31.0, react-native-safe-area-context 5.11.1, @expo/metro 58.1.0 on metro 0.88.1, and babel-preset-expo 58.0.29.

## iOS (`ios/`)

| | |
|---|---|
| **Tree** | #112 at `0c52870`, main `02cffda` merged in. |
| **Bundler** | Metro with `--clear`, rebuilding from an empty cache; 1615 modules. |
| **API** | Mock (`EXPO_PUBLIC_API_BASE_URL` empty). |
| **Map data** | The live Convex dev deployment. |
| **Device** | Expo Go build 58.0.7 on the iPhone 17 Pro Simulator, iOS 26.3. |

| Shot | What it shows |
|---|---|
| `01-report.jpg` | The Report screen after a cold load of the new bundle. |
| `02-photo-no-location.jpg` | A library photo with no GPS, before the Simulator had a location. The app shows its "No location yet" fallback and an address field. |
| `03-photo-ready.jpg` | After the Simulator location was set to 37.7596, -122.4269 and "Use my location instead" was tapped: 600-642 Dolores St, ready to Identify. |
| `04-result-picker.jpg` | Identify in mock mode. The category picker shows a below-0.55 confidence. |
| `05-result-routed.jpg` | Blocked sidewalk, routed to SFMTA, with the duplicate check and the route signals. |
| `06-result-report.jpg`, `07-result-report-actions.jpg` | After "Different · file anyway" and "Write my report": the mock report, Copy report, Add to map and Open sf311.org. Add to map and Open sf311.org weren't tapped. |
| `08-map.jpg` | The Map tab with live pins: 7 reports at 5 places. |
| `09-map-list.jpg` | The List view. |
| `10-map-card.jpg` | The first place's card. "+1 this report" and "Report it too" weren't tapped. |
| `11-about.jpg` | The About tab. |

The Metro log showed no runtime errors or warnings. Its only warning was the expected "Bundler cache is empty, rebuilding".

## Android (`android/`)

The App session ran this, in Expo Go 58.0.5 on `fixline_pixel` (API 36, 1080x2400), mock mode, at `0c52870`. The `112-*` shots are this PR. The `main-*` shots are main at `02cffda`, taken the same way so the insets can be compared. `android/README.md` has the full table.

- **Result:** capture, Result through to the mock report, Map and About all pass, with no JS errors in Expo Go's log.
- **Top insets:** identical to main on Report, Result, Map and About. Pixel diffs against main differ only in the clock, Expo Go's own Tools button and one road line in the map tiles.
- **One warning:** on this PR only, Metro warns that "1 package may need updating". That is react-native 0.88.2, from expo 58.1.2's bundled list. The online list this PR follows says 0.88.1, as the PR description explains.
- **Limit:** Expo Go uses its own native code, so this run doesn't exercise the native side of react-native 0.88.1 or react-native-safe-area-context 5.11.1. Only a dev or release build would.

## Not covered

- **The Android `locale-a11y` dev-build module.** It isn't built on the new SDK; the rebuild waits on the Gradle download. Expo Go doesn't include the module, so this path doesn't load it (`docs/STATUS.md`, Known limitations).
- **Screen readers.** No VoiceOver or TalkBack.
- **A physical phone.**
