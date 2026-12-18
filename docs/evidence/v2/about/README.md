# About and Welcome device evidence (PR #174)

Head: 5d0243a. App: mobile/ (Expo SDK 58) in Expo Go, served by a private Metro on port 8091 started from the worktree's mobile/ with `CI=1 EXPO_PUBLIC_API_BASE_URL= EXPO_PUBLIC_CONVEX_URL= ./node_modules/.bin/expo start --port 8091 --offline` (both empty): mock mode, no /classify, /context or /report calls, no Convex client. The Metro log shows one iOS and one Android bundle and nothing else.

The Welcome shots are the screen reached from About's "How Fixline works" link (/welcome?from=about), so the top right says Close and the last card says Done.

## Not captured: first-run Welcome
On both devices Expo Go opened this app straight onto the Report tab, so the welcome-seen flag in Expo Go's storage for this app was already set by earlier runs. Showing the first-run Welcome (Skip, Get started) again would need Expo Go's data cleared or a code change, so it was not shot. It is the same screen (src/app/welcome.tsx) with Skip in place of Close and Get started in place of Done.

## Devices
- iOS: iPhone 17 Pro Simulator (F9C88BAE), iOS 26.3, Expo Go 58.0.7. `xcrun simctl ui` for appearance and content size (AX5 = accessibility-extra-extra-extra-large), `xcrun simctl io screenshot`. Taps and scrolls via the simulator tool.
- Android: AVD fixline_pixel (Pixel 7, Android 16), headless, Expo Go 58.0.5, `adb reverse tcp:8091 tcp:8091`. `adb shell cmd uimode night`, `settings put system font_scale`, `adb exec-out screencap -p`. A font scale change restarts the app, so the 2.0 shots repeat the flow. The Expo Go gear floats top right on Android shots and sits over part of Close on the Welcome shots; it is Expo Go, not the app.

## Settings: recorded originals and restored values
- iOS: appearance light, content size large, no simulated location (no location arrow in the status bar before or after; I did not set one). Expo Go was showing its "Could not connect to the server" page. Restored: light, large. Expo Go reopened on exp://127.0.0.1:8081; this time a Metro I did not start was listening there, so Expo Go loaded that build instead of the error page.
- Android: at boot night no, font_scale 1.0, no adb reverse rules. At the end: night no, font_scale 1.0, adb reverse removed, emulator stopped with `adb emu kill`.

## Files
iOS: `ios-<about|welcome>-<light|dark>-<default|ax5>.png`. Android: `android-<about|welcome>-<light|dark>-<1.0|2.0>.png`. Downscaled with `sips -Z 1400`.

About scrolls, so the base About shots are the top of the screen. Extra About shots:
- `-privacy`: scrolled so the privacy paragraph ("It doesn't save your photo...") shows in full: `ios-about-light-default-privacy.png`, `ios-about-dark-default-privacy.png`, `android-about-light-1.0-privacy.png`. At iOS AX5 and Android 2.0 the paragraph is taller than the screen, so it is split over `-privacy` and `-privacy-2` (`ios-about-light-ax5-privacy*.png`, `android-about-light-2.0-privacy*.png`), with a line of overlap.
- `-bottom`: the end of the screen (accuracy note and footer): `ios-about-light-default-bottom.png`, `ios-about-light-ax5-bottom.png`.
- `ios-about-light-ax5-stats.png`: the accuracy rows at AX5.

The base Welcome shots are card 1 of 3. Extra Welcome shots show card 3 of 3, the privacy card, with Back and Done: `-card3` for the top of the card, plus `-card3-middle` and `-card3-bottom` where the card scrolls at AX5 or 2.0 (`ios-welcome-light-ax5-card3*.png`, `ios-welcome-dark-ax5-card3*.png`, `android-welcome-dark-2.0-card3*.png`). `android-welcome-light-2.0-card3.png` is the top of the card only; the rest of it is the same text as the dark 2.0 bottom shot.
