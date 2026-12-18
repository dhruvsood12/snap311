# V2 foundation device evidence (PR #163)

Head: 94a3c6e0a118846e51634b5465bf69154490bcde. App: mobile/ (Expo SDK 58) in Expo Go, served by a private Metro on port 8091 started with `CI=1 EXPO_PUBLIC_API_BASE_URL= EXPO_PUBLIC_CONVEX_URL=` (both empty), so the app ran in mock mode: the "Mock data: no model or Claude call" badge is visible on Result, there were no /classify, /context or /report calls, and no Convex client existed, so nothing was written to the map. Metro log: metro.txt.

## Devices
- iOS: iPhone 17 Pro Simulator, iOS 26.3, Expo Go. Appearance via `xcrun simctl ui <udid> appearance light|dark`; AX5 via `content_size accessibility-extra-extra-extra-large`; default text size is `large`. Screenshots via `xcrun simctl io <udid> screenshot`. Taps and typing via the iOS simulator tool.
- Android: AVD fixline_pixel (Pixel 7, Android 16), headless, Expo Go. Light/dark via `adb shell cmd uimode night no|yes`. Screenshots via `adb exec-out screencap -p`. Default text size only. Taps via `adb shell input tap`.

## How the screens were reached
Report: a library photo was chosen, location was not available, so the address 3601 Lyon St was typed (iOS geocoded it to a map point; the Android emulator could not geocode it, so it used "send as text", no map point). Result: Identify, then (iOS) "Dumped garbage or debris" picked and "Use this category" (mock top guess was below the floor); (Android) the mock's confident "Pothole or street pavement damage" result. Map: the tab itself. Without EXPO_PUBLIC_CONVEX_URL it shows "Live map isn't connected"; the real map with pins was NOT captured, because it needs a live Convex deployment. About: the tab itself.

## Files
iOS, per screen (report, result, map, about) and mode: `ios-<screen>-<light|dark>-<default|ax5>.png`, 16 files.
Android: `android-<screen>-<light|dark>.png`, 8 files.
The Expo Go dev-tools gear button floats at the top right on every Android shot; it is Expo Go, not the app.
Report shots were downscaled with `sips -Z 1400` to stay under 1 MB.
