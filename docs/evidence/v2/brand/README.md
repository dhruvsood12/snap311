# Lupa app icon: the cone

The app icon is the cone. Dhruv chose the direction ("Street-first glyph") and then the glyph ("Cone") on 2026-12-18.

The app name stays Fixline for V2, and the cone icon stays (Dhruv, 2026-12-19, docs/DECISIONS.md).

## Files

- `icon-cone-variants.png`: our own icon only, built from the committed `mobile/assets/` files: the iOS light, dark and tinted icons, 60 and 29 pt on a light and a dark ground, the Android circle, squircle and rounded masks, the themed monochrome on a light and a dark tint, and the favicon.
- In `mobile/assets/`:
  - `icon.png` (1024): the iOS and fallback icon.
  - `icon-dark.png` (1024): the iOS dark appearance.
  - `icon-tinted.png` (1024): the iOS tinted appearance.
  - `android-icon-foreground.png` (512): the adaptive icon foreground.
  - `android-icon-monochrome.png` (432): the themed icon layer.
  - `favicon.png` (48): the web favicon.
- The adaptive background is the flat colour `#C81E5B` in `mobile/app.json`, so there is no background image.

## Shape notes

The body was made squatter, the band moved down and a wide flat base added, so the shape reads as a street cone and stays distinct from other cone icons.

## Not in this change

The app name stays "Fixline SF", and the native splash waits for the `expo-splash-screen` package.

## Source

`/Users/dhruvsood/snap311-wt/v2-mockups/lupa-icon/r3b/src/glyphs_r3b.py` (outside the repo, in the mockups worktree).
