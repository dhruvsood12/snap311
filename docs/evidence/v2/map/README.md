# Map screen device evidence (PR #186)

Head: b7acc604b4a457cef15cbf1c0858c60a5dd4a232, the merge of main (fad497e) into feat/v2-screen-map at c8443ab. App: mobile/ (Expo SDK 58) in Expo Go, served by a private Metro on port 8092 started from the worktree's mobile/ with `CI=1 EXPO_PUBLIC_API_BASE_URL= EXPO_PUBLIC_CONVEX_URL= ./node_modules/.bin/expo start --port 8092 --offline` (both empty): mock mode, no /classify, /context or /report calls, no Convex client. The Metro log shows one iOS bundle and two Android bundles (the second is the app restarting after the font scale change) and nothing else.

All Map shots show the not-connected state: with no Convex URL the Map tab shows "The live map isn't available" and the resident copy under it, and no map, pins or cards.

## Not captured
- **Empty map (connected, no places):** not reachable. The live map, its summary and an empty place list only render when a Convex client exists (`convex` in mobile/src/live.ts is null without `EXPO_PUBLIC_CONVEX_URL`). Reaching it would need a Convex URL or a code change, and neither was used.
- **Place cards:** no device shots. Card-header evidence is the render tests in mobile/scripts/map.test.mjs at font scales 0.823, 1x, 2x and 3.1x (the lettered dot is top-aligned on the first title line, for v1 and public rows), under the coordinator's option (1). Real cards get their first device look on Dhruv's phone, V2-MUST-LAND row 10.

## Devices
- iOS: iPhone 17 Pro Simulator (F9C88BAE), iOS 26.3, Expo Go 58.0.7, opened on exp://127.0.0.1:8092. `xcrun simctl ui` for appearance and content size (AX5 = accessibility-extra-extra-extra-large), `xcrun simctl io screenshot`. Taps via the simulator tool.
- Android: AVD fixline_pixel (Pixel 7, Android 16), headless, Expo Go, `adb reverse tcp:8092 tcp:8092`. `adb shell cmd uimode night`, `settings put system font_scale`, `adb exec-out screencap -p`. A font scale change restarts the app, so the Map tab was opened again for the 2.0 shots. The Expo Go gear floats top right on Android shots; it is Expo Go, not the app.

## Settings: recorded originals and restored values
- iOS: the simulator was shut down. After boot: appearance light, content size large, no location arrow in the status bar; I did not set a simulated location. Restored: light, large. Expo Go was left closed (`xcrun simctl terminate`), then the simulator was shut down as it was found.
- Android: at boot night no, font_scale 1.0, no adb reverse rules. At the end: night no, font_scale 1.0, adb reverse removed, emulator stopped with `adb emu kill`.

## Files
iOS: `ios-map-notconnected-<light|dark>-<default|ax5>.png`. Android: `android-map-notconnected-<light|dark>-<1.0|2.0>.png`. Downscaled with `sips -Z 1400`.

Extra Report shots, asked for by design, at iOS content size extra-small, light:
- `ios-report-light-xsmall.png`: a library photo chosen; the photo had no readable location and the simulator had none, so the address 3601 Lyon St was typed and the iOS geocoder's match chosen. The location row ("3601 Lyon St", "Address you entered") and the language row ("Report in English") show. Measured on the full-size shot, each row's label and its Change link share one line (location: ink 1620 to 1653 and 1619 to 1652 px; language: 1833 to 1867 and 1833 to 1866 px), and each icon sits on that line within about 1.5 pt.
- `ios-report-light-xsmall-hint.png`: the same screen after Change on the location row, scrolled so the hint under Identify shows. "Choose an address above or cancel the change first." is centred under the Identify button (ink centre 602 px on a 1206 px screen), and the language row's label, icon and Change still share one line.
