# #112 Android smoke test in Expo Go, 0c52870

Files: 112-* are this PR's head (react-native 0.88.1, safe-area 5.11.1). main-* are main at 02cffda (0.88.0, 5.10.1), shot the same way for the inset comparison. Same emulator (fixline_pixel, API 36, 1080x2400) and Expo Go 58.0.5, in mock mode.

| Check | What happened | Result |
|---|---|---|
| Install | `npm ci --offline` in a fresh detached worktree: 574 packages, all from the local npm cache, so no download. It installed expo 58.1.2, react-native 0.88.1, react-native-safe-area-context 5.11.1, react-native-screens 4.31.0 and expo-router 58.0.35. | pass |
| Bundle | `expo start --clear` gave "Android Bundled 7136ms (1612 modules)". Expo Go 58.0.5 loaded it with no update prompt. | pass |
| Capture | Take photo opened the emulator camera, then shutter and Done. The photo showed in the frame, and the location came from the phone (Market St & Van Ness Ave, ±5 m). | pass |
| Result | Identify showed "What is this?" (the mock model isn't sure). Picking a category and "Use this category" showed the route to SF Public Works, and the duplicate check found 1 open report within 75 m. "Different · file anyway" and "Write my report" gave the mock report. | pass |
| Map | The Google map showed "7 reports · 5 places", with the legend card and pins. | pass |
| About | Rendered through the accuracy section. | pass |
| JS errors | No `ReactNativeJS` error or warning lines in Expo Go's log during the run. | pass |
| Top insets | The status bar is 0 to 136 px. First elements from the top: Report's title row at 164, Result's Back target at 136 (title at 173), Map's card content at 176, About at 178. All are identical to main at 02cffda (react-native 0.88.0, safe-area 5.10.1), measured the same way on the same emulator. | pass |
| Whole screen vs main | Pixel diffs of Report, Map and About differ only in the clock, Expo Go's own Tools button and one road line in the map tiles. The tab bar and the Identify button match pixel for pixel. | pass |
