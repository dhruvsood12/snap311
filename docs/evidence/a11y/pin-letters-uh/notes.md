# Pin letters D, M, U, H (STATUS Next 8)

Branch `fix/mobile-pin-letters`. Two letters change: SFPUC goes from P to U, and Other goes from O to H. #125's evidence for the original letters stays in `../pin-letters/` as history.

## Setup

- **App:** Expo Go, mock API, reading the shared live map without writing to it (no Add to map, no +1). Built from this branch: the letter change at 0dbea22, the test-only follow-up at 82a6e9c.
- **Scene:** the same as the README's map shot. The legend reads "7 reports in 5 places", with DPW 4, MTA 2, PUC 1 and OTH 0, so the README alt text is unchanged.
- **Date:** Dec 17, 2026.

## iOS Simulator (iPhone 17 Pro, iOS 26.3), light and dark

- **README shots:** `docs/media/04-map-light.png` and `04-map-dark.png` were retaken at 1206 x 2622, with the status bar at 9:41, full signal and battery, and scaled to 600 x 1304 (Lanczos), like the old ones.
- **Close-ups:** `ios-legend-pins-light.jpg` and `ios-legend-pins-dark.jpg` are native-resolution crops of the legend and pins.
  - U and H read as letters in both themes, and neither looks like a digit.
  - The "3" count badge sits beside its D without covering it.
- **Hero:** `docs/media/hero-light.png` and `hero-dark.png` were rebuilt with `readme-assets/brand/build_brand.py` (Inter 4.1), with only the map phone swapped. Against a rebuild from the old shots, every changed pixel is inside the right-hand map phone. Against the committed hero, the rest of the image differs only by resampling noise (mean 0.04 of 255).
- **Restored:** appearance light, status bar override cleared, Expo Go back on the :8081 bundle.

## Android emulator (fixline_pixel, Android 16), light only

- **Close-up:** `android-legend-pins-light.jpg` shows the same counts, with U and H in the legend and on the pins. The gear at the top right is Expo Go's own tools button, not the app.
- **Legend labels:** uiautomator shows them unchanged ("SFPUC, 1 report", "Other, 0 reports"). The letter stays hidden from screen readers.
- **No dark shot:** the emulator window was closed by someone at the Mac partway through the run, right after dark mode was switched on. Per the coordinator, it wasn't reopened.
- **Settings left behind on the AVD:**
  - Night mode is still on. It was off at boot, so whoever boots fixline_pixel next should run `adb shell cmd uimode night no` first.
  - Airplane mode is off. It was on at boot, probably left over from an earlier offline run, and was turned off so the live map could connect.

## Not checked

- Android dark, for the reason above. The colours didn't change, and `theme.test.mjs` and `pinletters.test.mjs` still check every letter-on-colour pair at 4.5:1 or better in both themes.
- Large text sizes. U and H are both narrower than M (SF Pro Semibold: U 0.752 em, H 0.770, M 0.896), so the fit and badge geometry, which is tested against the widest letter, doesn't change.
