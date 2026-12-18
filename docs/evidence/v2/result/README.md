# Result screen device evidence (PR #169)

Heads: the iOS AX5 shots (ios-result-light-ax5, ios-result-dark-ax5) were taken at 1c1e3f6, after the RoutedCard tile alignment fix; the Android 2.0 shots (android-result-light-2.0, android-result-dark-2.0) were re-shot at 712ab0a, also after it; all other shots were taken at be189f4. App: mobile/ (Expo SDK 58) in Expo Go, served by a private Metro on port 8092 started with `CI=1 EXPO_PUBLIC_API_BASE_URL= EXPO_PUBLIC_CONVEX_URL=` (both empty): mock mode, "Mock data: no model or Claude call" badge visible, no /classify, /context or /report calls, no Convex client.

## Not captured: Los Angeles and San Diego filing
The Report screen at this head only accepts San Francisco locations. With the simulator phone location set to central Los Angeles (34.0522,-118.2437) the Report screen showed "Outside San Francisco ... enter a San Francisco address" and Identify stayed disabled; typed addresses are geocoded SF-only. So the LA and SD mock filing branches of the Result screen cannot be reached through the UI on this head, and no LA or SD shot exists. All shots here are the San Francisco result (address 3601 Lyon St).

## Devices
- iOS: iPhone 17 Pro Simulator (F9C88BAE), iOS 26.3, Expo Go 58.0.7. `xcrun simctl ui` for appearance and content size (AX5 = accessibility-extra-extra-extra-large), `xcrun simctl io screenshot`. Taps via the simulator tool. Mock category "Dumped garbage or debris" picked after the below-floor guess.
- Android: AVD fixline_pixel (Pixel 7, Android 16), headless, Expo Go. `adb shell cmd uimode night`, `settings put system font_scale`, `adb exec-out screencap -p`. The typed address could not be geocoded, so "send as text" was used; the mock's confident pothole result is shown. A font scale change restarts the app, so the 2.0 shots repeat the flow. The Expo Go gear floats top right on Android shots; it is Expo Go.

## Settings: recorded originals and restored values
- iOS: appearance light, content size large, simulated location unset (no location arrow in the status bar). I set a location for the LA check, then ran `simctl location clear`. Restored: light, large, location cleared; Expo Go reopened on exp://127.0.0.1:8081.
- Android: night yes, font_scale 1.0. Restored: night yes, font_scale 1.0. The second boot came up at font_scale 2.0 from the emulator's saved state; I set it to 1.0 before shooting and again at the end. Emulator killed, adb reverse removed.

## Files
iOS: `ios-result-<light|dark>-<default|ax5>.png` plus `ios-result-light-default-bottom.png` (scrolled to the actions). Android: `android-result-<light|dark>-<1.0|2.0>.png`. Downscaled with `sips -Z 1400`.

## Re-shoot at 712ab0a
`android-result-light-2.0.png` and `android-result-dark-2.0.png` were re-shot at head 712ab0a, after the (c) fix: at font scale 2.0 the agency tile now sits beside the first line of "SF Public Works". Same flow as above, mock mode, Metro on port 8092. Emulator settings before: night no, font_scale 2.0 (it booted from saved state, not the earlier recorded yes and 1.0); restored to night no, font_scale 2.0.
