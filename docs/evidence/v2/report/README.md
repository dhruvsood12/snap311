# Report screen device evidence (PR #166)

Head shot: b9b27a5 (includes the #173 grouped-card hairline edge). App: mobile/ (Expo SDK 58) in Expo Go, served by a private Metro on port 8091 started with `CI=1 EXPO_PUBLIC_API_BASE_URL= EXPO_PUBLIC_CONVEX_URL=` (both empty), so the app ran in mock mode: no /classify, /context or /report calls and no Convex client.

## Devices
- iOS: iPhone 17 Pro Simulator (F9C88BAE), iOS 26.3, Expo Go 58.0.7. Appearance via `xcrun simctl ui <udid> appearance`; AX5 via `content_size accessibility-extra-extra-extra-large`. Shots via `xcrun simctl io <udid> screenshot`.
- Android: AVD fixline_pixel (Pixel 7, Android 16), headless, Expo Go. Night via `adb shell cmd uimode night yes|no`; font scale via `adb shell settings put system font_scale`. Shots via `adb exec-out screencap -p`.

## How the state was reached
Library photo chosen, no location available, address "3601 Lyon St" typed. iOS geocoded it ("Address you entered", map point); the emulator could not geocode, so "send as text" was used. The font scale change restarted the app on Android, so the 2.0 shots repeat the same steps and the page was scrolled down so the address card is visible. The Expo Go dev-tools gear floats top right on every Android shot; it is Expo Go, not the app.

## Settings: recorded originals and restored values
- iOS: appearance light, content size large. Restored to light and large; Expo Go reopened on exp://127.0.0.1:8081 (nothing was listening on 8081 at the time).
- Android: `cmd uimode night` = yes, font_scale = 1.0. Restored to yes and 1.0; emulator killed, adb reverse removed.

## Files
`ios-report-<light|dark>-<default|ax5>.png` (4) and `android-report-<light|dark>-<1.0|2.0>.png` (4), downscaled with `sips -Z 1400`.
