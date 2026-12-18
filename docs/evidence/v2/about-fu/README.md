# About and Welcome AX5 device evidence (PR #192)

Head: 49b4cd2. App: mobile/ (Expo SDK 58) in Expo Go, served by a private Metro on port 8093 started from the worktree's mobile/ with `CI=1 EXPO_PUBLIC_API_BASE_URL= EXPO_PUBLIC_CONVEX_URL= ./node_modules/.bin/expo start --port 8093 --offline` (both empty): mock mode, no /classify, /context or /report calls, no Convex client. Metro was started fresh for this run, after 49b4cd2 was checked out. Its log shows one iOS bundle (1616 modules) and two "Unable to resolve manifest assets" warnings from `--offline`, and nothing else.

Expo Go opened on the Report tab. The Welcome shots are the screen reached from About's "How Fixline works" link (/welcome?from=about), so the top right says Close and the last card says Done.

## Device
- iOS only: iPhone 17 Pro Simulator (F9C88BAE), iOS 26.3, Expo Go 58.0.7, opened with `xcrun simctl openurl F9C88BAE exp://127.0.0.1:8093`. `xcrun simctl ui` for appearance and content size (AX5 = accessibility-extra-extra-extra-large), `xcrun simctl io screenshot`. Taps and scrolls via the simulator tool. No Android in this round.

## Settings: recorded originals and restored values
- Recorded after boot, before any change: appearance light, content size large, no simulated location (no location arrow in the status bar; I did not set or clear one). The simulator was shut down before the run.
- Set for the shots: appearance light, content size accessibility-extra-extra-extra-large.
- Restored: appearance light, content size large. Expo Go terminated with `xcrun simctl terminate F9C88BAE host.exp.Exponent`, no other URL reopened, Metro stopped by its PID, simulator shut down again.

## Files
`ios-<about|welcome>-light-ax5-<part>.png`, downscaled with `sips -Z 1400` (644x1400).

- `ios-about-light-ax5-privacy.png`: the top of the privacy row in "What it does not do", with its dash beside the first line ("It doesn't save your photo."). The row above ("Routing can be wrong.") shows a second dash for comparison.
- `ios-about-light-ax5-privacy-2.png`: the end of the same paragraph ("Older reports on the map may still show an address.") and the bottom of the card. At AX5 the paragraph is about three screens tall; the middle ("...server asks DataSF, the city's open data, for similar reports nearby. The live map never stores the photo...") was checked on device but is not committed, to keep this folder to five files.
- `ios-about-light-ax5-stats.png`: the accuracy StatRows at AX5, stacked with the sentence above the figure. The top of the shot also shows the headline block's interval line (see below).
- `ios-welcome-light-ax5-card3.png`: Welcome card 3 of 3, "Your photo and location", top of the card, with Back and Done.
- `ios-welcome-light-ax5-card3-bottom.png`: the end of card 3 ("Older reports on the map may still show an address.") with the card's bottom edge, Back and Done. The middle of the card was scrolled and read on device; it reads in full.

## The dash at AX5
Yes, the 1 pt dash looks hairline-thin beside AX5 text. In the full-size capture (1206x2622) it is 60x3 px (20x1 pt), while the stem of the "I" in "It doesn't" beside it is 8 px wide and the cap height is about 62 px, so the dash is about a third of the text's stroke weight, and it is drawn in the fainter text color. It sits at the middle of the first line's cap height. In the committed 644x1400 PNG the dash is 2 px tall.

## Seen at AX5, not changed here
In the "How accurate is it?" headline block, the interval line ("95% interval ... to ...") wraps to two lines, and its second line is drawn below the block, over the separator and the first line of the next StatRow ("The filed category is"). There is also a tall empty gap between the headline sentence and the interval line. The headline's styles and visible text are the same on origin/main (81d1cf2) as at 49b4cd2, so this is likely not from this PR, but I did not run main on device to confirm it. It is visible at the top of `ios-about-light-ax5-stats.png`.
